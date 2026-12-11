// CALENDAR_SOURCE에 따라 데모 또는 노션 어댑터를 고른다. 서버 전용 (docs/plan.md §4)
// 모드는 환경 변수로만 정한다. URL·쿠키·요청 헤더로 바꿀 수 없다.
import 'server-only'
import { todayInSeoul } from './date'
import { DEMO_ENTRIES, DEMO_TODAY } from './fixture'
import { loadNotionEntries } from './notion'
import type { PublicCalendarScope } from './public-response'
import { SourceConfigurationError } from './source-errors'
import type { Entry, LocalDate } from './types'

export { SourceConfigurationError, SourceUnavailableError } from './source-errors'

export type CalendarSource = {
  mode: 'demo' | 'notion'
  independentSessions?: boolean
  publicScope?: PublicCalendarScope
  /** 요청 시점의 오늘. 데모는 고정일, 노션은 한국 시간 */
  today(): LocalDate
  /** 공통 후처리 전 항목 전체. 실패하면 SourceUnavailableError */
  load(): Promise<Entry[]>
}

const demoSource: CalendarSource = {
  mode: 'demo',
  today: () => DEMO_TODAY,
  load: async () => DEMO_ENTRIES,
}

export function resolveSource(env: Record<string, string | undefined> = process.env): CalendarSource {
  const mode = env.CALENDAR_SOURCE || 'demo'
  if (mode === 'demo' || env.VERCEL_ENV === 'preview') return demoSource
  if (mode !== 'notion') throw new SourceConfigurationError()
  const {
    NOTION_TOKEN: token,
    NOTION_BOOKS_DATA_SOURCE_ID: booksId,
    NOTION_DONE_DATA_SOURCE_ID: doneId,
    NOTION_ONGOING_DATA_SOURCE_ID: ongoingId,
    NOTION_READING_LOG_DATA_SOURCE_ID: readingLogId,
  } = env
  if (!token || !booksId) throw new SourceConfigurationError()
  const publish = env.CALENDAR_PUBLIC === '1'
  if ((publish && !readingLogId)
      || (env.VERCEL_ENV === 'production' && !publish)
      || (env.VERCEL === '1' && env.VERCEL_ENV !== 'production')) {
    throw new SourceConfigurationError()
  }
  if (readingLogId) {
    return {
      mode: 'notion',
      independentSessions: true,
      ...(publish ? { publicScope: { key: token, sourceIds: [booksId, readingLogId] } } : {}),
      today: todayInSeoul,
      load: () => loadNotionEntries({ token, booksId, readingLogId }),
    }
  }
  if (!doneId || !ongoingId) throw new SourceConfigurationError()
  return {
    mode: 'notion',
    today: todayInSeoul,
    load: () => loadNotionEntries({ token, booksId, doneId, ongoingId }),
  }
}
