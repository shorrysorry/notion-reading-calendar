import { expect, test, type Page } from '@playwright/test'

// 화면·라우트 통합 검수 W01~W04 (docs/plan.md §10). 데모 데이터, today = 2026-09-18.

const isCalendarApi = (month: string) => (url: URL) =>
  url.pathname === '/api/calendar' && url.searchParams.get('month') === month

async function openMonth(page: Page, month: string) {
  await page.goto(`/widget?month=${month}`)
  const [y, m] = month.split('-').map(Number)
  await expect(page.getByRole('heading', { level: 2, name: `${y}년 ${m}월` })).toBeVisible()
}

async function expectNoHorizontalScroll(page: Page) {
  const { scrollOverflow, rightmost, viewport } = await page.evaluate(() => ({
    scrollOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    rightmost: Math.max(...[...document.querySelectorAll('main *')].map((el) => el.getBoundingClientRect().right)),
    viewport: window.innerWidth,
  }))
  expect(scrollOverflow).toBeLessThanOrEqual(0)
  expect(rightmost).toBeLessThanOrEqual(viewport)
}

test('화면 테마는 시스템 설정을 따르며 선택값을 새로고침 후에도 유지한다', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await openMonth(page, '2026-09')
  const theme = page.getByRole('combobox', { name: '화면 테마' })
  const body = page.locator('body')
  await expect(theme).toHaveValue('system')
  await expect(body).toHaveCSS('background-color', 'rgb(25, 25, 25)')

  await theme.selectOption('light')
  await expect(body).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await page.reload()
  await expect(theme).toHaveValue('light')
  await expect(body).toHaveCSS('background-color', 'rgb(255, 255, 255)')

  await page.emulateMedia({ colorScheme: 'light' })
  await theme.selectOption('dark')
  await expect(body).toHaveCSS('background-color', 'rgb(25, 25, 25)')
  await theme.selectOption('system')
  await expect(body).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(body).toHaveCSS('background-color', 'rgb(25, 25, 25)')
})

test.describe('W01 너비별 완독 표지와 기간 막대', () => {
  for (const width of [320, 500, 768]) {
    test(`${width}px에서 완독 표지가 최대 두 권 보이고 가로 스크롤이 없다`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await openMonth(page, '2026-09')
      await expectNoHorizontalScroll(page)
      const weekHeights = await page.locator('main time').evaluateAll((days) =>
        [...new Set(days.map((day) => day.parentElement))].map((week) => week?.getBoundingClientRect().height),
      )
      expect(weekHeights.length).toBeGreaterThan(1)
      expect(new Set(weekHeights).size).toBe(1)
      const covers = page.getByRole('list', { name: '2026-09-10 완독 도서' })
      const items = covers.getByRole('listitem')
      await expect(items).toHaveCount(2)
      const first = await items.nth(0).boundingBox()
      const second = await items.nth(1).boundingBox()
      expect(first!.x).toBeGreaterThanOrEqual(second!.x + second!.width + 3)
    })
  }

  test('표지와 막대는 눌러도 상세를 열지 않는다', async ({ page }) => {
    await openMonth(page, '2026-09')
    const cover = page.getByRole('img', { name: '가을 편지 · 완독', exact: true }).first()
    await cover.click()
    await page.getByText('가을 편지 · 완독 기간', { exact: true }).first().dispatchEvent('click')
    await expect(page.getByRole('button')).toHaveCount(4)
    await expect(page.getByRole('heading', { level: 3, name: '가을 편지' })).toHaveCount(0)
  })
})

test('W02 표지 이미지 로드에 실패하면 책 제목이 표시된다', async ({ page }) => {
  await page.route('**/fixtures/cover-a.webp', (route) => route.abort())
  await openMonth(page, '2026-09')
  const cover = page.getByRole('list', { name: '2026-09-10 완독 도서' }).getByRole('listitem').first()
  await expect(cover).toHaveText('가을 편지 · 완독')
})

test('W03 다음 달을 빠르게 두 번 누르면 두 번째 월만 반영된다', async ({ page }) => {
  await page.route(isCalendarApi('2026-10'), async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.continue().catch(() => {})
  })
  await page.route(isCalendarApi('2026-11'), async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 500))
    await route.continue()
  })
  await openMonth(page, '2026-09')
  const next = page.getByRole('button', { name: '다음 달' })
  await next.click()
  await next.click()

  // 요청 중에는 기존 월을 유지하고 불러오는 월을 표시한다
  await expect(page.getByText('2026년 11월 불러오는 중…')).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: '2026년 9월' })).toBeVisible()

  await expect(page.getByRole('heading', { level: 2, name: '2026년 11월' })).toBeVisible()
  await expect(page).toHaveURL(/\?month=2026-11$/)
  // 늦게 도착한 10월 응답이 덮어쓰지 않는다
  await page.waitForTimeout(2000)
  await expect(page.getByRole('heading', { level: 2, name: '2026년 11월' })).toBeVisible()
  await expect(page).toHaveURL(/\?month=2026-11$/)
})

test.describe('W04 잘못된 월, 빈 달, 조회 실패', () => {
  test('잘못된 API 월은 400', async ({ request }) => {
    for (const query of ['month=2026-13', 'month=2026-9', 'month=2100-01', 'month=2026-09&month=2026-10']) {
      const res = await request.get(`/api/calendar?${query}`)
      expect(res.status()).toBe(400)
      expect((await res.json()).error.code).toBe('INVALID_MONTH')
    }
  })

  test('잘못된 위젯 월은 월 선택 오류와 이번 달 링크', async ({ page }) => {
    await page.goto('/widget?month=2026-13')
    await expect(page.locator('main').getByRole('alert')).toContainText('월 선택이 올바르지 않아요')
    await page.getByRole('link', { name: '이번 달 보기' }).click()
    await expect(page.getByRole('heading', { level: 2, name: '2026년 9월' })).toBeVisible()
  })

  test('빈 달과 조회 실패 화면은 다르고, 재시도로 회복한다', async ({ page }) => {
    await openMonth(page, '2026-11')
    await expect(page.getByText('이번 달에 표시할 독서 기록이 없어요')).toBeVisible()
    await expect(page.getByRole('heading', { name: '시작일 미기록' })).toBeVisible()

    const september = isCalendarApi('2026-09')
    await page.route(september, (route) =>
      route.fulfill({ status: 503, json: { error: { code: 'SOURCE_UNAVAILABLE', message: 'x' } } }),
    )
    await page.goto('/widget?month=2026-09')
    await expect(page.locator('main').getByRole('alert')).toContainText('독서 기록을 불러오지 못했어요')
    await expect(page.getByText('이번 달에 표시할 독서 기록이 없어요')).toBeHidden()

    await page.unroute(september)
    await page.getByRole('button', { name: '다시 시도' }).click()
    await expect(page.getByRole('heading', { level: 2, name: '2026년 9월' })).toBeVisible()
  })

  test('월 이동 실패는 기존 월을 유지하고 재시도로 회복한다', async ({ page }) => {
    const october = isCalendarApi('2026-10')
    await page.route(october, (route) => route.fulfill({ status: 503, json: {} }))
    await openMonth(page, '2026-09')
    await page.getByRole('button', { name: '다음 달' }).click()
    await expect(page.locator('main').getByRole('alert')).toContainText('2026년 10월을 불러오지 못했어요')
    await expect(page.getByRole('heading', { level: 2, name: '2026년 9월' })).toBeVisible()
    await expect(page).toHaveURL(/\?month=2026-09$/)

    await page.unroute(october)
    await page.getByRole('button', { name: '다시 시도' }).click()
    await expect(page.getByRole('heading', { level: 2, name: '2026년 10월' })).toBeVisible()
    await expect(page).toHaveURL(/\?month=2026-10$/)
  })
})

test('월 이동은 ?month=만 바꾸고 다른 파라미터와 해시를 유지한다', async ({ page }) => {
  await page.goto('/widget?month=2026-09&theme=x#top')
  await expect(page.getByRole('heading', { level: 2, name: '2026년 9월' })).toBeVisible()
  await page.getByRole('button', { name: '다음 달' }).click()
  await expect(page.getByRole('heading', { level: 2, name: '2026년 10월' })).toBeVisible()
  await expect(page).toHaveURL(/\/widget\?month=2026-10&theme=x#top$/)
})

test('새로고침하면 깨졌던 표지를 다시 불러온다', async ({ page }) => {
  const coverA = '**/fixtures/cover-a.webp'
  await page.route(coverA, (route) => route.abort())
  await openMonth(page, '2026-09')
  const cover = page.getByRole('list', { name: '2026-09-10 완독 도서' }).getByRole('listitem').first()
  await expect(cover).toHaveText('가을 편지 · 완독')

  await page.unroute(coverA)
  await page.getByRole('button', { name: '새로고침' }).click()
  await expect(cover.getByRole('img', { name: '가을 편지 · 완독' })).toBeVisible()
})
