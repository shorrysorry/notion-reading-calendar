import type { Entry } from './types'

export const PALETTE = ['#f3c6c6', '#f6d7b0', '#efe3a8', '#c9e4c5', '#bfdfe6', '#c8d3f0', '#dccbef', '#efc9dd']

/** key의 안정적인 해시(FNV-1a 32bit)로 팔레트 색을 고른다 */
export function colorHash(key: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash
}

export function assignReadingColors(entries: Entry[]): Map<string, number> {
  const ordered = entries
    .filter((entry): entry is Entry & { start: string } => entry.start !== null)
    .sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id))
  const colors = new Map<string, number>()
  const recent: number[] = []

  for (const entry of ordered) {
    const available = PALETTE.map((_, index) => index).filter((index) => !recent.includes(index))
    const index = colorHash(`${entry.bookId}:${entry.start}:${entry.round ?? ''}`) % available.length
    const color = available[index]
    colors.set(entry.id, color)
    recent.push(color)
    if (recent.length > 3) recent.shift()
  }
  return colors
}
