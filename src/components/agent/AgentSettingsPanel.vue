<template>
  <div class="settings-panel">
    <header class="settings-header">
      <button class="settings-back" type="button" title="Back to the conversation" @click="$emit('close')">
        ‹
      </button>
      <div class="settings-title-group">
        <span class="settings-title">Agent settings</span>
        <span class="settings-subtitle">{{ scopeSubtitle }}</span>
      </div>
      <!-- Two scopes: what this conversation is doing, and what a new one starts with. -->
      <div class="settings-scopes" role="tablist">
        <button
          type="button"
          role="tab"
          class="settings-scope"
          :class="{ active: scope === 'conversation' }"
          :aria-selected="scope === 'conversation'"
          @click="selectScope('conversation')"
        >This conversation</button>
        <button
          type="button"
          role="tab"
          class="settings-scope"
          :class="{ active: scope === 'defaults' }"
          :aria-selected="scope === 'defaults'"
          @click="selectScope('defaults')"
        >Defaults</button>
      </div>
      <div v-if="scope === 'conversation'" class="settings-actions">
        <button v-if="dirty" type="button" class="settings-btn ghost" :disabled="saving" @click="reset">
          Reset
        </button>
        <button v-if="dirty" type="button" class="settings-btn" :disabled="saving" @click="save">
          {{ saving ? 'Saving…' : 'Save' }}
        </button>
        <span v-else-if="status" class="settings-status" :class="{ error: statusIsError }">{{ status }}</span>
      </div>
      <span v-else class="settings-readonly">Read-only for now</span>
    </header>

    <div v-if="scope === 'conversation'" class="settings-profile-bar">
      <span class="settings-profile-label">Profile</span>
      <select v-model="pickerValue" class="settings-profile-select" @change="onPick">
        <option value="">Built-in default</option>
        <option v-for="item in profiles" :key="item.assetId" :value="item.assetId">{{ item.name }}</option>
      </select>
      <button
        v-if="editingElsewhere"
        type="button"
        class="settings-btn"
        :disabled="switching"
        title="Run this conversation on the profile you are looking at"
        @click="applySwitch"
      >{{ switching ? 'Switching…' : 'Use in this conversation' }}</button>
      <button type="button" class="settings-btn ghost" @click="startNew">New</button>
      <button type="button" class="settings-btn ghost" :disabled="!editTarget" @click="duplicateProfile">Duplicate</button>
      <button type="button" class="settings-btn ghost" :disabled="!editTarget" @click="deleteProfile">Delete</button>
      <button type="button" class="settings-btn ghost" :disabled="!editTarget" @click="exportProfile">Export</button>
      <button type="button" class="settings-btn ghost" @click="pickImport">Import</button>
      <input ref="importInput" type="file" accept=".json,application/json" class="settings-file" @change="onImportFile" />
    </div>

    <!-- The panel looks at one profile while the conversation runs another; saying so is
         cheaper than letting the reader wonder which ticks are in force. -->
    <div v-if="scope === 'conversation' && editingElsewhere" class="settings-scope-note">
      Editing <strong>{{ editName }}</strong>. This conversation runs on <strong>{{ boundName }}</strong>.
    </div>

    <!-- A pick that would throw away ticks waits here instead of discarding them. -->
    <div v-if="pendingPick !== null" class="settings-profile-bar">
      <span class="settings-profile-label">Unsaved</span>
      <span class="settings-status">Save your changes to '{{ editName }}' first?</span>
      <button type="button" class="settings-btn" @click="resolvePick('save')">Save and open</button>
      <button type="button" class="settings-btn ghost" @click="resolvePick('discard')">Discard</button>
      <button type="button" class="settings-btn ghost" @click="resolvePick('cancel')">Cancel</button>
    </div>

    <div v-if="naming" class="settings-profile-bar">
      <span class="settings-profile-label">Name</span>
      <input
        v-model="newName"
        class="settings-search"
        placeholder="Profile name"
        @keyup.enter="commitNew"
        @keyup.esc="naming = false"
      />
      <button type="button" class="settings-btn" :disabled="!newName.trim()" @click="commitNew">Create</button>
      <button type="button" class="settings-btn ghost" @click="naming = false">Cancel</button>
    </div>

    <div class="settings-body">
      <nav class="settings-sections">
        <button
          v-for="section in sections"
          :key="section.id"
          type="button"
          class="settings-section"
          :class="{ active: section.id === active }"
          @click="active = section.id"
        >
          <span class="settings-section-label">{{ section.label }}</span>
          <span v-if="section.count != null" class="settings-section-count">{{ section.count }}</span>
        </button>
      </nav>

      <section class="settings-content">
        <div v-if="loading || loadingProfile" class="settings-note">Loading…</div>
        <div v-else-if="error" class="settings-note error">{{ error }}</div>

        <template v-else>
          <!-- Overview: what is running, and what it may not change. -->
          <template v-if="active === 'overview'">
            <div class="settings-block">
              <div class="settings-block-title">Model</div>
              <template v-if="scope === 'conversation'">
                <div class="settings-kv">
                  <span class="settings-k">Name</span>
                  <span class="settings-v mono">{{ modelLabel }}</span>
                </div>
                <div v-if="contextLabel" class="settings-kv">
                  <span class="settings-k">Context window</span>
                  <span class="settings-v mono">{{ contextLabel }}</span>
                </div>
                <div class="settings-block-hint">
                  The model belongs to the conversation and is chosen in its header; a profile
                  does not pin it.
                </div>
              </template>
              <template v-else>
                <div class="settings-kv">
                  <span class="settings-k">Default model</span>
                  <span class="settings-v mono">{{ defaultModelLabel }}</span>
                </div>
                <div class="settings-block-hint">
                  The first model configured on this instance. A conversation keeps its own copy
                  and can be switched from its header afterwards.
                </div>
              </template>
            </div>

            <div v-if="scope === 'conversation'" class="settings-block">
              <div class="settings-block-title">Iteration budget</div>
              <div class="settings-block-hint">
                How many tool-calling rounds one turn may take. Blank leaves the agent's own
                default in place; a profile value overrides it.
              </div>
              <input
                v-model.number="iterationsInput"
                class="settings-number"
                type="number"
                min="1"
                max="200"
                placeholder="agent default"
                @input="markIterations"
              />
            </div>

            <div class="settings-block">
              <div class="settings-block-title">Enforced on every turn</div>
              <div class="settings-block-hint">
                These belong to the framework. A profile can change what the agent may do, not these.
              </div>
              <div v-for="limit in capabilities.limits" :key="limit.label" class="settings-limit">
                <span class="settings-limit-label">{{ limit.label }}</span>
                <span class="settings-limit-value mono">{{ limit.value }}</span>
                <span class="settings-limit-note">{{ limit.note }}</span>
              </div>
            </div>
          </template>

          <!-- Prompt: the role and the workflow are the profile's to change; the protocol
               block is not, because the runtime depends on it. -->
          <template v-else-if="active === 'prompt'">
            <div class="settings-block-hint">
              A blank box keeps the built-in text. The protocol block at the bottom always
              applies and cannot be removed — tool calls stop working without it.
            </div>

            <div class="settings-block">
              <div class="settings-block-title">Role</div>
              <div class="settings-block-hint">
                Who the agent is and what it is for. The built-in text pins it to binary
                analysis; replace it when that is not what this profile is for.
              </div>
              <textarea
                v-model="roleText"
                class="settings-textarea"
                rows="8"
                spellcheck="false"
                placeholder="Built-in role definition (leave blank to keep it)"
                @input="markPrompt"
              />
              <div class="settings-row-actions">
                <button type="button" class="settings-btn ghost" :disabled="!promptDefaults.role" @click="insertDefault('role')">
                  Insert built-in role
                </button>
                <button type="button" class="settings-btn ghost" :disabled="!roleText" @click="clearField('role')">Clear</button>
              </div>
            </div>

            <div class="settings-block">
              <div class="settings-block-title">Workflow</div>
              <div class="settings-block-hint">
                How the agent is expected to work: tool order, retries, error handling, what to
                check first. Blank keeps the built-in rules.
              </div>
              <textarea
                v-model="workflowText"
                class="settings-textarea"
                rows="10"
                spellcheck="false"
                placeholder="Built-in workflow rules (leave blank to keep them)"
                @input="markPrompt"
              />
              <div class="settings-row-actions">
                <button type="button" class="settings-btn ghost" :disabled="!promptDefaults.workflow" @click="insertDefault('workflow')">
                  Insert built-in workflow
                </button>
                <button type="button" class="settings-btn ghost" :disabled="!workflowText" @click="clearField('workflow')">Clear</button>
              </div>
            </div>

            <div class="settings-block">
              <div class="settings-block-title">Extra instructions</div>
              <div class="settings-block-hint">
                Appended after everything else, for notes that only matter for this profile.
              </div>
              <textarea
                v-model="promptText"
                class="settings-textarea"
                rows="6"
                spellcheck="false"
                placeholder="Nothing extra."
                @input="markPrompt"
              />
            </div>

            <details class="settings-details">
              <summary>Always applied: the protocol block</summary>
              <pre class="settings-pre">{{ promptDefaults.protocol || 'Unavailable.' }}</pre>
            </details>
          </template>

          <!-- Tools: the catalogue the build offers, with the risk it carries. -->
          <template v-else-if="active === 'tools'">
            <div v-if="scope === 'defaults'" class="settings-scope-note">
              What a new conversation starts with. Until profiles exist this is the same
              built-in catalogue this conversation is using.
            </div>
            <div class="settings-toolbar">
              <input v-model="query" class="settings-search" type="search" placeholder="Filter tools…" />
              <span class="settings-toolbar-count">{{ filteredTools.length }} of {{ capabilities.tools.length }}</span>
            </div>
            <ul class="settings-list">
              <li v-for="tool in filteredTools" :key="tool.name" class="settings-row">
                <div class="settings-row-head">
                  <input
                    class="settings-check"
                    type="checkbox"
                    :checked="enabledTools.has(tool.name)"
                    :disabled="scope === 'defaults'"
                    @change="toggleTool(tool.name)"
                  />
                  <span class="settings-name mono">{{ tool.name }}</span>
                  <span class="settings-risk" :class="tool.risk">{{ tool.risk }}</span>
                </div>
                <div class="settings-desc">{{ tool.description }}</div>
                <div v-if="tool.capabilities.length" class="settings-chips">
                  <span v-for="cap in tool.capabilities" :key="cap" class="settings-chip">{{ cap }}</span>
                </div>
              </li>
            </ul>
          </template>

          <!-- Skills: what later conversations may read. -->
          <template v-else-if="active === 'skills'">
            <div v-if="scope === 'defaults'" class="settings-scope-note">
              Skills a new conversation may read. The library is shared, so this is the same list.
            </div>
            <div class="settings-toolbar">
              <input v-model="query" class="settings-search" type="search" placeholder="Filter skills…" />
              <span class="settings-toolbar-count">{{ filteredSkills.length }} of {{ capabilities.skills.length }}</span>
            </div>
            <div v-if="!capabilities.skills.length" class="settings-note">
              No skills yet. The agent can write one with <code>register_skill</code>.
            </div>
            <ul v-else class="settings-list">
              <li v-for="skill in filteredSkills" :key="skill.id" class="settings-row">
                <div class="settings-row-head">
                  <input
                    class="settings-check"
                    type="checkbox"
                    :checked="enabledSkills.has(skill.id)"
                    :disabled="scope === 'defaults'"
                    @change="toggleSkill(skill.id)"
                  />
                  <span class="settings-name mono">{{ skill.id }}</span>
                  <span class="settings-meta">{{ skill.files }} file{{ skill.files === 1 ? '' : 's' }}</span>
                </div>
                <div class="settings-desc">{{ skill.name }} — {{ skill.description }}</div>
              </li>
            </ul>
          </template>

          <!-- Scripts: the shared library, run again with script_library. -->
          <template v-else>
            <div v-if="scope === 'defaults'" class="settings-scope-note">
              Scripts a new conversation may run. The library is shared, so this is the same list.
            </div>
            <div class="settings-toolbar">
              <input v-model="query" class="settings-search" type="search" placeholder="Filter scripts…" />
              <span class="settings-toolbar-count">{{ filteredScripts.length }} of {{ capabilities.scripts.length }}</span>
            </div>
            <div v-if="!capabilities.scripts.length" class="settings-note">
              The script library is empty. The agent can add one with <code>register_script</code>.
            </div>
            <ul v-else class="settings-list">
              <li v-for="script in filteredScripts" :key="script.id" class="settings-row">
                <div class="settings-row-head">
                  <span class="settings-name mono">{{ script.name }}</span>
                  <span class="settings-meta">{{ script.language }} · #{{ script.id }}</span>
                </div>
                <div class="settings-desc">{{ script.description || 'No description.' }}</div>
              </li>
            </ul>
          </template>
        </template>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { agentApi } from '@/services/api'
import { note } from '@/stores/notices'
import type { AgentCapabilities, AgentProfileSummary } from '@/types'

/**
 * What a conversation can use, and what a saved profile allows.
 *
 * Editing and running are separate: the picker chooses which profile to look at, and the
 * conversation keeps running on its own until "Use in this conversation" is pressed. That is
 * what lets a profile be tuned without committing this conversation to it.
 */
const props = defineProps<{
  modelName?: string | null
  contextLength?: number | null
  /** The model a new conversation is created with, for the defaults scope. */
  defaultModelName?: string | null
  /** Conversation whose profile is being edited. */
  sessionId?: string | null
}>()
defineEmits<{ close: [] }>()

const capabilities = ref<AgentCapabilities>({
  profile: {
    assetId: null,
    name: 'Built-in default',
    toolsAllow: null,
    skillsAllow: null,
    scriptsAllow: null,
    maxIterations: null,
  },
  tools: [],
  skills: [],
  scripts: [],
  limits: [],
})
const loading = ref(true)
const error = ref('')
const active = ref<'overview' | 'prompt' | 'tools' | 'skills' | 'scripts'>('overview')
const scope = ref<'conversation' | 'defaults'>('conversation')
const query = ref('')

/** Ticks for the profile being looked at, not necessarily the one running. */
const enabledTools = ref(new Set<string>())
const enabledSkills = ref(new Set<string>())
/** Loop budget the profile asks for; null leaves the agent's own default alone. */
const iterations = ref<number | null>(null)
/** The profile's own instructions; empty adds nothing. */
const promptText = ref('')
/** Role and workflow the profile replaces; empty keeps the built-in text. */
const roleText = ref('')
const workflowText = ref('')
/** The built-in text, for the "insert default" buttons and the protocol block. */
const promptDefaults = ref({ role: '', workflow: '', protocol: '' })

/** What the conversation runs on. */
const boundId = ref<string | null>(null)
const boundName = ref('Built-in default')

/** What the panel is showing and editing; '' is the built-in default. */
const editTarget = ref('')
const editName = ref('Built-in default')
const pickerValue = ref('')
/** Set when a pick has to wait for the unsaved-changes question. */
const pendingPick = ref<string | null>(null)

const dirty = ref(false)
const saving = ref(false)
const switching = ref(false)
const loadingProfile = ref(false)
const status = ref('')
const statusIsError = ref(false)

const profiles = ref<AgentProfileSummary[]>([])
const naming = ref(false)
const newName = ref('')
const importInput = ref<HTMLInputElement | null>(null)

const modelLabel = computed(() => props.modelName?.trim() || 'No model recorded for this conversation')
const contextLabel = computed(() =>
  props.contextLength ? `${props.contextLength.toLocaleString()} tokens` : '',
)
const scopeSubtitle = computed(() =>
  scope.value === 'conversation'
    ? (props.modelName?.trim() || 'This conversation')
    : 'For conversations created from now on',
)
const defaultModelLabel = computed(() =>
  props.defaultModelName?.trim() || 'The default configured for this instance',
)
/** True when the panel is looking at a profile the conversation is not running on. */
const editingElsewhere = computed(() => editTarget.value !== (boundId.value ?? ''))

const sections = computed(() => [
  { id: 'overview' as const, label: 'Overview', count: null as number | null },
  { id: 'prompt' as const, label: 'Prompt', count: null as number | null },
  { id: 'tools' as const, label: 'Tools', count: capabilities.value.tools.length },
  { id: 'skills' as const, label: 'Skills', count: capabilities.value.skills.length },
  { id: 'scripts' as const, label: 'Scripts', count: capabilities.value.scripts.length },
])

const needle = computed(() => query.value.trim().toLowerCase())

const filteredTools = computed(() => {
  if (!needle.value) return capabilities.value.tools
  return capabilities.value.tools.filter((tool) =>
    `${tool.name} ${tool.description} ${tool.capabilities.join(' ')}`.toLowerCase().includes(needle.value),
  )
})

const filteredSkills = computed(() => {
  if (!needle.value) return capabilities.value.skills
  return capabilities.value.skills.filter((skill) =>
    `${skill.id} ${skill.name} ${skill.description}`.toLowerCase().includes(needle.value),
  )
})

const filteredScripts = computed(() => {
  if (!needle.value) return capabilities.value.scripts
  return capabilities.value.scripts.filter((script) =>
    `${script.name} ${script.description}`.toLowerCase().includes(needle.value),
  )
})

function selectScope(next: 'conversation' | 'defaults') {
  scope.value = next
  query.value = ''
}

/** The input is a string; empty means "no budget from the profile". */
const iterationsInput = computed({
  get: () => (iterations.value == null ? '' : String(iterations.value)),
  set: (value: string | number) => {
    const parsed = Number(value)
    iterations.value = Number.isFinite(parsed) && parsed > 0 ? Math.min(200, Math.round(parsed)) : null
  },
})

function markIterations() {
  dirty.value = true
  status.value = ''
}

function markPrompt() {
  dirty.value = true
  status.value = ''
}

function insertDefault(which: 'role' | 'workflow') {
  if (which === 'role') roleText.value = promptDefaults.value.role
  else workflowText.value = promptDefaults.value.workflow
  markPrompt()
}

function clearField(which: 'role' | 'workflow') {
  if (which === 'role') roleText.value = ''
  else workflowText.value = ''
  markPrompt()
}

function toggleTool(name: string) {
  const next = new Set(enabledTools.value)
  if (next.has(name)) next.delete(name)
  else next.add(name)
  enabledTools.value = next
  dirty.value = true
  status.value = ''
}

function toggleSkill(id: string) {
  const next = new Set(enabledSkills.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  enabledSkills.value = next
  dirty.value = true
  status.value = ''
}

/** Everything the build offers, which is what the built-in default allows. */
function enableEverything() {
  enabledTools.value = new Set(capabilities.value.tools.map((tool) => tool.name))
  enabledSkills.value = new Set(capabilities.value.skills.map((skill) => skill.id))
}

/** Reads one profile's allow lists, or everything for the built-in default. */
async function applyProfile(assetId: string | null) {
  if (!assetId) {
    editName.value = 'Built-in default'
    iterations.value = null
    promptText.value = ''
    roleText.value = ''
    workflowText.value = ''
    enableEverything()
    return
  }
  const response = await agentApi.getAgentProfile(assetId)
  const meta = (response.data.meta ?? {}) as Record<string, any>
  editName.value = response.data.name || 'profile'
  const allowOf = (key: string): string[] | null => {
    const list = meta?.[key]?.allow
    return Array.isArray(list) ? list : null
  }
  iterations.value = typeof meta.maxIterations === 'number' ? meta.maxIterations : null
  promptText.value = response.data.body ?? ''
  roleText.value = typeof meta.role === 'string' ? meta.role : ''
  workflowText.value = typeof meta.workflow === 'string' ? meta.workflow : ''
  const tools = allowOf('tools')
  const skills = allowOf('skills')
  enabledTools.value = new Set(tools ?? capabilities.value.tools.map((tool) => tool.name))
  enabledSkills.value = new Set(skills ?? capabilities.value.skills.map((skill) => skill.id))
}

/** Shows another profile without touching what the conversation runs on. */
async function gotoProfile(target: string) {
  loadingProfile.value = true
  status.value = ''
  statusIsError.value = false
  try {
    await applyProfile(target || null)
    editTarget.value = target
    pickerValue.value = target
    dirty.value = false
  } catch (e: any) {
    statusIsError.value = true
    status.value = e?.response?.data?.error || e?.message || 'Could not open that profile.'
    pickerValue.value = editTarget.value
  } finally {
    loadingProfile.value = false
  }
}

/** Choosing in the list is not a switch; unsaved ticks get asked about first. */
function onPick(event: Event) {
  const next = (event.target as HTMLSelectElement).value
  pickerValue.value = next
  if (next === editTarget.value) return
  if (dirty.value) {
    pendingPick.value = next
    return
  }
  void gotoProfile(next)
}

async function resolvePick(choice: 'save' | 'discard' | 'cancel') {
  const next = pendingPick.value
  pendingPick.value = null
  if (next === null) return
  if (choice === 'cancel') {
    pickerValue.value = editTarget.value
    return
  }
  if (choice === 'save') {
    await save()
    if (dirty.value) {
      // The save failed; staying put is the honest thing to do.
      pickerValue.value = editTarget.value
      return
    }
  }
  await gotoProfile(next)
}

function reset() {
  void gotoProfile(editTarget.value)
  status.value = ''
}

/** Everything a profile says about itself, in the shape the daemon stores. */
function profileMeta(): Record<string, unknown> {
  const meta: Record<string, unknown> = {
    tools: { allow: [...enabledTools.value].sort() },
    skills: { allow: [...enabledSkills.value].sort() },
  }
  if (iterations.value != null) meta.maxIterations = iterations.value
  if (roleText.value.trim()) meta.role = roleText.value
  if (workflowText.value.trim()) meta.workflow = workflowText.value
  return meta
}

/**
 * Writes the ticks to the profile being edited.
 *
 * The built-in default cannot be edited — every conversation that never chose a profile uses
 * it — so saving on it writes a copy and hands this conversation to that copy.
 */
async function save() {
  saving.value = true
  status.value = ''
  statusIsError.value = false
  try {
    const meta = profileMeta()
    if (!editTarget.value) {
      const saved = await agentApi.saveAgentProfile({
        name: `${editName.value} (copy)`,
        body: promptText.value,
        meta,
      })
      await loadProfiles()
      await gotoProfile(saved.data.assetId)
      if (props.sessionId) await agentApi.updateSession(props.sessionId, { profileId: saved.data.assetId })
      await reloadBinding()
      status.value = `Saved as '${saved.data.name}' — this conversation now uses it.`
      return
    }
    const saved = await agentApi.saveAgentProfile({
      assetId: editTarget.value,
      name: editName.value,
      body: promptText.value,
      meta,
    })
    editName.value = saved.data.name
    await loadProfiles()
    dirty.value = false
    status.value = editingElsewhere.value
      ? "Saved — this conversation keeps using its own profile until you switch."
      : 'Saved — applies from the next turn.'
  } catch (e: any) {
    statusIsError.value = true
    status.value = e?.response?.data?.error || e?.message || 'Could not save the profile.'
  } finally {
    saving.value = false
  }
}

async function loadProfiles() {
  try {
    const response = await agentApi.listAgentProfiles()
    profiles.value = response.data.profiles ?? []
  } catch {
    profiles.value = []
  }
}

/** Re-reads which profile the conversation runs on, without touching the edit target. */
async function reloadBinding() {
  try {
    const response = await agentApi.getAgentCapabilities(props.sessionId)
    boundId.value = response.data.profile?.assetId ?? null
    boundName.value = response.data.profile?.name ?? 'Built-in default'
  } catch {
    /* the button state stays as it was */
  }
}

/** Hands the conversation to the profile being looked at. */
async function applySwitch() {
  if (!props.sessionId) return
  switching.value = true
  status.value = ''
  statusIsError.value = false
  try {
    await agentApi.updateSession(props.sessionId, { profileId: editTarget.value })
    boundId.value = editTarget.value || null
    boundName.value = editName.value
    status.value = `This conversation now uses '${editName.value}' — from the next turn.`
    note('ok', `Agent profile switched to '${editName.value}'.`)
  } catch (e: any) {
    statusIsError.value = true
    status.value = e?.response?.data?.error || e?.message || 'Could not switch profile.'
    note('error', `Switching the agent profile failed: ${status.value}`)
  } finally {
    switching.value = false
  }
}

function startNew() {
  newName.value = ''
  naming.value = true
}

async function commitNew() {
  const name = newName.value.trim()
  if (!name) return
  naming.value = false
  try {
    const saved = await agentApi.saveAgentProfile({
      name,
      body: promptText.value,
      meta: profileMeta(),
    })
    await loadProfiles()
    await gotoProfile(saved.data.assetId)
    status.value = `Created '${saved.data.name}'. Press "Use in this conversation" to run on it.`
  } catch (e: any) {
    statusIsError.value = true
    status.value = e?.response?.data?.error || e?.message || 'Could not create the profile.'
  }
}

async function duplicateProfile() {
  if (!editTarget.value) return
  try {
    const saved = await agentApi.saveAgentProfile({
      name: `${editName.value} (copy)`,
      body: promptText.value,
      meta: profileMeta(),
    })
    await loadProfiles()
    await gotoProfile(saved.data.assetId)
    status.value = `Duplicated as '${saved.data.name}'.`
  } catch (e: any) {
    statusIsError.value = true
    status.value = e?.response?.data?.error || e?.message || 'Could not duplicate the profile.'
  }
}

async function deleteProfile() {
  if (!editTarget.value) return
  const doomed = editTarget.value
  const doomedName = editName.value
  if (!window.confirm(`Delete the profile '${doomedName}'?`)) return
  try {
    await agentApi.deleteAgentProfile(doomed)
    if (boundId.value === doomed && props.sessionId) {
      await agentApi.updateSession(props.sessionId, { profileId: '' })
      boundId.value = null
      boundName.value = 'Built-in default'
    }
    await loadProfiles()
    await gotoProfile('')
    status.value = `Deleted '${doomedName}'.`
    statusIsError.value = false
  } catch (e: any) {
    statusIsError.value = true
    status.value = e?.response?.data?.error || e?.message || 'Could not delete the profile.'
  }
}

/** Downloads the profile being edited as a file another instance can import. */
async function exportProfile() {
  if (!editTarget.value) return
  try {
    const response = await agentApi.exportAgentProfile(editTarget.value)
    const blob = new Blob([JSON.stringify(response.data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${editName.value.replace(/[^a-zA-Z0-9._-]/g, '-')}.profile.json`
    link.click()
    URL.revokeObjectURL(url)
  } catch (e: any) {
    statusIsError.value = true
    status.value = e?.response?.data?.error || e?.message || 'Could not export the profile.'
  }
}

function pickImport() {
  importInput.value?.click()
}

/** Importing never overwrites: a taken name is retried with the server's suggestion. */
async function onImportFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    const document = JSON.parse(await file.text())
    let response
    try {
      response = await agentApi.importAgentProfile({ profile: document })
    } catch (e: any) {
      if (e?.response?.status !== 409) throw e
      const suggestion = e.response.data?.suggestion
      if (!suggestion) throw e
      response = await agentApi.importAgentProfile({ profile: document, name: suggestion })
    }
    await loadProfiles()
    await gotoProfile(response.data.assetId)
    status.value = `Imported '${response.data.name}'. Press "Use in this conversation" to run on it.`
    statusIsError.value = false
  } catch (e: any) {
    statusIsError.value = true
    status.value = e?.response?.data?.error || e?.message || 'Could not import that file.'
  }
}

/** Loads the catalogue and opens the profile the conversation runs on. */
async function load() {
  error.value = ''
  loadingProfile.value = true
  try {
    const response = await agentApi.getAgentCapabilities(props.sessionId)
    capabilities.value = response.data
    boundId.value = response.data.profile?.assetId ?? null
    boundName.value = response.data.profile?.name ?? 'Built-in default'
    if (response.data.profileError) {
      statusIsError.value = true
      status.value = response.data.profileError
    }
    await gotoProfile(boundId.value ?? '')
  } catch (e: any) {
    error.value = e?.response?.data?.error || e?.message || 'Could not load what the agent can use.'
  } finally {
    loading.value = false
    loadingProfile.value = false
  }
}

// The panel can be opened before a conversation is chosen; without this it would keep showing
// the previous conversation's profile, and every save would write to the wrong one.
watch(
  () => props.sessionId,
  () => {
    void load()
  },
)

onMounted(async () => {
  void loadProfiles()
  // The defaults make "insert the built-in text" possible; failing to fetch them only costs
  // that button, so it must not block the panel.
  try {
    const response = await agentApi.getAgentPromptDefaults()
    promptDefaults.value = response.data
  } catch {
    /* the editor still works, it just cannot prefill */
  }
  void load()
})
</script>

<style scoped>
.settings-panel {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  background: var(--vscode-editorWidget-background, #1e1e2e);
  border-radius: inherit;
  overflow: hidden;
}

.settings-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--akiba-border, #333346);
}

.settings-back {
  background: transparent;
  border: 1px solid var(--akiba-border, #333346);
  border-radius: 6px;
  color: var(--akiba-text-secondary, #b8c0d8);
  font-size: 16px;
  line-height: 1;
  padding: 2px 8px 4px;
  cursor: pointer;
}

.settings-back:hover {
  color: var(--akiba-text, #e6e9f5);
  border-color: var(--akiba-text-secondary, #b8c0d8);
}

.settings-title-group {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1 1 auto;
}

.settings-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--akiba-text, #e6e9f5);
}

.settings-subtitle {
  font-size: 11.5px;
  color: var(--akiba-muted, #9aa3b8);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.settings-scopes {
  display: flex;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--akiba-border, #333346);
  border-radius: 7px;
  flex: 0 0 auto;
}

.settings-scope {
  background: transparent;
  border: none;
  border-radius: 5px;
  color: var(--akiba-muted, #9aa3b8);
  font-size: 11.5px;
  padding: 3px 10px;
  cursor: pointer;
}

.settings-scope:hover {
  color: var(--akiba-text, #e6e9f5);
}

.settings-scope.active {
  background: color-mix(in srgb, var(--akiba-info, #7fb0ff) 20%, transparent);
  color: var(--akiba-text, #e6e9f5);
}

.settings-scope-note {
  font-size: 11.5px;
  color: var(--akiba-muted, #9aa3b8);
  border-left: 2px solid color-mix(in srgb, var(--akiba-info, #7fb0ff) 45%, transparent);
  padding: 4px 0 4px 9px;
  margin-bottom: 10px;
}

.settings-profile-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--akiba-border, #333346);
  flex-wrap: wrap;
}

.settings-profile-label {
  font-size: 11.5px;
  color: var(--akiba-muted, #9aa3b8);
}

.settings-profile-select {
  background: color-mix(in srgb, var(--akiba-text, #e6e9f5) 6%, transparent);
  border: 1px solid var(--akiba-border, #333346);
  border-radius: 6px;
  color: var(--akiba-text, #e6e9f5);
  font-size: 12px;
  padding: 4px 8px;
  max-width: 240px;
}

.settings-file {
  display: none;
}

.settings-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
}

.settings-btn {
  background: color-mix(in srgb, var(--akiba-info, #7fb0ff) 22%, transparent);
  border: 1px solid color-mix(in srgb, var(--akiba-info, #7fb0ff) 45%, transparent);
  border-radius: 6px;
  color: var(--akiba-text, #e6e9f5);
  font-size: 12px;
  padding: 4px 12px;
  cursor: pointer;
}

.settings-btn:disabled {
  opacity: 0.6;
  cursor: default;
}

.settings-btn.ghost {
  background: transparent;
  border-color: var(--akiba-border, #333346);
  color: var(--akiba-muted, #9aa3b8);
}

.settings-status {
  font-size: 11.5px;
  color: var(--akiba-success, #8bd18b);
  max-width: 320px;
}

.settings-status.error {
  color: var(--akiba-danger, #ff8f8f);
}

.settings-row-actions {
  display: flex;
  gap: 6px;
  margin-top: 6px;
}

.settings-details {
  margin-top: 18px;
  font-size: 11.5px;
  color: var(--akiba-muted, #9aa3b8);
}

.settings-details summary {
  cursor: pointer;
  padding: 4px 0;
}

.settings-pre {
  margin: 6px 0 0;
  padding: 9px 10px;
  max-height: 260px;
  overflow: auto;
  white-space: pre-wrap;
  background: color-mix(in srgb, var(--akiba-text, #e6e9f5) 4%, transparent);
  border: 1px solid var(--akiba-border, #333346);
  border-radius: 6px;
  font-family: var(--akiba-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
}

.settings-textarea {
  width: 100%;
  box-sizing: border-box;
  background: color-mix(in srgb, var(--akiba-text, #e6e9f5) 5%, transparent);
  border: 1px solid var(--akiba-border, #333346);
  border-radius: 6px;
  color: var(--akiba-text, #e6e9f5);
  font-family: var(--akiba-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 12px;
  line-height: 1.5;
  padding: 9px 10px;
  resize: vertical;
}

.settings-number {
  width: 140px;
  background: color-mix(in srgb, var(--akiba-text, #e6e9f5) 6%, transparent);
  border: 1px solid var(--akiba-border, #333346);
  border-radius: 6px;
  color: var(--akiba-text, #e6e9f5);
  font-size: 12.5px;
  padding: 5px 8px;
}

.settings-check {
  margin: 0;
  accent-color: var(--akiba-info, #7fb0ff);
  cursor: pointer;
}

.settings-readonly {
  font-size: 11px;
  color: var(--akiba-muted, #9aa3b8);
  border: 1px solid var(--akiba-border, #333346);
  border-radius: 10px;
  padding: 2px 8px;
  flex: 0 0 auto;
}

.settings-body {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
}

.settings-sections {
  width: 180px;
  flex: 0 0 180px;
  border-right: 1px solid var(--akiba-border, #333346);
  padding: 8px 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  overflow-y: auto;
}

.settings-section {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  background: transparent;
  border: none;
  border-radius: 6px;
  color: var(--akiba-text-secondary, #b8c0d8);
  font-size: 12.5px;
  padding: 7px 9px;
  cursor: pointer;
  text-align: left;
}

.settings-section:hover {
  background: color-mix(in srgb, var(--akiba-text, #e6e9f5) 6%, transparent);
}

.settings-section.active {
  background: color-mix(in srgb, var(--akiba-info, #7fb0ff) 16%, transparent);
  color: var(--akiba-text, #e6e9f5);
}

.settings-section-count {
  font-size: 11px;
  color: var(--akiba-muted, #9aa3b8);
}

.settings-content {
  flex: 1 1 auto;
  min-width: 0;
  padding: 12px 16px 24px;
  overflow-y: auto;
}

.settings-block {
  margin-bottom: 22px;
}

.settings-block-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--akiba-text, #e6e9f5);
  margin-bottom: 6px;
}

.settings-block-hint {
  font-size: 11.5px;
  color: var(--akiba-muted, #9aa3b8);
  margin-bottom: 10px;
}

.settings-kv {
  display: flex;
  gap: 12px;
  font-size: 12.5px;
  padding: 4px 0;
}

.settings-k {
  width: 130px;
  color: var(--akiba-muted, #9aa3b8);
  flex: 0 0 130px;
}

.settings-v {
  color: var(--akiba-text, #e6e9f5);
  min-width: 0;
  word-break: break-word;
}

.settings-limit {
  display: grid;
  grid-template-columns: 140px 200px 1fr;
  gap: 10px;
  align-items: baseline;
  font-size: 12px;
  padding: 6px 0;
  border-top: 1px solid color-mix(in srgb, var(--akiba-border, #333346) 60%, transparent);
}

.settings-limit-label {
  color: var(--akiba-text, #e6e9f5);
}

.settings-limit-value {
  color: var(--akiba-warning, #ffce80);
}

.settings-limit-note {
  color: var(--akiba-muted, #9aa3b8);
}

.settings-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}

.settings-search {
  flex: 1 1 auto;
  background: color-mix(in srgb, var(--akiba-text, #e6e9f5) 6%, transparent);
  border: 1px solid var(--akiba-border, #333346);
  border-radius: 6px;
  color: var(--akiba-text, #e6e9f5);
  font-size: 12.5px;
  padding: 6px 9px;
}

.settings-search::placeholder {
  color: var(--akiba-muted, #9aa3b8);
}

.settings-toolbar-count {
  font-size: 11.5px;
  color: var(--akiba-muted, #9aa3b8);
  flex: 0 0 auto;
}

.settings-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.settings-row {
  padding: 9px 0;
  border-bottom: 1px solid color-mix(in srgb, var(--akiba-border, #333346) 55%, transparent);
}

.settings-row-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 3px;
}

.settings-name {
  font-size: 12.5px;
  color: var(--akiba-text, #e6e9f5);
}

.settings-desc {
  font-size: 12px;
  color: var(--akiba-text-secondary, #b8c0d8);
  line-height: 1.45;
}

.settings-meta {
  font-size: 11px;
  color: var(--akiba-muted, #9aa3b8);
  margin-left: auto;
}

.settings-risk {
  font-size: 10.5px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  border-radius: 9px;
  padding: 1px 7px;
  border: 1px solid currentColor;
}

.settings-risk.low {
  color: var(--akiba-success, #8bd18b);
}

.settings-risk.medium {
  color: var(--akiba-warning, #ffce80);
}

.settings-risk.high {
  color: var(--akiba-danger, #ff8f8f);
}

.settings-risk.unknown {
  color: var(--akiba-muted, #9aa3b8);
}

.settings-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 5px;
}

.settings-chip {
  font-size: 10.5px;
  color: var(--akiba-muted, #9aa3b8);
  background: color-mix(in srgb, var(--akiba-text, #e6e9f5) 7%, transparent);
  border-radius: 8px;
  padding: 1px 7px;
}

.settings-note {
  font-size: 12.5px;
  color: var(--akiba-muted, #9aa3b8);
  padding: 6px 0;
}

.settings-note.error {
  color: var(--akiba-danger, #ff8f8f);
}

.mono {
  font-family: var(--akiba-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
}
</style>
