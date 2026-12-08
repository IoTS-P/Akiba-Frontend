import { computed, ref } from 'vue'

/**
 * A short account of work that takes time.
 *
 * Imports, moves and deletions finish after the click that started them, sometimes in
 * another activity entirely. Without a place to look, the only evidence is a green line
 * that disappears after three seconds.
 */
export type NoticeKind = 'progress' | 'ok' | 'error'

export interface Notice {
  id: number
  kind: NoticeKind
  text: string
  /** Epoch milliseconds, for the timestamp shown in the expanded list. */
  at: number
}

/** Newest first. Bounded: a long session should not accumulate forever. */
export const notices = ref<Notice[]>([])
const LIMIT = 50

let nextId = 1

function push(notice: Notice) {
  notices.value = [notice, ...notices.value].slice(0, LIMIT)
}

/** Announces work that has started; the returned id finishes it. */
export function begin(text: string): number {
  const id = nextId++
  push({ id, kind: 'progress', text, at: Date.now() })
  return id
}

/** Settles a notice started by [begin]. */
export function finish(id: number, kind: 'ok' | 'error', text?: string) {
  const existing = notices.value.find(n => n.id === id)
  if (!existing) {
    // The notice was cleared while the work ran; still worth saying how it ended.
    if (kind === 'error') push({ id: nextId++, kind, text: text ?? 'Something failed', at: Date.now() })
    return
  }
  existing.kind = kind
  if (text) existing.text = text
  existing.at = Date.now()
}

/** For work that needs no start: a failure or a fact worth remembering. */
export function note(kind: 'ok' | 'error', text: string) {
  push({ id: nextId++, kind, text, at: Date.now() })
}

export function dismiss(id: number) {
  notices.value = notices.value.filter(n => n.id !== id)
}

/** Removes everything that is no longer running; progress entries stay. */
export function clearFinished() {
  notices.value = notices.value.filter(n => n.kind === 'progress')
}

export const runningCount = computed(() => notices.value.filter(n => n.kind === 'progress').length)
export const problemCount = computed(() => notices.value.filter(n => n.kind === 'error').length)
