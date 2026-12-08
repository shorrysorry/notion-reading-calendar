import { describe, expect, it } from 'vitest'
import {
  addDays,
  addMonths,
  isLocalDate,
  lastDayOfMonth,
  normalizeNotionDate,
  parseMonth,
  weekdayIndex,
} from '@/lib/calendar/date'
import { DEMO_ENTRIES, DEMO_TODAY } from '@/lib/calendar/fixture'
import {
  buildMonthLayout,
  colorIndexOf,
  gridColumn,
  layoutLimits,
  splitCovers,
  splitSegments,
  weekStarts,
  type MonthLayout,
} from '@/lib/calendar/layout'
import { normalizeCalendar } from '@/lib/calendar/normalize'
import type { DoneEntry, Entry, OngoingEntry } from '@/lib/calendar/types'

const NARROW = layoutLimits(320)
const WIDE = layoutLimits(768)

function done(id: string, bookId: string, start: string | null, end: string, title = bookId): DoneEntry {
  return { id, bookId, title, coverUrl: null, pageUrl: null, status: 'done', start, end }
}

function ongoing(id: string, bookId: string, start: string | null, title = bookId): OngoingEntry {
  return { id, bookId, title, coverUrl: null, pageUrl: null, status: 'ongoing', start, end: null }
}

function layoutFor(month: string, entries: Entry[] = DEMO_ENTRIES, today = DEMO_TODAY) {
  const { response, stats } = normalizeCalendar(entries, today, month)
  return { response, stats, layout: buildMonthLayout(response) }
}

/** entryId의 주별 조각을 [주 시작일, 시작 열, 끝 열]로 */
function piecesOf(layout: MonthLayout, entryId: string) {
  return layout.weeks.flatMap((week, i) =>
    week.segments
      .filter((s) => s.entryId === entryId)
      .map((s) => [weekStarts(layout.month)[i], s.startCol, s.endCol] as const),
  )
}

function coverIds(layout: MonthLayout, date: string) {
  return (layout.coversByDate.get(date) ?? []).map((e) => e.id)
}

function laneOf(layout: MonthLayout, entryId: string) {
  return layout.weeks.flatMap((w) => w.segments).find((s) => s.entryId === entryId)?.lane
}

describe('U01 월 격자', () => {
  it('2026-09는 8/31~10/4, 5행이고 9/1은 화요일 열이다', () => {
    const { layout } = layoutFor('2026-09')
    expect(weekStarts('2026-09')).toEqual(['2026-08-31', '2026-09-07', '2026-09-14', '2026-09-21', '2026-09-28'])
    expect(addDays('2026-09-28', 6)).toBe('2026-10-04')
    expect(layout.weeks).toHaveLength(5)
    expect(weekdayIndex('2026-09-01')).toBe(1)
    // 인접 월 날짜는 빈 칸
    expect(layout.weeks[0].days).toEqual([null, '2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05', '2026-09-06'])
    // 9/30은 수요일(2), 10/1~10/4는 빈 칸
    expect(layout.weeks[4].days).toEqual(['2026-09-28', '2026-09-29', '2026-09-30', null, null, null, null])
    expect(addDays(weekStarts('2026-09')[4], 6)).toBe('2026-10-04')
    expect(weekdayIndex('2026-10-04')).toBe(6)
  })
})

describe('U02 주 경계에서 막대 나누기', () => {
  it('a의 첫 완독은 9/3~6과 9/7~10 두 구간, 9/10에 표지 한 번', () => {
    const { layout } = layoutFor('2026-09')
    expect(piecesOf(layout, 'done:r1:a')).toEqual([
      ['2026-08-31', 3, 6],
      ['2026-09-07', 0, 3],
    ])
    expect(coverIds(layout, '2026-09-10').filter((id) => id === 'done:r1:a')).toHaveLength(1)
    expect(gridColumn({ startCol: 3, endCol: 6 })).toBe('4 / 8')
  })
})

describe('U03 월 경계에서 막대 자르기', () => {
  it('b는 8월에 8/29~30과 8/31 두 조각, 9월에 9/1~4 한 조각, 표지는 9/4에만', () => {
    const aug = layoutFor('2026-08').layout
    expect(piecesOf(aug, 'done:r2:b')).toEqual([
      ['2026-08-24', 5, 6],
      ['2026-08-31', 0, 0],
    ])
    expect([...aug.coversByDate.values()].flat().map((e) => e.bookId)).not.toContain('b')

    const sep = layoutFor('2026-09').layout
    expect(piecesOf(sep, 'done:r2:b')).toEqual([['2026-08-31', 1, 4]])
    expect(coverIds(sep, '2026-09-04')).toEqual(['done:r2:b'])
    const bCoverDates = [...sep.coversByDate].filter(([, list]) => list.some((e) => e.bookId === 'b')).map(([date]) => date)
    expect(bCoverDates).toEqual(['2026-09-04'])
  })
})

describe('U04 여러 도서 관계, 재독, 제목 순 정렬', () => {
  it('c와 d가 각각 9/10, a는 9/10과 9/14, 9/10 순서는 a·c·d', () => {
    const { layout } = layoutFor('2026-09')
    expect(coverIds(layout, '2026-09-10')).toEqual(['done:r1:a', 'done:r3:c', 'done:r3:d'])
    expect(coverIds(layout, '2026-09-14')).toEqual(['done:r6:a'])
  })

  it('9/10의 3권은 320px에서 +2권, 768px에서 +1권', () => {
    const covers = layoutFor('2026-09').layout.coversByDate.get('2026-09-10') ?? []
    expect(splitCovers(covers, NARROW).hidden).toHaveLength(2)
    expect(splitCovers(covers, WIDE).hidden).toHaveLength(1)
  })
})

describe('U05 진행 중과 미래 시작일', () => {
  it('e는 9/15~18, f만 미기록 배열, 미래 시작은 둘 다에서 빠짐', () => {
    const entries = [...DEMO_ENTRIES, ongoing('ongoing:rx:g', 'g', '2026-09-20')]
    const { response, layout, stats } = layoutFor('2026-09', entries)
    expect(piecesOf(layout, 'ongoing:r4:e')).toEqual([['2026-09-14', 1, 4]])
    expect(response.undatedOngoing.map((e) => e.id)).toEqual(['ongoing:r5:f'])
    expect(response.entries.map((e) => e.id)).not.toContain('ongoing:rx:g')
    expect(stats.hiddenFutureOngoing).toBe(1)
  })
})

describe('U06 시작일이 완독일보다 늦음, 당일 완독', () => {
  it('시작 9/11·완독 9/10은 표지만, 9/14 당일 완독은 1칸 막대와 표지', () => {
    const entries = [...DEMO_ENTRIES, done('done:rx:h', 'h', '2026-09-11', '2026-09-10')]
    const { layout, stats } = layoutFor('2026-09', entries)
    expect(piecesOf(layout, 'done:rx:h')).toEqual([])
    expect(coverIds(layout, '2026-09-10')).toContain('done:rx:h')
    expect(stats.droppedLateStart).toBe(1)

    expect(piecesOf(layout, 'done:r6:a')).toEqual([['2026-09-14', 0, 0]])
    expect(coverIds(layout, '2026-09-14')).toEqual(['done:r6:a'])
  })
})

describe('U07 KST 경계와 배치 충돌', () => {
  it('오프셋 있는 시간은 서울 날짜, 없는 시간은 날짜 부분', () => {
    expect(normalizeNotionDate('2026-09-30T15:00:00Z')).toBe('2026-10-01')
    expect(normalizeNotionDate('2026-09-30T15:00:00.000+00:00')).toBe('2026-10-01')
    expect(normalizeNotionDate('2026-09-30T23:30:00+09:00')).toBe('2026-09-30')
    expect(normalizeNotionDate('2026-09-30T15:00:00+0000')).toBe('2026-10-01')
    expect(normalizeNotionDate('2026-09-30T23:30:00')).toBe('2026-09-30')
    expect(normalizeNotionDate('2026-09-30Tjunk')).toBeNull()
    expect(normalizeNotionDate('2026-09-30 15:00')).toBeNull()
    expect(normalizeNotionDate('2026-09-30')).toBe('2026-09-30')
    expect(normalizeNotionDate('2026-02-30')).toBeNull()
    expect(normalizeNotionDate('')).toBeNull()
    expect(normalizeNotionDate(null)).toBeNull()
  })

  it('9/3~6과 9/1~4는 다른 줄, 끝·시작 날짜가 같은 구간도 다른 줄', () => {
    const { layout } = layoutFor('2026-09', [
      done('done:x:1', 'x', '2026-09-03', '2026-09-06'),
      done('done:y:1', 'y', '2026-09-01', '2026-09-04'),
      done('done:p:1', 'p', '2026-09-07', '2026-09-09'),
      done('done:q:1', 'q', '2026-09-09', '2026-09-11'),
      done('done:r:1', 'r', '2026-09-12', '2026-09-13'),
    ])
    expect(laneOf(layout, 'done:x:1')).not.toBe(laneOf(layout, 'done:y:1'))
    expect(laneOf(layout, 'done:p:1')).not.toBe(laneOf(layout, 'done:q:1'))
    // 겹치지 않으면 줄을 재사용한다
    expect(laneOf(layout, 'done:r:1')).toBe(0)
  })
})

describe('U08 더보기 개수, 연도 경계, 윤년', () => {
  it('9/3을 공유하는 기간 네 건은 320px에서 2개, 768px에서 1개 숨김', () => {
    const { layout } = layoutFor('2026-09', [
      done('done:k1:1', 'k1', '2026-09-01', '2026-09-03'),
      done('done:k2:1', 'k2', '2026-09-02', '2026-09-04'),
      done('done:k3:1', 'k3', '2026-09-03', '2026-09-05'),
      done('done:k4:1', 'k4', '2026-09-03', '2026-09-03'),
    ])
    expect(splitSegments(layout.weeks[0], NARROW).hidden).toHaveLength(2)
    expect(splitSegments(layout.weeks[0], WIDE).hidden).toHaveLength(1)
  })

  it('2026-12 다음은 2027-01, 2028-02에 29일이 있다', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    expect(addMonths('2027-01', -1)).toBe('2026-12')
    expect(lastDayOfMonth('2028-02')).toBe('2028-02-29')
    expect(isLocalDate('2028-02-29')).toBe(true)
    expect(isLocalDate('2027-02-29')).toBe(false)
    // Date.UTC의 0~99년 보정에 영향받지 않는다
    expect(addDays('0050-01-01', 1)).toBe('0050-01-02')
  })

  it('월 파라미터는 1900-01~2099-12만 허용한다', () => {
    expect(parseMonth('1900-01')).toBe('1900-01')
    expect(parseMonth('2099-12')).toBe('2099-12')
    expect(parseMonth('1899-12')).toBeNull()
    expect(parseMonth('2100-01')).toBeNull()
    expect(parseMonth('2026-13')).toBeNull()
    expect(parseMonth('2026-9')).toBeNull()
    expect(parseMonth(['2026-09'])).toBeNull()
  })

  it('책 색은 bookId로 안정적으로 정해진다', () => {
    expect(colorIndexOf('a')).toBe(colorIndexOf('a'))
    expect(layoutFor('2026-09').layout.weeks.flatMap((w) => w.segments).filter((s) => s.bookId === 'a').map((s) => s.colorIndex))
      .toEqual(Array(3).fill(colorIndexOf('a')))
  })
})

describe('U09 진행 중·완독 중복 정리', () => {
  it('ongoing:r7:b와 ongoing:r8:c는 숨겨지고 미기록 배열에는 f만 있다', () => {
    for (const month of ['2026-08', '2026-09']) {
      const { response, layout, stats } = layoutFor(month)
      const ids = response.entries.map((e) => e.id)
      expect(ids).not.toContain('ongoing:r7:b')
      const bOngoingBars = layout.weeks.flatMap((w) => w.segments).filter((s) => s.bookId === 'b' && s.status === 'ongoing')
      expect(bOngoingBars).toEqual([])
      expect(response.undatedOngoing.map((e) => e.id)).toEqual(['ongoing:r5:f'])
      expect(stats.hiddenDuplicateOngoing).toBe(2)
    }
  })

  it('완독일과 같은 날 시작한 진행 중 행은 숨긴다 (완독일 ≥ 시작일)', () => {
    const entries = [...DEMO_ENTRIES, ongoing('ongoing:r9:b', 'b', '2026-09-04')]
    expect(layoutFor('2026-09', entries).response.entries.map((e) => e.id)).not.toContain('ongoing:r9:b')
  })

  it('완독일 이후 시작한 같은 책의 재독은 표시된다', () => {
    const entries = [...DEMO_ENTRIES, ongoing('ongoing:r9:b', 'b', '2026-09-10')]
    const { layout } = layoutFor('2026-09', entries)
    expect(piecesOf(layout, 'ongoing:r9:b')).toEqual([
      ['2026-09-07', 3, 6],
      ['2026-09-14', 0, 4],
    ])
  })
})
