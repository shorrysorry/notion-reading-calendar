import 'server-only'

import { setTimeout as delay } from 'node:timers/promises'
import { normalizeNotionDate } from './date'
import { SourceConfigurationError, SourceUnavailableError } from './source-errors'
import type { Entry } from './types'

const NOTION_API = 'https://api.notion.com'
const NOTION_VERSION = '2026-12-01'
const QUERY_INTERVAL_MS = 400
const LOAD_TIMEOUT_MS = 25_000

type NotionSettings = {
  token: string
  booksId: string
} & ({ readingLogId: string } | { doneId: string; ongoingId: string })

type SourceSchema = {
  id: string
  required: Record<string, string>
  relation?: '북 리스트' | '책'
  optional?: { name: string; type: 'date' | 'number' }
  status?: 'done' | 'ongoing'
}

type JsonObject = Record<string, unknown>
type ReadNotion = (url: URL, body?: JsonObject) => Promise<JsonObject>
type NotionPage = { id: string; url: unknown; createdTime: unknown; properties: JsonObject }

const pendingLoads = new Map<string, Promise<Entry[]>>()
let nextQueryTime = 0

export function loadNotionEntries(settings: NotionSettings): Promise<Entry[]> {
  const key = JSON.stringify(settings)
  const pending = pendingLoads.get(key)
  if (pending) return pending

  const load = readEntries(settings).finally(() => pendingLoads.delete(key))
  pendingLoads.set(key, load)
  return load
}

async function readEntries(settings: NotionSettings): Promise<Entry[]> {
  const signal = AbortSignal.timeout(LOAD_TIMEOUT_MS)
  const read = createReader(settings.token, signal)
  const readingSources: SourceSchema[] = 'readingLogId' in settings ? [
    {
      id: settings.readingLogId,
      required: { 책: 'relation', 상태: 'select', 시작일: 'date', 종료일: 'date' },
      relation: '책',
      optional: { name: '회차', type: 'number' },
    },
  ] : [
    { id: settings.doneId, required: { '북 리스트': 'relation', 날짜: 'date' }, relation: '북 리스트',
      optional: { name: '독서 시작일', type: 'date' }, status: 'done' },
    { id: settings.ongoingId, required: { '북 리스트': 'relation' }, relation: '북 리스트',
      optional: { name: '독서 시작일', type: 'date' }, status: 'ongoing' },
  ]
  const sources: SourceSchema[] = [
    { id: settings.booksId, required: { 이름: 'title', 이미지: 'files' } },
    ...readingSources,
  ]
  const fields = await Promise.all(sources.map(async ({ id, required, relation, optional }) => {
    const schema = await read(dataSourceUrl(id))
    const properties = requireObject(schema.properties)
    const selected = Object.keys(required)
    for (const [name, type] of Object.entries(required)) {
      if (asObject(properties[name])?.type !== type) throw new SourceConfigurationError()
    }
    if (relation) {
      const target = asObject(asObject(properties[relation])?.relation)?.data_source_id
      if (typeof target !== 'string' || canonicalId(target) !== canonicalId(settings.booksId)) {
        throw new SourceConfigurationError()
      }
    }
    if (optional && Object.hasOwn(properties, optional.name)) {
      if (asObject(properties[optional.name])?.type !== optional.type) throw new SourceConfigurationError()
      selected.push(optional.name)
    }
    return selected
  }))

  const pages = []
  for (const [index, source] of sources.entries()) {
    pages.push(await queryPages(read, signal, source.id, fields[index]))
  }
  const [bookPages, ...readingPages] = pages
  const books = new Map(bookPages.map((book) => [canonicalId(book.id), book]))
  const entries: Entry[] = []
  let missingBooks = 0

  for (const [index, source] of readingSources.entries()) {
    for (const page of readingPages[index]) {
      const log = source.relation === '책'
      const status = source.status ?? readLogStatus(page.properties.상태)
      if (!status) continue
      const start = readDate(page.properties[log ? '시작일' : '독서 시작일'], 'start')
      const end = status === 'done' ? readDate(page.properties[log ? '종료일' : '날짜'], 'end') : null
      if (status === 'done' && end === null) continue

      const related = await readRelations(read, page, log ? '책' : '북 리스트')
      const value = asObject(page.properties.회차)?.number
      const round = log && typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined
      for (const relatedId of new Set(related.map(canonicalId))) {
        const book = books.get(relatedId)
        if (!book) {
          missingBooks++
          continue
        }

        const title = asObject(book.properties.이름)?.title
        const base = {
          id: `${log ? 'reading-log' : status}:${page.id}:${book.id}`,
          bookId: book.id,
          title: readTitle(title),
          coverUrl: readCover(asObject(book.properties.이미지)?.files),
          pageUrl: httpsUrl(book.url),
          start,
          ...(round === undefined ? {} : { round }),
        }
        if (end === null) entries.push({ ...base, status: 'ongoing', end: null })
        else {
          const createdAt = typeof page.createdTime === 'string' ? Date.parse(page.createdTime) : NaN
          entries.push({ ...base, status: 'done', end, ...(Number.isFinite(createdAt) ? { createdAt } : {}) })
        }
      }
    }
  }

  if (missingBooks > 0) console.info('[calendar] Notion 관계 누락:', { missingBooks })
  return entries
}

function createReader(token: string, signal: AbortSignal): ReadNotion {
  return async (url, body) => {
    let response: Response
    try {
      response = await fetch(url, {
        method: body ? 'POST' : 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          'Notion-Version': NOTION_VERSION,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
        redirect: 'error',
        signal,
      })
    } catch {
      throw new SourceUnavailableError('NOTION_REQUEST_FAILED')
    }

    if (!response.ok) {
      const value = response.headers.get('Retry-After')
      const retryAfter = (response.status === 429 || response.status === 529) && value && /^\d+$/.test(value)
        ? value
        : undefined
      throw new SourceUnavailableError('NOTION_HTTP_ERROR', response.status, retryAfter)
    }

    try {
      return requireObject(await response.json())
    } catch {
      throw new SourceUnavailableError('NOTION_INVALID_RESPONSE', response.status)
    }
  }
}

function dataSourceUrl(id: string, suffix = ''): URL {
  return new URL(`/v1/data_sources/${encodeURIComponent(id)}${suffix}`, NOTION_API)
}

async function queryPages(read: ReadNotion, signal: AbortSignal, id: string, fields: string[]): Promise<NotionPage[]> {
  const url = dataSourceUrl(id, '/query')
  for (const field of fields) url.searchParams.append('filter_properties', field)

  return readPages(async (cursor) => {
    try {
      while (performance.now() < nextQueryTime) {
        await delay(Math.ceil(nextQueryTime - performance.now()), undefined, { signal })
      }
      signal.throwIfAborted()
    } catch {
      throw new SourceUnavailableError('NOTION_REQUEST_FAILED')
    }

    nextQueryTime = performance.now() + QUERY_INTERVAL_MS
    return read(url, { page_size: 100, result_type: 'page', ...(cursor ? { start_cursor: cursor } : {}) })
  }, (item) => {
    const page = requireObject(item)
    return { id: requireId(page.id), url: page.url, createdTime: page.created_time, properties: requireObject(page.properties) }
  })
}

async function readRelations(read: ReadNotion, page: NotionPage, property: '책' | '북 리스트'): Promise<string[]> {
  const relation = asObject(page.properties[property])
  if (!relation) return []
  if (relation.has_more !== true) {
    if (!Array.isArray(relation.relation)) return []
    return relation.relation.flatMap((item: unknown) => {
      const id = asObject(item)?.id
      return typeof id === 'string' && id ? [id] : []
    })
  }

  // Notion gives the property ID URL-encoded already.
  const propertyId = requireId(relation.id)
  const url = new URL(`/v1/pages/${encodeURIComponent(page.id)}/properties/${propertyId}`, NOTION_API)
  return readPages((cursor) => {
    if (cursor) url.searchParams.set('start_cursor', cursor)
    return read(url)
  }, (item) => requireId(requireObject(requireObject(item).relation).id))
}

async function readPages<T>(
  readPage: (cursor?: string) => Promise<JsonObject>,
  mapItem: (value: unknown) => T,
): Promise<T[]> {
  const items: T[] = []
  const seen = new Set<string>()
  let cursor: string | undefined

  for (;;) {
    const page = await readPage(cursor)
    if (asObject(page.request_status)?.type === 'incomplete') {
      throw new SourceUnavailableError('NOTION_INCOMPLETE')
    }
    if (!Array.isArray(page.results) || typeof page.has_more !== 'boolean') {
      throw new SourceUnavailableError('NOTION_INVALID_RESPONSE')
    }
    for (const item of page.results) items.push(mapItem(item))
    if (!page.has_more) return items

    const nextCursor = page.next_cursor
    if (typeof nextCursor !== 'string' || !nextCursor || seen.has(nextCursor)) {
      throw new SourceUnavailableError('NOTION_INCOMPLETE')
    }
    seen.add(nextCursor)
    cursor = nextCursor
  }
}

function readDate(property: unknown, boundary: 'start' | 'end') {
  const date = asObject(asObject(property)?.date)
  const value = date?.[boundary] ?? date?.start
  return normalizeNotionDate(typeof value === 'string' ? value : null)
}

function readLogStatus(property: unknown): Entry['status'] | null {
  const status = asObject(asObject(property)?.select)?.name
  if (status === '완독') return 'done'
  if (status === '독서 중') return 'ongoing'
  return null
}

function readTitle(value: unknown): string {
  if (!Array.isArray(value)) return '제목 미기록'
  const title = value.map((item: unknown) => {
    const part = asObject(item)?.plain_text
    return typeof part === 'string' ? part : ''
  }).join('')
  return title.trim() ? title : '제목 미기록'
}

function readCover(value: unknown): string | null {
  if (!Array.isArray(value)) return null
  for (const item of value as unknown[]) {
    const file = asObject(item)
    if (file?.type !== 'external' && file?.type !== 'file') continue
    const url = httpsUrl(asObject(file[file.type])?.url)
    if (url) return url
  }
  return null
}

function httpsUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const url = URL.parse(value)
  return url?.protocol === 'https:' && !url.username && !url.password ? value : null
}

function canonicalId(id: string): string {
  return id.replaceAll('-', '').toLowerCase()
}

function asObject(value: unknown): JsonObject | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : undefined
}

function requireObject(value: unknown): JsonObject {
  const object = asObject(value)
  if (!object) throw new SourceUnavailableError('NOTION_INVALID_RESPONSE')
  return object
}

function requireId(value: unknown): string {
  if (typeof value !== 'string' || !value) throw new SourceUnavailableError('NOTION_INVALID_RESPONSE')
  return value
}
