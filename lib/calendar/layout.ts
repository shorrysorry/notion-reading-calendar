// 월 격자, 주 단위 막대 조각, 줄 배정, 표지 정렬 (docs/plan.md §7)
import {
  addDays,
  firstDayOfMonth,
  lastDayOfMonth,
  toDayNumber,
  weekdayIndex,
} from './date'
import { PALETTE, colorHash } from './colors'
import { barRange } from './normalize'
import type { CalendarResponse, DoneEntry, Entry, LocalDate, Month } from './types'

/** 같은 날 완독한 표지를 겹쳐 보여 주는 최대 장수 */
export const STACK_LIMIT = 3

export type BarSegment = {
  entryId: string
  bookId: string
  title: string
  status: Entry['status']
  /** 일요일 0 ~ 토요일 6 */
  startCol: number
  endCol: number
  lane: number
  colorIndex: number
}

export type WeekLayout = {
  /** 7칸. 선택 월 밖의 날짜는 null (빈 칸) */
  days: Array<LocalDate | null>
  segments: BarSegment[]
}

export type MonthLayout = {
  month: Month
  weeks: WeekLayout[]
  /** 완독일별 표지 목록 (등록 순). 화면에는 STACK_LIMIT장까지 겹쳐 쌓는다 */
  coversByDate: Map<LocalDate, DoneEntry[]>
}

/** CSS Grid 시작선은 인덱스+1, 끝선은 끝 인덱스+2 */
export function gridColumn(segment: Pick<BarSegment, 'startCol' | 'endCol'>): string {
  return `${segment.startCol + 1} / ${segment.endCol + 2}`
}

/** 일요일 시작, 마지막 토요일까지의 주 시작일(일요일) 목록 */
export function weekStarts(month: Month): LocalDate[] {
  const first = firstDayOfMonth(month)
  const last = lastDayOfMonth(month)
  const starts: LocalDate[] = []
  for (let weekStart = addDays(first, -weekdayIndex(first)); weekStart <= last; weekStart = addDays(weekStart, 7)) {
    starts.push(weekStart)
  }
  return starts
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

export function compareCompletionOrder(a: DoneEntry, b: DoneEntry): number {
  const aOrder = a.completionOrder ?? a.createdAt ?? Number.MAX_SAFE_INTEGER
  const bOrder = b.completionOrder ?? b.createdAt ?? Number.MAX_SAFE_INTEGER
  return aOrder - bOrder || byId(a, b)
}

/** 한 해에 완독한 책을 완독일, 등록 순으로 정렬한다 */
export function sortYearBooks(books: DoneEntry[]): DoneEntry[] {
  return [...books].sort((a, b) => (a.end < b.end ? -1 : a.end > b.end ? 1 : compareCompletionOrder(a, b)))
}

export function buildMonthLayout(calendar: CalendarResponse): MonthLayout {
  const { month, today } = calendar
  const first = firstDayOfMonth(month)
  const last = lastDayOfMonth(month)

  const weeks = weekStarts(month).map((weekStart): WeekLayout => {
    const weekEnd = addDays(weekStart, 6)
    const days = Array.from({ length: 7 }, (_, col) => {
      const date = addDays(weekStart, col)
      return date >= first && date <= last ? date : null
    })

    // 책 기간을 선택 월로 자르고, 다시 이 주의 일~토로 자른다
    const pieces: Omit<BarSegment, 'lane'>[] = []
    for (const entry of calendar.entries) {
      const bar = barRange(entry, today)
      if (bar === null) continue
      const start = [bar.start, first, weekStart].reduce((a, b) => (a > b ? a : b))
      const end = [bar.end, last, weekEnd].reduce((a, b) => (a < b ? a : b))
      if (start > end) continue
      pieces.push({
        entryId: entry.id,
        bookId: entry.bookId,
        title: entry.title,
        status: entry.status,
        startCol: toDayNumber(start) - toDayNumber(weekStart),
        endCol: toDayNumber(end) - toDayNumber(weekStart),
        colorIndex: entry.colorIndex ?? colorHash(entry.bookId) % PALETTE.length,
      })
    }

    return { days, segments: assignLanes(pieces) }
  })

  const coversByDate = new Map<LocalDate, DoneEntry[]>()
  for (const entry of calendar.entries) {
    if (entry.status !== 'done' || entry.end < first || entry.end > last) continue
    const list = coversByDate.get(entry.end) ?? []
    list.push(entry)
    coversByDate.set(entry.end, list)
  }
  for (const list of coversByDate.values()) list.sort(compareCompletionOrder)

  return { month, weeks, coversByDate }
}

/**
 * 시작 열 오름차순, 끝 열 내림차순, ID 오름차순으로 정렬한 뒤,
 * 직전 구간의 끝 열이 현재 시작 열보다 작은 첫 줄을 재사용한다 (같은 열을 공유하면 다른 줄).
 */
export function assignLanes(pieces: Omit<BarSegment, 'lane'>[]): BarSegment[] {
  const sorted = [...pieces].sort(
    (a, b) =>
      a.startCol - b.startCol ||
      b.endCol - a.endCol ||
      (a.entryId < b.entryId ? -1 : a.entryId > b.entryId ? 1 : 0),
  )
  const laneEnds: number[] = []
  return sorted.map((piece) => {
    let lane = laneEnds.findIndex((end) => end < piece.startCol)
    if (lane === -1) lane = laneEnds.length
    laneEnds[lane] = piece.endCol
    return { ...piece, lane }
  })
}
