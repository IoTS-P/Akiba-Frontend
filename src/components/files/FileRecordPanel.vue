<template>
  <div class="record-panel">
    <div v-if="!fileId" class="empty">
      Pick a file on the left to see its record.
    </div>

    <template v-else>
      <div class="head">
        <span class="name" :title="fileName">{{ fileName }}</span>
        <span class="id">#{{ fileId }}</span>
        <span v-if="loading" class="state">Loading…</span>
      </div>

      <div v-if="!canEdit" class="hint">Editing records is disabled on this deployment.</div>
      <div v-if="saveError" class="hint error">{{ saveError }}</div>
      <div v-if="!loading && !tables.length" class="hint">
        Nothing in the database points at this file yet.
      </div>

      <details v-for="table in tables" :key="table.name" class="table-block" open>
        <summary>
          <span class="table-name">{{ table.name }}</span>
          <span class="table-count">{{ table.rows.length }}</span>
        </summary>

        <div v-for="(row, rowIndex) in table.rows" :key="rowIndex" class="row-block">
          <div
            v-for="column in table.columns"
            :key="column.name"
            class="field"
            :class="{ 'field-wide': isWide(column.name) }"
          >
            <span class="label" :title="column.type">
              {{ column.name }}
              <span class="type">{{ column.type }}</span>
            </span>

            <input
              v-if="editing.key === `${table.name}.${rowIndex}.${column.name}`"
              v-model="draft"
              class="edit-input"
              @keyup.enter="commitEdit(table, row, rowIndex, column.name)"
              @keyup.esc="editing.key = ''"
              @blur="commitEdit(table, row, rowIndex, column.name)"
            />
            <span
              v-else
              class="value"
              :class="{
                editable: isEditable(table, row, column.name),
                long: isLong(row, column.name),
              }"
              :title="fullValue(row.values[column.name])"
              @click="isEditable(table, row, column.name) && startEdit(rowIndex, column.name, row)"
              @contextmenu.prevent="openValueMenu($event, row.values[column.name])"
            >{{ shortValue(row.values[column.name]) }}<span
              v-if="isLong(row, column.name)"
              class="length"
            > ({{ lengthOf(row, column.name) }} chars)</span></span>
          </div>
        </div>
      </details>
    </template>

    <div
      v-if="menu.show"
      class="ctx"
      :style="{ left: menu.x + 'px', top: menu.y + 'px' }"
    >
      <div class="ctx-item" @click="copyValue">Copy value</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { fileApi, type RecordRow, type RecordTable } from '@/services/api'

const props = defineProps<{ fileId: number | null; fileName: string }>()

/** Identity, size and provenance are shown but never rewritten from here. */
const PROTECTED = new Set(['id', 'size', 'checksum', 'original_path'])
const SHORT_LIMIT = 200
const LONG_HINT = 10 * 1024

const tables = ref<RecordTable[]>([])
const canEdit = ref(true)
const loading = ref(false)
const saveError = ref('')

const editing = reactive({ key: '' })
const draft = ref('')

const menu = reactive({ show: false, x: 0, y: 0, value: '' })

function rowId(row: RecordRow): number | null {
  const id = row.values.id
  return typeof id === 'number' ? id : null
}

function isEditable(table: RecordTable, row: RecordRow, column: string): boolean {
  if (!canEdit.value) return false
  if (column === 'id') return false
  if (table.name === 'binaries' && PROTECTED.has(column)) return false
  return rowId(row) !== null
}

/** Long values deserve the full width of the page instead of a narrow column. */
function isWide(column: string): boolean {
  return column === 'notes' || column === 'code' || column === 'output' || column === 'payload'
}

function lengthOf(row: RecordRow, column: string): number {
  const known = row.lengths?.[column]
  if (typeof known === 'number') return known
  const value = row.values[column]
  return typeof value === 'string' ? value.length : 0
}

function isLong(row: RecordRow, column: string): boolean {
  return lengthOf(row, column) >= LONG_HINT
}

function fullValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  return typeof value === 'string' ? value : JSON.stringify(value)
}

function shortValue(value: unknown): string {
  const text = fullValue(value).replace(/\s+/g, ' ')
  return text.length > SHORT_LIMIT ? `${text.slice(0, SHORT_LIMIT)}…` : (text || '—')
}

async function load() {
  const id = props.fileId
  editing.key = ''
  saveError.value = ''
  tables.value = []
  if (id == null) return
  loading.value = true
  try {
    const { data } = await fileApi.records(id)
    const payload = (data.records ?? {}) as { tables?: RecordTable[] }
    tables.value = payload.tables ?? []
    canEdit.value = data.canEdit !== false
  } catch (e: any) {
    saveError.value = e?.response?.data?.error || 'Could not read this record.'
  } finally {
    loading.value = false
  }
}

function startEdit(rowIndex: number, column: string, row: RecordRow) {
  editing.key = `${rowIndex}.${column}`
  const table = tables.value.find(t => t.rows.includes(row))
  if (table) editing.key = `${table.name}.${rowIndex}.${column}`
  draft.value = row.values[column] == null ? '' : String(row.values[column])
}

async function commitEdit(
  table: RecordTable,
  row: RecordRow,
  rowIndex: number,
  column: string,
) {
  const key = `${table.name}.${rowIndex}.${column}`
  if (editing.key !== key) return
  const value = draft.value
  editing.key = ''
  if (value === String(row.values[column] ?? '')) return
  const id = rowId(row)
  if (id === null) return
  try {
    await fileApi.updateRecord(table.name, id, column, value)
    row.values[column] = value
    saveError.value = ''
  } catch (e: any) {
    saveError.value = e?.response?.data?.error || 'Could not save that change.'
  }
}

function openValueMenu(ev: MouseEvent, value: unknown) {
  menu.show = true
  menu.x = ev.clientX
  menu.y = ev.clientY
  menu.value = fullValue(value)
}

async function copyValue() {
  menu.show = false
  const text = menu.value
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const host = document.createElement('textarea')
    host.value = text
    host.style.position = 'fixed'
    host.style.opacity = '0'
    document.body.appendChild(host)
    host.select()
    document.execCommand('copy')
    document.body.removeChild(host)
  }
}

function closeMenu() {
  menu.show = false
}

watch(() => props.fileId, () => void load())
onMounted(() => {
  void load()
  window.addEventListener('click', closeMenu)
})
onUnmounted(() => window.removeEventListener('click', closeMenu))
</script>

<style scoped>
.record-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow-y: auto;
  padding: 8px 12px;
}

.empty,
.hint {
  color: var(--akiba-chat-text-muted);
  font-size: 12px;
  padding: 6px 0;
}

.hint.error {
  color: var(--vscode-errorForeground, #ff8f8f);
}

.head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--akiba-chat-border);
  margin-bottom: 8px;
}

.head .name {
  font-size: 13px;
  color: var(--akiba-chat-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.head .id,
.head .state {
  font-size: 11px;
  color: var(--akiba-chat-text-muted);
}

.table-block {
  margin-bottom: 10px;
}

.table-block > summary {
  cursor: pointer;
  display: flex;
  gap: 8px;
  align-items: center;
  font-size: 12px;
  color: var(--akiba-chat-text);
  padding: 3px 0;
}

.table-count {
  font-size: 11px;
  color: var(--akiba-chat-text-muted);
}

.row-block {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 4px 16px;
  padding: 6px 0 6px 10px;
  border-left: 2px solid var(--akiba-chat-border);
  margin: 4px 0;
}

.field {
  display: flex;
  gap: 8px;
  align-items: baseline;
  min-width: 0;
}

.field-wide {
  grid-column: 1 / -1;
}

.field .label {
  flex: 0 0 132px;
  color: var(--akiba-chat-text-muted);
  font-size: 11px;
}

.field .type {
  display: block;
  font-size: 10px;
  opacity: 0.55;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.field .value {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--akiba-chat-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.field .value.editable {
  cursor: text;
  border-bottom: 1px dashed transparent;
}

.field .value.editable:hover {
  border-bottom-color: var(--vscode-focusBorder);
}

.field .value.long {
  color: var(--vscode-editorWarning-foreground, #ffce80);
}

.field .length {
  color: var(--akiba-chat-text-muted);
  font-size: 11px;
}

.edit-input {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  padding: 1px 6px;
  color: var(--akiba-chat-text);
  background: var(--akiba-chat-surface);
  border: 1px solid var(--vscode-focusBorder);
  border-radius: 3px;
  outline: none;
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
</style>
