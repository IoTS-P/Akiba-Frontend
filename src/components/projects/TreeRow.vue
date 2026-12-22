<template>
  <div>
    <div
      class="row"
      :class="{ folder: entry.folder }"
      :style="{ paddingLeft: (depth * 12 + 16) + 'px' }"
      :draggable="!entry.folder"
      @click="activate"
      @dragstart="onDragStart"
      @dragover.prevent="onDragOver"
      @drop.prevent="onDrop"
      @contextmenu.prevent.stop="openMenu"
    >
      <span class="glyph">{{ entry.folder ? (expanded ? '▾' : '▸') : '·' }}</span>
      <span class="name" :title="entry.path">{{ entry.name }}</span>
      <span v-if="!entry.folder" class="size">{{ humanSize(entry.size) }}</span>
    </div>

    <div
      v-if="menu"
      ref="menuEl"
      class="ctx"
      :style="{ left: menuPos.x + 'px', top: menuPos.y + 'px' }"
      @click.stop
    >
      <template v-if="!entry.folder">
        <div class="ctx-item" @click="openWs">Open workspace</div>
        <div class="ctx-item" @click="copyUuid">Copy program UUID</div>
        <div class="ctx-sep"></div>
        <div class="ctx-item" @click="copyEntry(true)">Copy with workspace…</div>
        <div class="ctx-item" @click="copyEntry(false)">Copy without workspace…</div>
        <div class="ctx-item" @click="moveEntry">Move to…</div>
        <div class="ctx-sep"></div>
      </template>
      <div v-else class="ctx-item" @click="startDraft">New folder inside</div>
      <div class="ctx-item" @click="copyPath">Copy path</div>
      <div class="ctx-sep"></div>
      <div class="ctx-item danger" @click="remove">Delete</div>
    </div>

    <div v-if="draft.open" class="draft" :style="{ paddingLeft: ((depth + 1) * 12 + 16) + 'px' }">
      <input
        ref="draftInput"
        v-model="draft.name"
        class="draft-input"
        placeholder="Folder name"
        @keyup.enter="commitDraft"
        @keyup.esc="draft.open = false"
        @blur="commitDraft"
      />
    </div>

    <template v-if="entry.folder && expanded">
      <TreeRow
        v-for="child in children"
        :key="child.path"
        :project="project"
        :entry="child"
        :all="all"
        :depth="depth + 1"
        @open-workspace="$emit('open-workspace', $event)"
        @error="$emit('error', $event)"
        @changed="$emit('changed', $event)"
        @drop-import="$emit('drop-import', $event)"
        @place-binary="$emit('place-binary', $event)"
      />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref } from 'vue'
import { projectApi } from '@/services/api'
import { copyText } from '@/utils/clipboard'
import { pendingBinary } from '@/stores/pendingImport'

interface Entry {
  path: string
  name: string
  folder: boolean
  size: number
  programId?: string | null
}

const props = withDefaults(defineProps<{
  project: string
  entry: Entry
  all: Entry[]
  depth?: number
}>(), { depth: 0 })

const emit = defineEmits<{
  'open-workspace': [scope: { project: string; program: string }]
  changed: [project?: string]
  error: [message: string]
  'drop-import': [payload: { folder: string; event: DragEvent }]
  'place-binary': [folder: string]
}>()

const expanded = ref(false)
const menu = ref(false)
const menuPos = reactive({ x: 0, y: 0 })
const menuEl = ref<HTMLElement | null>(null)
/** A name is typed where the folder will appear, not into a dialog over the page. */
const draft = reactive({ open: false, name: '' })
const draftInput = ref<HTMLInputElement | null>(null)

async function openMenu(ev: MouseEvent) {
  menuPos.x = ev.clientX
  menuPos.y = ev.clientY
  menu.value = true
  await nextTick()
  const el = menuEl.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const pad = 8
  if (rect.right > window.innerWidth - pad)
    menuPos.x = Math.max(pad, window.innerWidth - rect.width - pad)
  if (rect.bottom > window.innerHeight - pad)
    menuPos.y = Math.max(pad, window.innerHeight - rect.height - pad)
}

/** Children come from the project's one tree response, not from a request per folder. */
const children = computed(() => {
  const prefix = props.entry.path.endsWith('/') ? props.entry.path : `${props.entry.path}/`
  return props.all
    .filter(e => e.path.startsWith(prefix) && !e.path.substring(prefix.length).includes('/'))
    .sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name))
})

function activate() {
  menu.value = false
  if (props.entry.folder) {
    // A binary waiting for a place takes the click; opening the folder is the other
    // meaning of clicking it, and it can wait until there is nothing to place.
    if (pendingBinary.value) {
      emit('place-binary', props.entry.path)
      return
    }
    expanded.value = !expanded.value
    return
  }
  emit('open-workspace', { project: props.project, program: props.entry.path })
}

function closeMenu() {
  menu.value = false
}

onMounted(() => window.addEventListener('click', closeMenu))
onUnmounted(() => window.removeEventListener('click', closeMenu))

function openWs() {
  menu.value = false
  emit('open-workspace', { project: props.project, program: props.entry.path })
}

/** Identifies a program dragged inside the tree; an OS file drag never carries it. */
const PROGRAM_MIME = 'application/x-akiba-program'

function onDragStart(ev: DragEvent) {
  if (props.entry.folder) return
  ev.dataTransfer?.setData(PROGRAM_MIME, JSON.stringify({ project: props.project, path: props.entry.path }))
  if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move'
}

const BINARY_MIME = 'application/x-akiba-binary'

function onDragOver(ev: DragEvent) {
  const types = ev.dataTransfer?.types
  if (!types) return
  if (types.includes(PROGRAM_MIME)) ev.dataTransfer!.dropEffect = 'move'
  else if (types.includes(BINARY_MIME)) ev.dataTransfer!.dropEffect = 'copy'
}

function onDrop(ev: DragEvent) {
  // Handled here and nowhere else: without this the same drop also reached the project
  // row and the empty tree around it, and one drag imported into several projects.
  ev.stopPropagation()
  // A drop lands where the row is: a folder takes it inside, a program takes it beside
  // itself — never at the root of a project the file already lives in.
  const cut = props.entry.path.lastIndexOf('/')
  const folder = props.entry.folder
    ? props.entry.path
    : cut >= 0 ? props.entry.path.slice(0, cut) : ''
  emit('drop-import', { folder, event: ev })
}

function humanSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

async function copyUuid() {
  menu.value = false
  if (props.entry.programId) await copyText(props.entry.programId)
}

async function copyPath() {
  menu.value = false
  await copyText(`${props.project}:${props.entry.path}`)
}

/**
 * Where a copy or a move should go.
 *
 * Asking for `project:/folder` in one field keeps this to one dialog; the project may be another
 * one, which is the whole reason copy is not limited to the current tree.
 */
function askDestination(verb: string): { project: string; folder: string } | null {
  const answer = window.prompt(
    `${verb} to (project:/folder — leave the folder empty for the project root)`,
    `${props.project}:`,
  )
  if (!answer) return null
  const [projectPart, ...rest] = answer.split(':')
  const project = projectPart.trim() || props.project
  const raw = rest.join(':').trim()
  // The project root is the empty folder, not "/": Ghidra has folders, not a root record.
  return { project, folder: raw === '/' ? '' : raw }
}

async function copyEntry(withWorkspace: boolean) {
  menu.value = false
  const dest = askDestination('Copy')
  if (!dest) return
  try {
    await projectApi.transferEntry(dest.project, {
      fromProject: props.project,
      path: props.entry.path,
      targetFolder: dest.folder,
      move: false,
      withWorkspace,
    } as any)
    emit('changed', dest.project)
  } catch (e: any) {
    emit('error', e?.response?.data?.error || 'Copy failed.')
  }
}

async function moveEntry() {
  menu.value = false
  const dest = askDestination('Move')
  if (!dest) return
  try {
    if (dest.project === props.project) {
      await projectApi.moveEntry(props.project, props.entry.path, dest.folder)
    } else {
      await projectApi.transferEntry(dest.project, {
        fromProject: props.project,
        path: props.entry.path,
        targetFolder: dest.folder,
        move: true,
      } as any)
    }
    emit('changed', dest.project)
  } catch (e: any) {
    emit('error', e?.response?.data?.error || 'Move failed.')
  }
}

function startDraft() {
  menu.value = false
  // The draft row sits inside the folder, so the folder has to be open for it to show.
  expanded.value = true
  draft.open = true
  draft.name = ''
  nextTick(() => draftInput.value?.focus())
}

async function commitDraft() {
  const name = draft.name.trim()
  if (!draft.open || !name) {
    draft.open = false
    return
  }
  draft.open = false
  try {
    await projectApi.createFolder(props.project, props.entry.path, name)
    emit('changed')
  } catch (e: any) {
    emit('error', e?.response?.data?.error || 'Could not create the folder.')
  }
}

async function remove() {
  menu.value = false
  if (!window.confirm(`Delete ${props.entry.name}? Its workspace will be deleted too.`)) return
  try {
    await projectApi.deleteEntry(props.project, props.entry.path)
    // The workspace panel can be showing this program; nothing it polls would tell it
    // the program is gone, so the delete says so directly.
    window.dispatchEvent(new CustomEvent('akiba:project-entry-deleted', {
      detail: { project: props.project, path: props.entry.path, folder: props.entry.folder },
    }))
    emit('changed')
  } catch (e: any) {
    emit('error', e?.response?.data?.error || 'Delete failed.')
  }
}
</script>

<style scoped>
/* A name typed in a row of the tree, the way an editor adds a folder. */
.draft {
  padding: 2px 8px 2px 0;
}

.draft-input {
  width: calc(100% - 8px);
  padding: 2px 6px;
  font-size: 12px;
  color: var(--akiba-chat-text);
  background: var(--akiba-chat-surface);
  border: 1px solid var(--vscode-focusBorder);
  border-radius: 3px;
  outline: none;
}
.row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  font-size: 12px;
  color: var(--akiba-chat-text-muted);
  cursor: pointer;
}

.row:hover {
  background: var(--akiba-chat-hover);
  color: var(--vscode-editor-foreground);
}

.glyph {
  width: 10px;
  color: var(--akiba-chat-text-faint);
}

.name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.size {
  color: var(--akiba-chat-text-faint);
  font-size: 11px;
}

.ctx {
  position: fixed;
  z-index: 60;
  margin-left: 24px;
  padding: 4px 0;
  min-width: 190px;
  background: var(--vscode-editorWidget-background);
  border: 1px solid var(--vscode-panel-border);
  border-radius: var(--akiba-radius-sm);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
  font-size: 12px;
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
</style>
