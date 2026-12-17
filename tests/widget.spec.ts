import { readFile } from 'node:fs/promises'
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

test('왼쪽 끝 테마 버튼은 현재 모드를 표시하고 선택값을 유지한다', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await openMonth(page, '2026-09')
  const theme = page.getByRole('button', { name: /화면 테마 전환/ })
  const body = page.locator('body')
  await expect(body).toHaveCSS('transition-duration', '0.16s, 0.16s')
  const headerButtons = page.locator('header').getByRole('button')
  await expect(headerButtons.first()).toHaveAccessibleName('다크 모드 · 화면 테마 전환')
  await expect(theme.locator('svg:visible')).toHaveCount(1)
  await expect(body).toHaveCSS('background-color', 'rgb(25, 25, 25)')

  await theme.click()
  await expect(theme).toHaveAccessibleName('라이트 모드 · 화면 테마 전환')
  await expect(body).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await page.reload()
  await expect(theme).toHaveAccessibleName('라이트 모드 · 화면 테마 전환')
  await expect(body).toHaveCSS('background-color', 'rgb(255, 255, 255)')

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(body).toHaveCSS('transition-duration', '0s, 0s')
  await theme.click()
  await expect(theme).toHaveAccessibleName('다크 모드 · 화면 테마 전환')
  await expect(body).toHaveCSS('background-color', 'rgb(25, 25, 25)')
})

test('데이터를 가져온 시각을 한국 시간으로 표시한다', async ({ page }) => {
  const fetchedAt = '2026-12-11T16:45:00.000Z'
  await page.route(isCalendarApi('2026-09'), (route) =>
    route.fulfill({
      json: { month: '2026-09', today: '2026-09-18', entries: [], undatedOngoing: [], yearBooks: [], fetchedAt },
    }),
  )
  await openMonth(page, '2026-09')
  const footer = page.locator('footer')
  await expect(footer).toContainText('데이터 갱신')
  await expect(footer.locator('time')).toHaveAttribute('datetime', fetchedAt)
  await expect(footer.locator('time')).toHaveText(/2026.*12.*12.*01:45.*한국 시간/)
})

test('데이터가 이틀 넘게 갱신되지 않았을 때만 멈췄다고 알린다', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  let hours = 47
  await page.route(isCalendarApi('2026-09'), (route) =>
    route.fulfill({
      json: {
        month: '2026-09', today: '2026-09-18', entries: [], undatedOngoing: [], yearBooks: [],
        fetchedAt: new Date(Date.now() - hours * 3_600_000).toISOString(),
      },
    }),
  )
  await openMonth(page, '2026-09')
  const notice = page.getByText('자동 갱신이 멈췄어요')
  await expect(page.locator('footer time')).toBeVisible()
  await expect(notice).toHaveCount(0)

  hours = 49
  await page.getByRole('button', { name: '새로고침' }).click()
  await expect(notice).toBeVisible()
  await expect(page.getByRole('link', { name: 'GitHub에서 확인하기' })).toHaveAttribute('href', /\/actions\/workflows\/pages\.yml$/)
  await expectNoHorizontalScroll(page)

  hours = 0
  await page.getByRole('button', { name: '새로고침' }).click()
  await expect(notice).toHaveCount(0)
})

test.describe('W01 너비별 완독 표지와 기간 막대', () => {
  for (const width of [320, 500, 768]) {
    test(`${width}px에서 완독 표지를 겹쳐 쌓고 가로 스크롤이 없다`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await openMonth(page, '2026-09')
      await expectNoHorizontalScroll(page)
      const weekHeights = await page.locator('main time:not(footer time)').evaluateAll((days) =>
        [...new Set(days.map((day) => day.parentElement))].map((week) => week?.getBoundingClientRect().height),
      )
      expect(weekHeights.length).toBeGreaterThan(1)
      expect(new Set(weekHeights).size).toBe(1)
      const stack = page.getByRole('button', { name: '9월 10일 완독 도서 3권 펼쳐 보기' })
      await expect(stack).toContainText('+2')
      // 여러 권이어도 앞 표지는 한 권인 날과 비슷한 크기다
      const front = (await stack.boundingBox())!.width
      const single = (await page.getByRole('list', { name: '2026-09-14 완독 도서' }).getByRole('listitem').boundingBox())!.width
      expect(front).toBeGreaterThanOrEqual(single * 0.85)
    })
  }

  test('표지와 막대는 눌러도 상세를 열지 않는다', async ({ page }) => {
    await openMonth(page, '2026-09')
    const cover = page.getByRole('img', { name: '가을 편지 · 완독', exact: true }).first()
    await cover.click()
    await page.getByText('가을 편지 · 완독 기간', { exact: true }).first().dispatchEvent('click')
    await expect(page.getByRole('navigation', { name: '월 이동' }).getByRole('button')).toHaveCount(4)
    await expect(page.getByRole('heading', { level: 3, name: '가을 편지' })).toHaveCount(0)
  })
})

test('여러 권인 날을 누르면 모든 책이 펼쳐지고 닫으면 포커스가 돌아온다', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await openMonth(page, '2026-09')
  const stack = page.getByRole('button', { name: '9월 10일 완독 도서 3권 펼쳐 보기' })
  const dialog = page.getByRole('dialog', { name: '9월 10일 완독 · 3권' })
  await stack.click()
  await expect(dialog.getByRole('listitem')).toHaveCount(3)
  await expectNoHorizontalScroll(page)

  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(stack).toBeFocused()

  await stack.click()
  await dialog.getByRole('button', { name: '닫기' }).click()
  await expect(dialog).toHaveCount(0)

  await stack.click()
  await page.mouse.click(2, 2)
  await expect(dialog).toHaveCount(0)
})

test('W02 표지 이미지 로드에 실패하면 책 제목이 표시된다', async ({ page }) => {
  await page.route('**/fixtures/cover-a.webp', (route) => route.abort())
  await openMonth(page, '2026-09')
  const cover = page.getByRole('list', { name: '2026-09-14 완독 도서' }).getByRole('listitem').first()
  await expect(cover).toContainText('가을 편지 · 완독')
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
  const firstDay = page.locator('time[datetime="2026-09-01"]')
  const top = () => firstDay.evaluate((day) => day.getBoundingClientRect().top)
  const before = await top()
  await next.click()
  await next.click()

  // 요청 중에는 기존 월을 유지하고 불러오는 월을 표시한다
  const overlay = page.getByRole('status')
  await expect(overlay).toHaveText('2026년 11월 불러오는 중…')
  await expect(overlay).toHaveCSS('position', 'absolute')
  await expect(overlay).toHaveCSS('background-color', 'rgba(0, 0, 0, 0.38)')
  expect(await top()).toBe(before)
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
    await expect(page.locator('time[datetime="2026-11-01"]')).toBeVisible()
    await expect(page.getByText('이번 달에 표시할 독서 기록이 없어요')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: '시작일 미기록' })).toBeVisible()

    const september = isCalendarApi('2026-09')
    await page.route(september, (route) =>
      route.fulfill({ status: 503, json: { error: { code: 'SOURCE_UNAVAILABLE', message: 'x' } } }),
    )
    await page.goto('/widget?month=2026-09')
    await expect(page.locator('main').getByRole('alert')).toContainText('독서 기록을 불러오지 못했어요')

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

test('새로고침 요청이 진행되는 동안 달력 위치가 유지된다', async ({ page }) => {
  await openMonth(page, '2026-09')
  const firstDay = page.locator('time[datetime="2026-09-01"]')
  const top = () => firstDay.evaluate((day) => day.getBoundingClientRect().top)
  const before = await top()
  const { promise, resolve } = Promise.withResolvers<void>()
  await page.route(isCalendarApi('2026-09'), async (route) => {
    await promise
    await route.continue()
  })

  try {
    await page.getByRole('button', { name: '새로고침' }).click()
    await expect(page.getByRole('status').getByText('2026년 9월 불러오는 중…')).toBeVisible()
    expect(await top()).toBe(before)
  } finally {
    resolve()
  }

  await expect(page.getByText('2026년 9월 불러오는 중…')).toHaveCount(0)
  expect(await top()).toBe(before)
})

test.describe('열어 둔 위젯의 자동 갱신', () => {
  const body = (month: string, title: string) => ({
    month,
    today: `${month}-18`,
    entries: [{ id: 'done:1:a', bookId: 'a', title, coverUrl: null, pageUrl: null, status: 'done', start: null, end: `${month}-10` }],
    undatedOngoing: [],
    yearBooks: [],
  })

  test('30분이 지나면 보던 달을 다시 읽고, 실패하면 화면을 유지한 채 다음에 다시 시도한다', async ({ page }) => {
    await page.clock.install()
    let count = 0
    await page.route(isCalendarApi('2026-09'), (route) => {
      count++
      return count === 2 ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: body('2026-09', `책 ${count}`) })
    })
    await openMonth(page, '2026-09')
    await expect(page.getByText('책 1')).toBeVisible()
    await page.clock.runFor('25:00')
    expect(count).toBe(1)

    await page.clock.runFor('06:00')
    await expect.poll(() => count).toBe(2)
    await expect(page.getByText('책 1')).toBeVisible()
    await expect(page.locator('main').getByRole('alert')).toHaveCount(0)

    await page.clock.runFor('31:00')
    await expect(page.getByText('책 3')).toBeVisible()
  })

  test('달을 고르지 않은 위젯은 달이 바뀌면 새 달을 보여 주고, 숨겨진 동안에는 읽지 않는다', async ({ page }) => {
    await page.clock.install()
    let count = 0
    await page.route((url) => url.pathname === '/api/calendar', (route) => {
      count++
      return route.fulfill({ json: count === 1 ? body('2026-12', '십이월 책') : body('2027-01', '일월 책') })
    })
    await page.goto('/widget')
    await expect(page.getByRole('heading', { level: 2, name: '2026년 12월' })).toBeVisible()
    const setVisibility = (state: string) => page.evaluate((value) => {
      Object.defineProperty(document, 'visibilityState', { value, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    }, state)
    await setVisibility('hidden')
    await page.clock.runFor('02:00:00')
    expect(count).toBe(1)
    await setVisibility('visible')
    await expect(page.getByRole('heading', { level: 2, name: '2027년 1월' })).toBeVisible()
    expect(count).toBe(2)
  })
})

test('새로고침하면 깨졌던 표지를 다시 불러온다', async ({ page }) => {
  const coverA = '**/fixtures/cover-a.webp'
  await page.route(coverA, (route) => route.abort())
  await openMonth(page, '2026-09')
  const cover = page.getByRole('list', { name: '2026-09-14 완독 도서' }).getByRole('listitem').first()
  await expect(cover).toContainText('가을 편지 · 완독')

  await page.unroute(coverA)
  await page.getByRole('button', { name: '새로고침' }).click()
  await expect(cover.getByRole('img', { name: '가을 편지 · 완독' })).toBeVisible()
})

test('너비가 어중간해도 상단 버튼이 넘치지 않는다', async ({ page }) => {
  for (const width of [375, 480, 500, 540]) {
    await page.setViewportSize({ width, height: 700 })
    await openMonth(page, '2026-12')
    await expectNoHorizontalScroll(page)
  }
})

test('토요일은 파란색, 일요일은 빨간색으로 요일과 날짜를 표시한다', async ({ page }) => {
  for (const [colorScheme, saturday, sunday] of [
    ['light', 'rgb(47, 107, 216)', 'rgb(209, 52, 56)'],
    ['dark', 'rgb(122, 162, 247)', 'rgb(242, 139, 130)'],
  ] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    await openMonth(page, '2026-09')
    await expect(page.getByText('토', { exact: true })).toHaveCSS('color', saturday)
    await expect(page.getByText('일', { exact: true })).toHaveCSS('color', sunday)
    await expect(page.locator('time[datetime="2026-09-05"]')).toHaveCSS('color', saturday)
    await expect(page.locator('time[datetime="2026-09-06"]')).toHaveCSS('color', sunday)
    const friday = await page.locator('time[datetime="2026-09-04"]').evaluate((day) => getComputedStyle(day).color)
    expect([saturday, sunday]).not.toContain(friday)
  }
})

test('다시 읽은 책의 표지에만 몇 번째인지 표시한다', async ({ page }) => {
  await openMonth(page, '2026-09')
  await expect(page.getByRole('list', { name: '2026-09-14 완독 도서' }).getByText('2번째')).toBeVisible()
  await expect(page.getByText('번째')).toHaveCount(1)
  await page.getByRole('button', { name: '연도별' }).click()
  await expect(page.getByRole('button', { name: '가을 편지 · 9월 2번째 완독, 달력에서 보기' })).toContainText('2번째')
  await expect(page.getByText('번째')).toHaveCount(1)
})

test.describe('연도별 보기', () => {
  const yearTitle = (page: Page, name: string) => page.getByRole('heading', { level: 2, name, exact: true })

  for (const width of [320, 900]) {
    test(`${width}px에서 한 해의 표지를 완독일 순으로 모아 보여 준다`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await openMonth(page, '2026-09')
      await page.getByRole('button', { name: '연도별' }).click()
      await expect(yearTitle(page, '2026년 · 5권')).toBeVisible()
      await expect(page).toHaveURL(/\?month=2026-09&view=year$/)
      const names = await page.getByRole('list', { name: '2026년 완독 도서' }).getByRole('button')
        .evaluateAll((books) => books.map((book) => book.getAttribute('aria-label')?.split(' · ')[0]))
      expect(names).toEqual(['바다의 기록', '가을 편지', '오래된 지도', '저녁의 이름', '가을 편지'])
      await expectNoHorizontalScroll(page)
    })
  }

  test('해를 옮기고, 표지를 누르면 그 달의 달력이 열린다', async ({ page }) => {
    await page.goto('/widget?view=year')
    await expect(yearTitle(page, '2026년 · 5권')).toBeVisible()
    await expect(page.getByRole('button', { name: '올해' })).toBeDisabled()
    await page.getByRole('button', { name: '이전 해' }).click()
    await expect(yearTitle(page, '2025년 · 0권')).toBeVisible()
    await expect(page.getByText('완독한 책이 없어요.')).toBeVisible()
    await page.getByRole('button', { name: '올해' }).click()
    await page.getByRole('button', { name: '바다의 기록 · 9월 완독, 달력에서 보기' }).click()
    await expect(yearTitle(page, '2026년 9월')).toBeVisible()
    await expect(page).toHaveURL(/\?month=2026-09$/)
  })
})

test.describe('인스타그램용 이미지 저장', () => {
  const saveButton = (page: Page) => page.getByRole('button', { name: /피드용 이미지 저장/ })

  async function saveImage(page: Page) {
    const [download] = await Promise.all([page.waitForEvent('download'), saveButton(page).click()])
    return { name: download.suggestedFilename(), png: await readFile(await download.path()) }
  }

  test('화면 너비와 무관하게 보고 있는 달을 1080×1350 PNG로 내려받는다', async ({ page }) => {
    for (const width of [320, 960]) {
      await page.setViewportSize({ width, height: 900 })
      await openMonth(page, '2026-09')
      const { name, png } = await saveImage(page)
      expect(name).toBe('reading-calendar-2026-09.png')
      expect(png.subarray(1, 4).toString()).toBe('PNG')
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1350])
    }
  })

  test('스토리용은 1080×1920으로 저장하고 위아래 250px에는 배경만 둔다', async ({ page }) => {
    for (const [query, file] of [
      ['month=2026-09', 'reading-calendar-2026-09-story.png'],
      ['month=2026-09&view=year', 'reading-calendar-2026-story.png'],
    ]) {
      await page.goto(`/widget?${query}`)
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: /스토리용 이미지 저장/ }).click(),
      ])
      expect(download.suggestedFilename()).toBe(file)
      const png = await readFile(await download.path())
      const result = await page.evaluate(async (base64) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob())
        const canvas = new OffscreenCanvas(image.width, image.height)
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(image, 0, 0)
        const drawn = (top: number, height: number) =>
          new Set(new Uint32Array(ctx.getImageData(0, top, image.width, height).data.buffer)).size > 1
        return { size: [image.width, image.height], top: drawn(0, 250), middle: drawn(250, 1420), bottom: drawn(1670, 250) }
      }, png.toString('base64'))
      expect(result).toEqual({ size: [1080, 1920], top: false, middle: true, bottom: false })
    }
  })

  test('이미지에 완독 권수를 쓰고, 완독한 책이 없는 달에는 쓰지 않는다', async ({ page }) => {
    await page.addInitScript(() => {
      const drawn: string[] = []
      Object.assign(window, { drawn })
      const original = CanvasRenderingContext2D.prototype.fillText
      CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) {
        drawn.push(text)
        original.call(this, text, ...rest)
      }
    })
    const counts = () => page.evaluate(() => (window as unknown as { drawn: string[] }).drawn.filter((text) => text.endsWith('권 완독')))
    for (const [query, expected] of [
      ['month=2026-09', ['5권 완독']],
      ['month=2026-11', []],
      ['month=2026-09&view=year', ['5권 완독']],
    ] as const) {
      await page.goto(`/widget?${query}`)
      await saveImage(page)
      expect(await counts()).toEqual(expected)
    }
  })

  test('연도별 보기에서는 한 해의 표지를 저장하고, 책이 없는 해는 저장할 수 없다', async ({ page }) => {
    await page.goto('/widget?month=2026-09&view=year')
    const { name, png } = await saveImage(page)
    expect(name).toBe('reading-calendar-2026.png')
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1350])
    await page.getByRole('button', { name: '이전 해' }).click()
    await expect(page.getByText('완독한 책이 없어요.')).toBeVisible()
    await expect(saveButton(page)).toBeDisabled()
  })

  test('새 탭 저장 주소는 연도별 보기도 유지한다', async ({ page }) => {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.goto('/widget?month=2026-09&view=year&theme=dark&save=feed'),
    ])
    expect(download.suggestedFilename()).toBe('reading-calendar-2026.png')
    await expect(page).toHaveURL(/\?month=2026-09&view=year$/)
  })

  test('표지를 불러오지 못해도 저장된다', async ({ page }) => {
    await openMonth(page, '2026-09')
    const withCovers = await saveImage(page)
    await page.route('**/fixtures/*.webp', (route) => route.abort())
    const withoutCovers = await saveImage(page)
    expect(withoutCovers.png.equals(withCovers.png)).toBe(false)
  })

  test('이미지를 만들지 못하면 알리고 다시 누르면 저장된다', async ({ page }) => {
    await openMonth(page, '2026-09')
    await page.evaluate(() => {
      const original = HTMLCanvasElement.prototype.toBlob
      HTMLCanvasElement.prototype.toBlob = function (callback) {
        HTMLCanvasElement.prototype.toBlob = original
        callback(null)
      }
    })
    await saveButton(page).click()
    await expect(page.locator('footer').getByRole('alert')).toContainText('이미지를 저장하지 못했어요')
    await saveImage(page)
    await expect(page.locator('footer').getByRole('alert')).toHaveCount(0)
  })

  test('다운로드를 막는 임베드에서는 새 탭이 같은 달과 테마로 한 번 저장한다', async ({ page, context, baseURL }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await page.route('**/host', (route) =>
      route.fulfill({
        contentType: 'text/html',
        // 노션 임베드와 같은 제한: 새 창은 허용하고 다운로드는 허용하지 않는다
        body: `<iframe width="900" height="900" src="${baseURL}/widget?month=2026-10"
          sandbox="allow-scripts allow-popups allow-forms allow-same-origin allow-popups-to-escape-sandbox"></iframe>`,
      }),
    )
    await page.goto('/host')
    const frame = page.frameLocator('iframe')
    await frame.getByRole('button', { name: /화면 테마 전환/ }).click()
    await frame.getByRole('button', { name: '이전 달' }).click()
    await expect(frame.getByRole('heading', { level: 2, name: '2026년 9월' })).toBeVisible()

    const downloads: string[] = []
    context.on('page', (tab) => tab.on('download', (download) => downloads.push(download.suggestedFilename())))
    const [tab] = await Promise.all([
      context.waitForEvent('page'),
      frame.getByRole('button', { name: /피드용 이미지 저장/ }).click(),
    ])
    await expect.poll(() => downloads).toEqual(['reading-calendar-2026-09.png'])
    await expect(tab.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(tab).toHaveURL(/\/widget\?month=2026-09$/)

    await tab.reload()
    await expect(tab.getByRole('heading', { level: 2, name: '2026년 9월' })).toBeVisible()
    await tab.waitForTimeout(500)
    expect(downloads).toHaveLength(1)
  })
})
