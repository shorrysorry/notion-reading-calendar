// GET /api/calendar?month=YYYY-MM (docs/plan.md §4, §6)
import type { NextRequest } from 'next/server'
import { monthOf, parseMonth } from '@/lib/calendar/date'
import { normalizeCalendar } from '@/lib/calendar/normalize'
import { publicCalendarResponse } from '@/lib/calendar/public-response'
import {
  resolveSource,
  SourceConfigurationError,
  SourceUnavailableError,
  type CalendarSource,
} from '@/lib/calendar/repository'
import type { ErrorResponse } from '@/lib/calendar/types'

const DEMO_CACHE = 'public, s-maxage=60, stale-while-revalidate=300'
const PUBLIC_NOTION_CACHE = 'public, max-age=0, s-maxage=60'

function errorResponse(status: number, code: ErrorResponse['error']['code'], message: string, retryAfter?: string) {
  const body: ErrorResponse = { error: { code, message } }
  const headers = new Headers({ 'Cache-Control': 'no-store' })
  if (retryAfter) headers.set('Retry-After', retryAfter)
  return Response.json(body, { status, headers })
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams.getAll('month')
  if (params.length > 1) return errorResponse(400, 'INVALID_MONTH', 'month 파라미터는 하나만 보낼 수 있습니다')
  // 입력 오류(400)는 설정 확인보다 먼저 판단한다
  const requested = params.length === 1 ? parseMonth(params[0]) : null
  if (params.length === 1 && requested === null) {
    return errorResponse(400, 'INVALID_MONTH', 'month는 1900-01~2099-12 범위의 YYYY-MM이어야 합니다')
  }

  let source: CalendarSource
  try {
    source = resolveSource()
  } catch {
    console.error('[calendar] SOURCE_CONFIGURATION')
    return errorResponse(500, 'SOURCE_CONFIGURATION', '달력 설정에 문제가 있습니다')
  }

  const today = source.today()
  const month = requested ?? monthOf(today)

  let raw
  try {
    raw = await source.load()
  } catch (error) {
    if (error instanceof SourceConfigurationError) {
      console.error('[calendar] SOURCE_CONFIGURATION')
      return errorResponse(500, 'SOURCE_CONFIGURATION', '달력 설정에 문제가 있습니다')
    }
    const unavailable = error instanceof SourceUnavailableError ? error : null
    console.error('[calendar] SOURCE_UNAVAILABLE', unavailable?.code, unavailable?.status)
    return errorResponse(503, 'SOURCE_UNAVAILABLE', '독서 기록을 불러오지 못했습니다', unavailable?.retryAfter)
  }

  const fetchedAt = new Date().toISOString()
  const { response, stats } = normalizeCalendar(raw, today, month, {
    independentSessions: source.independentSessions,
  })
  if (Object.values(stats).some((n) => n > 0)) console.info('[calendar] 정규화:', JSON.stringify(stats))

  if (source.publicScope) {
    return Response.json(publicCalendarResponse({ ...response, fetchedAt }, source.publicScope), {
      headers: { 'Cache-Control': PUBLIC_NOTION_CACHE },
    })
  }
  return Response.json({ ...response, fetchedAt }, { headers: { 'Cache-Control': source.mode === 'demo' ? DEMO_CACHE : 'no-store' } })
}
