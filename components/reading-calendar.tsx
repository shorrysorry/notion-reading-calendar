'use client'

// 월간 독서 달력 (docs/plan.md §7, §8)
import { useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { addMonths, MAX_MONTH, MIN_MONTH, monthOf, parseMonth, todayInSeoul } from '@/lib/calendar/date'
import {
  buildMonthLayout,
  gridColumn,
  layoutLimits,
  PALETTE,
  splitCovers,
  splitSegments,
  type LayoutLimits,
} from '@/lib/calendar/layout'
import { normalizeCalendar } from '@/lib/calendar/normalize'
import type { CalendarResponse, DoneEntry, Entry, LocalDate, Month } from '@/lib/calendar/types'
import styles from './reading-calendar.module.css'

const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일']

type Panel =
  | { kind: 'moreBars'; weekIndex: number; returnKey: string }
  | { kind: 'moreCovers'; weekIndex: number; date: LocalDate; returnKey: string }
  | {
      kind: 'detail'
      entryId: string
      /** 주 아래 또는 시작일 미기록 목록 아래 */
      anchor: number | 'undated'
      returnKey: string
      /** 더보기에서 열었으면 닫을 때 그 더보기로 돌아간다 */
      parent: Extract<Panel, { kind: 'moreBars' | 'moreCovers' }> | null
    }

type LoadError = { month: Month | null }

function monthLabel(month: Month): string {
  const [y, m] = month.split('-').map(Number)
  return `${y}년 ${m}월`
}

function dayLabel(date: LocalDate): string {
  const [, m, d] = date.split('-').map(Number)
  return `${m}월 ${d}일`
}

function statusLabel(entry: Entry): string {
  return entry.status === 'done' ? '완독' : '읽는 중'
}

function periodLabel(entry: Entry, today: LocalDate): string {
  if (entry.status === 'ongoing') return entry.start ? `${dayLabel(entry.start)} ~ 읽는 중 (${dayLabel(today)} 기준)` : '시작일 미기록'
  return entry.start ? `${dayLabel(entry.start)} ~ ${dayLabel(entry.end)}` : `${dayLabel(entry.end)} 완독`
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

export default function ReadingCalendar() {
  const searchParams = useSearchParams()
  const monthParam = searchParams.get('month')
  const initialMonth = monthParam === null ? null : parseMonth(monthParam)
  const invalidParam = monthParam !== null && initialMonth === null

  const [calendar, setCalendar] = useState<CalendarResponse | null>(null)
  const [pendingMonth, setPendingMonth] = useState<Month | 'initial' | null>(invalidParam ? null : 'initial')
  const [loadError, setLoadError] = useState<LoadError | null>(null)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [brokenCovers, setBrokenCovers] = useState<ReadonlySet<string>>(new Set())
  const [limits, setLimits] = useState<LayoutLimits>(layoutLimits(768))

  const rootRef = useRef<HTMLDivElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const pendingFocus = useRef<string | null>(null)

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
        setPanel(null)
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
    const observer = new ResizeObserver(([entry]) => setLimits(layoutLimits(entry.borderBoxSize[0]?.inlineSize ?? entry.contentRect.width)))
    observer.observe(root)
    return () => observer.disconnect()
  }, [])

  // 패널을 열면 제목에, 닫으면 호출한 버튼에 포커스
  useEffect(() => {
    const key = pendingFocus.current
    pendingFocus.current = null
    if (key !== null) {
      rootRef.current?.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(key)}"]`)?.focus()
      return
    }
    if (panel) headingRef.current?.focus()
  }, [panel])

  const closePanel = useCallback(() => {
    if (!panel) return
    pendingFocus.current = panel.returnKey
    setPanel(panel.kind === 'detail' ? panel.parent : null)
  }, [panel])

  const layout = useMemo(() => (calendar ? buildMonthLayout(calendar) : null), [calendar])
  const entryById = useMemo(() => {
    const map = new Map<string, Entry>()
    for (const e of calendar?.entries ?? []) map.set(e.id, e)
    for (const e of calendar?.undatedOngoing ?? []) map.set(e.id, e)
    return map
  }, [calendar])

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

  const openDetail = (entryId: string, anchor: number | 'undated', returnKey: string, parent: Extract<Panel, { kind: 'detail' }>['parent'] = null) =>
    setPanel({ kind: 'detail', entryId, anchor, returnKey, parent })

  const onPanelKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      closePanel()
    }
  }

  const renderPanel = () => {
    if (!panel) return null
    let title: string
    let body: React.ReactNode
    if (panel.kind === 'detail') {
      const entry = entryById.get(panel.entryId)
      if (!entry) return null
      title = entry.title
      body = (
        <>
          {entry.coverUrl && !brokenCovers.has(entry.id) ? (
            // eslint-disable-next-line @next/next/no-img-element -- 노션 파일 URL은 1시간 뒤 만료되어 최적화 프록시를 거치지 않는다
            <img className={styles.detailCover} src={entry.coverUrl} alt="" referrerPolicy="no-referrer" />
          ) : null}
          <dl className={styles.detailList}>
            <dt>상태</dt>
            <dd>{statusLabel(entry)}</dd>
            <dt>기간</dt>
            <dd>{periodLabel(entry, calendar.today)}</dd>
            {entry.round !== undefined && (
              <>
                <dt>회차</dt>
                <dd>{entry.round}회차</dd>
              </>
            )}
          </dl>
          {entry.pageUrl ? (
            <a href={entry.pageUrl} target="_blank" rel="noreferrer">
              노션에서 원본 열기
            </a>
          ) : null}
        </>
      )
    } else {
      const week = layout.weeks[panel.weekIndex]
      const parent = panel
      let hidden: Entry[]
      if (panel.kind === 'moreBars') {
        title = '기간 더보기'
        const ids = [...new Set(splitSegments(week, limits).hidden.map((s) => s.entryId))]
        hidden = ids.flatMap((id) => entryById.get(id) ?? [])
      } else {
        title = `${dayLabel(panel.date)} 완독 더보기`
        hidden = splitCovers(layout.coversByDate.get(panel.date) ?? [], limits).hidden
      }
      body = (
        <ul className={styles.moreList}>
          {hidden.map((entry) => {
            const key = `more-item:${entry.id}`
            return (
              <li key={entry.id}>
                <button
                  type="button"
                  className={styles.textButton}
                  data-focus-key={key}
                  onClick={() => openDetail(entry.id, panel.weekIndex, key, parent)}
                >
                  {entry.title} · {statusLabel(entry)}
                </button>
              </li>
            )
          })}
        </ul>
      )
    }
    return (
      <section className={styles.panel} aria-label={title} onKeyDown={onPanelKeyDown}>
        <div className={styles.panelHeader}>
          <h3 ref={headingRef} tabIndex={-1} className={styles.panelTitle}>
            {title}
          </h3>
          <button type="button" className={styles.textButton} onClick={closePanel}>
            닫기
          </button>
        </div>
        {body}
      </section>
    )
  }

  const panelAnchor = panel ? (panel.kind === 'detail' ? panel.anchor : panel.weekIndex) : null

  const renderCover = (entry: DoneEntry, weekIndex: number) => {
    const key = `cover:${entry.id}`
    const broken = !entry.coverUrl || brokenCovers.has(entry.id)
    return (
      <button
        key={entry.id}
        type="button"
        className={broken ? `${styles.cover} ${styles.coverText}` : styles.cover}
        aria-label={`${entry.title} · 완독`}
        data-focus-key={key}
        onClick={() => openDetail(entry.id, weekIndex, key)}
      >
        {broken ? (
          <span>{entry.title}</span>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- 노션 파일 URL은 1시간 뒤 만료되어 최적화 프록시를 거치지 않는다
          <img
            src={entry.coverUrl ?? undefined}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setBrokenCovers((prev) => new Set(prev).add(entry.id))}
          />
        )}
      </button>
    )
  }

  return (
    <div className={limits.maxCovers === 1 ? `${styles.root} ${styles.narrow}` : styles.root} ref={rootRef}>
      <header className={styles.header}>
        <h2 className={styles.title}>{monthLabel(calendar.month)}</h2>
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

      {layout.weeks.map((week, weekIndex) => {
        const bars = splitSegments(week, limits)
        const laneCount = Math.min(limits.maxLanes, Math.max(0, ...week.segments.map((s) => s.lane + 1)))
        const moreKey = `more-bars:${weekIndex}`
        return (
          <div key={weekIndex} className={styles.week}>
            <div className={styles.weekGrid} style={{ gridTemplateRows: `auto repeat(${laneCount}, var(--bar-row)) auto` }}>
              {week.days.map((date, col) => (
                <span
                  key={`d${col}`}
                  className={date === calendar.today ? `${styles.dayNumber} ${styles.today}` : styles.dayNumber}
                  style={{ gridColumn: col + 1, gridRow: 1 }}
                >
                  {date ? Number(date.slice(8)) : ''}
                </span>
              ))}

              {bars.visible.map((segment) => {
                const entry = entryById.get(segment.entryId)
                if (!entry) return null
                const key = `bar:${segment.entryId}:${weekIndex}`
                return (
                  <button
                    key={key}
                    type="button"
                    className={styles.bar}
                    style={{ gridColumn: gridColumn(segment), gridRow: segment.lane + 2 }}
                    aria-label={`${segment.title} · ${segment.status === 'done' ? '완독 기간' : '읽는 중'}`}
                    data-focus-key={key}
                    onClick={() => openDetail(segment.entryId, weekIndex, key)}
                  >
                    <span className={styles.barBand} style={{ background: PALETTE[segment.colorIndex] }}>
                      {segment.title}
                    </span>
                  </button>
                )
              })}

              {week.days.map((date, col) => {
                if (!date) return null
                const covers = layout.coversByDate.get(date)
                if (!covers) return null
                const split = splitCovers(covers, limits)
                const key = `more-covers:${date}`
                return (
                  <div key={`c${col}`} className={styles.coverCell} style={{ gridColumn: col + 1, gridRow: laneCount + 2 }}>
                    {split.visible.map((entry) => renderCover(entry, weekIndex))}
                    {split.hidden.length > 0 ? (
                      <button
                        type="button"
                        className={styles.moreCovers}
                        data-focus-key={key}
                        aria-label={`${dayLabel(date)} 완독 ${split.hidden.length}권 더보기`}
                        onClick={() => setPanel({ kind: 'moreCovers', weekIndex, date, returnKey: key })}
                      >
                        +{split.hidden.length}권
                      </button>
                    ) : null}
                  </div>
                )
              })}
            </div>

            {bars.hidden.length > 0 ? (
              <button
                type="button"
                className={`${styles.textButton} ${styles.moreBars}`}
                data-focus-key={moreKey}
                onClick={() => setPanel({ kind: 'moreBars', weekIndex, returnKey: moreKey })}
              >
                기간 더보기 {bars.hidden.length}
              </button>
            ) : null}

            {panelAnchor === weekIndex ? renderPanel() : null}
          </div>
        )
      })}

      {empty ? <p className={styles.message}>이번 달에 표시할 독서 기록이 없어요</p> : null}

      {calendar.undatedOngoing.length > 0 ? (
        <section className={styles.undated} aria-label="시작일 미기록">
          <h3 className={styles.undatedTitle}>시작일 미기록</h3>
          <ul className={styles.moreList}>
            {calendar.undatedOngoing.map((entry) => {
              const key = `undated:${entry.id}`
              return (
                <li key={entry.id}>
                  <button type="button" className={styles.textButton} data-focus-key={key} onClick={() => openDetail(entry.id, 'undated', key)}>
                    {entry.title} · 읽는 중
                  </button>
                </li>
              )
            })}
          </ul>
          {panelAnchor === 'undated' ? renderPanel() : null}
        </section>
      ) : null}
    </div>
  )
}
