import axios from 'axios'
import { begin, finish, offerAction, update } from '@/stores/notices'
import { workspaceApi, type WorkspaceScope } from '@/services/workspace'

/** One file to upload, with the path it had in the drop (relative to the drop target). */
interface DroppedFile {
  file: File
  relativePath: string
}

/** A drop flattened into files and folders; folders are created even when they are empty. */
interface DroppedContents {
  files: DroppedFile[]
  directories: string[]
}

interface EntryReader {
  readEntries: (success: (entries: FsEntry[]) => void, error: (err: unknown) => void) => void
}

interface FsEntry {
  isFile: boolean
  isDirectory: boolean
  name: string
  file?: (success: (file: File) => void, error: (err: unknown) => void) => void
  createReader?: () => EntryReader
}

export interface UploadOutcome {
  error?: string
  cancelled?: boolean
}

/** Path join for workspace-relative paths. */
function joinPath(a: string, b: string): string {
  return [a, b].map(part => part.replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/')
}

function parentOf(path: string): string {
  const at = path.lastIndexOf('/')
  return at < 0 ? '' : path.slice(0, at)
}

function baseOf(path: string): string {
  const at = path.lastIndexOf('/')
  return at < 0 ? path : path.slice(at + 1)
}

function entryFile(entry: FsEntry): Promise<File> {
  return new Promise((resolve, reject) => {
    if (!entry.file) {
      reject(new Error(`Cannot read ${entry.name}`))
      return
    }
    entry.file(resolve, reject)
  })
}

function readEntries(reader: EntryReader): Promise<FsEntry[]> {
  return new Promise((resolve, reject) => reader.readEntries(resolve, reject))
}

async function walkEntry(entry: FsEntry, parent: string, out: DroppedContents): Promise<void> {
  const relativePath = joinPath(parent, entry.name)
  if (entry.isFile) {
    out.files.push({ file: await entryFile(entry), relativePath })
    return
  }
  if (!entry.isDirectory) return
  out.directories.push(relativePath)
  if (!entry.createReader) return
  const reader = entry.createReader()
  // readEntries returns batches; loop until the browser hands back an empty batch.
  for (;;) {
    const batch = await readEntries(reader)
    if (!batch.length) break
    for (const child of batch) await walkEntry(child, relativePath, out)
  }
}

function takeEntries(ev: DragEvent): FsEntry[] {
  const items = ev.dataTransfer?.items ? Array.from(ev.dataTransfer.items) : []
  const entries: FsEntry[] = []
  for (const item of items) {
    if (item.kind !== 'file') continue
    const getEntry = (item as DataTransferItem & {
      webkitGetAsEntry?: () => FsEntry | null
    }).webkitGetAsEntry
    if (!getEntry) continue
    const entry = getEntry.call(item)
    if (entry) entries.push(entry)
  }
  return entries
}

function isCancelled(e: unknown): boolean {
  if (axios.isCancel(e)) return true
  const anyErr = e as { name?: string; code?: string } | null
  return anyErr?.name === 'AbortError' || anyErr?.name === 'CanceledError' ||
    anyErr?.code === 'ERR_CANCELED'
}

function percent(loaded: number, total: number): number {
  if (total <= 0) return 0
  return Math.max(0, Math.min(100, Math.round((loaded / total) * 100)))
}

/**
 * Upload the files and folders dropped in [ev] into [targetPath].
 *
 * A dropped directory is walked recursively and rebuilt with its relative structure; its files
 * go up one request at a time so the notice can report overall progress and Cancel can stop the
 * current request. The tree calls refresh after this returns, so no polling delay is needed.
 */
export async function uploadDropped(
  scope: WorkspaceScope,
  targetPath: string,
  ev: DragEvent,
): Promise<UploadOutcome> {
  // Capture entries synchronously: DataTransfer items are cleared once the drop handler yields.
  const entries = takeEntries(ev)
  const fallbackFiles = entries.length ? [] : Array.from(ev.dataTransfer?.files ?? [])
  if (!entries.length && !fallbackFiles.length) return {}

  const content: DroppedContents = { files: [], directories: [] }
  if (entries.length) {
    for (const entry of entries) await walkEntry(entry, '', content)
  } else {
    for (const file of fallbackFiles) content.files.push({ file, relativePath: file.name })
  }
  const totalFiles = content.files.length

  if (!totalFiles && !content.directories.length) return {}

  const totalBytes = content.files.reduce((sum, item) => sum + item.file.size, 0)
  const place = targetPath || 'workspace'
  const notice = begin(
    totalFiles
      ? `Uploading ${totalFiles} file${totalFiles === 1 ? '' : 's'} to ${place}`
      : `Creating ${content.directories.length} folder${content.directories.length === 1 ? '' : 's'}`
  )
  let aborted = false
  let controller: AbortController | null = null
  offerAction(notice, 'Cancel', () => {
    aborted = true
    controller?.abort()
  })

  const uploaded: string[] = []
  const createdDirs: string[] = []
  let completedBytes = 0
  let lastProgressAt = 0

  try {
    for (const dir of content.directories) {
      if (aborted) throw new DOMException('Upload cancelled', 'AbortError')
      const full = joinPath(targetPath, dir)
      update(notice, `Creating folder ${dir}…`)
      const { data } = await workspaceApi.createDirectory(scope, full)
      if (data.created) createdDirs.push(full)
    }

    for (let index = 0; index < content.files.length; index++) {
      if (aborted) throw new DOMException('Upload cancelled', 'AbortError')
      const item = content.files[index]
      const relativeDir = parentOf(item.relativePath)
      const destDir = joinPath(targetPath, relativeDir)
      const name = baseOf(item.relativePath)
      const destPath = joinPath(destDir, item.file.name || name)
      update(notice, `Uploading ${index + 1}/${totalFiles} · ${name} · 0%`)

      controller = new AbortController()
      await workspaceApi.upload(scope, destDir, item.file, {
        signal: controller.signal,
        onProgress: (loaded, total) => {
          const now = Date.now()
          if (loaded < total && now - lastProgressAt < 100) return
          lastProgressAt = now
          const filePct = percent(loaded, total)
          const overallPct = totalBytes > 0
            ? percent(completedBytes + Math.min(loaded, total), totalBytes)
            : percent(index, totalFiles)
          update(
            notice,
            `Uploading ${index + 1}/${totalFiles} · ${name} · ${filePct}% · overall ${overallPct}%`,
          )
        },
      })
      uploaded.push(destPath)
      completedBytes += item.file.size
      update(
        notice,
        `Uploading ${index + 1}/${totalFiles} · ${name} · 100% · overall ${
          percent(completedBytes, totalBytes)
        }%`,
      )
    }

    finish(
      notice,
      'ok',
      totalFiles
        ? `Uploaded ${totalFiles} file${totalFiles === 1 ? '' : 's'} to ${place}`
        : `Created ${content.directories.length} folder${content.directories.length === 1 ? '' : 's'}`
    )
    return {}
  } catch (e: unknown) {
    if (aborted || isCancelled(e)) {
      // Leave the workspace as it was before the drop: remove files that finished and
      // folders this batch created, deepest/latest first.
      for (const path of uploaded.reverse()) {
        await workspaceApi.deleteEntry(scope, path).catch(() => {})
      }
      for (const path of createdDirs.reverse()) {
        await workspaceApi.deleteEntry(scope, path).catch(() => {})
      }
      finish(notice, 'error', 'Upload cancelled')
      return { cancelled: true }
    }
    const err = e as { response?: { data?: { error?: string } }; message?: string }
    const message = err?.response?.data?.error || err?.message || 'Upload failed.'
    finish(notice, 'error', message)
    return { error: message }
  }
}
