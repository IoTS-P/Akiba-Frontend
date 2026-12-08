import { ref } from 'vue'

/**
 * A binary that was dropped on the Projects tab and is waiting for a folder.
 *
 * A drag cannot survive the view switching under it: the element it started from is
 * removed when the sidebar swaps, and the browser ends the drag there. So the drop is
 * taken on the tab — which still has the payload — and the reader finishes the gesture
 * with one click on the folder it belongs in.
 */
export interface PendingBinary {
  id: number
  name: string
}

export const pendingBinary = ref<PendingBinary | null>(null)

export function parkBinary(binary: PendingBinary) {
  pendingBinary.value = binary
}

export function clearPendingBinary() {
  pendingBinary.value = null
}
