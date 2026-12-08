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

test.describe('W01 너비별 표시와 더보기', () => {
  for (const [width, hidden] of [
    [320, 2],
    [768, 1],
  ] as const) {
    test(`${width}px: 가로 스크롤 없음, 9/10은 +${hidden}권`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await openMonth(page, '2026-09')
      await expectNoHorizontalScroll(page)
      await expect(page.getByRole('button', { name: `9월 10일 완독 ${hidden}권 더보기` })).toHaveText(`+${hidden}권`)
    })
  }

  test('숨긴 책 상세로 갔다 닫으면 더보기로 돌아온다', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 })
    await openMonth(page, '2026-09')
    await page.getByRole('button', { name: '9월 10일 완독 2권 더보기' }).click()
    await expect(page.getByRole('heading', { name: '9월 10일 완독 더보기' })).toBeFocused()

    const item = page.getByRole('button', { name: '오래된 지도 · 완독', exact: true })
    await item.click()
    await expect(page.getByRole('heading', { level: 3, name: '오래된 지도' })).toBeFocused()

    await page.getByRole('button', { name: '닫기' }).click()
    await expect(page.getByRole('heading', { name: '9월 10일 완독 더보기' })).toBeVisible()
    await expect(item).toBeFocused()
  })
})

test.describe('W02 키보드와 깨진 표지', () => {
  test('키보드로 표지를 열고 Escape로 닫으면 포커스가 돌아온다', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 })
    await openMonth(page, '2026-09')
    const cover = page.getByRole('button', { name: '바다의 기록 · 완독', exact: true })
    await cover.focus()
    await page.keyboard.press('Enter')
    const heading = page.getByRole('heading', { level: 3, name: '바다의 기록' })
    await expect(heading).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(heading).toBeHidden()
    await expect(cover).toBeFocused()
  })

  test('a 이미지가 실패하면 제목 버튼으로 바뀌고 같은 상세가 열린다', async ({ page }) => {
    await page.route('**/fixtures/cover-a.webp', (route) => route.abort())
    await page.setViewportSize({ width: 768, height: 900 })
    await openMonth(page, '2026-09')
    const fallback = page.getByRole('button', { name: '가을 편지 · 완독', exact: true }).first()
    await expect(fallback).toHaveText('가을 편지')
    await fallback.click()
    await expect(page.getByRole('heading', { level: 3, name: '가을 편지' })).toBeVisible()
    await expect(page.getByText('9월 3일 ~ 9월 10일')).toBeVisible()
  })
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
  const fallback = page.getByRole('button', { name: '가을 편지 · 완독', exact: true }).first()
  await expect(fallback).toHaveText('가을 편지')

  await page.unroute(coverA)
  await page.getByRole('button', { name: '새로고침' }).click()
  await expect(fallback.locator('img')).toBeVisible()
})

test('480px 이상 위젯은 날짜당 표지 2권을 보여 준다', async ({ page }) => {
  await page.setViewportSize({ width: 500, height: 900 })
  await openMonth(page, '2026-09')
  await expect(page.getByRole('button', { name: '9월 10일 완독 1권 더보기' })).toHaveText('+1권')
})
