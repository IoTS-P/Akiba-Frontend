import { fileApi } from '@/services/api'
import { markFilesChanged } from '@/stores/fileSelection'
import { begin, finish } from '@/stores/notices'

/**
 * Upload files dropped on, or picked from, the file library.
 *
 * The Files page and its sidebar are two views of one list, and either of them
 * can be the place a file arrives, so the upload — notice, refresh signal and
 * error wording — lives in one place rather than twice.
 *
 * @returns the error message, or null when everything was imported
 */
export async function importFiles(picked: File[]): Promise<string | null> {
  if (!picked.length) return null
  const notice = begin(
    picked.length === 1 ? `Importing ${picked[0].name}` : `Importing ${picked.length} files`,
  )
  try {
    for (const file of picked) {
      const form = new FormData()
      form.append('files', file, file.name)
      await fileApi.import(form)
    }
    // Both lists watch this, so whichever one did not upload still refreshes.
    markFilesChanged()
    finish(notice, 'ok', picked.length === 1 ? `${picked[0].name} imported` : `${picked.length} files imported`)
    return null
  } catch (e: any) {
    const message = e?.response?.data?.error || 'Import failed.'
    finish(notice, 'error', message)
    return message
  }
}

/** True when a drag carries files from outside the browser, not an Akiba row. */
export function carriesFiles(ev: DragEvent): boolean {
  const types = ev.dataTransfer?.types
  if (!types) return false
  return Array.from(types).includes('Files')
}
