import type { Metadata } from 'next'
import localFont from 'next/font/local'
import './globals.css'

const pretendard = localFont({
  src: './fonts/PretendardVariable.woff2',
  variable: '--font-pretendard',
  weight: '45 920',
  display: 'swap',
})

const restoreTheme = `
  try {
    const params = new URLSearchParams(location.search);
    const theme = params.get('save') === '1' ? params.get('theme') : localStorage.getItem('reading-calendar-theme');
    if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  } catch {}
`

export const metadata: Metadata = {
  title: '독서 캘린더',
  description: '이번 달에 읽은 책을 보여 주는 노션 임베드용 달력',
}

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="ko" className={pretendard.variable} suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        <script dangerouslySetInnerHTML={{ __html: restoreTheme }} />
      </head>
      <body>{children}</body>
    </html>
  )
}
