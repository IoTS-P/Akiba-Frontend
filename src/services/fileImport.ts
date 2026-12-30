import { fileApi } from '@/services/api'
import { markFilesChanged } from '@/stores/fileSelection'
import { begin, finish, update } from '@/stores/notices'

/** Keep each upload under the server's 100 MB total, leaving room for multipart overhead. */
const MAX_BATCH_BYTES = 90 * 1024 * 1024

/**
 * Groups picked files into multipart requests the server can import in one JVM.
 *
 * Sending one file per request made a 100-file drop launch 100 concurrent import JVMs;
 * the server also serialises these requests, so batches mostly avoid extra process starts.
 */
function batchFiles(files: File[]): File[][] {
  const batches: File[][] = []
  let batch: File[] = []
  let bytes = 0
  for (const file of files) {
    if (batch.length && bytes + file.size > MAX_BATCH_BYTES) {
      batches.push(batch)
      batch = []
      bytes = 0
    }
    batch.push(file)
    bytes += file.size
  }
  if (batch.length) batches.push(batch)
  return batches
}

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
  const notices = picked.length === 1
    ? `Importing ${picked[0].name}`
    : `Importing ${picked.length} files`
  const notice = begin(notices)
  const batches = batchFiles(picked)
  let uploaded = 0
  try {
    for (const batch of batches) {
      const form = new FormData()
      for (const file of batch) form.append('files', file, file.name)
      await fileApi.import(form)
      uploaded += batch.length
      if (batches.length > 1) {
        update(notice, `Uploading ${uploaded}/${picked.length} files`)
      }
    }
    // Both lists watch this, so whichever one did not upload still refreshes.
    markFilesChanged()
    finish(notice, 'ok', picked.length === 1 ? `${picked[0].name} imported` : `${picked.length} files imported`)
    return null
  } catch (e: any) {
    // Earlier batches may already have been registered on the server.
    if (uploaded > 0) markFilesChanged()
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
