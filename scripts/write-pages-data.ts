import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { loadNotionEntries } from '../lib/calendar/notion'
import { publicCalendarEntries } from '../lib/calendar/public-response'
import { allowsCanvasUse, isNotionFile, saveCover } from './covers'

const output = 'out'

async function writeSnapshot() {
  const {
    NOTION_TOKEN: token,
    NOTION_BOOKS_DATA_SOURCE_ID: booksId,
    NOTION_READING_LOG_DATA_SOURCE_ID: readingLogId,
    NEXT_PUBLIC_CALENDAR_BASE_PATH: basePath = '',
  } = process.env
  if (!token || !booksId || !readingLogId) {
    throw new Error('Missing Notion snapshot configuration')
  }

  const source = await loadNotionEntries({ token, booksId, readingLogId })
  const fetchedAt = new Date().toISOString()
  const entries = publicCalendarEntries(source, { key: token, sourceIds: [booksId, readingLogId] })
  const cachedCovers = new Map<string, string | null>()
  await mkdir(output, { recursive: true })
  for (const entry of entries) {
    if (!entry.coverUrl) continue
    const url = new URL(entry.coverUrl)
    const signed = [...url.searchParams.keys()].some((key) => /^(x-amz-signature|signature|expires)$/i.test(key))
    if (!signed && await allowsCanvasUse(url)) continue

    if (!cachedCovers.has(entry.bookId)) {
      const saved = signed && !isNotionFile(url) ? null : await saveCover(url, entry.bookId, output)
      cachedCovers.set(entry.bookId, saved && `${basePath}/${saved}`)
    }
    // Never publish a signed URL. Other covers can still be displayed from their original URL.
    entry.coverUrl = cachedCovers.get(entry.bookId) ?? (signed ? null : entry.coverUrl)
  }

  await writeFile(join(output, 'calendar-data.json'), JSON.stringify({ entries, fetchedAt }))
  console.info(`Published snapshot contains ${entries.length} reading records.`)
}

writeSnapshot().catch((error: unknown) => {
  console.error('Could not generate the calendar snapshot.', error instanceof Error ? error.name : 'Unknown error')
  process.exitCode = 1
})
