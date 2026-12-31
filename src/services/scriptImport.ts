import { scriptApi } from '@/services/api'
import { begin, finish, update } from '@/stores/notices'
import { markScriptsChanged } from '@/stores/scriptLibrary'

/** The script library accepts Kotlin scripts, the same files the workspace tree exports. */
export function isScriptFile(file: File): boolean {
  return /\.kts$/i.test(file.name)
}

/**
 * Adds dropped script files to the shared script library.
 *
 * A dropped file is a source file, not a workspace path: read it in the browser and create
 * the script record directly. Other files and server-side validation failures are reported
 * by name instead of being silently ignored.
 *
 * @returns the error summary, or null when every dropped file was imported
 */
export async function importScripts(picked: File[]): Promise<string | null> {
  if (!picked.length) return null

  const files = picked.filter(isScriptFile)
  const rejected = picked.filter(file => !isScriptFile(file))
  if (!files.length) {
    const message = 'Only .kts script files can be imported.'
    finish(begin('Importing scripts'), 'error', message)
    return message
  }

  const notice = begin(
    files.length === 1 ? `Importing ${files[0].name}` : `Importing ${files.length} scripts`,
  )
  const failures: string[] = []
  let imported = 0

  for (let index = 0; index < files.length; index++) {
    const file = files[index]
    update(notice, `Importing ${index + 1}/${files.length} · ${file.name}`)
    const name = file.name.replace(/\.kts$/i, '').trim()
    if (!name) {
      failures.push(`${file.name}: missing script name`)
      continue
    }
    try {
      const code = await file.text()
      await scriptApi.create({
        name,
        code,
        language: 'kotlin',
        description: `Imported from ${file.name}`,
      })
      imported++
    } catch (e: any) {
      const message = e?.response?.data?.error || e?.message || 'Import failed.'
      failures.push(`${file.name}: ${message}`)
    }
  }

  if (rejected.length) {
    failures.push(`skipped ${rejected.map(file => file.name).join(', ')} (only .kts files can be imported)`)
  }
  if (imported > 0) markScriptsChanged()

  if (failures.length) {
    const summary =
      (imported > 0 ? `Imported ${imported} of ${files.length} script${files.length === 1 ? '' : 's'}. ` : '') +
      failures.join(' · ')
    finish(notice, 'error', summary)
    return summary
  }

  finish(
    notice,
    'ok',
    files.length === 1 ? `${files[0].name} imported` : `${files.length} scripts imported`,
  )
  return null
}
