// 월간 달력을 인스타그램 피드 크기(4:5) PNG로 그린다.
// 화면을 캡처하지 않고 같은 MonthLayout으로 다시 그려 세로 비율에 맞춘다.
import { PALETTE } from './colors'
import { STACK_LIMIT, type MonthLayout } from './layout'
import type { DoneEntry } from './types'

export const IMAGE_WIDTH = 1080
export const IMAGE_HEIGHT = 1350

// 달력을 꽉 채우되, 3:4 프로필 격자가 좌우를 34px씩 잘라도 내용은 남긴다
const MARGIN = 36
const TITLE_BASELINE = 84
const WEEKDAY_BASELINE = 138
const GRID_TOP = 154
const GRID_BOTTOM = IMAGE_HEIGHT - 36
const COLUMN = (IMAGE_WIDTH - MARGIN * 2) / 7
const DAY_HEIGHT = 40
const BAR_HEIGHT = 28
const BAR_STEP = 33
/** 겹쳐 쌓은 뒤 표지가 앞 표지 밖으로 나오는 폭 */
const STACK_PEEK = { two: 22, more: 15 }

type ImageLabels = { title: string; weekdays: string[] }

export async function renderMonthImage(layout: MonthLayout, labels: ImageLabels): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = IMAGE_WIDTH
  canvas.height = IMAGE_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available')

  const theme = getComputedStyle(document.documentElement)
  const color = (name: string) => theme.getPropertyValue(`--${name}`).trim()
  /** 일요일 0 ~ 토요일 6 */
  const dayColor = (col: number) => color(col === 0 ? 'sunday' : col === 6 ? 'saturday' : 'muted')
  const { fontFamily } = getComputedStyle(document.body)
  const font = (size: number, weight: number) => `${weight} ${size}px ${fontFamily}`

  const entries = [...layout.coversByDate.values()].flatMap((list) => list.slice(0, STACK_LIMIT))
  const [covers] = await Promise.all([
    loadCovers(entries),
    document.fonts.load(font(24, 500), labels.title),
  ])

  ctx.fillStyle = color('background')
  ctx.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT)

  ctx.fillStyle = color('foreground')
  ctx.font = font(52, 700)
  ctx.fillText(labels.title, MARGIN, TITLE_BASELINE)

  ctx.font = font(24, 500)
  ctx.textAlign = 'center'
  labels.weekdays.forEach((day, col) => {
    ctx.fillStyle = dayColor(col)
    ctx.fillText(day, MARGIN + COLUMN * (col + 0.5), WEEKDAY_BASELINE)
  })

  const rowHeight = (GRID_BOTTOM - GRID_TOP) / layout.weeks.length
  layout.weeks.forEach((week, row) => {
    const top = GRID_TOP + rowHeight * row
    const contentTop = top + DAY_HEIGHT
    const contentHeight = rowHeight - DAY_HEIGHT - 8

    ctx.fillStyle = color('line')
    ctx.fillRect(MARGIN, top, IMAGE_WIDTH - MARGIN * 2, 2)

    ctx.font = font(24, 500)
    ctx.textAlign = 'right'
    week.days.forEach((date, col) => {
      if (!date) return
      ctx.fillStyle = dayColor(col)
      ctx.fillText(String(Number(date.slice(8))), MARGIN + COLUMN * (col + 1) - 6, top + 30)
    })

    ctx.font = font(20, 500)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    for (const segment of week.segments) {
      const y = contentTop + segment.lane * BAR_STEP
      if (y + BAR_HEIGHT > contentTop + contentHeight) continue
      const x = MARGIN + COLUMN * segment.startCol + 2
      const width = COLUMN * (segment.endCol - segment.startCol + 1) - 4
      ctx.fillStyle = PALETTE[segment.colorIndex]
      ctx.beginPath()
      ctx.roundRect(x, y, width, BAR_HEIGHT, 7)
      ctx.fill()
      ctx.fillStyle = '#3a3a3a'
      ctx.fillText(ellipsize(ctx, segment.title, width - 16), x + 8, y + BAR_HEIGHT / 2 + 1)
    }

    week.days.forEach((date, col) => {
      const dayCovers = date ? layout.coversByDate.get(date) : undefined
      if (!dayCovers) return
      const stack = dayCovers.slice(0, STACK_LIMIT)
      const step = stack.length > 2 ? STACK_PEEK.more : STACK_PEEK.two
      const peek = step * (stack.length - 1)
      const width = Math.min(COLUMN - 4 - peek, contentHeight / 1.5)
      const frontRight = MARGIN + COLUMN * (col + 1) - 2 - peek
      // 뒤 표지부터 그려 먼저 등록한 책이 맨 앞에 온다
      for (let depth = stack.length - 1; depth >= 0; depth--) {
        const layerWidth = width * (1 - 0.05 * depth)
        const x = frontRight + step * depth - layerWidth
        const y = contentTop + ((width - layerWidth) * 1.5) / 2
        drawCover(x, y, layerWidth, stack[depth], stack.length > 1)
      }
      if (dayCovers.length >= STACK_LIMIT) drawCount(`+${dayCovers.length - 1}`, frontRight - 6, contentTop + width * 1.5 - 6)
    })
    ctx.textBaseline = 'alphabetic'
  })

  ctx.fillStyle = color('line')
  ctx.fillRect(MARGIN, GRID_BOTTOM, IMAGE_WIDTH - MARGIN * 2, 2)

  covers.forEach((cover) => cover.close())

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the image'))), 'image/png')
  })

  /** 오른쪽 아래 모서리를 기준으로 나머지 권수를 그린다 */
  function drawCount(text: string, right: number, bottom: number) {
    if (!ctx) return
    ctx.font = font(22, 700)
    ctx.textAlign = 'center'
    const width = ctx.measureText(text).width + 20
    ctx.fillStyle = '#2b2b2b'
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.roundRect(right - width, bottom - 34, width, 34, 17)
    ctx.stroke()
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.fillText(text, right - width / 2, bottom - 16)
  }

  function drawCover(x: number, y: number, width: number, entry: DoneEntry, outlined: boolean) {
    if (!ctx) return
    const height = width * 1.5
    if (outlined) {
      // 겹친 표지끼리 구분되게 배경색 테두리를 두른다
      ctx.fillStyle = color('background')
      ctx.beginPath()
      ctx.roundRect(x - 2, y - 2, width + 4, height + 4, 8)
      ctx.fill()
    }
    const cover = covers.get(entry.id)
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(x, y, width, height, 6)
    ctx.fillStyle = color('surface')
    ctx.fill()
    ctx.clip()
    if (cover) {
      // object-fit: cover
      const scale = Math.max(width / cover.width, height / cover.height)
      const w = cover.width * scale
      const h = cover.height * scale
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(cover, x + (width - w) / 2, y + (height - h) / 2, w, h)
    } else {
      ctx.strokeStyle = color('line')
      ctx.lineWidth = 4
      ctx.stroke()
      ctx.fillStyle = color('foreground')
      ctx.font = font(16, 500)
      ctx.textAlign = 'center'
      const lines = wrap(ctx, entry.title, width - 12, 4)
      lines.forEach((line, i) => {
        ctx.fillText(line, x + width / 2, y + height / 2 + (i - (lines.length - 1) / 2) * 20)
      })
    }
    ctx.restore()
  }
}

/** 불러오지 못한 표지는 빼고 돌려준다. 그 자리에는 책 제목을 그린다. */
async function loadCovers(entries: DoneEntry[]): Promise<Map<string, ImageBitmap>> {
  const covers = new Map<string, ImageBitmap>()
  await Promise.all(entries.map(async ({ id, coverUrl }) => {
    if (!coverUrl) return
    try {
      // 화면의 <img>가 CORS 없이 받아 둔 캐시를 쓰면 canvas에 그릴 수 없어 새로 받는다
      const response = await fetch(coverUrl, {
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(8000),
      })
      if (response.ok) covers.set(id, await createImageBitmap(await response.blob()))
    } catch {
      // CORS를 허용하지 않는 표지 등은 제목으로 대체한다
    }
  }))
  return covers
}

function ellipsize(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text
  const chars = [...text]
  while (chars.length > 0 && ctx.measureText(`${chars.join('')}…`).width > width) chars.pop()
  return `${chars.join('').trimEnd()}…`
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, maxLines: number): string[] {
  const lines: string[] = []
  let rest = [...text]
  while (rest.length > 0 && lines.length < maxLines - 1) {
    let count = 1
    while (count < rest.length && ctx.measureText(rest.slice(0, count + 1).join('')).width <= width) count++
    lines.push(rest.slice(0, count).join('').trim())
    rest = rest.slice(count)
  }
  if (rest.length > 0) lines.push(ellipsize(ctx, rest.join('').trim(), width))
  return lines
}
