// CALENDAR_SOURCE에 따라 데모 또는 노션 어댑터를 고른다. 서버 전용 (docs/plan.md §4)
// 모드는 환경 변수로만 정한다. URL·쿠키·요청 헤더로 바꿀 수 없다.
import 'server-only'
import { todayInSeoul } from './date'
import { DEMO_ENTRIES, DEMO_TODAY } from './fixture'
import type { Entry, LocalDate } from './types'

export type CalendarSource = {
  /** 요청 시점의 오늘. 데모는 고정일, 노션은 한국 시간 */
  today(): LocalDate
  /** 공통 후처리 전 항목 전체. 실패하면 SourceUnavailableError */
  load(): Promise<Entry[]>
}

/** 설정 오류 (500). 메시지에 토큰·ID 값을 넣지 않는다 */
export class SourceConfigurationError extends Error {}
/** 원본 조회 실패 (503) */
export class SourceUnavailableError extends Error {}

const NOTION_KEYS = [
  'NOTION_TOKEN',
  'NOTION_BOOKS_DATA_SOURCE_ID',
  'NOTION_DONE_DATA_SOURCE_ID',
  'NOTION_ONGOING_DATA_SOURCE_ID',
] as const

const demoSource: CalendarSource = {
  today: () => DEMO_TODAY,
  load: async () => DEMO_ENTRIES,
}

export function resolveSource(env: Record<string, string | undefined> = process.env): CalendarSource {
  const mode = env.CALENDAR_SOURCE || 'demo'
  if (mode === 'demo') return demoSource
  if (mode !== 'notion') throw new SourceConfigurationError('CALENDAR_SOURCE는 demo 또는 notion이어야 합니다')
  const missing = NOTION_KEYS.filter((key) => !env[key])
  if (missing.length > 0) throw new SourceConfigurationError(`notion 모드에 필요한 값이 없습니다: ${missing.join(', ')}`)
  // 노션 어댑터는 작업 3에서 연결한다
  return {
    today: () => todayInSeoul(),
    load: async () => {
      throw new SourceConfigurationError('notion 어댑터가 아직 연결되지 않았습니다')
    },
  }
}
