import { Suspense } from 'react'
import ReadingCalendar from '@/components/reading-calendar'

// 정적 화면 골격. 데이터는 클라이언트가 /api/calendar로 받는다.
// ReadingCalendar는 useSearchParams로 ?month=를 읽으므로 Suspense로 감싼다 (없으면 빌드 실패).
export default function WidgetPage() {
  return (
    <main>
      <Suspense fallback={<p style={{ padding: 24, textAlign: 'center' }}>불러오는 중…</p>}>
        <ReadingCalendar />
      </Suspense>
    </main>
  )
}
