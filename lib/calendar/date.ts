// 날짜 유틸 (docs/plan.md §7 날짜 해석)
// 모든 날짜 계산은 UTC 정수 일자로 해서 실행 환경의 시간대 영향을 받지 않는다.
import type { LocalDate, Month } from './types'

const DAY_MS = 86_400_000
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const MONTH_RE = /^(\d{4})-(\d{2})$/
// 날짜 뒤의 시간 부분: T시:분[:초[.소수]] + 선택적 오프셋(Z, ±HH:MM, ±HHMM)
const TIME_RE = /^T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/i

export const MIN_MONTH: Month = '1900-01'
export const MAX_MONTH: Month = '2099-12'

const seoulDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const pad = (n: number, width = 2) => String(n).padStart(width, '0')

export function isLocalDate(value: unknown): value is LocalDate {
  if (typeof value !== 'string') return false
  const m = DATE_RE.exec(value)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (mo < 1 || mo > 12 || d < 1) return false
  return d <= daysInMonth(y, mo)
}

/** 유효한 월이면 그대로, 아니면 null. 지원 범위는 1900-01~2099-12 */
export function parseMonth(value: unknown): Month | null {
  if (typeof value !== 'string') return null
  const m = MONTH_RE.exec(value)
  if (!m) return null
  const mo = Number(m[2])
  if (mo < 1 || mo > 12) return null
  if (value < MIN_MONTH || value > MAX_MONTH) return null
  return value
}

/** Date.UTC는 0~99년을 1900년대로 바꾸므로 연도를 따로 지정한다 */
function utcMs(year: number, monthIndex: number, day: number): number {
  const dt = new Date(0)
  dt.setUTCFullYear(year, monthIndex, day)
  return dt.getTime()
}

export function daysInMonth(year: number, month: number): number {
  return new Date(utcMs(year, month, 0)).getUTCDate()
}

/** LocalDate → 1970-01-01 기준 정수 일자 */
export function toDayNumber(date: LocalDate): number {
  const [y, m, d] = date.split('-').map(Number)
  return Math.floor(utcMs(y, m - 1, d) / DAY_MS)
}

export function fromDayNumber(day: number): LocalDate {
  const dt = new Date(day * DAY_MS)
  return `${pad(dt.getUTCFullYear(), 4)}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`
}

export function addDays(date: LocalDate, days: number): LocalDate {
  return fromDayNumber(toDayNumber(date) + days)
}

/** 월요일 0 ~ 일요일 6 */
export function weekdayIndex(date: LocalDate): number {
  // 1970-01-01은 목요일(3)
  return (((toDayNumber(date) + 3) % 7) + 7) % 7
}

export function monthOf(date: LocalDate): Month {
  return date.slice(0, 7)
}

export function firstDayOfMonth(month: Month): LocalDate {
  return `${month}-01`
}

export function lastDayOfMonth(month: Month): LocalDate {
  const [y, m] = month.split('-').map(Number)
  return `${month}-${pad(daysInMonth(y, m))}`
}

/** 범위 검사 없이 월을 더한다. 지원 범위 확인은 parseMonth로 한다 */
export function addMonths(month: Month, delta: number): Month {
  const [y, m] = month.split('-').map(Number)
  const index = y * 12 + (m - 1) + delta
  return `${pad(Math.floor(index / 12), 4)}-${pad((index % 12) + 1)}`
}

export function seoulDateOf(instant: Date): LocalDate {
  return seoulDate.format(instant)
}

/** 요청 시점의 한국 날짜 */
export function todayInSeoul(now: Date = new Date()): LocalDate {
  return seoulDateOf(now)
}

/**
 * 노션 date 값 하나를 LocalDate로 바꾼다. 해석할 수 없으면 null.
 * - YYYY-MM-DD: 그대로
 * - 시간 + 오프셋(Z, +09:00, +0900): 서울 날짜로 변환
 * - 오프셋 없는 시간: 앞 10자(날짜 부분)
 * - 그 밖의 형식: null
 */
export function normalizeNotionDate(value: string | null | undefined): LocalDate | null {
  if (!value) return null
  if (DATE_RE.test(value)) return isLocalDate(value) ? value : null
  const datePart = value.slice(0, 10)
  const time = TIME_RE.exec(value.slice(10))
  if (!isLocalDate(datePart) || !time) return null
  const offset = time[1]
  if (offset === undefined) return datePart
  // ±HHMM은 ISO 형식(±HH:MM)으로 맞춘 뒤 해석한다
  const iso = /^[+-]\d{4}$/.test(offset)
    ? value.slice(0, -offset.length) + `${offset.slice(0, 3)}:${offset.slice(3)}`
    : value
  const instant = new Date(iso)
  return Number.isNaN(instant.getTime()) ? null : seoulDateOf(instant)
}
