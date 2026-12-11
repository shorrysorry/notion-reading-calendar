import { redirect } from 'next/navigation'
import WidgetPage from './widget/page'

export default function Home() {
  if (process.env.NEXT_PUBLIC_CALENDAR_PAGES === '1') return <WidgetPage />
  redirect('/widget')
}
