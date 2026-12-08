<template>
  <div class="program-bar">
    <div class="head">
      <span class="label">program</span>
      <span class="name" :title="program">{{ shortName }}</span>
      <span v-if="shortId" class="id" :title="programId ?? ''">{{ shortId }}</span>
    </div>

    <div class="row">
      <span class="label">format</span>
      <select v-model="format" :disabled="busy">
        <option v-for="f in formats" :key="f" :value="f">{{ f }}</option>
      </select>
    </div>

    <div class="row">
      <span class="label">arch</span>
      <select v-model="languageId" :disabled="busy" @change="syncCompiler">
        <optgroup v-for="group in grouped" :key="group.processor" :label="group.processor">
          <option v-for="l in group.items" :key="l.id" :value="l.id">{{ l.id }}</option>
        </optgroup>
      </select>
    </div>

    <div class="row">
      <span class="label">compiler</span>
      <select v-model="compilerSpecId" :disabled="busy">
        <option v-for="c in compilers" :key="c.id" :value="c.id">{{ c.id }}</option>
      </select>
    </div>

    <div v-if="format === 'Raw Binary'" class="row">
      <span class="label">base</span>
      <input
        v-model="baseAddress"
        :disabled="busy"
        class="base-input"
        placeholder="0x08000000"
        title="A raw image has no header, so Ghidra needs the address it is loaded at."
      />
    </div>

    <button class="go" :disabled="busy || !changed" @click="reimport">
      {{ busy ? 'Re-importing…' : 'Re-import' }}
    </button>

    <div v-if="note" class="note" :class="{ bad: failed }">{{ note }}</div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { languageApi, projectApi } from '@/services/api'
import { begin, finish } from '@/stores/notices'

/**
 * The program a workspace belongs to, and the language it was imported as.
 *
 * Ghidra fixes a program's language when its file is created, and its guess is
 * occasionally wrong (a damaged image, a stripped header). Changing it means
 * rebuilding the program from the binary it came from, which is why the button is
 * separate from the dropdowns: browsing the list must not rebuild anything.
 */
const props = defineProps<{ project: string; program: string }>()
const emit = defineEmits<{ changed: [] }>()

interface Language {
  id: string
  compilerSpecs: { id: string; name: string | null }[]
}

const programId = ref<string | null>(null)
const languageId = ref('')
const compilerSpecId = ref('')
const format = ref('')
const baseAddress = ref('')
const formats = ref<string[]>([])
/** The whole catalogue: 177 languages, grouped by processor in the dropdown. */
const all = ref<Language[]>([])
const busy = ref(false)
const note = ref('')
const failed = ref(false)

/** What the program was when this panel loaded, so "nothing changed" means nothing to do. */
const loaded = ref({ languageId: '', compilerSpecId: '', format: '' })

const shortName = computed(() => props.program.split('/').pop() ?? props.program)
const shortId = computed(() => (programId.value ? programId.value.slice(0, 8) : ''))
/** Grouped for the dropdown: the program's own processor first, then the rest by name. */
const grouped = computed(() => {
  const own = processorOf(languageId.value)
  const byProcessor = new Map<string, Language[]>()
  for (const language of all.value) {
    const key = processorOf(language.id) ?? 'other'
    const list = byProcessor.get(key)
    if (list) list.push(language)
    else byProcessor.set(key, [language])
  }
  return [...byProcessor.entries()]
    .map(([processor, items]) => ({ processor, items }))
    .sort((a, b) => (a.processor === own ? -1 : b.processor === own ? 1 : a.processor.localeCompare(b.processor)))
})

/** A compiler spec belongs to a language, so the options follow the one that is selected. */
const compilers = computed(
  () => all.value.find((l) => l.id === languageId.value)?.compilerSpecs ?? [],
)
const changed = computed(
  () =>
    languageId.value !== loaded.value.languageId ||
    compilerSpecId.value !== loaded.value.compilerSpecId ||
    format.value !== loaded.value.format ||
    (format.value === 'Raw Binary' && baseAddress.value.trim() !== ''),
)

function processorOf(id: string): string | undefined {
  return id.includes(':') ? id.split(':')[0] : undefined
}

async function load() {
  note.value = ''
  failed.value = false
  try {
    // Asked one at a time: the server opens the Ghidra project for the first call, and
    // a second request touching the same project at the same moment gets a refusal
    // that says nothing about which call it was.
    const describedResponse = await projectApi.describeProgram(props.project, props.program)
    const formatResponse = await languageApi.formats()
    const described = describedResponse.data
    programId.value = described.programId
    format.value = described.format ?? ''
    languageId.value = described.languageId ?? ''
    compilerSpecId.value = described.compilerSpecId ?? ''
    formats.value = formatResponse.data.formats
    loaded.value = {
      languageId: languageId.value,
      compilerSpecId: compilerSpecId.value,
      format: format.value,
    }
    await loadLanguages()
  } catch (e: any) {
    failed.value = true
    note.value = `Could not read this program — ${detail(e)}`
    console.error('[program bar] load failed', e)
  }
}

/** Another language rarely offers the compiler spec that was selected; fall back to its first. */
function syncCompiler() {
  if (!compilers.value.some((c) => c.id === compilerSpecId.value)) {
    compilerSpecId.value = compilers.value[0]?.id ?? ''
  }
}

/**
 * The catalogue is small (177 entries), so it is fetched whole and filtered here.
 *
 * Filtering on the server meant the dropdown depended on the processor spelling in
 * the catalogue matching the one in the program's language id; an empty list told
 * the user nothing. The program's own language is always kept, whatever it is.
 */
async function loadLanguages() {
  const response = await languageApi.list(undefined, undefined, 2000)
  const body: unknown = response?.data
  const list = Array.isArray((body as any)?.languages)
    ? ((body as any).languages as any[])
    : Array.isArray(body)
      ? (body as any[])
      : []
  if (!list.length) {
    failed.value = true
    note.value = `The language list came back empty — the server sent ${describeShape(body)}`
    return
  }
  all.value = list.map((l: any) => ({ id: String(l.id), compilerSpecs: l.compilerSpecs ?? [] }))
}

/** Status and server message, so a failed call names itself rather than the panel. */
function detail(e: any): string {
  const status = e?.response?.status
  const message = e?.response?.data?.error || e?.response?.data?.message || e?.message || 'unknown error'
  return status ? `${status} ${message}` : message
}

/** What actually arrived, short enough for the bar: one unexpected reply should say so. */
function describeShape(body: unknown): string {
  try {
    const text = JSON.stringify(body) ?? String(body)
    return text.length > 160 ? `${text.slice(0, 160)}…` : text
  } catch {
    return typeof body
  }
}

async function reimport() {
  const what = `${shortName.value} as ${languageId.value} / ${compilerSpecId.value || 'default'}`
  const agreed = window.confirm(
    `Re-import ${what}?\n\nThe program is rebuilt from its binary. Its comments, analysis and ` +
      `bookmarks are lost; its id and workspace are kept.`,
  )
  if (!agreed) return

  busy.value = true
  note.value = ''
  failed.value = false
  const notice = begin(`Re-importing ${shortName.value}`)
  try {
    const { data } = await projectApi.reimportProgram(props.project, {
      path: props.program,
      languageId: languageId.value,
      compilerSpecId: compilerSpecId.value,
      format: format.value,
      baseAddress: format.value === 'Raw Binary' ? baseAddress.value.trim() || undefined : undefined,
    })
    // Only take what the server actually reported: an absent value is not a change.
    loaded.value = {
      languageId: data.arch || languageId.value,
      compilerSpecId: data.compilerSpec || compilerSpecId.value,
      format: data.format || format.value,
    }
    languageId.value = loaded.value.languageId
    compilerSpecId.value = loaded.value.compilerSpecId
    format.value = loaded.value.format
    note.value =
      data.metadataRecorded === false
        ? 'Re-imported, but the binary row this program came from no longer exists — nothing was recorded there.'
        : `Re-imported as ${loaded.value.languageId} / ${loaded.value.compilerSpecId || 'default'}`
    failed.value = data.metadataRecorded === false
    finish(notice, 'ok', `${shortName.value} re-imported`)
    emit('changed')
  } catch (e: any) {
    failed.value = true
    note.value = e?.response?.data?.error || 'Re-import failed.'
    finish(notice, 'error', `${shortName.value}: ${note.value}`)
  } finally {
    busy.value = false
  }
}

onMounted(load)
watch(() => [props.project, props.program], load)
</script>

<style scoped>
.program-bar {
  padding: 6px 8px;
  border-bottom: 1px solid var(--vscode-panel-border, #333346);
  background: var(--vscode-sideBar-background, #1e1e2e);
  font-size: 11px;
  color: var(--vscode-foreground, #e6e9f5);
}

.head {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin-bottom: 4px;
}

.name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1 1 auto;
}

.id {
  color: var(--vscode-descriptionForeground, #9aa3b8);
  font-family: var(--vscode-editor-font-family, monospace);
  font-size: 10px;
}

.row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 3px;
}

.label {
  width: 52px;
  color: var(--vscode-descriptionForeground, #9aa3b8);
  flex: 0 0 auto;
}

select {
  flex: 1 1 auto;
  min-width: 0;
  background: var(--vscode-input-background, #2a2a3c);
  color: var(--vscode-input-foreground, #e6e9f5);
  border: 1px solid var(--vscode-input-border, #333346);
  border-radius: 3px;
  padding: 2px 4px;
  font-size: 11px;
}

.base-input {
  flex: 1 1 auto;
  min-width: 0;
  background: var(--akiba-input, #262637);
  border: 1px solid var(--akiba-chat-border, #333346);
  border-radius: 4px;
  color: inherit;
  font: inherit;
  padding: 2px 6px;
}

.go {
  display: block;
  width: 100%;
  margin-top: 6px;
  padding: 3px 8px;
  border: 1px solid var(--vscode-focusBorder, #7fb0ff);
  border-radius: 3px;
  background: transparent;
  color: var(--vscode-foreground, #e6e9f5);
  cursor: pointer;
}

.go:disabled {
  opacity: 0.45;
  cursor: default;
  border-color: var(--vscode-input-border, #333346);
}

.note {
  margin-top: 4px;
  color: var(--vscode-descriptionForeground, #9aa3b8);
}

.note.bad {
  color: var(--vscode-errorForeground, #ff8f8f);
}
</style>
