import { onMounted, onUnmounted, ref } from 'vue'
import { carriesFiles } from '@/services/fileImport'

/**
 * A drop target that accepts files from the desktop.
 *
 * The drag hint has to be cleared by something other than the drop itself: a drop
 * can land on another target — a tab, the projects tree, the window behind — and
 * `dragleave` alone never fires when the pointer leaves through a child element.
 * So the hint is also cleared by any drop, any `dragend`, and by leaving the window,
 * all observed at the document level.
 *
 * @param onFiles called with the dropped files; the caller imports them
 */
export function useFileDrop(onFiles: (files: File[]) => void | Promise<void>) {
  const dragging = ref(false)

  function clear() {
    dragging.value = false
  }

  function onDragOver(ev: DragEvent) {
    if (!carriesFiles(ev)) return
    dragging.value = true
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy'
  }

  function onDragLeave(ev: DragEvent) {
    // Crossing a child element fires dragleave too; only a real exit clears the hint.
    if (ev.currentTarget === ev.target) clear()
  }

  async function onDrop(ev: DragEvent) {
    clear()
    if (!carriesFiles(ev)) return
    const files = Array.from(ev.dataTransfer?.files ?? [])
    if (files.length) await onFiles(files)
  }

  /** Leaving the window: no drop will come, so the hint must not stay. */
  function onWindowLeave(ev: DragEvent) {
    if (!ev.relatedTarget) clear()
  }

  onMounted(() => {
    window.addEventListener('drop', clear, true)
    window.addEventListener('dragend', clear, true)
    window.addEventListener('dragleave', onWindowLeave, true)
  })

  onUnmounted(() => {
    window.removeEventListener('drop', clear, true)
    window.removeEventListener('dragend', clear, true)
    window.removeEventListener('dragleave', onWindowLeave, true)
  })

  return { dragging, onDragOver, onDragLeave, onDrop }
}
