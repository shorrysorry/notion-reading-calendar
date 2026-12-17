// 데이터 계약 (docs/plan.md §6)

/** 검증한 YYYY-MM-DD */
export type LocalDate = string
/** 검증한 YYYY-MM, 1900-01~2099-12 */
export type Month = string

type EntryBase = {
  /** done:<rowId>:<bookId> 또는 ongoing:<rowId>:<bookId> */
  id: string
  bookId: string
  title: string
  round?: number
  colorIndex?: number
  coverUrl: string | null
  /** 도서 원본의 HTTPS 주소, 샘플에서는 null */
  pageUrl: string | null
}

export type DoneEntry = EntryBase & {
  status: 'done'
  start: LocalDate | null
  end: LocalDate
  createdAt?: number
  completionOrder?: number
  /** 같은 책을 몇 번째로 완독했는지. 재독(2 이상)일 때만 있다 */
  readNumber?: number
}
export type OngoingEntry = EntryBase & { status: 'ongoing'; start: LocalDate | null; end: null }
export type Entry = DoneEntry | OngoingEntry
export type UndatedOngoingEntry = OngoingEntry & { start: null }

export type CalendarResponse = {
  fetchedAt?: string
  month: Month
  today: LocalDate
  /** 선택 월에 표시할 항목 */
  entries: Entry[]
  undatedOngoing: UndatedOngoingEntry[]
  /** 선택 월이 속한 해에 완독한 모든 회차 */
  yearBooks: DoneEntry[]
}

export type ErrorResponse = {
  error: {
    code: 'INVALID_MONTH' | 'SOURCE_CONFIGURATION' | 'SOURCE_UNAVAILABLE'
    message: string
  }
}
