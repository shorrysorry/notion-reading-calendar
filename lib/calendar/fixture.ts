// 데모 데이터 (docs/plan.md §9). 공통 후처리(중복 정리, 월 필터) 전 입력이다.
import type { Entry, LocalDate } from './types'

export const DEMO_TODAY: LocalDate = '2026-09-18'

export const DEMO_ENTRIES: Entry[] = [
  { id: 'done:r1:a', bookId: 'a', title: '가을 편지', coverUrl: '/fixtures/cover-a.webp', pageUrl: null, status: 'done', start: '2026-09-03', end: '2026-09-10' },
  { id: 'done:r2:b', bookId: 'b', title: '바다의 기록', coverUrl: '/fixtures/cover-b.webp', pageUrl: null, status: 'done', start: '2026-08-29', end: '2026-09-04' },
  { id: 'done:r3:c', bookId: 'c', title: '오래된 지도', coverUrl: null, pageUrl: null, status: 'done', start: null, end: '2026-09-10' },
  { id: 'done:r3:d', bookId: 'd', title: '저녁의 이름', coverUrl: null, pageUrl: null, status: 'done', start: null, end: '2026-09-10' },
  { id: 'ongoing:r4:e', bookId: 'e', title: '작은 창문', coverUrl: null, pageUrl: null, status: 'ongoing', start: '2026-09-15', end: null },
  { id: 'ongoing:r5:f', bookId: 'f', title: '낮은 목소리', coverUrl: null, pageUrl: null, status: 'ongoing', start: null, end: null },
  { id: 'done:r6:a', bookId: 'a', title: '가을 편지', coverUrl: '/fixtures/cover-a.webp', pageUrl: null, status: 'done', start: '2026-09-14', end: '2026-09-14' },
  // 완독 처리 후 지우지 않은 진행 중 행: b의 완독일(9/4) ≥ 시작일(8/29)이라 숨겨져야 한다
  { id: 'ongoing:r7:b', bookId: 'b', title: '바다의 기록', coverUrl: '/fixtures/cover-b.webp', pageUrl: null, status: 'ongoing', start: '2026-08-29', end: null },
  // 시작일 없이 남은 진행 중 행: c에 완독 기록이 있어 미기록 목록에도 나오지 않아야 한다
  { id: 'ongoing:r8:c', bookId: 'c', title: '오래된 지도', coverUrl: null, pageUrl: null, status: 'ongoing', start: null, end: null },
]
