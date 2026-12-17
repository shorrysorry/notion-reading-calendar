// 완독 기록의 순서와 재독 횟수
import type { DoneEntry } from './types'

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

export function compareCompletionOrder(a: DoneEntry, b: DoneEntry): number {
  const aOrder = a.completionOrder ?? a.createdAt ?? Number.MAX_SAFE_INTEGER
  const bOrder = b.completionOrder ?? b.createdAt ?? Number.MAX_SAFE_INTEGER
  return aOrder - bOrder || byId(a, b)
}

/** 완독일, 등록 순으로 정렬한다 */
export function sortByCompletion(books: DoneEntry[]): DoneEntry[] {
  return [...books].sort((a, b) => (a.end < b.end ? -1 : a.end > b.end ? 1 : compareCompletionOrder(a, b)))
}

/**
 * 같은 책의 완독 기록을 순서대로 세어 재독에 readNumber를 붙인다.
 * 노션에 입력한 회차가 더 크면 기록되지 않은 완독이 있는 것이므로 그 값을 쓴다.
 */
export function numberRereads(done: DoneEntry[]): DoneEntry[] {
  const counts = new Map<string, number>()
  return sortByCompletion(done).map((entry) => {
    const readNumber = Math.max((counts.get(entry.bookId) ?? 0) + 1, entry.round ?? 1)
    counts.set(entry.bookId, readNumber)
    return readNumber > 1 ? { ...entry, readNumber } : entry
  })
}
