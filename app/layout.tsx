import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: '독서 캘린더',
  description: '이번 달에 읽은 책을 보여 주는 노션 임베드용 달력',
}

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  )
}
