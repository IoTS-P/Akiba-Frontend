<template>
  <div class="files-page">
    <section
      class="pane list-pane"
      :class="{ dropping: dragging }"
      @dragover.prevent="onDragOver"
      @dragleave="onDragLeave"
      @drop.prevent="onDropFiles"
    >
      <header class="pane-head">
        <input
          v-model="query"
          type="search"
          placeholder="Search files…"
          aria-label="Search files"
          @input="onSearch"
        />
        <div class="pick-bar">
          <label class="pick-all" title="Select every file shown">
            <input
              type="checkbox"
              :checked="allPicked"
              :indeterminate.prop="somePicked && !allPicked"
              @change="toggleAll"
            />
            <span>All</span>
          </label>
          <span v-if="selected.size" class="picked-count">{{ selected.size }} selected</span>
          <button class="import" :disabled="!selected.size" @click="openImport">
            Import to project…
          </button>
        </div>
      </header>

      <div v-if="dragging" class="drop-hint">Drop to import</div>
      <div v-else-if="loading && !files.length" class="hint">Loading…</div>
      <div v-else-if="!files.length" class="hint">
        No files yet. Drop files here, right-click to import, or drop a file on a project.
      </div>

      <div class="rows">
        <div
          v-for="f in files"
          :key="f.id"
          class="row"
          :class="{ selected: selectedFile?.id === f.id }"
          :title="f.name"
          draggable="true"
          @click="select(f)"
          @dragstart="onDragStart($event, f)"
          @contextmenu.prevent="openMenu($event, f)"
        >
          <input
            class="pick"
            type="checkbox"
            :checked="selected.has(f.id)"
            :aria-label="`Select ${f.name}`"
            @click.stop
            @change="togglePick(f.id)"
          />
          <span class="id">{{ f.id }}</span>
          <span class="divider"></span>
          <span class="name">{{ f.name }}</span>
        </div>
      </div>

      <button v-if="hasMore && !query" class="more" @click="loadMore">Load more</button>

      <div
        v-if="menu.show"
        class="ctx"
        :style="{ left: menu.x + 'px', top: menu.y + 'px' }"
      >
        <div class="ctx-item danger" @click="remove">Delete file</div>
      </div>
    </section>

    <div v-if="importTarget.show" class="dialog" @click.self="importTarget.show = false">
      <form class="box" @submit.prevent="startImport">
        <h3>Import {{ selected.size }} file{{ selected.size === 1 ? '' : 's' }}</h3>
        <label class="field">
          <span>Project</span>
          <select v-model="importTarget.project">
            <option value="" disabled>Choose a project</option>
            <option v-for="p in importTarget.projects" :key="p.name" :value="p.name">{{ p.name }}</option>
          </select>
        </label>
        <label class="field">
          <span>Folder</span>
          <input v-model="importTarget.folder" placeholder="/ for the root" />
        </label>
        <div class="actions">
          <button type="button" class="ghost" @click="importTarget.show = false">Cancel</button>
          <button type="submit" :disabled="!importTarget.project || importTarget.busy">
            {{ importTarget.busy ? 'Importing…' : 'Import' }}
          </button>
        </div>
      </form>
    </div>

    <section class="pane record-pane">
      <FileRecordPanel
        :file-id="selectedFile?.id ?? null"
        :file-name="selectedFile?.name ?? ''"
      />
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import FileRecordPanel from '@/components/files/FileRecordPanel.vue'
import { fileApi, projectApi, type FileEntry } from '@/services/api'
import { selectedFile, selectFile, filesVersion, markFilesChanged } from '@/stores/fileSelection'
import { begin, finish, offerAction, update } from '@/stores/notices'
import { importFiles } from '@/services/fileImport'
import { useFileDrop } from '@/composables/useFileDrop'

const PAGE = 50

/** Ticked for a batch import; the record panel still follows the plain click. */
const selected = ref<Set<number>>(new Set())
const allPicked = computed(
  () => files.value.length > 0 && files.value.every(f => selected.value.has(f.id)),
)
const somePicked = computed(() => selected.value.size > 0)

function togglePick(id: number) {
  const next = new Set(selected.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selected.value = next
}

function toggleAll() {
  selected.value = allPicked.value ? new Set() : new Set(files.value.map(f => f.id))
}

const importTarget = reactive({
  show: false,
  project: '',
  folder: '',
  busy: false,
  projects: [] as { name: string }[],
})

async function openImport() {
  importTarget.show = true
  importTarget.busy = false
  if (importTarget.projects.length) return
  try {
    const { data } = await projectApi.list()
    importTarget.projects = (data.projects ?? []).map(p => ({ name: p.name }))
  } catch {
    importTarget.projects = []
  }
}

/** Raw data is the only language that can hold a file whose header says nothing. */
const RAW_DATA_LANGUAGE = 'DATA:LE:64:default'

interface ImportFailure {
  id: number
  name: string
  /** True when Ghidra found no load spec — the file can still be read as raw data. */
  headerless: boolean
  message: string
}

async function importOne(
  file: FileEntry,
  project: string,
  folder: string,
  languageId?: string,
): Promise<ImportFailure | null> {
  try {
    await projectApi.importBinary(project, {
      binaryId: String(file.id),
      folder,
      asName: file.name,
      ...(languageId ? { languageId, format: 'Raw Binary' } : {}),
    })
    return null
  } catch (e: any) {
    const data = e?.response?.data
    return {
      id: file.id,
      name: file.name,
      headerless: data?.code === 'no_load_spec',
      message: data?.error || 'Import failed',
    }
  }
}

/**
 * Imports one file after another, reporting progress as it goes.
 *
 * Files whose header says nothing are not an error to hide: they are listed by name and
 * offered a second pass as raw data, which is the only reading left.
 */
async function importBatch(rows: FileEntry[], project: string, folder: string, languageId?: string) {
  const notice = begin(`Importing ${rows.length} into ${project}`)
  const failures: ImportFailure[] = []
  let done = 0
  for (const file of rows) {
    const failure = await importOne(file, project, folder, languageId)
    done += 1
    if (failure) failures.push(failure)
    update(
      notice,
      `Importing ${done}/${rows.length} into ${project}` +
        (failures.length ? ` · ${failures.length} failed` : ''),
    )
  }

  markFilesChanged()
  const imported = rows.length - failures.length
  if (!failures.length) {
    finish(notice, 'ok', `Imported ${imported} file${imported === 1 ? '' : 's'} into ${project}`)
    return
  }

  const headerless = failures.filter(f => f.headerless)
  const other = failures.filter(f => !f.headerless)
  const parts = [`Imported ${imported} of ${rows.length} into ${project}`]
  if (headerless.length) {
    parts.push(`no readable header: ${headerless.map(f => f.name).join(', ')}`)
  }
  if (other.length) {
    parts.push(`${other.length} failed: ${other.map(f => `${f.name} (${f.message})`).join(', ')}`)
  }
  finish(notice, 'error', parts.join(' · '))

  if (headerless.length && !languageId) {
    const retry = rows.filter(f => headerless.some(h => h.id === f.id))
    offerAction(notice, `Import ${headerless.length} as raw data`, () => {
      void importBatch(retry, project, folder, RAW_DATA_LANGUAGE)
    })
  }
}

async function startImport() {
  if (!importTarget.project) return
  const rows = files.value.filter(f => selected.value.has(f.id))
  if (!rows.length) return
  const project = importTarget.project
  const folder = importTarget.folder.trim()
  importTarget.busy = true
  importTarget.show = false
  selected.value = new Set()
  try {
    await importBatch(rows, project, folder)
  } finally {
    importTarget.busy = false
  }
}

const menu = reactive({ show: false, x: 0, y: 0, file: null as FileEntry | null })

function openMenu(ev: MouseEvent, file: FileEntry) {
  menu.file = file
  menu.x = ev.clientX
  menu.y = ev.clientY
  menu.show = true
}

function closeMenu() {
  menu.show = false
}

/** Deleting from this list is the same act as deleting from the sidebar. */
async function remove() {
  const file = menu.file
  menu.show = false
  if (!file) return
  if (!window.confirm(`Delete ${file.name}? Projects using it will lose the binary.`)) return
  const notice = begin(`Deleting ${file.name}`)
  try {
    await fileApi.delete([file.id])
    files.value = files.value.filter(f => f.id !== file.id)
    if (selectedFile.value?.id === file.id) selectedFile.value = null
    markFilesChanged()
    finish(notice, 'ok', `${file.name} deleted`)
  } catch (e: any) {
    const message = e?.response?.data?.error || 'Delete failed.'
    finish(notice, 'error', `${file.name}: ${message}`)
  }
}

// The sidebar imports and deletes too; both lists read the same store.
watch(filesVersion, () => void load(0))

const files = ref<FileEntry[]>([])
const query = ref('')
const loading = ref(false)
const hasMore = ref(false)

// Files arrive here by being dropped from the desktop; rows dragged inside the app
// carry their own type, so the composable ignores them.
const { dragging, onDragOver, onDragLeave, onDrop: onDropFiles } = useFileDrop(async (picked) => {
  // The notice bar reports the outcome; this pane only has to reload.
  await importFiles(picked)
  await load(0)
})

function select(file: FileEntry) {
  selectFile({ id: file.id, name: file.name })
}

/**
 * A row here is a binary that already has an id, so it can be dropped on a project tree.
 * That tree lives in the sidebar, which is why the editor and the sidebar are allowed to
 * show different activities.
 */
function onDragStart(ev: DragEvent, file: FileEntry) {
  ev.dataTransfer?.setData('application/x-akiba-binary', JSON.stringify({ id: file.id, name: file.name }))
  if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'copy'
}

async function load(offset = 0) {
  loading.value = true
  try {
    const { data } = await fileApi.list(offset, PAGE)
    const rows = [...(data.files ?? [])].sort((a, b) => a.id - b.id)
    files.value = offset === 0 ? rows : [...files.value, ...rows]
    hasMore.value = files.value.length < (data.total ?? 0)
  } catch {
    // The sidebar already reports a failed list; a second message here would be noise.
  } finally {
    loading.value = false
  }
}

function loadMore() {
  void load(files.value.length)
}

let searchTimer: number | undefined
function onSearch() {
  window.clearTimeout(searchTimer)
  searchTimer = window.setTimeout(async () => {
    const q = query.value.trim()
    if (!q) return void load(0)
    loading.value = true
    try {
      const { data } = await fileApi.search(q)
      files.value = data.files as unknown as FileEntry[]
      hasMore.value = false
    } finally {
      loading.value = false
    }
  }, 250)
}

onMounted(() => {
  void load(0)
  window.addEventListener('click', closeMenu)
})
onUnmounted(() => window.removeEventListener('click', closeMenu))
</script>

<style scoped>
.drop-hint {
  margin: 12px;
  padding: 18px;
  border: 1px dashed var(--vscode-focusBorder, #7fb0ff);
  border-radius: 6px;
  color: var(--vscode-descriptionForeground, #9aa3b8);
  text-align: center;
}

.list-pane.dropping {
  outline: 1px dashed var(--vscode-focusBorder, #7fb0ff);
  outline-offset: -4px;
}

.files-page {
  display: flex;
  height: 100%;
  min-height: 0;
}

.pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

/* The list is a fixed column: the record beside it is what needs the room. */
.list-pane {
  flex: 0 0 300px;
  border-right: 1px solid var(--akiba-chat-border);
}

.record-pane {
  flex: 1;
  overflow: hidden;
}

.pick {
  flex: 0 0 auto;
  margin: 0 2px 0 0;
}

.pick-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
  font-size: 0.75rem;
  color: var(--vscode-descriptionForeground, #9aa3b8);
}

.pick-all {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}

.picked-count {
  color: var(--vscode-foreground, #e6e9f5);
}

.import {
  margin-left: auto;
  border: 1px solid var(--akiba-chat-border, #333346);
  border-radius: 4px;
  background: transparent;
  color: var(--vscode-foreground, #e6e9f5);
  font: inherit;
  padding: 2px 8px;
  cursor: pointer;
}

.import:disabled {
  opacity: 0.45;
  cursor: default;
}

.dialog {
  position: fixed;
  inset: 0;
  z-index: 40;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.45);
}

.box {
  min-width: 320px;
  padding: 16px;
  border: 1px solid var(--akiba-chat-border, #333346);
  border-radius: 8px;
  background: var(--akiba-chat-bg, #1e1e2e);
  color: var(--vscode-foreground, #e6e9f5);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.box h3 {
  margin: 0;
  font-size: 0.95rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 0.78rem;
  color: var(--vscode-descriptionForeground, #9aa3b8);
}

.field select,
.field input {
  background: var(--akiba-input, #262637);
  border: 1px solid var(--akiba-chat-border, #333346);
  border-radius: 4px;
  color: inherit;
  font: inherit;
  padding: 4px 6px;
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.actions button {
  border: 1px solid var(--akiba-chat-border, #333346);
  border-radius: 4px;
  background: var(--akiba-info, #7fb0ff);
  color: #14141f;
  font: inherit;
  padding: 4px 12px;
  cursor: pointer;
}

.actions .ghost {
  background: transparent;
  color: var(--vscode-foreground, #e6e9f5);
}

.pane-head {
  padding: 8px;
  border-bottom: 1px solid var(--akiba-chat-border);
}

.pane-head input {
  width: 100%;
  padding: 3px 8px;
  font-size: 12px;
  color: var(--akiba-chat-text);
  background: var(--akiba-chat-surface);
  border: 1px solid var(--akiba-chat-border);
  border-radius: 3px;
  outline: none;
}

.rows {
  flex: 1;
  overflow-y: auto;
}

.row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  font-size: 12px;
  color: var(--akiba-chat-text-muted);
  cursor: pointer;
  border-left: 2px solid transparent;
}

.row:hover {
  background: var(--vscode-list-hoverBackground, rgba(255, 255, 255, 0.05));
}

.row.selected {
  background: var(--vscode-list-activeSelectionBackground, rgba(127, 176, 255, 0.16));
  border-left-color: var(--vscode-focusBorder);
  color: var(--akiba-chat-text);
}

.row .id {
  flex: 0 0 auto;
  min-width: 28px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.row .divider {
  width: 1px;
  height: 12px;
  background: var(--akiba-chat-border);
}

.row .name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row .size {
  flex: 0 0 auto;
  font-size: 11px;
  opacity: 0.7;
}

.more {
  margin: 6px 8px;
  padding: 3px 8px;
  font-size: 12px;
  color: var(--akiba-chat-text);
  background: transparent;
  border: 1px solid var(--akiba-chat-border);
  border-radius: 3px;
  cursor: pointer;
}

.ctx {
  position: fixed;
  z-index: 40;
  min-width: 140px;
  padding: 4px 0;
  background: var(--akiba-chat-surface);
  border: 1px solid var(--akiba-chat-border);
  border-radius: 4px;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
}

.ctx-item {
  padding: 5px 12px;
  font-size: 12px;
  color: var(--akiba-chat-text);
  cursor: pointer;
}

.ctx-item:hover {
  background: var(--vscode-list-hoverBackground, rgba(255, 255, 255, 0.06));
}

.ctx-item.danger {
  color: var(--vscode-errorForeground, #ff8f8f);
}

.hint {
  padding: 8px 10px;
  font-size: 12px;
  color: var(--akiba-chat-text-muted);
}
</style>
