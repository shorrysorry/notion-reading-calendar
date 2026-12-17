'use client'

// 월간 독서 달력 (docs/plan.md §7, §8)
import { useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { PALETTE } from '@/lib/calendar/colors'
import { addMonths, MAX_MONTH, MIN_MONTH, monthOf, parseMonth, todayInSeoul } from '@/lib/calendar/date'
import { renderMonthImage, renderYearImage, type ImageFormat } from '@/lib/calendar/image'
import {
  buildMonthLayout,
  gridColumn,
  STACK_LIMIT,
} from '@/lib/calendar/layout'
import { normalizeCalendar } from '@/lib/calendar/normalize'
import { sortByCompletion } from '@/lib/calendar/order'
import type { CalendarResponse, DoneEntry, Entry, LocalDate, Month } from '@/lib/calendar/types'
import styles from './reading-calendar.module.css'

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

/** 일요일 0 ~ 토요일 6 */
function weekendClass(col: number): string {
  return col === 0 ? styles.sunday : col === 6 ? styles.saturday : ''
}

const IMAGE_BUTTONS: { format: ImageFormat; label: string; icon: string }[] = [
  { format: 'feed', label: '인스타그램 피드용 이미지 저장 (4:5)', icon: 'M12 15V3m9 12v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4m4-5 5 5 5-5' },
  // 세로로 긴 화면 안의 내려받기 화살표
  { format: 'story', label: '인스타그램 스토리용 이미지 저장 (9:16)', icon: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2m4 5v9m-3-3 3 3 3-3' },
]

type View = 'month' | 'year'

type LoadError = { month: Month | null }

function monthLabel(month: Month): string {
  const [y, m] = month.split('-').map(Number)
  return `${y}년 ${m}월`
}

function yearLabel(month: Month): string {
  return `${Number(month.slice(0, 4))}년`
}

function dayLabel(date: LocalDate): string {
  const [, m, d] = date.split('-').map(Number)
  return `${m}월 ${d}일`
}

const updatedAtFormat = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** 열어 둔 위젯의 데이터가 이보다 오래되면 다시 읽는다 */
const STALE_MS = 30 * 60_000

/** 배포된 데이터가 이보다 오래되면 예약 실행이 멈춘 것으로 보고 알린다 */
const STOPPED_MS = 48 * 60 * 60_000
const WORKFLOW_URL = 'https://github.com/shorrysorry/notion-reading-calendar/actions/workflows/pages.yml'

const pagesBasePath = process.env.NEXT_PUBLIC_CALENDAR_BASE_PATH || ''

async function fetchCalendar(month: Month | null, signal: AbortSignal): Promise<CalendarResponse> {
  if (process.env.NEXT_PUBLIC_CALENDAR_PAGES === '1') {
    const response = await fetch(`${pagesBasePath}/calendar-data.json`, { signal, cache: 'no-cache' })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const snapshot: { entries: Entry[]; fetchedAt?: string } = await response.json()
    const today = todayInSeoul()
    const { response: calendar } = normalizeCalendar(snapshot.entries, today, month ?? monthOf(today), { independentSessions: true })
    return { ...calendar, fetchedAt: snapshot.fetchedAt }
  }
  const res = await fetch(month ? `/api/calendar?month=${month}` : '/api/calendar', { signal })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

function isDarkTheme(): boolean {
  const { theme } = document.documentElement.dataset
  return theme === 'dark' || (theme === undefined && window.matchMedia('(prefers-color-scheme: dark)').matches)
}

/**
 * 노션 임베드는 iframe 안의 다운로드를 조용히 막지만 새 창은 허용한다.
 * 같은 달과 테마로 위젯을 새 탭에 열고, 그 탭이 save를 보고 저장한다.
 */
function openSaveTab(month: Month, format: ImageFormat) {
  const url = new URL(window.location.href)
  url.searchParams.set('month', month)
  url.searchParams.set('theme', isDarkTheme() ? 'dark' : 'light')
  url.searchParams.set('save', format)
  window.open(url, '_blank', 'noopener')
}

function ThemeToggle() {
  return (
    <button
      type="button"
      className={`${styles.navButton} ${styles.themeToggle}`}
      onClick={() => {
        const theme = isDarkTheme() ? 'light' : 'dark'
        document.documentElement.dataset.theme = theme

        try {
          localStorage.setItem('reading-calendar-theme', theme)
        } catch {
          // 저장소가 차단된 임베드에서도 현재 화면에는 테마를 적용한다.
        }
      }}
    >
      <span className={styles.themeLight}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
        <span className={styles.screenReaderOnly}>라이트 모드 · 화면 테마 전환</span>
      </span>
      <span className={styles.themeDark}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401" />
        </svg>
        <span className={styles.screenReaderOnly}>다크 모드 · 화면 테마 전환</span>
      </span>
    </button>
  )
}

/** 하루에 여러 권을 완독한 날의 책을 모두 펼쳐 보여 준다. Escape와 포커스 복귀는 dialog가 처리한다. */
function DayBooksDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby="day-books-title"
      onClose={onClose}
      onClick={(event) => {
        // 안쪽 내용이 dialog를 꽉 채우므로 대상이 dialog면 바깥을 누른 것이다
        if (event.target === event.currentTarget) event.currentTarget.close()
      }}
    >
      <div className={styles.dialogBody}>
        <div className={styles.dialogHeader}>
          <h3 id="day-books-title">{title}</h3>
          <button type="button" className={styles.navButton} aria-label="닫기" onClick={() => ref.current?.close()}>
            ✕
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export default function ReadingCalendar() {
  const searchParams = useSearchParams()
  const monthParam = searchParams.get('month')
  const initialMonth = monthParam === null ? null : parseMonth(monthParam)
  const invalidParam = monthParam !== null && initialMonth === null

  const [view, setView] = useState<View>(searchParams.get('view') === 'year' ? 'year' : 'month')
  const [calendar, setCalendar] = useState<CalendarResponse | null>(null)
  const [updatesStopped, setUpdatesStopped] = useState(false)
  const [pendingMonth, setPendingMonth] = useState<Month | 'initial' | null>(invalidParam ? null : 'initial')
  const [loadError, setLoadError] = useState<LoadError | null>(null)
  const [brokenCovers, setBrokenCovers] = useState<ReadonlySet<string>>(new Set())
  const [isNarrow, setIsNarrow] = useState(false)
  const [openDate, setOpenDate] = useState<LocalDate | null>(null)
  const [imageState, setImageState] = useState<'idle' | 'saving' | 'failed'>('idle')

  const rootRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const requestedAtRef = useRef(0)

  // 요청은 항상 마지막 것만 반영한다. 상태 변경은 응답 콜백에서만 한다.
  const request = useCallback((month: Month | null, updateUrl: boolean, silent = false) => {
    requestedAtRef.current = Date.now()
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    fetchCalendar(month, controller.signal).then(
      (data) => {
        if (controller.signal.aborted) return
        setCalendar(data)
        setUpdatesStopped(data.fetchedAt !== undefined && Date.now() - Date.parse(data.fetchedAt) > STOPPED_MS)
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
        // 자동 갱신은 실패해도 보던 달력을 그대로 두고 다음 차례에 다시 시도한다
        if (controller.signal.aborted || silent) return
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

  // 노션을 며칠 켜 두어도 옛 기록이 남지 않게, 화면에 보일 때 오래된 데이터를 조용히 다시 읽는다
  useEffect(() => {
    if (!calendar || pendingMonth) return
    const refreshIfStale = () => {
      if (document.visibilityState !== 'visible' || Date.now() - requestedAtRef.current < STALE_MS) return
      // 달을 고르지 않은 위젯은 달이 바뀌면 새 달로 넘어간다
      const picked = new URL(window.location.href).searchParams.has('month')
      request(picked ? calendar.month : null, false, true)
    }
    document.addEventListener('visibilitychange', refreshIfStale)
    const timer = setInterval(refreshIfStale, 60_000)
    return () => {
      document.removeEventListener('visibilitychange', refreshIfStale)
      clearInterval(timer)
    }
  }, [calendar, pendingMonth, request])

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

  const yearBooks = useMemo(() => (calendar ? sortByCompletion(calendar.yearBooks) : []), [calendar])

  const changeView = (next: View) => {
    setView(next)
    const url = new URL(window.location.href)
    if (next === 'year') url.searchParams.set('view', 'year')
    else url.searchParams.delete('view')
    window.history.replaceState(window.history.state, '', url)
  }

  const saveImage = useCallback(async (format: ImageFormat) => {
    if (!calendar || !layout) return
    const isYear = view === 'year'
    setImageState('saving')
    try {
      const blob = isYear
        ? await renderYearImage(yearBooks, yearLabel(calendar.month), format)
        : await renderMonthImage(layout, { title: monthLabel(calendar.month), weekdays: WEEKDAYS }, format)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `reading-calendar-${isYear ? calendar.month.slice(0, 4) : calendar.month}${format === 'story' ? '-story' : ''}.png`
      link.click()
      // 다운로드가 시작되기 전에 주소가 해제되지 않게 한다
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
      setImageState('idle')
    } catch {
      setImageState('failed')
    }
  }, [calendar, layout, view, yearBooks])

  // 임베드에서 연 저장용 탭이면 달력을 받은 뒤 한 번 저장한다
  useEffect(() => {
    if (!layout) return
    const url = new URL(window.location.href)
    const format = url.searchParams.get('save')
    if (format !== 'feed' && format !== 'story') return
    // 새로고침할 때 다시 저장하거나 테마 선택을 덮어쓰지 않게 지운다
    url.searchParams.delete('save')
    url.searchParams.delete('theme')
    window.history.replaceState(window.history.state, '', url)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 주소로 요청받은 저장을 시작한다
    void saveImage(format)
  }, [layout, saveImage])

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
  const isYear = view === 'year'
  const periodLabel = isYear ? yearLabel : monthLabel
  const step = isYear ? 12 : 1
  const previous = addMonths(baseMonth, -step)
  const next = addMonths(baseMonth, step)
  const refreshing = pendingMonth === calendar.month
  const fetchedTime = calendar.fetchedAt ? Date.parse(calendar.fetchedAt) : NaN

  const isBroken = (entry: DoneEntry) => !entry.coverUrl || brokenCovers.has(entry.id)
  const coverClass = (entry: DoneEntry) => (isBroken(entry) ? `${styles.cover} ${styles.coverText}` : styles.cover)
  const renderCover = (entry: DoneEntry) => isBroken(entry) ? (
    <span>{entry.title}<span className={styles.screenReaderOnly}> · 완독</span></span>
  ) : (
    // eslint-disable-next-line @next/next/no-img-element -- 노션 파일 URL은 1시간 뒤 만료되어 최적화 프록시를 거치지 않는다
    <img
      src={entry.coverUrl ?? undefined}
      alt={`${entry.title} · 완독`}
      referrerPolicy="no-referrer"
      onError={() => setBrokenCovers((prev) => new Set(prev).add(entry.id))}
    />
  )
  const renderFace = (entry: DoneEntry) => (
    <>
      {renderCover(entry)}
      {entry.readNumber ? <small className={styles.rereadBadge}>{entry.readNumber}번째</small> : null}
    </>
  )
  const loadingOverlay = (
    <div className={styles.loadingOverlay} role="status">
      {pendingMonth && pendingMonth !== 'initial' ? <span>{periodLabel(pendingMonth)} 불러오는 중…</span> : null}
    </div>
  )
  const openBooks = openDate ? layout.coversByDate.get(openDate) : undefined

  return (
    <div className={isNarrow ? `${styles.root} ${styles.narrow}` : styles.root} ref={rootRef}>
      <header className={styles.header}>
        <div className={styles.headerStart}>
          <ThemeToggle />
          <h2 className={styles.title}>
            {isYear ? `${yearLabel(calendar.month)} · ${yearBooks.length}권` : monthLabel(calendar.month)}
          </h2>
          <button type="button" className={styles.navButton} onClick={() => changeView(isYear ? 'month' : 'year')}>
            {isYear ? '월별' : '연도별'}
          </button>
        </div>
        <div className={styles.headerEnd}>
          <nav className={styles.nav} aria-label={isYear ? '연도 이동' : '월 이동'}>
            <button type="button" className={styles.navButton} aria-label={isYear ? '이전 해' : '이전 달'} disabled={previous < MIN_MONTH} onClick={() => go(previous)}>
              ‹
            </button>
            <button type="button" className={styles.navButton} onClick={() => go(thisMonth)} disabled={periodLabel(baseMonth) === periodLabel(thisMonth)}>
              {isYear ? '올해' : '이번 달'}
            </button>
            <button type="button" className={styles.navButton} aria-label={isYear ? '다음 해' : '다음 달'} disabled={next > MAX_MONTH} onClick={() => go(next)}>
              ›
            </button>
            <button type="button" className={`${styles.navButton} ${styles.refreshButton}`} aria-label="새로고침" aria-busy={refreshing} onClick={() => go(calendar.month)}>
              {refreshing ? '…' : '↻'}
            </button>
          </nav>
          {IMAGE_BUTTONS.map(({ format, label, icon }) => (
            <button
              key={format}
              type="button"
              className={`${styles.navButton} ${styles.imageButton}`}
              aria-label={label}
              title={label}
              aria-busy={imageState === 'saving'}
              disabled={imageState === 'saving' || (isYear && yearBooks.length === 0)}
              onClick={() => (window.self === window.top ? void saveImage(format) : openSaveTab(calendar.month, format))}
            >
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d={icon} />
              </svg>
            </button>
          ))}
        </div>
      </header>

      {isYear ? (
        <div className={styles.year}>
          {loadingOverlay}
          {yearBooks.length > 0 ? (
            <ul className={styles.yearBooks} role="list" aria-label={`${yearLabel(calendar.month)} 완독 도서`}>
              {yearBooks.map((entry) => {
                const month = Number(entry.end.slice(5, 7))
                return (
                  <li key={entry.id}>
                    <button
                      type="button"
                      className={coverClass(entry)}
                      aria-label={`${entry.title} · ${month}월 ${entry.readNumber ? `${entry.readNumber}번째 ` : ''}완독, 달력에서 보기`}
                      onClick={() => {
                        changeView('month')
                        go(monthOf(entry.end))
                      }}
                    >
                      {renderFace(entry)}
                    </button>
                    <p aria-hidden="true">{month}월</p>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className={styles.message}>완독한 책이 없어요.</p>
          )}
        </div>
      ) : (
        <>
          <div className={styles.weekdays} aria-hidden="true">
            {WEEKDAYS.map((d, col) => (
              <span key={d} className={weekendClass(col)}>{d}</span>
            ))}
          </div>

          <div className={styles.monthGrid}>
            {loadingOverlay}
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
                        className={[styles.dayNumber, date === calendar.today && styles.today, weekendClass(col)].filter(Boolean).join(' ')}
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
                      if (covers.length > 1) {
                        const stack = covers.slice(0, STACK_LIMIT)
                        return (
                          <div key={date} className={styles.coverCell} style={{ gridColumn: col + 1, gridRow: '2 / -1' }}>
                            <button
                              type="button"
                              className={styles.stack}
                              style={{ '--behind': stack.length - 1 } as CSSProperties}
                              aria-label={`${dayLabel(date)} 완독 도서 ${covers.length}권 펼쳐 보기`}
                              aria-haspopup="dialog"
                              onClick={() => setOpenDate(date)}
                            >
                              {stack.map((entry, depth) => (
                                <span
                                  key={entry.id}
                                  className={`${coverClass(entry)} ${styles.stackLayer}`}
                                  style={{ '--depth': depth, zIndex: STACK_LIMIT - depth } as CSSProperties}
                                >
                                  {renderFace(entry)}
                                </span>
                              ))}
                              {covers.length >= STACK_LIMIT ? <span className={styles.stackCount}>+{covers.length - 1}</span> : null}
                            </button>
                          </div>
                        )
                      }
                      return (
                        <ul
                          key={date}
                          className={styles.coverCell}
                          role="list"
                          aria-label={`${date} 완독 도서`}
                          style={{ gridColumn: col + 1, gridRow: '2 / -1' }}
                        >
                          {covers.map((entry) => (
                            <li key={entry.id} className={coverClass(entry)}>{renderFace(entry)}</li>
                          ))}
                        </ul>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}

      {openDate && openBooks ? (
        <DayBooksDialog title={`${dayLabel(openDate)} 완독 · ${openBooks.length}권`} onClose={() => setOpenDate(null)}>
          <ul className={styles.dialogBooks} role="list">
            {openBooks.map((entry) => (
              <li key={entry.id}>
                <div className={coverClass(entry)}>{renderFace(entry)}</div>
                <p aria-hidden="true">{entry.title}</p>
              </li>
            ))}
          </ul>
        </DayBooksDialog>
      ) : null}

      {!isYear && calendar.undatedOngoing.length > 0 ? (
        <section className={styles.undated} aria-label="시작일 미기록">
          <h3 className={styles.undatedTitle}>시작일 미기록</h3>
          <ul className={styles.undatedList} role="list">
            {calendar.undatedOngoing.map((entry) => (
              <li key={entry.id}>{entry.title} · 읽는 중</li>
            ))}
          </ul>
        </section>
      ) : null}
      <footer className={styles.footer}>
        <div aria-live="polite">
          {loadError ? (
            <p role="alert">
              {loadError.month ? `${periodLabel(loadError.month)}을 ` : ''}불러오지 못했어요.{' '}
              <button type="button" className={styles.textButton} onClick={() => go(loadError.month)}>
                다시 시도
              </button>
            </p>
          ) : null}
          {imageState === 'failed' ? <p role="alert">이미지를 저장하지 못했어요. 다시 눌러 주세요.</p> : null}
        </div>
        {Number.isFinite(fetchedTime) ? (
          <p>데이터 갱신 <time dateTime={calendar.fetchedAt}>{updatedAtFormat.format(fetchedTime)} (한국 시간)</time></p>
        ) : null}
        {updatesStopped ? (
          <p className={styles.stopped}>
            자동 갱신이 멈췄어요.{' '}
            <a href={WORKFLOW_URL} target="_blank" rel="noopener noreferrer">GitHub에서 확인하기</a>
          </p>
        ) : null}
      </footer>
    </div>
  )
}
