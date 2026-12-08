<template>
  <div class="projects-sidebar">
    <div class="search-row">
      <input v-model="query" type="search" placeholder="Search programs…" aria-label="Search programs" />
    </div>

    <div
      class="tree"
      @contextmenu.self.prevent="blankMenu($event)"
      @dragover.prevent="dragOver = true"
      @dragleave="onTreeLeave"
      @drop.prevent="dropOnEmpty"
      :class="{ 'drop-target': dragOver }"
    >
      <div v-if="draft.kind === 'project'" class="draft">
        <input
          ref="draftInput"
          v-model="draft.name"
          class="draft-input"
          placeholder="Project name"
          @keyup.enter="commitDraft"
          @keyup.esc="draft.kind = ''"
          @blur="commitDraft"
        />
      </div>

      <div v-for="p in projects" :key="p.name" class="project">
        <div
          class="project-row"
          :class="{ active: p.name === selectedProject }"
          @click="toggleProject(p.name)"
          @contextmenu.prevent="projectMenu($event, p.name)"
          @dragover.prevent
          @drop.prevent.stop="importInto(p.name, '', $event)"
        >
          <span class="chevron">{{ open.has(p.name) ? '▾' : '▸' }}</span>
          <span class="name">{{ p.name }}</span>
          <!-- The project is locked while files are imported; say so instead of showing an error. -->
          <span v-if="importing.has(p.name)" class="importing">
            <span class="spinner"></span>importing files
          </span>
          <span v-else class="count">{{ p.programCount ?? '' }}</span>
        </div>

        <template v-if="open.has(p.name)">
          <div v-if="pendingBinary" class="hint pending">
            Placement: <strong>{{ pendingBinary.name }}</strong> — click a folder
            <button class="link-btn" @click="clearPendingBinary">Cancel</button>
          </div>
          <div v-if="draft.kind === 'folder' && draft.project === p.name" class="draft draft-in-tree">
            <input
              ref="draftInput"
              v-model="draft.name"
              class="draft-input"
              placeholder="Folder name"
              @keyup.enter="commitDraft"
              @keyup.esc="draft.kind = ''"
              @blur="commitDraft"
            />
          </div>
          <div v-if="loading[p.name]" class="hint">Loading…</div>
          <TreeRow
            v-for="e in rootsOf(p.name)"
            :key="`${p.name}:${e.path}`"
            :project="p.name"
            :entry="e"
            :all="entriesByProject[p.name] ?? []"
            :depth="0"
            @open-workspace="$emit('openWorkspace', $event)"
            @changed="onChanged(p.name, $event)"
            @error="error = $event"
            @drop-import="importInto(p.name, $event.folder, $event.event)"
            @place-binary="placeBinary(p.name, $event)"
          />
        </template>
      </div>
    </div>

    <div
      v-if="ctx.show"
      class="ctx"
      :style="{ left: ctx.x + 'px', top: ctx.y + 'px' }"
      @click.self="ctx.show = false"
    >
      <template v-if="ctx.project">
        <div class="ctx-item" @click="newRootFolder">New folder</div>
        <div class="ctx-item" @click="pickGar">Import .gar into…</div>
        <div class="ctx-item" @click="exportProject">{{ ctx.exportWorkspace ? 'Export workspace' : 'Export project' }}</div>
        <div class="ctx-sep"></div>
        <div class="ctx-item danger" @click="deleteProject">Delete project</div>
      </template>
      <template v-else>
        <div class="ctx-item" @click="newProject">New project</div>
      </template>
    </div>

    <div v-if="importingNote" class="hint ok">{{ importingNote }}</div>
    <div v-if="error" class="hint error">{{ error }}</div>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, reactive, ref } from 'vue'
import TreeRow from '@/components/projects/TreeRow.vue'
import { projectApi, fileApi } from '@/services/api'
import { pendingBinary, clearPendingBinary } from '@/stores/pendingImport'
import { begin, finish } from '@/stores/notices'

interface Entry {
  path: string
  name: string
  folder: boolean
  size: number
  programId?: string | null
}

const emit = defineEmits<{ openWorkspace: [scope: { project: string; program: string }] }>()

const projects = ref<{ name: string; programCount?: number }[]>([])
const entriesByProject = reactive<Record<string, Entry[]>>({})
const loading = reactive<Record<string, boolean>>({})
const open = ref<Set<string>>(new Set())
const query = ref('')
const selectedProject = ref<string | null>(null)
const error = ref('')
const dragOver = ref(false)
/** Projects with an import running; the project is locked by Ghidra until it finishes. */
const importing = ref<Set<string>>(new Set())

function rootsOf(project: string): Entry[] {
  const all = entriesByProject[project] ?? []
  const q = query.value.trim().toLowerCase()
  if (q) return all.filter(e => e.name.toLowerCase().includes(q))
  // Only top-level entries are rendered; TreeRow asks for its own children.
  return all.filter(e => !e.path.substring(1).includes('/'))
}

async function loadProjects() {
  try {
    const { data } = await projectApi.list()
    projects.value = (data.projects ?? []).map((p: any) => ({
      name: p.name,
      programCount: p.programCount,
    }))
  } catch {
    error.value = 'Could not list projects.'
  }
}

async function toggleProject(name: string) {
  selectedProject.value = name
  const next = new Set(open.value)
  if (next.has(name)) {
    next.delete(name)
  } else {
    next.add(name)
    await reload(name)
  }
  open.value = next
}

/** A copy or a move can land in another project; both trees need to know. */
async function onChanged(source: string, target?: string) {
  await reload(source)
  if (target && target !== source && entriesByProject[target]) await reload(target)
}

/** How many times a tree read is retried while a write still holds the project. */
/** A calm line for outcomes that are not failures, e.g. a binary that was already there. */
const importingNote = ref('')

const busyRetries = new Map<string, number>()
const BUSY_RETRY_MS = 1500
const BUSY_RETRY_LIMIT = 4

/** Ghidra's words for "somebody is writing": a lock, not a failure worth reporting. */
function isBusyMessage(message: string): boolean {
  return /in use/i.test(message) || /open by a running session/i.test(message)
}

async function reload(name: string) {
  loading[name] = true
  try {
    const { data } = await projectApi.tree(name)
    entriesByProject[name] = data.entries
    busyRetries.delete(name)
  } catch (e: any) {
    const message = e?.response?.data?.error || ''
    // An import or an attach holds the project for a moment; reading the tree then fails.
    // That is expected, so the read is retried quietly instead of painting a red line.
    if (isBusyMessage(message) || importing.value.has(name)) {
      const tries = (busyRetries.get(name) ?? 0) + 1
      busyRetries.set(name, tries)
      if (tries <= BUSY_RETRY_LIMIT) window.setTimeout(() => void reload(name), BUSY_RETRY_MS)
      return
    }
    error.value = explainFailure(message || `Could not read project ${name}.`, name)
  } finally {
    loading[name] = false
  }
}

/**
 * Dropping a file on a project or a folder imports it there.
 *
 * A binary enters Akiba first (the file store gives it an id) and is then attached to the
 * project folder, which is the same order the Files page uses.
 */
/**
 * A drop on the tree's empty space means "into the project that is open".
 *
 * Only the empty space: a drop on a row was already answered by that row, and answering
 * it again here is how one drag ended up importing into several projects.
 */
async function dropOnEmpty(ev: DragEvent) {
  dragOver.value = false
  if (ev.target !== ev.currentTarget) return
  const project = selectedProject.value ?? projects.value[0]?.name
  if (!project) return
  await importInto(project, '', ev)
}

/**
 * Importing a file is a background job: the POST returns a task id, not a file id.
 *
 * The id is therefore looked for in the file list until it appears; consuming the progress
 * stream instead would tie this panel to an event format for one number.
 */
async function waitForBinaryId(name: string, timeoutMs = 120_000): Promise<number | null> {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      const { data } = await fileApi.list(0, 30)
      const hit = (data.files ?? []).find(
        f => f.name === name || (f.originalPath ?? '').endsWith(`/${name}`),
      )
      if (hit) return hit.id
    } catch {
      // A failed poll is not a failed import; keep trying until the timeout.
    }
    await new Promise(resolve => setTimeout(resolve, 2000))
  }
  return null
}

/**
 * "in use" is Ghidra's word for a lock held by another process, which in Akiba means a session
 * is working in this project. Saying that is more useful than repeating the lock's own error.
 */
function explainFailure(message: string, project: string): string {
  if (/in use/i.test(message)) {
    return `${project} is open by a running session. Stop that session or wait for it to finish, then try again.`
  }
  return message
}

/** The payload [TreeRow] puts on a program drag; absent for files dragged from the OS. */
const PROGRAM_MIME = 'application/x-akiba-program'
/** A row dragged out of the Files sidebar: a binary that already has an id. */
const BINARY_MIME = 'application/x-akiba-binary'

function draggedBinary(ev: DragEvent): { id: number; name: string } | null {
  const raw = ev.dataTransfer?.getData(BINARY_MIME)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as { id?: number; name?: string }
    return typeof parsed.id === 'number' ? { id: parsed.id, name: parsed.name ?? '' } : null
  } catch {
    return null
  }
}

/**
 * A binary from the file store, dropped where it should live.
 *
 * It is already imported — it has an id — so this only attaches it to the project folder
 * instead of copying the bytes in again.
 */
/** The click that finishes a drag dropped on the projects tab. */
async function placeBinary(project: string, folder: string) {
  const binary = pendingBinary.value
  if (!binary) return
  clearPendingBinary()
  await attachBinary(binary, project, folder)
}

/**
 * Imports one binary, offering raw data when nothing in the file says what it is.
 *
 * The reader decides: a decoded-as-data program is still a program, but it is not the
 * analysis they may have wanted, so it is a question rather than a fallback.
 */
async function importOrAsk(binary: { id: number; name: string }, project: string, folder: string) {
  try {
    return await projectApi.importBinary(project, { binaryId: String(binary.id), folder })
  } catch (e: any) {
    const data = e?.response?.data
    if (data?.code !== 'no_load_spec') throw e
    const agree = window.confirm(
      `${binary.name} has no header Ghidra recognises, so it cannot tell what the file is.\n\n` +
        `Import it as raw data (DATA:LE:64:default)? You can change the language later ` +
        `from the program's bar.`,
    )
    if (!agree) {
      throw new Error(
        `${binary.name} was not imported. Set its language and format on the Files page, ` +
          `then import it again.`,
      )
    }
    return await projectApi.importBinary(project, {
      binaryId: String(binary.id),
      folder,
      languageId: 'DATA:LE:64:default',
      format: 'Raw Binary',
    })
  }
}

async function attachBinary(binary: { id: number; name: string }, project: string, folder: string) {
  error.value = ''
  importing.value = new Set(importing.value).add(project)
  const notice = begin(`Adding ${binary.name} to ${project}${folder ? `/${folder}` : ''}`)
  try {
    const { data } = await importOrAsk(binary, project, folder)
    if ((data as { alreadyPresent?: boolean }).alreadyPresent) {
      // Not a conflict: that folder already holds this binary, which is what was asked for.
      error.value = ''
      finish(notice, 'ok', `${binary.name} was already in ${project}${folder ? `/${folder}` : ''}`)
    } else {
      finish(notice, 'ok', `${binary.name} added to ${project}${folder ? `/${folder}` : ''}`)
    }
  } catch (e: any) {
    const message =
      e?.response?.data?.error || e?.message || `Could not attach ${binary.name} to ${project}.`
    error.value = explainFailure(message, project)
    finish(notice, 'error', `${binary.name}: ${message}`)
  } finally {
    // Read the tree while the project is still marked: the write that just finished can
    // hold it for a moment, and that is not an error to show.
    await reload(project)
    const done = new Set(importing.value)
    done.delete(project)
    importing.value = done
  }
}

function draggedProgram(ev: DragEvent): { project: string; path: string } | null {
  const raw = ev.dataTransfer?.getData(PROGRAM_MIME)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as { project?: string; path?: string }
    return parsed.project && parsed.path ? { project: parsed.project, path: parsed.path } : null
  } catch {
    return null
  }
}

/**
 * A program dropped on a folder moves there; a file dropped there is imported.
 *
 * The two share a gesture but not a meaning, and the drag says which it is: nothing that
 * comes from outside the browser can carry the program type.
 */
async function moveProgram(from: { project: string; path: string }, project: string, folder: string) {
  error.value = ''
  const notice = begin(`Moving ${from.path} to ${project}${folder ? `/${folder}` : ''}`)
  try {
    if (from.project === project) {
      await projectApi.moveEntry(project, from.path, folder)
    } else {
      await projectApi.transferEntry(project, {
        fromProject: from.project,
        path: from.path,
        targetFolder: folder,
        move: true,
      } as any)
    }
    // Anything showing this program's workspace follows it to its new place.
    const leaf = from.path.split('/').pop() ?? from.path
    const toPath = folder ? `${folder}/${leaf}` : leaf
    window.dispatchEvent(new CustomEvent('akiba:program-moved', {
      detail: { fromProject: from.project, fromPath: from.path, toProject: project, toPath },
    }))
    await onChanged(from.project, project)
    finish(notice, 'ok', `Moved ${from.path} to ${project}${folder ? `/${folder}` : ''}`)
  } catch (e: any) {
    const message = e?.response?.data?.error || 'Move failed.'
    error.value = explainFailure(message, project)
    finish(notice, 'error', message)
  }
}

async function importInto(project: string, folder: string, ev: DragEvent) {
  // One drag, one import. Several handlers can see the same drop (the row it landed on,
  // the project above it, the empty tree around both), and each of them used to import.
  const seen = ev as DragEvent & { __akibaDropHandled?: boolean }
  if (seen.__akibaDropHandled) return
  seen.__akibaDropHandled = true

  const moved = draggedProgram(ev)
  if (moved) {
    await moveProgram(moved, project, folder)
    return
  }
  const binary = draggedBinary(ev)
  if (binary) {
    await attachBinary(binary, project, folder)
    return
  }
  const files = [...(ev.dataTransfer?.files ?? [])]
  if (!files.length) return
  error.value = ''
  importing.value = new Set(importing.value).add(project)
  const notice = begin(
    `Importing ${files.length === 1 ? files[0].name : `${files.length} files`} into ${project}`,
  )
  let failure = ''
  try {
    for (const file of files) {
      const form = new FormData()
      form.append('files', file, file.name)
      await fileApi.import(form)

      const id = await waitForBinaryId(file.name)
      if (id == null) {
        error.value = `${file.name} is still being imported; check the Files page in a moment.`
        continue
      }
      await projectApi.importBinary(project, { binaryId: String(id), folder })
    }
  } catch (e: any) {
    failure = e?.response?.data?.error || 'Import failed.'
    error.value = explainFailure(failure, project)
  } finally {
    if (failure) finish(notice, 'error', failure)
    else finish(notice, 'ok', `Imported into ${project}${folder ? `/${folder}` : ''}`)
    // Read the tree while the project is still marked: the write that just finished can
    // hold it for a moment, and that is not an error to show.
    await reload(project)
    const done = new Set(importing.value)
    done.delete(project)
    importing.value = done
  }
}

const ctx = reactive({ show: false, x: 0, y: 0, project: '' as string, exportWorkspace: false })

function blankMenu(ev: MouseEvent) {
  ctx.show = true
  ctx.x = ev.clientX
  ctx.y = ev.clientY
  ctx.project = ''
}

function projectMenu(ev: MouseEvent, name: string) {
  ctx.show = true
  ctx.x = ev.clientX
  ctx.y = ev.clientY
  ctx.project = name
  // Exporting the project archive and its files are two different things; the modifier decides.
  ctx.exportWorkspace = ev.shiftKey
}

/** A name is typed in the list, where the entry will appear — not in a dialog. */
const draft = reactive({ kind: '' as '' | 'project' | 'folder', project: '', name: '' })
const draftInput = ref<HTMLInputElement | null>(null)

function startDraft(kind: 'project' | 'folder', project = '') {
  ctx.show = false
  draft.kind = kind
  draft.project = project
  draft.name = ''
  nextTick(() => draftInput.value?.focus())
}

async function commitDraft() {
  const kind = draft.kind
  const name = draft.name.trim()
  const project = draft.project
  if (!kind || !name) {
    draft.kind = ''
    return
  }
  draft.kind = ''
  try {
    if (kind === 'project') {
      await projectApi.create(name)
      await loadProjects()
    } else {
      // The project root is the empty path: Ghidra folders have no root record.
      await projectApi.createFolder(project, '', name)
      await reload(project)
    }
  } catch (e: any) {
    error.value = e?.response?.data?.error || 'Could not create the entry.'
  }
}

function newProject() {
  startDraft('project')
}

function newRootFolder() {
  startDraft('folder', ctx.project)
}

function pickGar() {
  ctx.show = false
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.gar'
  input.onchange = async () => {
    const file = input.files?.[0]
    if (!file) return
    try {
      await projectApi.importGar(file, ctx.project)
      await reload(ctx.project)
    } catch {
      error.value = 'Could not import the archive.'
    }
  }
  input.click()
}

async function exportProject() {
  ctx.show = false
  try {
    const response = ctx.exportWorkspace
      ? await projectApi.exportWorkspace(ctx.project)
      : await projectApi.exportProject(ctx.project)
    const url = URL.createObjectURL(new Blob([response.data]))
    const a = document.createElement('a')
    a.href = url
    a.download = `${ctx.project}${ctx.exportWorkspace ? '-workspace' : ''}.zip`
    a.click()
    URL.revokeObjectURL(url)
  } catch {
    error.value = 'Export failed.'
  }
}

async function deleteProject() {
  ctx.show = false
  const name = ctx.project
  if (!window.confirm(`Delete project ${name}? Its workspace files are deleted too.`)) return
  try {
    await projectApi.deleteProject(name, true, true, true)
    delete entriesByProject[name]
    await loadProjects()
  } catch {
    error.value = 'Could not delete the project.'
  }
}

function closeMenu() {
  ctx.show = false
}

/**
 * Leaving the tree for one of its own rows fires dragleave as well, so the guard
 * keeps the highlight while the pointer is still inside; everything else clears it.
 */
function onTreeLeave(ev: DragEvent) {
  if (ev.currentTarget === ev.target) dragOver.value = false
}

/**
 * A drop can land on a row, on another pane or outside the window entirely, and
 * none of those reach this component's own handlers. Watched at the document
 * level so the highlight cannot outlive the drag.
 */
function clearDragHighlight() {
  dragOver.value = false
}

onMounted(() => {
  void loadProjects()
  // A menu that survives a click elsewhere stops being a menu and becomes a panel.
  window.addEventListener('click', closeMenu)
  window.addEventListener('drop', clearDragHighlight, true)
  window.addEventListener('dragend', clearDragHighlight, true)
})

onUnmounted(() => {
  window.removeEventListener('click', closeMenu)
  window.removeEventListener('drop', clearDragHighlight, true)
  window.removeEventListener('dragend', clearDragHighlight, true)
})
void emit
</script>

<style scoped>
/* A name typed where the entry will appear, the way an editor adds one. */
.draft {
  padding: 2px 8px;
}

.draft-in-tree {
  padding-left: 20px;
}

.draft-input {
  width: 100%;
  padding: 2px 6px;
  font-size: 12px;
  color: var(--akiba-chat-text);
  background: var(--akiba-chat-surface);
  border: 1px solid var(--vscode-focusBorder);
  border-radius: 3px;
  outline: none;
}
.projects-sidebar {
  display: flex;
  flex-direction: column;
  min-height: 0;
  flex: 1;
}

.search-row {
  padding: 0 10px 8px;
}

.search-row input {
  width: 100%;
  box-sizing: border-box;
  padding: 4px 8px;
  font-size: 12px;
}

.tree {
  flex: 1;
  overflow: auto;
}

.project-row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  font-size: 12px;
  font-weight: 600;
  color: var(--vscode-editor-foreground);
  cursor: pointer;
}

.project-row:hover,
.project-row.active {
  background: var(--akiba-chat-hover);
}

.chevron {
  width: 10px;
  color: var(--akiba-chat-text-faint);
}

.name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.importing {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-weight: 400;
  font-size: 11px;
  color: var(--akiba-info-text);
}

.spinner {
  width: 9px;
  height: 9px;
  border: 1.5px solid color-mix(in srgb, var(--akiba-info-text) 35%, transparent);
  border-top-color: var(--akiba-info-text);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.count {
  color: var(--akiba-chat-text-faint);
  font-weight: 400;
  font-size: 11px;
}

.ctx {
  position: fixed;
  z-index: 60;
  padding: 4px 0;
  min-width: 190px;
  background: var(--vscode-editorWidget-background);
  border: 1px solid var(--vscode-panel-border);
  border-radius: var(--akiba-radius-sm);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
  font-size: 12px;
  color: var(--vscode-editor-foreground);
}

.ctx-item {
  padding: 5px 12px;
  cursor: pointer;
}

.ctx-item:hover {
  background: var(--vscode-focusBorder);
  color: #fff;
}

.ctx-item.danger:hover {
  background: var(--akiba-danger);
}

.ctx-sep {
  height: 1px;
  margin: 4px 0;
  background: var(--vscode-panel-border);
}

.tree.drop-target {
  outline: 1px dashed var(--vscode-focusBorder);
  outline-offset: -4px;
}

.hint {
  padding: 6px 12px;
  font-size: 12px;
  color: var(--akiba-chat-text-faint);
}

.hint.ok {
  color: var(--vscode-testing-iconPassed, #8bd18b);
}

.hint.error {
  color: var(--akiba-danger-text);
}
</style>
