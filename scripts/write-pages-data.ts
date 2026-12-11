import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { loadNotionEntries } from '../lib/calendar/notion'
import { publicCalendarEntries } from '../lib/calendar/public-response'

const output = 'out'
const imageExtensions = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
  ['image/avif', 'avif'],
])
const maxImageBytes = 5 * 1024 * 1024

async function writeSnapshot() {
  const {
    NOTION_TOKEN: token,
    NOTION_BOOKS_DATA_SOURCE_ID: booksId,
    NOTION_READING_LOG_DATA_SOURCE_ID: readingLogId,
    NEXT_PUBLIC_CALENDAR_BASE_PATH: basePath = '',
  } = process.env
  if (!token || !booksId || !readingLogId) {
    throw new Error('Missing Notion snapshot configuration')
  }

  const source = await loadNotionEntries({ token, booksId, readingLogId })
  const fetchedAt = new Date().toISOString()
  const entries = publicCalendarEntries(source, { key: token, sourceIds: [booksId, readingLogId] })
  const cachedCovers = new Map<string, string | null>()
  await mkdir(output, { recursive: true })
  for (const entry of entries) {
    if (!entry.coverUrl) continue
    const url = new URL(entry.coverUrl)
    const signed = [...url.searchParams.keys()].some((key) => /^(x-amz-signature|signature|expires)$/i.test(key))
    if (!signed) continue

    if (!cachedCovers.has(entry.bookId)) {
      cachedCovers.set(entry.bookId, await saveSignedCover(url, entry.bookId, basePath))
    }
    entry.coverUrl = cachedCovers.get(entry.bookId) ?? null
  }

  await writeFile(join(output, 'calendar-data.json'), JSON.stringify({ entries, fetchedAt }))
  console.info(`Published snapshot contains ${entries.length} reading records.`)
}

async function saveSignedCover(url: URL, bookKey: string, basePath: string): Promise<string | null> {
  // Download signed media from Notion's file endpoints. Never publish the signed URL.
  if (!(
    url.hostname === 'prod-files-secure.s3.us-west-2.amazonaws.com'
    || url.hostname === 'secure.notion-static.com'
    || (url.hostname === 's3.us-west-2.amazonaws.com'
        && /^\/(prod-files-secure|secure\.notion-static\.com)\//.test(url.pathname))
  )) return null

  try {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(8000) })
    const type = response.headers.get('content-type')?.split(';')[0].toLowerCase() ?? ''
    const extension = imageExtensions.get(type)
    if (!response.ok || !extension || Number(response.headers.get('content-length')) > maxImageBytes) return null
    const image = Buffer.from(await response.arrayBuffer())
    if (!image.length || image.length > maxImageBytes) return null

    const coverDirectory = 'calendar-covers'
    const filename = `${bookKey}.${extension}`
    await mkdir(join(output, coverDirectory), { recursive: true })
    await writeFile(join(output, coverDirectory, filename), image)
    return `${basePath}/${coverDirectory}/${filename}`
  } catch {
    console.warn('An expiring cover could not be saved. The widget will show the book title.')
    return null
  }
}

writeSnapshot().catch((error: unknown) => {
  console.error('Could not generate the calendar snapshot.', error instanceof Error ? error.name : 'Unknown error')
  process.exitCode = 1
})
