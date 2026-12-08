// 월 격자, 주 단위 막대 조각, 줄 배정, 표지 정렬 (docs/plan.md §7)
import {
  addDays,
  firstDayOfMonth,
  lastDayOfMonth,
  toDayNumber,
  weekdayIndex,
} from './date'
import { barRange } from './normalize'
import type { CalendarResponse, DoneEntry, Entry, LocalDate, Month } from './types'

export type BarSegment = {
  entryId: string
  bookId: string
  title: string
  status: Entry['status']
  /** 월요일 0 ~ 일요일 6 */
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
  /** 완독일별 표지 목록 (제목 순, 같으면 ID 순) */
  coversByDate: Map<LocalDate, DoneEntry[]>
}

export type LayoutLimits = { maxLanes: number; maxCovers: number }

/** 저채도 파스텔. 색만으로 책을 구분하지 않도록 막대는 제목을 가진 버튼으로 그린다 */
export const PALETTE = ['#f3c6c6', '#f6d7b0', '#efe3a8', '#c9e4c5', '#bfdfe6', '#c8d3f0', '#dccbef', '#efc9dd']

const NARROW_BREAKPOINT = 480
const collator = new Intl.Collator('ko')

export function layoutLimits(width: number): LayoutLimits {
  return width >= NARROW_BREAKPOINT ? { maxLanes: 3, maxCovers: 2 } : { maxLanes: 2, maxCovers: 1 }
}

/** bookId의 안정적인 해시(FNV-1a 32bit)로 팔레트 색을 고른다 */
export function colorIndexOf(bookId: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < bookId.length; i++) {
    hash ^= bookId.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash % PALETTE.length
}

/** CSS Grid 시작선은 인덱스+1, 끝선은 끝 인덱스+2 */
export function gridColumn(segment: Pick<BarSegment, 'startCol' | 'endCol'>): string {
  return `${segment.startCol + 1} / ${segment.endCol + 2}`
}

/** 월요일 시작, 마지막 일요일까지의 주 시작일(월요일) 목록 */
export function weekStarts(month: Month): LocalDate[] {
  const first = firstDayOfMonth(month)
  const last = lastDayOfMonth(month)
  const starts: LocalDate[] = []
  for (let monday = addDays(first, -weekdayIndex(first)); monday <= last; monday = addDays(monday, 7)) {
    starts.push(monday)
  }
  return starts
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

export function buildMonthLayout(calendar: CalendarResponse): MonthLayout {
  const { month, today } = calendar
  const first = firstDayOfMonth(month)
  const last = lastDayOfMonth(month)

  const weeks = weekStarts(month).map((monday): WeekLayout => {
    const sunday = addDays(monday, 6)
    const days = Array.from({ length: 7 }, (_, col) => {
      const date = addDays(monday, col)
      return date >= first && date <= last ? date : null
    })

    // 책 기간을 선택 월로 자르고, 다시 이 주의 월~일로 자른다
    const pieces: Omit<BarSegment, 'lane'>[] = []
    for (const entry of calendar.entries) {
      const bar = barRange(entry, today)
      if (bar === null) continue
      const start = [bar.start, first, monday].reduce((a, b) => (a > b ? a : b))
      const end = [bar.end, last, sunday].reduce((a, b) => (a < b ? a : b))
      if (start > end) continue
      pieces.push({
        entryId: entry.id,
        bookId: entry.bookId,
        title: entry.title,
        status: entry.status,
        startCol: toDayNumber(start) - toDayNumber(monday),
        endCol: toDayNumber(end) - toDayNumber(monday),
        colorIndex: colorIndexOf(entry.bookId),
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
  for (const list of coversByDate.values()) {
    list.sort((a, b) => collator.compare(a.title, b.title) || byId(a, b))
  }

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

/** 주의 막대 중 보일 것과 `기간 더보기 N`으로 숨길 것 */
export function splitSegments(week: WeekLayout, limits: LayoutLimits) {
  const visible = week.segments.filter((s) => s.lane < limits.maxLanes)
  const hidden = week.segments.filter((s) => s.lane >= limits.maxLanes)
  return { visible, hidden }
}

/** 날짜의 표지 중 보일 것과 `+N권`으로 숨길 것 */
export function splitCovers(covers: DoneEntry[], limits: LayoutLimits) {
  return { visible: covers.slice(0, limits.maxCovers), hidden: covers.slice(limits.maxCovers) }
}
