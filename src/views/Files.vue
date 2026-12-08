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

    <section class="pane record-pane">
      <FileRecordPanel
        :file-id="selectedFile?.id ?? null"
        :file-name="selectedFile?.name ?? ''"
      />
    </section>
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import FileRecordPanel from '@/components/files/FileRecordPanel.vue'
import { fileApi, type FileEntry } from '@/services/api'
import { selectedFile, selectFile, filesVersion, markFilesChanged } from '@/stores/fileSelection'
import { begin, finish } from '@/stores/notices'
import { carriesFiles, importFiles } from '@/services/fileImport'

const PAGE = 50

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

const dragging = ref(false)

/**
 * Files arrive here by being dropped from the desktop. Rows dragged inside the app
 * carry their own type instead, so they never reach this path.
 */
function onDragOver(ev: DragEvent) {
  if (!carriesFiles(ev)) return
  dragging.value = true
  if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy'
}

function onDragLeave(ev: DragEvent) {
  // Moving over a child element fires dragleave too; only a real exit clears the hint.
  if (ev.currentTarget === ev.target) dragging.value = false
}

async function onDropFiles(ev: DragEvent) {
  dragging.value = false
  if (!carriesFiles(ev)) return
  const picked = Array.from(ev.dataTransfer?.files ?? [])
  // The notice bar reports the outcome; this pane only has to reload.
  await importFiles(picked)
  await load(0)
}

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
