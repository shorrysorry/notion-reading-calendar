// GET /api/calendar?month=YYYY-MM (docs/plan.md §4, §6)
import type { NextRequest } from 'next/server'
import { monthOf, parseMonth } from '@/lib/calendar/date'
import { normalizeCalendar } from '@/lib/calendar/normalize'
import {
  resolveSource,
  SourceConfigurationError,
  type CalendarSource,
} from '@/lib/calendar/repository'
import type { ErrorResponse } from '@/lib/calendar/types'

const SUCCESS_CACHE = 'public, s-maxage=60, stale-while-revalidate=300'

function errorResponse(status: number, code: ErrorResponse['error']['code'], message: string) {
  const body: ErrorResponse = { error: { code, message } }
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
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
  } catch (error) {
    console.error('[calendar] 설정 오류:', error instanceof Error ? error.message : 'unknown')
    return errorResponse(500, 'SOURCE_CONFIGURATION', '달력 설정에 문제가 있습니다')
  }

  const today = source.today()
  const month = requested ?? monthOf(today)

  let raw
  try {
    raw = await source.load()
  } catch (error) {
    if (error instanceof SourceConfigurationError) {
      console.error('[calendar] 설정 오류:', error.message)
      return errorResponse(500, 'SOURCE_CONFIGURATION', '달력 설정에 문제가 있습니다')
    }
    // 응답 원문은 기록하지 않는다 (어댑터가 상태·코드만 담은 메시지를 던진다)
    console.error('[calendar] 원본 조회 실패:', error instanceof Error ? error.message : 'unknown')
    return errorResponse(503, 'SOURCE_UNAVAILABLE', '독서 기록을 불러오지 못했습니다')
  }

  const { response, stats } = normalizeCalendar(raw, today, month)
  if (Object.values(stats).some((n) => n > 0)) console.info('[calendar] 정규화:', JSON.stringify(stats))

  return Response.json(response, { headers: { 'Cache-Control': SUCCESS_CACHE } })
}
