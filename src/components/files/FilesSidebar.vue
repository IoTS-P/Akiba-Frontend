<template>
  <div
    class="files-sidebar"
    :class="{ dropping: dragging }"
    @dragover.prevent="onDragOver"
    @dragleave="onDragLeave"
    @drop.prevent="onDropFiles"
  >
    <div class="search-row">
      <input v-model="query" type="search" placeholder="Search files…" aria-label="Search files" @input="onSearch" />
    </div>

    <div class="list" @contextmenu.self.prevent="openBlankMenu($event)">
      <div v-if="dragging" class="hint drop-hint">Drop to import</div>
      <div v-else-if="loading && !files.length" class="hint">Loading…</div>
      <div v-else-if="!files.length" class="hint">
        No files yet. Drop files here or right-click to import.
      </div>

      <div
        v-for="f in files"
        :key="f.id"
        class="row"
        :class="{ selected: selectedId === f.id }"
        :title="f.name"
        draggable="true"
        @click="select(f)"
        @dblclick="$emit('open', f.id, f.name)"
        @dragstart="onDragStart($event, f)"
        @contextmenu.prevent="openFileMenu($event, f)"
      >
        <span class="id">{{ f.id }}</span>
        <span class="divider"></span>
        <span class="name">{{ f.name }}</span>
      </div>

      <button v-if="hasMore && !query" class="more" @click="loadMore">Load more</button>
    </div>

    <div
      v-if="menu.show"
      class="ctx"
      :style="{ left: menu.x + 'px', top: menu.y + 'px' }"
    >
      <template v-if="menu.kind === 'blank'">
        <div class="ctx-item" @click="pickFiles">Import files…</div>
      </template>
      <template v-else-if="menu.kind === 'file'">
        <div class="ctx-item has-sub" @mouseenter="loadProjects">Add to project ▸</div>
        <div class="ctx-sep"></div>
        <div class="ctx-item danger" @click="remove">Delete file</div>
      </template>
      <template v-else>
        <div class="ctx-item danger" @click="remove">Delete file</div>
      </template>
    </div>

    <!-- The projects, one level to the right of the item that asked for them. -->
    <div
      v-if="menu.show && menu.kind === 'file' && submenu.open"
      class="ctx ctx-sub"
      :style="{ left: (menu.x + 168) + 'px', top: menu.y + 'px' }"
    >
      <div v-if="submenu.loading" class="ctx-empty">Loading…</div>
      <div v-else-if="!projects.length" class="ctx-empty">No projects yet.</div>
      <div
        v-for="p in projects"
        :key="p.name"
        class="ctx-item"
        :title="`Add ${menu.file?.name ?? ''} to ${p.name}`"
        @click="attachToRoot(p.name)"
      >{{ p.name }}</div>
    </div>

    <div v-if="flash" class="hint ok">{{ flash }}</div>
    <div v-if="error" class="hint error">{{ error }}</div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { fileApi, projectApi, type FileEntry } from '@/services/api'
import { selectedFile, selectFile, filesVersion, markFilesChanged } from '@/stores/fileSelection'
import { begin, finish } from '@/stores/notices'
import { importFiles } from '@/services/fileImport'
import { useFileDrop } from '@/composables/useFileDrop'

defineEmits<{ open: [id: number, name: string] }>()

const PAGE = 50

const files = ref<FileEntry[]>([])
const query = ref('')
const loading = ref(false)
const hasMore = ref(false)
const error = ref('')
/** A short confirmation after a file is placed; the tree is in another activity. */
const flash = ref('')

/** Selection lives in a store: the list is here, the record is in the page. */
const selectedId = computed(() => selectedFile.value?.id ?? null)

const projects = ref<{ name: string }[]>([])
const submenu = reactive({ open: false, loading: false })

const menu = reactive({
  show: false,
  x: 0,
  y: 0,
  kind: 'file' as 'file' | 'value' | 'blank',
  file: null as FileEntry | null,
  value: '' as string,
})

/** The daemon cuts long cells and sends the real length beside the prefix. */
/**
 * Attaching a file to a project, without dragging.
 *
 * A drag cannot cross activities — the sidebar that holds the file is replaced by the one
 * that holds the target — so the same move is offered as two clicks: pick a project, then
 * the folder inside it.
 */
/** Read the project list when the pointer reaches the item, not before. */
async function loadProjects() {
  if (submenu.open || submenu.loading) return
  submenu.loading = true
  submenu.open = true
  try {
    const { data } = await projectApi.list()
    projects.value = (data.projects ?? []).map(p => ({ name: p.name }))
  } catch {
    error.value = 'Could not read the project list.'
    submenu.open = false
  } finally {
    submenu.loading = false
  }
}

/** A file already has an id, so this attaches it to the project rather than importing it. */
async function attachToRoot(project: string) {
  const file = menu.file
  submenu.open = false
  menu.show = false
  if (!file) return
  const id = file.id
  const name = file.name
  error.value = ''
  flash.value = ''
  try {
    await importOrAsk({ id, name }, project, '')
    flash.value = `${name} added to ${project}`
    window.setTimeout(() => (flash.value = ''), 3000)
  } catch (e: any) {
    const message =
      e?.response?.data?.error || e?.message || 'Could not add the file to that project.'
    error.value =
      typeof message === 'string' && message.includes('already') ? message : explainImportFailure(message, project)
  }
}

/**
 * Imports one file into a project, offering raw data when nothing in the file
 * says what it is (the imported file has no language recorded yet).
 *
 * The reader decides: a decoded-as-data program is still a program, but it is
 * not the analysis they may have wanted, so it is a question rather than a
 * silent fallback. Mirrors the project tree's flow so every entry point behaves
 * the same.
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
        `on the Files page.`,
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

function explainImportFailure(message: string, project: string): string {
  if (message.includes('No load spec found')) {
    return `Could not identify the format of the file, so it was not added to ${project}. ` +
      `Set its arch and format on the Files page, then try again.`
  }
  return message
}

/** A file is imported into a project by dragging its row there. */
function onDragStart(ev: DragEvent, f: FileEntry) {
  ev.dataTransfer?.setData('application/x-akiba-binary', JSON.stringify({ id: f.id, name: f.name }))
  if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'copy'
}

/** The list's empty space is where importing lives; the page beside it stays empty. */
function openBlankMenu(ev: MouseEvent) {
  menu.kind = 'blank'
  menu.show = true
  menu.x = ev.clientX
  menu.y = ev.clientY
}

/**
 * Import binaries into the store without naming a project.
 *
 * The file gets its id here; attaching it to a project is a separate step (drag it onto
 * the project tree), which is also what the import pipeline does internally.
 */
function pickFiles() {
  menu.show = false
  const input = document.createElement('input')
  input.type = 'file'
  input.multiple = true
  input.onchange = async () => {
    const picked = [...(input.files ?? [])]
    if (!picked.length) return
    error.value = ''
    loading.value = true
    const message = await importFiles(picked)
    if (message) error.value = message
    else await load(0)
    loading.value = false
  }
  input.click()
}

/** The sidebar is a drop target too: a file may be dropped on the list, not only picked. */
const { dragging, onDragOver, onDragLeave, onDrop: onDropFiles } = useFileDrop(async (picked) => {
  const message = await importFiles(picked)
  if (message) error.value = message
  else await load(0)
})

async function load(offset = 0) {
  loading.value = true
  error.value = ''
  try {
    const { data } = await fileApi.list(offset, PAGE)
    const rows = [...(data.files ?? [])].sort((a, b) => a.id - b.id)
    files.value = offset === 0 ? rows : [...files.value, ...rows]
    hasMore.value = files.value.length < (data.total ?? 0)
  } catch {
    error.value = 'Could not load files.'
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
    try {
      const { data } = await fileApi.search(q)
      files.value = data.files as unknown as FileEntry[]
      hasMore.value = false
    } catch {
      error.value = 'Search failed.'
    }
  }, 250)
}

/** The page shows the record; the sidebar only says which file it is. */
function select(file: FileEntry) {
  selectFile({ id: file.id, name: file.name })
}

function openFileMenu(ev: MouseEvent, file: FileEntry) {
  menu.show = true
  menu.kind = 'file'
  menu.x = ev.clientX
  menu.y = ev.clientY
  menu.file = file
}

function closeMenu() {
  menu.show = false
}

async function remove() {
  const file = menu.file
  menu.show = false
  if (!file) return
  if (!window.confirm(`Delete ${file.name}? Projects using it will lose the binary.`)) return
  const notice = begin(`Deleting ${file.name}`)
  try {
    await fileApi.delete([file.id])
    files.value = files.value.filter(f => f.id !== file.id)
    finish(notice, 'ok', `${file.name} deleted`)
    markFilesChanged()
    if (selectedId.value === file.id) {
      selectFile({ id: -1, name: '' })
      selectedFile.value = null
    }
  } catch (e: any) {
    error.value = 'Delete failed.'
    finish(notice, 'error', `${file.name}: ${e?.response?.data?.error || 'delete failed'}`)
  }
}

// Another list (the Files page) may have deleted or imported something.
watch(filesVersion, () => void load(0))

onMounted(() => {
  void load(0)
  window.addEventListener('click', closeMenu)
})
onUnmounted(() => window.removeEventListener('click', closeMenu))
</script>

<style scoped>
.drop-hint {
  margin: 8px;
  padding: 12px;
  border: 1px dashed var(--vscode-focusBorder, #7fb0ff);
  border-radius: 6px;
  color: var(--vscode-descriptionForeground, #9aa3b8);
}

.files-sidebar.dropping {
  outline: 1px dashed var(--vscode-focusBorder, #7fb0ff);
  outline-offset: -4px;
}

.files-sidebar {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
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

.list {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding-bottom: 4px;
}

.row {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 2px 10px;
  font-size: 12px;
  cursor: default;
}

.row:hover {
  background: var(--vscode-list-hoverBackground, rgba(255, 255, 255, 0.05));
}

.row.selected {
  background: var(--vscode-focusBorder);
  color: #fff;
}

.row.selected .id {
  color: rgba(255, 255, 255, 0.75);
}

.row .id {
  flex: 0 0 auto;
  color: var(--akiba-chat-text-faint);
  font-variant-numeric: tabular-nums;
}

.row .divider {
  flex: 0 0 auto;
  width: 1px;
  height: 11px;
  background: var(--vscode-panel-border);
}

.row .name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.more {
  margin: 6px 10px;
  font-size: 12px;
}

.detail {
  flex: 0 1 auto;
  max-height: 52%;
  overflow: auto;
  border-top: 1px solid var(--vscode-panel-border);
  padding: 8px 10px 10px;
}

.detail-name {
  font-size: 12px;
  font-weight: 600;
  margin-bottom: 6px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--vscode-editor-foreground);
}

.table-block {
  margin-bottom: 6px;
}

.table-block > summary {
  cursor: pointer;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--vscode-descriptionForeground);
  padding: 2px 0;
}

.table-count {
  margin-left: 6px;
  opacity: 0.7;
}

.row-block {
  border-left: 1px solid var(--vscode-panel-border);
  padding-left: 8px;
  margin: 2px 0 6px;
}

.field {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 1px 0;
  font-size: 12px;
  min-height: 17px;
}

.field .label {
  flex: 0 0 132px;
  color: var(--vscode-descriptionForeground);
}

/* The column type is part of the value's meaning: a date is not a string. */
.field .type {
  display: block;
  font-size: 10px;
  opacity: 0.55;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.field .value {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--vscode-editor-foreground);
}

.field .value.editable {
  cursor: text;
  border-bottom: 1px dashed transparent;
}

.field .value.editable:hover {
  border-bottom-color: var(--vscode-focusBorder);
}

.field .value.long {
  color: var(--akiba-chat-text-faint);
}

.field .length {
  color: var(--akiba-chat-text-faint);
  font-variant-numeric: tabular-nums;
}

.edit-input {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 12px;
  padding: 1px 4px;
  background: var(--vscode-input-background);
  color: var(--vscode-editor-foreground);
  border: 1px solid var(--vscode-focusBorder);
  border-radius: 2px;
  outline: none;
}

.ctx {
  position: fixed;
  z-index: 60;
  padding: 4px 0;
  min-width: 150px;
  background: var(--vscode-editorWidget-background);
  border: 1px solid var(--vscode-panel-border);
  border-radius: var(--akiba-radius-sm);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
  font-size: 12px;
  color: var(--vscode-editor-foreground);
}

.ctx-item.has-sub::after {
  content: '';
  display: inline-block;
  width: 0;
}

.ctx-sub {
  /* One level to the right of the parent menu, over whatever is behind it. */
  position: fixed;
  z-index: 60;
  min-width: 150px;
  max-height: 60vh;
  overflow-y: auto;
}

.ctx-label {
  padding: 4px 10px;
  font-size: 11px;
  color: var(--akiba-chat-text-muted);
  border-bottom: 1px solid var(--akiba-chat-border);
  margin-bottom: 2px;
}

.ctx-empty {
  padding: 4px 10px;
  font-size: 12px;
  color: var(--akiba-chat-text-muted);
}

.folder-item {
  font-family: var(--akiba-mono, monospace);
  font-size: 11px;
}

.hint.ok {
  color: var(--vscode-testing-iconPassed, #8bd18b);
}

.ctx-item {
  padding: 5px 12px;
  cursor: pointer;
}

.ctx-item:hover {
  background: var(--vscode-focusBorder);
  color: #fff;
}

.ctx-item.danger {
  color: var(--akiba-danger-text);
}

.hint {
  padding: 8px 12px;
  font-size: 12px;
  color: var(--akiba-chat-text-faint);
}

.hint.error {
  color: var(--akiba-danger-text);
}
</style>
