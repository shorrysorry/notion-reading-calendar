'use client'

// 월간 독서 달력 (docs/plan.md §7, §8)
import { useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { PALETTE } from '@/lib/calendar/colors'
import { addMonths, MAX_MONTH, MIN_MONTH, monthOf, parseMonth, todayInSeoul } from '@/lib/calendar/date'
import {
  buildMonthLayout,
  gridColumn,
} from '@/lib/calendar/layout'
import { normalizeCalendar } from '@/lib/calendar/normalize'
import type { CalendarResponse, DoneEntry, Entry, Month } from '@/lib/calendar/types'
import styles from './reading-calendar.module.css'

const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일']

type LoadError = { month: Month | null }

function monthLabel(month: Month): string {
  const [y, m] = month.split('-').map(Number)
  return `${y}년 ${m}월`
}

const pagesBasePath = process.env.NEXT_PUBLIC_CALENDAR_BASE_PATH || ''

async function fetchCalendar(month: Month | null, signal: AbortSignal): Promise<CalendarResponse> {
  if (process.env.NEXT_PUBLIC_CALENDAR_PAGES === '1') {
    const response = await fetch(`${pagesBasePath}/calendar-data.json`, { signal, cache: 'no-cache' })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const snapshot: { entries: Entry[] } = await response.json()
    const today = todayInSeoul()
    return normalizeCalendar(snapshot.entries, today, month ?? monthOf(today), { independentSessions: true }).response
  }
  const res = await fetch(month ? `/api/calendar?month=${month}` : '/api/calendar', { signal })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

function ThemeSelect() {
  const selectRef = useRef<HTMLSelectElement>(null)

  useLayoutEffect(() => {
    if (selectRef.current) selectRef.current.value = document.documentElement.dataset.theme ?? 'system'
  }, [])

  return (
    <select
      ref={selectRef}
      aria-label="화면 테마"
      className={styles.themeSelect}
      defaultValue="system"
      onChange={({ currentTarget }) => {
        const theme = currentTarget.value
        const { dataset } = document.documentElement
        if (theme === 'system') delete dataset.theme
        else dataset.theme = theme

        try {
          if (theme === 'system') localStorage.removeItem('reading-calendar-theme')
          else localStorage.setItem('reading-calendar-theme', theme)
        } catch {
          // 저장소가 차단된 임베드에서도 현재 화면에는 테마를 적용한다.
        }
      }}
    >
      <option value="system">시스템</option>
      <option value="light">라이트</option>
      <option value="dark">다크</option>
    </select>
  )
}

export default function ReadingCalendar() {
  const searchParams = useSearchParams()
  const monthParam = searchParams.get('month')
  const initialMonth = monthParam === null ? null : parseMonth(monthParam)
  const invalidParam = monthParam !== null && initialMonth === null

  const [calendar, setCalendar] = useState<CalendarResponse | null>(null)
  const [pendingMonth, setPendingMonth] = useState<Month | 'initial' | null>(invalidParam ? null : 'initial')
  const [loadError, setLoadError] = useState<LoadError | null>(null)
  const [brokenCovers, setBrokenCovers] = useState<ReadonlySet<string>>(new Set())
  const [isNarrow, setIsNarrow] = useState(false)

  const rootRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  // 요청은 항상 마지막 것만 반영한다. 상태 변경은 응답 콜백에서만 한다.
  const request = useCallback((month: Month | null, updateUrl: boolean) => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    fetchCalendar(month, controller.signal).then(
      (data) => {
        if (controller.signal.aborted) return
        setCalendar(data)
        // 노션 파일 URL은 1시간 뒤 만료된다. 새로 받은 URL로 표지를 다시 시도한다.
        setBrokenCovers(new Set())
        setPendingMonth(null)
        setLoadError(null)
        if (updateUrl) {
          // ?month=만 바꾸고 다른 파라미터·해시와 라우터의 history.state는 유지한다
          const url = new URL(window.location.href)
          url.searchParams.set('month', data.month)
          window.history.replaceState(window.history.state, '', url)
        }
      },
      () => {
        if (controller.signal.aborted) return
        setPendingMonth(null)
        setLoadError({ month })
      },
    )
  }, [])

  const go = useCallback(
    (month: Month | null, updateUrl = true) => {
      setPendingMonth(month ?? 'initial')
      setLoadError(null)
      request(month, updateUrl)
    },
    [request],
  )

  useEffect(() => {
    if (invalidParam) return
    request(initialMonth, false)
    return () => abortRef.current?.abort()
    // 첫 조회는 마운트 시 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 레이아웃 기준은 위젯의 가용 너비다
  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    // 여백을 포함한 너비로 잰다. 좁은 화면에서 여백이 줄어도 기준이 흔들리지 않는다.
    const observer = new ResizeObserver(([entry]) => setIsNarrow((entry.borderBoxSize[0]?.inlineSize ?? entry.contentRect.width) < 480))
    observer.observe(root)
    return () => observer.disconnect()
  }, [])

  const layout = useMemo(() => (calendar ? buildMonthLayout(calendar) : null), [calendar])
  if (invalidParam) {
    return (
      <div className={styles.root} ref={rootRef}>
        <div className={styles.message} role="alert">
          <p>월 선택이 올바르지 않아요. YYYY-MM 형식(1900-01~2099-12)이어야 해요.</p>
          <a href={process.env.NEXT_PUBLIC_CALENDAR_PAGES === '1' ? `${pagesBasePath}/widget/` : '/widget'}>이번 달 보기</a>
        </div>
      </div>
    )
  }

  if (!calendar || !layout) {
    return (
      <div className={styles.root} ref={rootRef}>
        {loadError ? (
          <div className={styles.message} role="alert">
            <p>독서 기록을 불러오지 못했어요.</p>
            <button type="button" className={styles.textButton} onClick={() => go(loadError.month, false)}>
              다시 시도
            </button>
          </div>
        ) : (
          <p className={styles.message} aria-live="polite">
            불러오는 중…
          </p>
        )}
      </div>
    )
  }

  const baseMonth = pendingMonth && pendingMonth !== 'initial' ? pendingMonth : calendar.month
  const thisMonth = monthOf(calendar.today)
  const empty = calendar.entries.length === 0

  const renderCover = (entry: DoneEntry) => {
    const broken = !entry.coverUrl || brokenCovers.has(entry.id)
    return (
      <li key={entry.id} className={broken ? `${styles.cover} ${styles.coverText}` : styles.cover}>
        {broken ? (
          <span>{entry.title}<span className={styles.screenReaderOnly}> · 완독</span></span>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- 노션 파일 URL은 1시간 뒤 만료되어 최적화 프록시를 거치지 않는다
          <img
            src={entry.coverUrl ?? undefined}
            alt={`${entry.title} · 완독`}
            referrerPolicy="no-referrer"
            onError={() => setBrokenCovers((prev) => new Set(prev).add(entry.id))}
          />
        )}
      </li>
    )
  }

  return (
    <div className={isNarrow ? `${styles.root} ${styles.narrow}` : styles.root} ref={rootRef}>
      <header className={styles.header}>
        <h2 className={styles.title}>{monthLabel(calendar.month)}</h2>
        <div className={styles.headerControls}>
          <ThemeSelect />
          <nav className={styles.nav} aria-label="월 이동">
            <button type="button" className={styles.navButton} aria-label="이전 달" disabled={baseMonth <= MIN_MONTH} onClick={() => go(addMonths(baseMonth, -1))}>
              ‹
            </button>
            <button type="button" className={styles.navButton} onClick={() => go(thisMonth)} disabled={baseMonth === thisMonth}>
              이번 달
            </button>
            <button type="button" className={styles.navButton} aria-label="다음 달" disabled={baseMonth >= MAX_MONTH} onClick={() => go(addMonths(baseMonth, 1))}>
              ›
            </button>
            <button type="button" className={styles.navButton} aria-label="새로고침" onClick={() => go(calendar.month)}>
              ↻
            </button>
          </nav>
        </div>
      </header>

      <div className={styles.status} aria-live="polite">
        {pendingMonth && pendingMonth !== 'initial' ? <p>{monthLabel(pendingMonth)} 불러오는 중…</p> : null}
        {loadError ? (
          <p role="alert">
            {loadError.month ? `${monthLabel(loadError.month)}을 ` : ''}불러오지 못했어요.{' '}
            <button type="button" className={styles.textButton} onClick={() => go(loadError.month)}>
              다시 시도
            </button>
          </p>
        ) : null}
      </div>

      <div className={styles.weekdays} aria-hidden="true">
        {WEEKDAYS.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>

      <div className={styles.monthGrid}>
        {layout.weeks.map((week, weekIndex) => {
          const laneCount = week.segments.reduce((count, { lane }) => Math.max(count, lane + 1), 0)
          const rows = laneCount > 0 ? `max-content repeat(${laneCount}, var(--bar-row)) 1fr` : 'max-content 1fr'
          return (
            <div key={weekIndex} className={styles.week}>
              <div className={styles.weekGrid} style={{ gridTemplateRows: rows }}>
                {week.days.map((date, col) => date && (
                  <time
                    key={date}
                    dateTime={date}
                    className={date === calendar.today ? `${styles.dayNumber} ${styles.today}` : styles.dayNumber}
                    style={{ gridColumn: col + 1, gridRow: 1 }}
                  >
                    {Number(date.slice(8))}
                  </time>
                ))}

                {week.segments.map((segment) => (
                  <div
                    key={segment.entryId}
                    className={styles.bar}
                    style={{ gridColumn: gridColumn(segment), gridRow: segment.lane + 2 }}
                  >
                    <span className={styles.barBand} style={{ background: PALETTE[segment.colorIndex] }}>
                      {segment.title}
                      <span className={styles.screenReaderOnly}>
                        {segment.status === 'done' ? ' · 완독 기간' : ' · 읽는 중'}
                      </span>
                    </span>
                  </div>
                ))}

                {week.days.map((date, col) => {
                  if (!date) return null
                  const covers = layout.coversByDate.get(date)
                  if (!covers) return null
                  return (
                    <ul
                      key={date}
                      className={styles.coverCell}
                      role="list"
                      aria-label={`${date} 완독 도서`}
                      style={{ gridColumn: col + 1, gridRow: '2 / -1' }}
                    >
                      {covers.map(renderCover)}
                    </ul>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>

      {empty ? <p className={styles.message}>이번 달에 표시할 독서 기록이 없어요</p> : null}

      {calendar.undatedOngoing.length > 0 ? (
        <section className={styles.undated} aria-label="시작일 미기록">
          <h3 className={styles.undatedTitle}>시작일 미기록</h3>
          <ul className={styles.undatedList} role="list">
            {calendar.undatedOngoing.map((entry) => (
              <li key={entry.id}>{entry.title} · 읽는 중</li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}
