import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const imageExtensions = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
  ['image/avif', 'avif'],
])
const maxImageBytes = 5 * 1024 * 1024

const canvasHosts = new Map<string, Promise<boolean>>()

/** 이미지 저장 기능은 CORS를 허용하는 표지만 그릴 수 있다. 호스트마다 한 번만 확인한다. */
export function allowsCanvasUse(url: URL): Promise<boolean> {
  let allowed = canvasHosts.get(url.hostname)
  if (!allowed) {
    allowed = fetch(url, { headers: { Origin: 'https://example.github.io' }, signal: AbortSignal.timeout(8000) })
      .then(async (response) => {
        await response.body?.cancel()
        return response.headers.get('access-control-allow-origin') === '*'
      })
      .catch(() => false)
    canvasHosts.set(url.hostname, allowed)
  }
  return allowed
}

export function isNotionFile(url: URL): boolean {
  return url.hostname === 'prod-files-secure.s3.us-west-2.amazonaws.com'
    || url.hostname === 'secure.notion-static.com'
    || (url.hostname === 's3.us-west-2.amazonaws.com'
        && /^\/(prod-files-secure|secure\.notion-static\.com)\//.test(url.pathname))
}

/** 표지를 산출물에 저장하고 output 기준 경로를 돌려준다. 저장하지 못하면 null */
export async function saveCover(url: URL, bookKey: string, output: string): Promise<string | null> {
  try {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(8000) })
    const type = response.headers.get('content-type')?.split(';')[0].toLowerCase() ?? ''
    const extension = imageExtensions.get(type)
    if (!response.ok || !extension || Number(response.headers.get('content-length')) > maxImageBytes) return null
    const image = Buffer.from(await response.arrayBuffer())
    if (!image.length || image.length > maxImageBytes) return null

    const coverDirectory = 'calendar-covers'
    const filename = `${bookKey}.${extension}`
    await mkdir(join(output, coverDirectory), { recursive: true })
    await writeFile(join(output, coverDirectory, filename), image)
    return `${coverDirectory}/${filename}`
  } catch {
    console.warn('A cover could not be saved. The widget will use its fallback.')
    return null
  }
}
