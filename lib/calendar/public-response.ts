import 'server-only'

import { createHmac } from 'node:crypto'
import { compareCompletionOrder } from './order'
import type { CalendarResponse, DoneEntry, Entry } from './types'

export type PublicCalendarScope = {
  key: string
  sourceIds: string[]
}

export function publicCalendarResponse(response: CalendarResponse, scope: PublicCalendarScope): CalendarResponse {
  return {
    month: response.month,
    today: response.today,
    fetchedAt: response.fetchedAt,
    entries: publicCalendarEntries(response.entries, scope),
    undatedOngoing: publicCalendarEntries(response.undatedOngoing, scope).map((entry) => ({
      ...entry, status: 'ongoing', start: null, end: null,
    })),
    yearBooks: publicCalendarEntries(response.yearBooks, scope).filter((entry) => entry.status === 'done'),
  }
}

export function publicCalendarEntries(entries: Entry[], scope: PublicCalendarScope): Entry[] {
  const identify = (type: 'book' | 'entry', id: string) =>
    createHmac('sha256', scope.key).update(`${type}:${id}`).digest('base64url')

  const completionOrder = new Map<string, number>()
  const countsByDay = new Map<string, number>()
  const completed = entries.filter((entry): entry is DoneEntry => entry.status === 'done')
  for (const entry of completed.sort(compareCompletionOrder)) {
    const order = countsByDay.get(entry.end) ?? 0
    completionOrder.set(entry.id, order)
    countsByDay.set(entry.end, order + 1)
  }

  const project = (entry: Entry): Entry => {
    const internalIds = [scope.key, ...scope.sourceIds, entry.bookId, ...entry.id.split(':').slice(1)]
    const visible = {
      id: identify('entry', entry.id),
      bookId: identify('book', entry.bookId),
      title: entry.title,
      coverUrl: publicCover(entry.coverUrl, internalIds),
      pageUrl: null,
      ...(entry.round === undefined ? {} : { round: entry.round }),
      ...(entry.colorIndex === undefined ? {} : { colorIndex: entry.colorIndex }),
      start: entry.start,
    }
    return entry.status === 'done'
      ? { ...visible, status: 'done', end: entry.end, completionOrder: completionOrder.get(entry.id),
          ...(entry.readNumber === undefined ? {} : { readNumber: entry.readNumber }) }
      : { ...visible, status: 'ongoing', end: null }
  }

  return entries.map(project)
}

function publicCover(cover: string | null, internalIds: string[]): string | null {
  if (!cover) return null
  const host = new URL(cover).hostname
  if (['notion.so', 'www.notion.so', 'notion.com', 'www.notion.com', 'app.notion.com'].includes(host)
      || host.endsWith('.notion.site')) return null
  let normalized: string
  try {
    normalized = canonical(decodeURIComponent(cover))
  } catch {
    return null
  }
  return internalIds.some((id) => normalized.includes(canonical(id))) ? null : cover
}

function canonical(value: string): string {
  return value.replaceAll('-', '').toLowerCase()
}
