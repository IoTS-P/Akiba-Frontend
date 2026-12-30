<template>
  <div class="workspace-panel" @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="onDrop">
    <div class="panel-header">
      <span class="panel-title">Workspace</span>
      <span v-if="scope.kind === 'session' && shares.length" class="share-count">
        Shared with {{ shares.length }}
      </span>
      <button class="icon-btn" title="New file" @click="startDraft('file')">＋</button>
      <button class="icon-btn" title="Refresh" @click="refresh">↻</button>
      <button class="close-btn" title="Close workspace" @click="$emit('close')">×</button>
    </div>

    <div class="panel-body" :class="{ dragging }" @contextmenu.self.prevent="blankMenu($event)">
      <div v-if="draft.kind" class="draft">
        <input
          ref="draftInput"
          v-model="draft.name"
          class="draft-input"
          :placeholder="draft.kind === 'file' ? 'File name' : 'Folder name'"
          @keyup.enter="commitDraft"
          @keyup.esc="draft.kind = ''"
          @blur="commitDraft"
        />
      </div>

      <div v-if="error" class="hint error">{{ error }}</div>
      <div v-else-if="!tree.length" class="hint">Empty workspace. Drop files here to upload.</div>

      <TreeNode
        v-for="entry in tree"
        :key="entry.path"
        :entry="entry"
        :scope="scope"
        :refresh-key="refreshKey"
        @open-file="$emit('openFile', $event)"
        @changed="onChildChanged"
        @error="error = $event"
      />
    </div>

    <div v-if="scope.kind === 'session'" class="share-section">
      <div class="share-divider"></div>
      <div v-if="!shares.length && !adding" class="share-empty" @click="beginAdd">
        Share this workspace…
      </div>
      <template v-else>
        <div v-for="s in shares" :key="s.targetSessionId" class="share-row">
          <span class="share-name" :title="shareTitle(s)">{{ shareLabel(s) }}</span>
          <label class="share-perm" title="Read only">
            <input
              type="radio"
              :name="`share-${s.targetSessionId}`"
              :checked="s.permission === 'r'"
              :disabled="shareBusy"
              @change="changePermission(s, 'r')"
            />
            R
          </label>
          <label class="share-perm" title="Read / write">
            <input
              type="radio"
              :name="`share-${s.targetSessionId}`"
              :checked="s.permission === 'rw'"
              :disabled="shareBusy"
              @change="changePermission(s, 'rw')"
            />
            RW
          </label>
          <button
            class="share-remove"
            title="Remove sharing"
            aria-label="Remove sharing"
            :disabled="shareBusy"
            @click="removeShare(s)"
          >×</button>
        </div>

        <div v-if="adding" class="share-add-row">
          <select v-model="newTarget" class="share-select" :disabled="shareBusy || !targets.length">
            <option value="" disabled>{{ targets.length ? 'Select a session…' : 'No other sessions' }}</option>
            <option v-for="s in targets" :key="s.sessionId" :value="s.sessionId">
              {{ targetLabel(s) }}
            </option>
          </select>
          <button class="share-action" :disabled="!newTarget || shareBusy" @click="addShare">Share</button>
          <button class="share-action" :disabled="shareBusy" @click="adding = false">Cancel</button>
        </div>
        <div v-else class="share-add" @click="beginAdd">＋ Add</div>
      </template>
    </div>

    <div
      v-if="ctx.show"
      class="ctx"
      :style="{ left: ctx.x + 'px', top: ctx.y + 'px' }"
      @click.self="ctx.show = false"
    >
      <div class="ctx-item" @click="startDraft('file')">New file…</div>
      <div class="ctx-item" @click="startDraft('folder')">New folder…</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import TreeNode from '@/components/workspace/TreeNode.vue'
import { agentApi } from '@/services/api'
import { workspaceApi, type WorkspaceEntry, type WorkspaceScope, type WorkspaceShare } from '@/services/workspace'
import { uploadDropped } from '@/services/workspaceUpload'
import type { AgentSession } from '@/types'

const props = defineProps<{ scope: WorkspaceScope }>()
defineEmits<{ close: []; openFile: [path: string] }>()

const tree = ref<WorkspaceEntry[]>([])
const refreshKey = ref(0)
const error = ref('')
const dragging = ref(false)
const ctx = reactive({ show: false, x: 0, y: 0 })

const shares = ref<WorkspaceShare[]>([])
const adding = ref(false)
const targetSessions = ref<AgentSession[]>([])
const newTarget = ref('')
const shareBusy = ref(false)

const sessionId = computed(() => (props.scope.kind === 'session' ? props.scope.sessionId : null))
const targets = computed(() => targetSessions.value.filter(
  s => s.sessionId !== sessionId.value && !shares.value.some(sh => sh.targetSessionId === s.sessionId),
))

function shortId(id: string): string {
  return id.slice(0, 8)
}

function shareLabel(s: WorkspaceShare): string {
  return s.targetSessionName || shortId(s.targetSessionId)
}

function shareTitle(s: WorkspaceShare): string {
  return `${shareLabel(s)} · ${s.targetSessionId} · ${s.permission === 'rw' ? 'Read / write' : 'Read only'}`
}

function targetLabel(s: AgentSession): string {
  const name = s.sessionName || shortId(s.sessionId)
  return s.projectName ? `${name} · ${s.projectName}` : name
}

async function loadShares() {
  const id = sessionId.value
  if (!id) {
    shares.value = []
    return
  }
  try {
    const { data } = await workspaceApi.shares(id)
    shares.value = data.shares || []
  } catch (e: any) {
    error.value = e?.response?.data?.error || 'Could not read workspace sharing.'
  }
}

async function beginAdd() {
  error.value = ''
  newTarget.value = ''
  adding.value = true
  try {
    const { data } = await agentApi.listSessions(200, 0, 'ALL')
    targetSessions.value = data.sessions || []
    if (!targets.value.length) {
      error.value = 'No other sessions are available to share with.'
    }
  } catch (e: any) {
    targetSessions.value = []
    error.value = e?.response?.data?.error || 'Could not load sessions.'
  }
}

async function addShare() {
  const id = sessionId.value
  if (!id || !newTarget.value || shareBusy.value) return
  shareBusy.value = true
  try {
    await workspaceApi.share(id, newTarget.value, 'r')
    adding.value = false
    newTarget.value = ''
    await loadShares()
  } catch (e: any) {
    error.value = e?.response?.data?.error || 'Could not share this workspace.'
  } finally {
    shareBusy.value = false
  }
}

async function changePermission(share: WorkspaceShare, permission: 'r' | 'rw') {
  const id = sessionId.value
  if (!id || shareBusy.value || share.permission === permission) return
  shareBusy.value = true
  try {
    await workspaceApi.setSharePermission(id, share.targetSessionId, permission)
    share.permission = permission
  } catch (e: any) {
    error.value = e?.response?.data?.error || 'Could not change sharing permission.'
    await loadShares()
  } finally {
    shareBusy.value = false
  }
}

async function removeShare(share: WorkspaceShare) {
  const id = sessionId.value
  if (!id || shareBusy.value) return
  shareBusy.value = true
  try {
    await workspaceApi.removeShare(id, share.targetSessionId)
    await loadShares()
  } catch (e: any) {
    error.value = e?.response?.data?.error || 'Could not remove sharing.'
  } finally {
    shareBusy.value = false
  }
}

async function refresh() {
  await Promise.all([load(''), loadShares()])
}

function blankMenu(ev: MouseEvent) {
  ctx.show = true
  ctx.x = ev.clientX
  ctx.y = ev.clientY
}

function closeMenu() {
  ctx.show = false
}

const draft = reactive({ kind: '' as '' | 'file' | 'folder', name: '' })
const draftInput = ref<HTMLInputElement | null>(null)

/** Typed in place, like an editor: a dialog in the middle of the screen breaks the flow. */
function startDraft(kind: 'file' | 'folder') {
  ctx.show = false
  draft.kind = kind
  draft.name = ''
  nextTick(() => draftInput.value?.focus())
}

async function commitDraft() {
  const kind = draft.kind
  const name = draft.name.trim()
  if (!kind || !name) {
    draft.kind = ''
    return
  }
  draft.kind = ''
  try {
    if (kind === 'folder') await workspaceApi.createDirectory(props.scope, name)
    else await workspaceApi.writeFile(props.scope, name, '')
    await load('')
  } catch (e: any) {
    error.value = e?.response?.data?.error || 'Could not create the entry.'
  }
}

async function load(path: string) {
  error.value = ''
  try {
    const { data } = await workspaceApi.tree(props.scope, path)
    if (path) return
    tree.value = data.entries
    refreshKey.value += 1
  } catch (e: any) {
    error.value = e?.response?.data?.error || 'Could not read the workspace.'
  }
}

/** Dropping onto the panel uploads into the root; a directory row stops the event itself. */
async function onDrop(ev: DragEvent) {
  dragging.value = false
  const outcome = await uploadDropped(props.scope, '', ev)
  await load('')
  if (outcome.error) error.value = outcome.error
}

/** A child uploaded or removed something; refresh the root and every expanded folder. */
function onChildChanged() {
  dragging.value = false
  void load('')
}

watch(() => props.scope, () => {
  adding.value = false
  newTarget.value = ''
  void load('')
  void loadShares()
}, { deep: true })
onMounted(() => {
  void load('')
  void loadShares()
  window.addEventListener('click', closeMenu)
})
onUnmounted(() => window.removeEventListener('click', closeMenu))
</script>

<style scoped>
.workspace-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  border-top: 1px solid var(--vscode-panel-border);
  background: var(--akiba-chat-surface);
}

.panel-header {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-bottom: 1px solid var(--vscode-panel-border);
}

.panel-title {
  flex: 1;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--vscode-descriptionForeground);
}

.share-count {
  flex: 0 0 auto;
  margin-right: 4px;
  font-size: 11px;
  color: var(--vscode-descriptionForeground);
  white-space: nowrap;
}

.share-section {
  flex: 0 0 auto;
  max-height: 42%;
  overflow-y: auto;
  padding-bottom: 4px;
  font-size: 12px;
  color: var(--vscode-editor-foreground);
}

.share-divider {
  border-top: 1px solid var(--vscode-panel-border);
  margin: 0 0 4px;
}

.share-empty,
.share-add {
  padding: 4px 10px;
  color: var(--akiba-chat-text-faint);
  cursor: pointer;
  user-select: none;
}

.share-empty:hover,
.share-add:hover {
  color: var(--vscode-editor-foreground);
  background: var(--vscode-list-hoverBackground);
}

.share-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 8px 2px 10px;
  min-height: 22px;
}

.share-row:hover {
  background: var(--vscode-list-hoverBackground);
}

.share-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.share-perm {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 11px;
  color: var(--vscode-descriptionForeground);
  cursor: pointer;
  white-space: nowrap;
}

.share-perm input {
  margin: 0;
  accent-color: var(--vscode-focusBorder);
}

.share-remove {
  border: none;
  background: transparent;
  padding: 0 4px;
  color: var(--akiba-chat-text-faint);
  cursor: pointer;
  font-size: 14px;
  line-height: 1;
}

.share-remove:hover {
  color: var(--vscode-errorForeground, var(--akiba-danger-text));
}

.share-add-row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px 3px 10px;
}

.share-select {
  flex: 1;
  min-width: 0;
  height: 26px;
  box-sizing: border-box;
  padding: 0 4px;
  font-size: 12px;
  line-height: 20px;
  background: var(--vscode-input-background);
  color: var(--vscode-editor-foreground);
  border: 1px solid var(--vscode-input-border, var(--vscode-panel-border));
  border-radius: 2px;
}

.share-action {
  border: 1px solid var(--vscode-panel-border);
  border-radius: 2px;
  background: var(--vscode-button-background);
  color: var(--vscode-button-foreground);
  font-size: 11px;
  padding: 2px 6px;
  cursor: pointer;
}

.share-action:disabled {
  opacity: 0.5;
  cursor: default;
}

.share-action:not(:disabled):hover {
  background: var(--vscode-button-hoverBackground);
}

.icon-btn,
.close-btn {
  background: transparent;
  border: none;
  color: var(--akiba-chat-text-faint);
  cursor: pointer;
  font-size: 13px;
  line-height: 1;
}

.icon-btn:hover,
.close-btn:hover {
  color: var(--vscode-editor-foreground);
}

.panel-body {
  flex: 1;
  overflow: auto;
  padding: 4px 0;
}

.panel-body.dragging {
  outline: 1px dashed var(--vscode-focusBorder);
  outline-offset: -4px;
}

.ctx {
  position: fixed;
  z-index: 60;
  padding: 4px 0;
  min-width: 170px;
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

.draft {
  padding: 2px 10px 4px;
}

.draft-input {
  width: 100%;
  box-sizing: border-box;
  padding: 1px 4px;
  font-size: 12px;
  background: var(--vscode-input-background);
  color: var(--vscode-editor-foreground);
  border: 1px solid var(--vscode-focusBorder);
  border-radius: 2px;
  outline: none;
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
