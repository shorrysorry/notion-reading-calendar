import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from '@/app/api/calendar/route'

vi.mock('server-only', () => ({}))

const token = 'synthetic-private-token'
const sourceIds = {
  books: 'books-private-source',
  done: 'done-private-source',
  ongoing: 'ongoing-private-source',
}
const relationId = 'book%3Arelation'
const relation = { id: relationId, type: 'relation', relation: { data_source_id: sourceIds.books } }
const date = (start: string | null, end: string | null = null) => ({ type: 'date', date: start ? { start, end } : null })
const related = (ids: string[], hasMore = false) => ({
  type: 'relation', id: relationId, relation: ids.map((id) => ({ id })), has_more: hasMore,
})
const title = (name: string) => ({ type: 'title', title: [{ plain_text: name }] })
const page = (id: string, properties: Record<string, unknown>, url?: string) => ({ id, properties, url })
const list = <T>(results: T[], cursor: string | null = null) => ({
  results, has_more: cursor !== null, next_cursor: cursor,
})

type Source = keyof typeof sourceIds
type MockCall = {
  url: URL
  source: Source | undefined
  init: RequestInit
  body: { start_cursor?: string; page_size?: number; result_type?: string }
  started: number
}

const books = Array.from({ length: 26 }, (_, index) => page(`book-${index + 1}`, {
  이름: title(`책 ${index + 1}`),
  이미지: { files: [
    { type: 'external', external: { url: 'http://example.com/insecure' } },
    { type: 'file', file: { url: 'https://images.example.com/cover' } },
  ] },
}, 'https://notion.so/book'))

const done = [
  page('done-1', {
    '북 리스트': related(books.slice(0, 25).map((book) => book.id), true),
    날짜: date('2026-08-31', '2026-09-01'),
    '독서 시작일': date('2026-08-29', '2026-08-30'),
  }),
  page('done-2', { '북 리스트': related(['book-26']), 날짜: date(null) }),
]
const ongoing = [page('ongoing-1', { '북 리스트': related(['other', 'book-26']) })]
const schemas = {
  books: { 이름: { type: 'title' }, 이미지: { type: 'files' } },
  done: { '북 리스트': relation, 날짜: { type: 'date' }, '독서 시작일': { type: 'date' } },
  ongoing: { '북 리스트': relation },
}

function setupNotion(override?: (call: MockCall) => Response | undefined) {
  const calls: MockCall[] = []
  const fetchMock = vi.fn(async (input: URL, init: RequestInit = {}) => {
    const url = new URL(input)
    const source = (Object.keys(sourceIds) as Source[]).find((key) => url.pathname.includes(sourceIds[key]))
    const body = init.body ? JSON.parse(String(init.body)) : {}
    const call = { url, init, source, body, started: performance.now() }
    calls.push(call)

    const response = override?.(call)
    if (response) return response
    if (source && init.method === 'GET') return Response.json({ properties: schemas[source] })
    if (source && init.method === 'POST') {
      const fields = url.searchParams.getAll('filter_properties')
      const result = source === 'books'
        ? body.start_cursor ? list(books.slice(25)) : list(books.slice(0, 25), 'books-next')
        : source === 'done' ? list(done) : list(ongoing)
      return Response.json({
        ...result,
        results: result.results.map((row) => ({
          ...row,
          properties: Object.fromEntries(Object.entries(row.properties).filter(([name]) => fields.includes(name))),
        })),
      })
    }
    if (url.pathname === `/v1/pages/done-1/properties/${relationId}`) {
      const items = (ids: string[]) => ids.map((id) => ({ type: 'relation', relation: { id } }))
      return Response.json(url.searchParams.has('start_cursor')
        ? list(items(['book-25', 'book-26', 'missing-book']))
        : list(items(books.slice(0, 25).map((book) => book.id)), 'relation-next'))
    }
    throw new Error('Unexpected endpoint')
  })
  vi.stubGlobal('fetch', fetchMock)
  return calls
}

function calendar(month = '2026-09') {
  return GET(new NextRequest(`http://localhost/api/calendar?month=${month}`))
}

beforeEach(() => {
  vi.stubEnv('CALENDAR_SOURCE', 'notion')
  vi.stubEnv('NOTION_TOKEN', token)
  vi.stubEnv('NOTION_BOOKS_DATA_SOURCE_ID', sourceIds.books)
  vi.stubEnv('NOTION_DONE_DATA_SOURCE_ID', sourceIds.done)
  vi.stubEnv('NOTION_ONGOING_DATA_SOURCE_ID', sourceIds.ongoing)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'info').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('N01 Notion 달력 API', () => {
  it('요청 필드와 페이지네이션을 적용하고 관계·범위 날짜를 월별로 정규화한다', async () => {
    const calls = setupNotion()
    const [august, september] = await Promise.all([calendar('2026-08'), calendar()])
    expect(august.status).toBe(200)
    expect(september.status).toBe(200)
    expect(september.headers.get('cache-control')).toBe('no-store')
    expect((await august.json()).entries).toHaveLength(26)
    const result = await september.json()
    expect(result.entries).toHaveLength(26)
    expect(result.entries).toContainEqual({
      id: 'done:done-1:book-26', bookId: 'book-26', title: '책 26',
      start: '2026-08-29', end: '2026-09-01', status: 'done', colorIndex: expect.any(Number),
      coverUrl: 'https://images.example.com/cover', pageUrl: 'https://notion.so/book',
    })
    expect(result.undatedOngoing).toEqual([])
    expect(console.info).toHaveBeenCalledWith('[calendar] Notion 관계 누락:', { missingBooks: 2 })

    const queries = calls.filter((call) => call.init.method === 'POST')
    expect(queries.map((call) => call.source)).toEqual(['books', 'books', 'done', 'ongoing'])
    expect(queries.map((call) => call.url.searchParams.getAll('filter_properties'))).toEqual([
      ['이름', '이미지'], ['이름', '이미지'], ['북 리스트', '날짜', '독서 시작일'], ['북 리스트'],
    ])
    expect(queries[1].body).toEqual({ start_cursor: 'books-next', page_size: 100, result_type: 'page' })
    expect(calls.filter((call) => call.url.pathname.includes('/properties/')).map((call) =>
      call.url.searchParams.get('start_cursor'))).toEqual([null, 'relation-next'])
    expect(calls.every((call) => new Headers(call.init.headers).get('notion-version') === '2026-12-01')).toBe(true)
    expect(calls.every((call) => new Headers(call.init.headers).get('authorization') === `Bearer ${token}`)).toBe(true)
    for (let index = 1; index < queries.length; index++) {
      expect(queries[index].started - queries[index - 1].started).toBeGreaterThanOrEqual(400)
    }
  })

  it('선택 속성이 없으면 조회에서 생략하고 진행 중 시작일을 null로 반환한다', async () => {
    setupNotion(({ source, init }) => {
      if (init.method === 'POST' && source === 'done') return Response.json(list([]))
    })
    const result = await (await calendar()).json()
    expect(result.undatedOngoing).toMatchObject([{ id: 'ongoing:ongoing-1:book-26', start: null, end: null }])
  })

  it('빈 정상 데이터 소스도 성공한다', async () => {
    setupNotion(({ init }) => init.method === 'POST' ? Response.json(list([])) : undefined)
    const response = await calendar()
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ entries: [], undatedOngoing: [] })
  })

  it.each([
    ['필수 이름 변경', { 잘못된이름: { type: 'title' }, 이미지: { type: 'files' } }, 'books'],
    ['필수 유형 불일치', { 이름: { type: 'title' }, 이미지: { type: 'url' } }, 'books'],
    ['선택 유형 불일치', { '북 리스트': relation, '독서 시작일': { type: 'title' } }, 'ongoing'],
    ['관계 대상 불일치', { '북 리스트': { ...relation, relation: { data_source_id: 'other' } } }, 'ongoing'],
  ])('%s이면 행을 읽기 전에 500을 반환한다', async (_name, properties, invalidSource) => {
    const calls = setupNotion(({ source, init }) => init.method === 'GET' && source === invalidSource
      ? Response.json({ properties })
      : undefined)
    const response = await calendar()
    expect(response.status).toBe(500)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect((await response.json()).error.code).toBe('SOURCE_CONFIGURATION')
    expect(calls.every((call) => call.init.method === 'GET')).toBe(true)
  })

  it.each([
    ['incomplete', () => Response.json({ ...list([]), request_status: { type: 'incomplete' } })],
    ['누락 커서', () => Response.json({ ...list([]), has_more: true })],
    ['반복 커서', () => Response.json(list([], 'repeated'))],
    ['잘못된 본문', () => new Response('synthetic-sensitive-body')],
  ])('%s 응답은 부분 달력 대신 503으로 처리한다', async (_name, responseForQuery) => {
    setupNotion(({ source, init }) => source === 'books' && init.method === 'POST' ? responseForQuery() : undefined)
    const response = await calendar()
    expect(response.status).toBe(503)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect((await response.json()).error.code).toBe('SOURCE_UNAVAILABLE')
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('synthetic-sensitive-body')
  })

  it('다른 소스 실패나 후속 관계 페이지 실패에도 부분 결과를 반환하지 않는다', async () => {
    let failSource = true
    setupNotion(({ source, init, url }) => {
      if (failSource && source === 'ongoing' && init.method === 'POST') return new Response(token, { status: 502 })
      if (url.searchParams.has('start_cursor') && url.pathname.includes('/properties/')) {
        return new Response(token, { status: 504 })
      }
    })
    expect((await calendar()).status).toBe(503)
    failSource = false
    expect((await calendar()).status).toBe(503)
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(token)
  }, 10_000)

  it('네트워크 오류의 원문이나 설정 값을 응답과 로그에 노출하지 않는다', async () => {
    setupNotion(() => { throw new Error(`${token} ${sourceIds.books}`) })
    const response = await calendar()
    expect(response.status).toBe(503)
    const output = (await response.text()) + JSON.stringify(vi.mocked(console.error).mock.calls)
    expect(output).not.toContain(token)
    expect(output).not.toContain(sourceIds.books)
  })

  it.each([429, 529])('동시 조회의 %s 실패를 공유하고 Retry-After를 전달한 뒤 재시도한다', async (status) => {
    let blocked = true
    const calls = setupNotion(({ init }) => {
      if (blocked && init.method === 'POST') {
        blocked = false
        return new Response(token, { status, headers: { 'Retry-After': '1' } })
      }
    })
    const failures = await Promise.all([calendar(), calendar('2026-08')])
    for (const response of failures) {
      expect(response.status).toBe(503)
      expect(response.headers.get('retry-after')).toBe('1')
      expect(await response.text()).not.toContain(token)
    }
    expect(calls.filter((call) => call.init.method === 'POST')).toHaveLength(1)
    expect((await calendar()).status).toBe(200)
  })

  it('데모와 잘못된 월 요청은 Notion을 호출하지 않는다', async () => {
    const calls = setupNotion()
    expect((await calendar('invalid')).status).toBe(400)
    vi.stubEnv('CALENDAR_SOURCE', 'demo')
    const demo = await calendar()
    expect(demo.status).toBe(200)
    expect(demo.headers.get('cache-control')).toBe('public, s-maxage=60, stale-while-revalidate=300')
    expect(calls).toEqual([])
  })

  it('Reading Log v2는 같은 날 시작한 재독을 별도 회차로 표시한다', async () => {
    const logId = 'reading-log-private-source'
    vi.stubEnv('NOTION_READING_LOG_DATA_SOURCE_ID', logId)
    const session = (id: string, status: string, round: number | null, start: string | null, end: string | null) =>
      page(id, { 책: related(['book-1']), 상태: { select: { name: status } }, 회차: { number: round },
        시작일: date(start), 종료일: date(end) })
    const calls = setupNotion(({ url, init }) => {
      if (!url.pathname.includes(logId)) return
      if (init.method === 'GET') return Response.json({
        properties: { 책: relation, 상태: { type: 'select' }, 시작일: { type: 'date' },
          종료일: { type: 'date' }, 회차: { type: 'number' } },
      })
      expect(url.searchParams.getAll('filter_properties')).toEqual(['책', '상태', '시작일', '종료일', '회차'])
      return Response.json(list([
        session('first', '완독', 1, '2026-09-01', '2026-09-10'),
        session('second', '독서 중', 2, '2026-09-10', null),
        session('older', '완독', null, null, '2026-09-01'),
        session('undated', '독서 중', null, null, null),
        session('paused', '보류', 3, '2026-09-05', null),
        session('stopped', '중단', 4, '2026-09-05', '2026-09-07'),
      ]))
    })
    const response = await calendar()
    expect(response.status).toBe(200)
    const { entries, undatedOngoing } = await response.json()
    expect(entries).toHaveLength(3)
    expect(entries).toContainEqual(expect.objectContaining({ status: 'done', round: 1, end: '2026-09-10' }))
    expect(entries).toContainEqual(expect.objectContaining({ status: 'ongoing', round: 2, start: '2026-09-10' }))
    expect(entries).toContainEqual(expect.objectContaining({ id: 'reading-log:older:book-1', start: null }))
    expect(undatedOngoing).toEqual([expect.objectContaining({ id: 'reading-log:undated:book-1', start: null })])
    expect(calls.some((call) => call.source === 'done' || call.source === 'ongoing')).toBe(false)
  })

  it('공개 모드에서 허용된 필드와 불투명 식별자만 반환한다', async () => {
    const logId = 'reading-log-private-source'
    vi.stubEnv('NOTION_READING_LOG_DATA_SOURCE_ID', logId)
    vi.stubEnv('CALENDAR_PUBLIC', '1')
    vi.stubEnv('VERCEL_ENV', 'production')
    const row = (id: string, book: string, status: string, round: number) => page(id, {
      책: related([book]), 상태: { select: { name: status } }, 회차: { number: round },
      시작일: date(null), 종료일: date('2026-09-11'),
    })
    setupNotion(({ url, source, init }) => {
      if (source === 'books' && init.method === 'POST') return Response.json(list([
        books[0],
        page('book-2', { 이름: title('비공개 ID가 포함된 표지'), 이미지: { files: [
          { type: 'external', external: { url: `https://example.com/${sourceIds.books}/cover.png` } },
        ] } }),
      ]))
      if (!url.pathname.includes(logId)) return
      if (init.method === 'GET') return Response.json({
        properties: { 책: relation, 상태: { type: 'select' }, 시작일: { type: 'date' },
          종료일: { type: 'date' }, 회차: { type: 'number' } },
      })
      return Response.json(list([
        row('first-private-row', 'book-1', '완독', 1),
        row('second-private-row', 'book-1', '독서 중', 2),
        row('third-private-row', 'book-2', '완독', 1),
      ]))
    })
    const response = await calendar()
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=60')
    const body = await response.text()
    for (const secret of [token, sourceIds.books, logId, 'first-private-row', 'second-private-row', 'book-1', 'https://notion.so/book']) {
      expect(body).not.toContain(secret)
    }
    const { entries, undatedOngoing } = JSON.parse(body)
    const first = entries.find((entry: { title: string }) => entry.title === '책 1')
    expect(first).toMatchObject({ coverUrl: 'https://images.example.com/cover', round: 1, pageUrl: null })
    expect(undatedOngoing).toMatchObject([{ bookId: first.bookId, round: 2, pageUrl: null }])
    expect(undatedOngoing[0].id).not.toBe(first.id)
    expect(entries).toContainEqual(expect.objectContaining({ title: '비공개 ID가 포함된 표지', coverUrl: null }))
  })

  it('Preview는 데모를 사용하고, 명시적으로 공개하지 않은 Production은 Notion을 호출하지 않는다', async () => {
    const calls = setupNotion()
    vi.stubEnv('CALENDAR_PUBLIC', undefined)
    vi.stubEnv('VERCEL_ENV', 'production')
    expect((await calendar()).status).toBe(500)
    vi.stubEnv('CALENDAR_PUBLIC', '1')
    vi.stubEnv('VERCEL', '1')
    vi.stubEnv('VERCEL_ENV', undefined)
    vi.stubEnv('NOTION_READING_LOG_DATA_SOURCE_ID', 'reading-log-private-source')
    expect((await calendar()).status).toBe(500)
    vi.stubEnv('VERCEL_ENV', 'preview')
    const preview = await calendar()
    expect(preview.status).toBe(200)
    expect((await preview.json()).today).toBe('2026-09-18')
    expect(calls).toEqual([])
  })
})
