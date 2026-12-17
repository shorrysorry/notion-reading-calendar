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
import { fitYearGrid } from '@/lib/calendar/image'
import { DEMO_ENTRIES, DEMO_TODAY } from '@/lib/calendar/fixture'
import {
  buildMonthLayout,
  gridColumn,
  weekStarts,
  type MonthLayout,
} from '@/lib/calendar/layout'
import { normalizeCalendar } from '@/lib/calendar/normalize'
import type { DoneEntry, Entry, OngoingEntry } from '@/lib/calendar/types'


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
  it('2026-09는 8/30~10/3, 5행이고 9/1은 화요일 열이다', () => {
    const { layout } = layoutFor('2026-09')
    expect(weekStarts('2026-09')).toEqual(['2026-08-30', '2026-09-06', '2026-09-13', '2026-09-20', '2026-09-27'])
    expect(addDays('2026-09-27', 6)).toBe('2026-10-03')
    expect(layout.weeks).toHaveLength(5)
    expect(weekdayIndex('2026-09-01')).toBe(2)
    // 인접 월 날짜는 빈 칸
    expect(layout.weeks[0].days).toEqual([null, null, '2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05'])
    // 9/30은 수요일(3), 10/1~10/3은 빈 칸
    expect(layout.weeks[4].days).toEqual(['2026-09-27', '2026-09-28', '2026-09-29', '2026-09-30', null, null, null])
    expect(addDays(weekStarts('2026-09')[4], 6)).toBe('2026-10-03')
    expect(weekdayIndex('2026-10-03')).toBe(6)
    expect(weekdayIndex('2026-10-04')).toBe(0)
  })
})

describe('U02 주 경계에서 막대 나누기', () => {
  it('a의 첫 완독은 9/3~5와 9/6~10 두 구간, 9/10에 표지 한 번', () => {
    const { layout } = layoutFor('2026-09')
    expect(piecesOf(layout, 'done:r1:a')).toEqual([
      ['2026-08-30', 4, 6],
      ['2026-09-06', 0, 4],
    ])
    expect(coverIds(layout, '2026-09-10').filter((id) => id === 'done:r1:a')).toHaveLength(1)
    expect(gridColumn({ startCol: 3, endCol: 6 })).toBe('4 / 8')
  })
})

describe('U03 월 경계에서 막대 자르기', () => {
  it('b는 8월에 8/29와 8/30~31 두 조각, 9월에 9/1~4 한 조각, 표지는 9/4에만', () => {
    const aug = layoutFor('2026-08').layout
    expect(piecesOf(aug, 'done:r2:b')).toEqual([
      ['2026-08-23', 6, 6],
      ['2026-08-30', 0, 1],
    ])
    expect([...aug.coversByDate.values()].flat().map((e) => e.bookId)).not.toContain('b')

    const sep = layoutFor('2026-09').layout
    expect(piecesOf(sep, 'done:r2:b')).toEqual([['2026-08-30', 2, 5]])
    expect(coverIds(sep, '2026-09-04')).toEqual(['done:r2:b'])
    const bCoverDates = [...sep.coversByDate].filter(([, list]) => list.some((e) => e.bookId === 'b')).map(([date]) => date)
    expect(bCoverDates).toEqual(['2026-09-04'])
  })
})

describe('U04 여러 도서 관계, 재독, 같은 날 완독 표지', () => {
  it('c와 d가 각각 9/10, a는 9/10과 9/14, 9/10에는 먼저 등록한 순으로 모두 담는다', () => {
    const entries = DEMO_ENTRIES.map((entry) =>
      entry.id === 'done:r3:d' ? { ...entry, createdAt: 1 } : entry,
    )
    const { layout } = layoutFor('2026-09', entries)
    expect(coverIds(layout, '2026-09-10')).toEqual(['done:r3:d', 'done:r1:a', 'done:r3:c'])
    expect(coverIds(layout, '2026-09-14')).toEqual(['done:r6:a'])
  })

})

describe('U05 진행 중과 미래 시작일', () => {
  it('e는 9/15~18, f만 미기록 배열, 미래 시작은 둘 다에서 빠짐', () => {
    const entries = [...DEMO_ENTRIES, ongoing('ongoing:rx:g', 'g', '2026-09-20')]
    const { response, layout, stats } = layoutFor('2026-09', entries)
    expect(piecesOf(layout, 'ongoing:r4:e')).toEqual([['2026-09-13', 2, 5]])
    expect(response.undatedOngoing.map((e) => e.id)).toEqual(['ongoing:r5:f'])
    expect(response.entries.map((e) => e.id)).not.toContain('ongoing:rx:g')
    expect(stats.hiddenFutureOngoing).toBe(1)
  })
})

describe('U06 시작일이 완독일보다 늦음, 당일 완독', () => {
  it('시작 9/11·완독 9/10은 표지만, 9/14 당일 완독은 1칸 막대와 표지', () => {
    const entries = [...DEMO_ENTRIES, { ...done('done:rx:h', 'h', '2026-09-11', '2026-09-10'), createdAt: 1 }]
    const { layout, stats } = layoutFor('2026-09', entries)
    expect(piecesOf(layout, 'done:rx:h')).toEqual([])
    expect(coverIds(layout, '2026-09-10')).toContain('done:rx:h')
    expect(stats.droppedLateStart).toBe(1)

    expect(piecesOf(layout, 'done:r6:a')).toEqual([['2026-09-13', 1, 1]])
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

describe('U08 겹치는 막대, 연도 경계, 윤년', () => {
  it('9/3을 공유하는 기간 네 건은 서로 다른 줄에 표시', () => {
    const { layout } = layoutFor('2026-09', [
      done('done:k1:1', 'k1', '2026-09-01', '2026-09-03'),
      done('done:k2:1', 'k2', '2026-09-02', '2026-09-04'),
      done('done:k3:1', 'k3', '2026-09-03', '2026-09-05'),
      done('done:k4:1', 'k4', '2026-09-03', '2026-09-03'),
    ])
    expect(layout.weeks[0].segments.map(({ lane }) => lane)).toEqual([0, 1, 2, 3])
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

  it('한 회차의 색은 주와 월이 바뀌어도 같고 연속 네 회차는 서로 다른 색이다', () => {
    const entries = Array.from({ length: 8 }, (_, index) =>
      done(`done:${index}:book`, `book-${index}`, `2026-08-${22 + index}`, '2026-09-10'),
    )
    const august = layoutFor('2026-08', entries).response.entries
    const september = layoutFor('2026-09', entries).response.entries
    const colors = august.map((entry) => entry.colorIndex)
    expect(september.map((entry) => entry.colorIndex)).toEqual(colors)
    for (let index = 3; index < colors.length; index++) {
      expect(new Set(colors.slice(index - 3, index + 1)).size).toBe(4)
    }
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
      ['2026-09-06', 4, 6],
      ['2026-09-13', 0, 5],
    ])
  })
})

describe('연간 이미지 배치', () => {
  it('권수가 달라도 모든 표지가 이미지 안에 들어간다', () => {
    for (const height of [1194, 1264]) for (const count of [1, 2, 5, 20, 60]) {
      const { columns, width } = fitYearGrid(count, height)
      const rows = Math.ceil(count / columns)
      expect(width).toBeGreaterThan(50)
      expect(columns * width + (columns - 1) * 20).toBeLessThanOrEqual(1080 - 72 + 0.01)
      expect(rows * (width * 1.5 + 36) + (rows - 1) * 20).toBeLessThanOrEqual(height + 0.01)
    }
    expect(fitYearGrid(5, 1194).columns).toBe(3)
  })
})

describe('재독 횟수', () => {
  const yearOf = (entries: Entry[], month: string) =>
    normalizeCalendar(entries, '2026-12-17', month).response.yearBooks.map((e) => [e.id, e.readNumber])

  it('다른 해의 완독까지 세고, 첫 완독에는 붙이지 않는다', () => {
    const entries = [
      done('done:3:a', 'a', null, '2025-06-08'),
      done('done:1:a', 'a', null, '2018-12-31'),
      done('done:2:a', 'a', null, '2023-07-03'),
      done('done:4:b', 'b', null, '2025-01-01'),
    ]
    expect(yearOf(entries, '2018-01')).toEqual([['done:1:a', undefined]])
    expect(yearOf(entries, '2025-01')).toEqual([['done:4:b', undefined], ['done:3:a', 3]])
  })

  it('노션에 입력한 회차가 더 크면 그 값부터 이어서 센다', () => {
    const entries = [
      { ...done('done:1:a', 'a', null, '2026-01-01'), round: 3 },
      { ...done('done:2:a', 'a', null, '2026-02-01'), round: 1 },
    ]
    expect(yearOf(entries, '2026-01')).toEqual([['done:1:a', 3], ['done:2:a', 4]])
  })
})
