// 두 어댑터(데모·노션) 공통 후처리 (docs/plan.md §6, §7)
import { assignReadingColors } from './colors'
import { firstDayOfMonth, isLocalDate, lastDayOfMonth } from './date'
import { numberRereads } from './order'
import type {
  CalendarResponse,
  DoneEntry,
  Entry,
  LocalDate,
  Month,
  OngoingEntry,
  UndatedOngoingEntry,
} from './types'

export type NormalizeStats = {
  /** 완독일이 없거나 해석할 수 없어 뺀 완독 회차 */
  droppedInvalidDone: number
  /** 완독일보다 늦어 버린 시작일 */
  droppedLateStart: number
  /** 같은 책의 완독 기록 때문에 숨긴 진행 중 항목 */
  hiddenDuplicateOngoing: number
  /** 시작일이 미래라 숨긴 진행 중 항목 */
  hiddenFutureOngoing: number
}

export type NormalizeResult = { response: CalendarResponse; stats: NormalizeStats }

/** 막대로 그릴 구간. 없으면 null (시작일 없는 완독) */
export function barRange(entry: Entry, today: LocalDate): { start: LocalDate; end: LocalDate } | null {
  if (entry.start === null) return null
  return { start: entry.start, end: entry.status === 'done' ? entry.end : today }
}

export function normalizeCalendar(
  raw: Entry[],
  today: LocalDate,
  month: Month,
  { independentSessions = false }: { independentSessions?: boolean } = {},
): NormalizeResult {
  const stats: NormalizeStats = {
    droppedInvalidDone: 0,
    droppedLateStart: 0,
    hiddenDuplicateOngoing: 0,
    hiddenFutureOngoing: 0,
  }

  // 1. 회차별 날짜 정리
  const done: DoneEntry[] = []
  const ongoing: OngoingEntry[] = []
  for (const entry of raw) {
    if (entry.status === 'done') {
      if (!isLocalDate(entry.end)) {
        stats.droppedInvalidDone++
        continue
      }
      let start = isLocalDate(entry.start) ? entry.start : null
      if (start !== null && start > entry.end) {
        stats.droppedLateStart++
        start = null
      }
      done.push({ ...entry, start })
    } else {
      ongoing.push({ ...entry, start: isLocalDate(entry.start) ? entry.start : null })
    }
  }

  // 2. 진행 중·완독 중복 정리: 같은 책의 완독일 ≥ 진행 중 시작일이면 숨긴다.
  //    시작일 없는 진행 중 행은 같은 책의 완독 기록이 하나라도 있으면 숨긴다.
  const latestDoneByBook = new Map<string, LocalDate>()
  for (const entry of done) {
    const prev = latestDoneByBook.get(entry.bookId)
    if (prev === undefined || entry.end > prev) latestDoneByBook.set(entry.bookId, entry.end)
  }

  const undatedOngoing: UndatedOngoingEntry[] = []
  const datedOngoing: OngoingEntry[] = []
  for (const entry of ongoing) {
    const latestDone = independentSessions ? undefined : latestDoneByBook.get(entry.bookId)
    if (entry.start === null) {
      if (latestDone !== undefined) {
        stats.hiddenDuplicateOngoing++
        continue
      }
      undatedOngoing.push({ ...entry, start: null })
      continue
    }
    if (latestDone !== undefined && latestDone >= entry.start) {
      stats.hiddenDuplicateOngoing++
      continue
    }
    if (entry.start > today) {
      stats.hiddenFutureOngoing++
      continue
    }
    datedOngoing.push(entry)
  }

  // 3. 월 필터: 막대가 선택 월과 겹치거나 완독일이 선택 월인 항목
  const first = firstDayOfMonth(month)
  const last = lastDayOfMonth(month)
  const numberedDone = numberRereads(done)
  const allEntries = [...numberedDone, ...datedOngoing]
  const colors = assignReadingColors(allEntries)
  const entries = allEntries
    .filter((entry) => {
      if (entry.status === 'done' && entry.end >= first && entry.end <= last) return true
      const bar = barRange(entry, today)
      return bar !== null && bar.start <= last && bar.end >= first
    })
    .map((entry) => {
      const colorIndex = colors.get(entry.id)
      return colorIndex === undefined ? entry : { ...entry, colorIndex }
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  undatedOngoing.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  const year = month.slice(0, 4)
  const yearBooks = numberedDone.filter((entry) => entry.end.slice(0, 4) === year)

  return { response: { month, today, entries, undatedOngoing, yearBooks }, stats }
}
