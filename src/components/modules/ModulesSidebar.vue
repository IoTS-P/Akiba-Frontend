<template>
  <div class="modules-sidebar" @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="upload">
    <div class="search-row">
      <input v-model="query" type="search" placeholder="Search modules…" aria-label="Search modules" />
    </div>

    <div class="list" :class="{ dragging }">
      <div v-if="!modules.length" class="hint">
        No modules yet. Drop a module jar here to install one.
      </div>
      <div
        v-for="m in visible"
        :key="keyOf(m)"
        class="row"
        :class="{ 'has-issues': hasIssues(m), selected: selectedKey === keyOf(m) }"
        :title="m.jarFileName"
        @click="select(m)"
        @contextmenu.prevent="menu($event, m)"
      >
        <span class="name">{{ m.mainClassName }}</span>
        <span class="version">{{ m.version || m.owner || '' }}</span>
      </div>
    </div>

    <div
      class="splitter"
      :class="{ dragging: resizing }"
      role="separator"
      aria-orientation="horizontal"
      title="Drag to resize details"
      @mousedown.prevent="startResize"
    ></div>

    <section class="details" :style="{ height: detailsHeight + 'px' }" aria-label="Module details">
      <template v-if="selected">
        <div class="details-head">
          <div class="details-title">
            <span class="details-name" :title="selected.mainClassName">{{ selected.mainClassName }}</span>
            <span class="badge" :class="{ bad: hasIssues(selected) }">
              {{ hasIssues(selected) ? `${issuesOf(selected).length} issue${issuesOf(selected).length === 1 ? '' : 's'}` : 'OK' }}
            </span>
          </div>
          <div class="details-meta">
            {{ selected.jarFileName
            }}<template v-if="selected.owner"> · {{ selected.owner }}</template
            ><template v-if="selected.version"> · v{{ selected.version }}</template>
          </div>
        </div>

        <div class="details-body">
          <div class="detail-section">
            <div class="section-label">Issues</div>
            <ul v-if="issuesOf(selected).length" class="issue-list">
              <li v-for="(issue, index) in issuesOf(selected)" :key="index" class="issue">
                <span class="issue-type">{{ issueLabel(issue.type) }}</span>
                <span class="issue-message">{{ issue.message }}</span>
              </li>
            </ul>
            <div v-else class="empty-line ok-line">No dependency issues detected.</div>
          </div>

          <div class="detail-section">
            <div class="section-label">Dependencies</div>
            <div v-if="!dependenciesOf(selected).length" class="empty-line">None</div>
            <div v-else class="chip-list">
              <button
                v-for="dep in dependenciesOf(selected)"
                :key="dep"
                class="dep-chip"
                :class="{ missing: !moduleByClass.has(dep) }"
                :disabled="!moduleByClass.has(dep)"
                :title="dep"
                @click="selectByClass(dep)"
              >
                {{ dep }}
              </button>
            </div>
          </div>

          <div class="detail-section">
            <div class="section-label">Dependents</div>
            <div v-if="!dependentsOf(selected).length" class="empty-line">None</div>
            <div v-else class="chip-list">
              <button
                v-for="dep in dependentsOf(selected)"
                :key="dep"
                class="dep-chip"
                :disabled="!moduleByClass.has(dep)"
                :title="dep"
                @click="selectByClass(dep)"
              >
                {{ dep }}
              </button>
            </div>
          </div>
        </div>
      </template>
      <div v-else class="hint">Select a module to see its dependencies and issues.</div>
    </section>

    <div
      v-if="ctx.show"
      class="ctx"
      :style="{ left: ctx.x + 'px', top: ctx.y + 'px' }"
      @click.self="ctx.show = false"
    >
      <div v-if="ctx.module && hasIssues(ctx.module)" class="ctx-item" @click.stop="showIssueDetails">
        Show issue details
      </div>
      <div class="ctx-item danger" @click.stop="remove">Delete module</div>
    </div>

    <div v-if="error" class="hint error">{{ error }}</div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { moduleApi, type ModuleEntry } from '@/services/api'
import { begin, finish, update } from '@/stores/notices'

const DETAILS_HEIGHT_KEY = 'akiba.modules.detailsHeight'

const modules = ref<ModuleEntry[]>([])
const query = ref('')
const error = ref('')
const dragging = ref(false)
const selectedKey = ref<string | null>(null)
const detailsHeight = ref(readDetailsHeight())
const resizing = ref(false)
const ctx = reactive({ show: false, x: 0, y: 0, module: null as ModuleEntry | null })

let resizeStartY = 0
let resizeStartHeight = 0

function keyOf(m: ModuleEntry): string {
  return `${m.owner ?? 'public'}:${m.jarFileName}`
}

const selected = computed(() => {
  if (!selectedKey.value) return null
  return modules.value.find((m) => keyOf(m) === selectedKey.value) ?? null
})

const moduleByClass = computed(() => {
  const map = new Map<string, ModuleEntry>()
  for (const m of modules.value) map.set(m.mainClassName, m)
  return map
})

const visible = computed(() => {
  const q = query.value.trim().toLowerCase()
  return q ? modules.value.filter((m: ModuleEntry) => m.mainClassName.toLowerCase().includes(q)) : modules.value
})

function issuesOf(m: ModuleEntry | null | undefined) {
  return m?.issues ?? []
}

function dependenciesOf(m: ModuleEntry | null | undefined): string[] {
  return m?.dependencies ?? []
}

function dependentsOf(m: ModuleEntry | null | undefined): string[] {
  return m?.dependents ?? []
}

function hasIssues(m: ModuleEntry | null | undefined): boolean {
  return issuesOf(m).length > 0
}

function issueLabel(type: string): string {
  if (type === 'missing-dependency') return 'Missing dependency'
  if (type === 'dependency-broken') return 'Broken dependency'
  return type.replace(/-/g, ' ')
}

function readDetailsHeight(): number {
  const stored = Number(window.localStorage.getItem(DETAILS_HEIGHT_KEY))
  return Number.isFinite(stored) && stored >= 140 ? stored : 220
}

function select(m: ModuleEntry) {
  selectedKey.value = keyOf(m)
}

function selectByClass(className: string) {
  const m = moduleByClass.value.get(className)
  if (m) select(m)
}

async function load() {
  try {
    const { data } = await moduleApi.list()
    modules.value = data.modules ?? []
    error.value = ''
    if (selectedKey.value && !modules.value.some((m) => keyOf(m) === selectedKey.value)) {
      selectedKey.value = null
    }
  } catch {
    error.value = 'Could not load modules.'
  }
}

/** Dropping a jar installs it; the server compiles nothing, it just stores and registers. */
async function upload(ev: DragEvent) {
  dragging.value = false
  const files = [...(ev.dataTransfer?.files ?? [])]
  if (!files.length) return
  error.value = ''
  const total = files.length
  const notice = begin(total === 1 ? `Uploading module ${files[0].name}` : `Uploading ${total} modules`)
  let uploaded = 0
  let overwritten = 0
  let cancelled = 0
  let lastModule = ''
  try {
    for (let index = 0; index < files.length; index++) {
      const file = files[index]
      update(notice, `Uploading module ${index + 1}/${total} · ${file.name}`)
      const form = new FormData()
      form.append('file', file, file.name)
      let overwrite = false
      let response
      try {
        response = await moduleApi.upload(form, false)
      } catch (e: any) {
        if (e?.response?.status === 409) {
          const existing = e.response.data?.existing as ModuleEntry | undefined
          const existingName = existing?.mainClassName || file.name
          const confirmed = window.confirm(
            `Module '${existingName}' already exists in the module library. Overwrite it?`,
          )
          if (!confirmed) {
            cancelled++
            continue
          }
          overwrite = true
          response = await moduleApi.upload(form, true)
        } else {
          throw e
        }
      }
      uploaded++
      if (overwrite) overwritten++
      lastModule = response.data?.module?.mainClassName || file.name
    }
    if (uploaded === 0 && cancelled > 0) {
      finish(notice, 'ok', 'Module upload cancelled')
    } else if (total === 1) {
      finish(
        notice,
        'ok',
        overwritten > 0
          ? `Module ${lastModule} overwritten`
          : `Module ${lastModule} installed`,
      )
    } else {
      const parts = [`${uploaded} module${uploaded === 1 ? '' : 's'} installed`]
      if (overwritten > 0) parts.push(`${overwritten} overwritten`)
      if (cancelled > 0) parts.push(`${cancelled} cancelled`)
      finish(notice, 'ok', parts.join(' · '))
    }
  } catch (e: any) {
    const message = e?.response?.data?.error || 'Upload failed.'
    error.value = message
    finish(notice, 'error', message)
  } finally {
    // Reload even after a failed upload: changes to the library may still have happened.
    await load()
  }
}

function menu(ev: MouseEvent, m: ModuleEntry) {
  ctx.show = true
  ctx.x = ev.clientX
  ctx.y = ev.clientY
  ctx.module = m
}

function closeMenu() {
  ctx.show = false
}

function showIssueDetails() {
  const m = ctx.module
  ctx.show = false
  if (m && modules.value.includes(m)) select(m)
}

async function remove() {
  const m = ctx.module
  ctx.show = false
  if (!m) return
  const file = m.jarFileName
  if (!window.confirm(`Delete module ${m.mainClassName}? Plans and conversations using it will fail.`)) return
  try {
    await moduleApi.delete(file)
    if (selectedKey.value === keyOf(m)) selectedKey.value = null
    await load()
  } catch (e: any) {
    error.value = e?.response?.data?.error || 'Delete failed.'
    await load()
  }
}

function startResize(ev: MouseEvent) {
  resizing.value = true
  resizeStartY = ev.clientY
  resizeStartHeight = detailsHeight.value
  window.addEventListener('mousemove', onResize)
  window.addEventListener('mouseup', stopResize)
}

function onResize(ev: MouseEvent) {
  const delta = resizeStartY - ev.clientY
  const maxHeight = Math.max(160, window.innerHeight - 240)
  detailsHeight.value = Math.min(maxHeight, Math.max(140, resizeStartHeight + delta))
}

function stopResize() {
  resizing.value = false
  window.removeEventListener('mousemove', onResize)
  window.removeEventListener('mouseup', stopResize)
  window.localStorage.setItem(DETAILS_HEIGHT_KEY, String(detailsHeight.value))
}

onMounted(() => {
  void load()
  window.addEventListener('click', closeMenu)
  window.addEventListener('focus', load)
})

onUnmounted(() => {
  window.removeEventListener('click', closeMenu)
  window.removeEventListener('focus', load)
  window.removeEventListener('mousemove', onResize)
  window.removeEventListener('mouseup', stopResize)
})
</script>

<style scoped>
.modules-sidebar {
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
  flex: 1;
  min-height: 80px;
  overflow: auto;
}

.list.dragging {
  outline: 1px dashed var(--vscode-focusBorder);
  outline-offset: -4px;
}

.row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 4px 10px;
  font-size: 12px;
  color: var(--akiba-chat-text-muted);
  cursor: default;
}

.row:hover {
  background: var(--akiba-chat-hover);
  color: var(--vscode-editor-foreground);
}

.row.has-issues {
  background: rgba(239, 68, 68, 0.18);
  color: var(--vscode-editor-foreground);
}

.row.has-issues:hover {
  background: rgba(239, 68, 68, 0.28);
}

.row.selected {
  outline: 1px solid var(--vscode-focusBorder);
  outline-offset: -1px;
}

.name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.version {
  font-size: 11px;
  color: var(--akiba-chat-text-faint);
}

.splitter {
  flex: 0 0 4px;
  height: 4px;
  cursor: row-resize;
  background: transparent;
}

.splitter:hover,
.splitter.dragging {
  background: var(--vscode-focusBorder);
}

.details {
  flex: 0 0 auto;
  min-height: 140px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-top: 1px solid var(--vscode-panel-border);
}

.details-head {
  flex: 0 0 auto;
  padding: 8px 10px 6px;
  border-bottom: 1px solid var(--vscode-panel-border);
}

.details-title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.details-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  font-weight: 600;
  color: var(--vscode-editor-foreground);
}

.badge {
  flex: 0 0 auto;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  color: var(--akiba-chat-text-muted);
  border: 1px solid var(--vscode-panel-border);
}

.badge.bad {
  color: var(--akiba-danger-text);
  border-color: rgba(239, 68, 68, 0.45);
  background: rgba(239, 68, 68, 0.14);
}

.details-meta {
  margin-top: 3px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--akiba-chat-text-faint);
}

.details-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 8px 10px 12px;
}

.detail-section {
  margin-bottom: 12px;
}

.detail-section:last-child {
  margin-bottom: 0;
}

.section-label {
  margin-bottom: 5px;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--akiba-chat-text-faint);
}

.issue-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.issue {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 8px;
  margin-bottom: 5px;
  border-radius: var(--akiba-radius-sm);
  background: rgba(239, 68, 68, 0.12);
  border: 1px solid rgba(239, 68, 68, 0.25);
}

.issue-type {
  font-size: 10px;
  font-weight: 600;
  color: var(--akiba-danger-text);
}

.issue-message {
  font-size: 11px;
  line-height: 1.45;
  color: var(--akiba-chat-text);
  overflow-wrap: anywhere;
}

.empty-line {
  font-size: 11px;
  color: var(--akiba-chat-text-faint);
}

.empty-line.ok-line {
  color: var(--akiba-success-text, var(--akiba-chat-text-muted));
}

.chip-list {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
}

.dep-chip {
  max-width: 100%;
  padding: 2px 7px;
  border-radius: var(--akiba-radius-sm);
  border: 1px solid var(--vscode-panel-border);
  background: rgba(255, 255, 255, 0.04);
  color: var(--akiba-chat-text);
  font-size: 11px;
  text-align: left;
  overflow-wrap: anywhere;
  cursor: pointer;
}

.dep-chip:hover:not(:disabled) {
  background: var(--akiba-chat-hover);
}

.dep-chip:disabled {
  cursor: default;
  color: var(--akiba-chat-text-faint);
}

.dep-chip.missing {
  cursor: default;
  color: var(--akiba-danger-text);
  border-color: rgba(239, 68, 68, 0.4);
  background: rgba(239, 68, 68, 0.12);
}

.hint {
  padding: 8px 12px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--akiba-chat-text-faint);
}

.hint.error {
  color: var(--akiba-danger-text);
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
  background: var(--akiba-chat-hover);
}

.ctx-item.danger:hover {
  background: var(--akiba-danger);
  color: #fff;
}
</style>
