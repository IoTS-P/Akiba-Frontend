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
      <select
        v-model="pendingProfileId"
        class="settings-profile-select"
        title="Which profile this conversation runs on"
      >
        <option value="">Built-in default</option>
        <option v-for="item in profiles" :key="item.assetId" :value="item.assetId">{{ item.name }}</option>
      </select>
      <button
        v-if="pendingProfileId !== (profileId ?? '')"
        type="button"
        class="settings-btn"
        :disabled="switching"
        @click="applySwitch"
      >{{ switching ? 'Switching…' : 'Switch' }}</button>
      <button type="button" class="settings-btn ghost" @click="startNew">New</button>
      <button type="button" class="settings-btn ghost" :disabled="!profileId" @click="duplicateProfile">Duplicate</button>
      <button type="button" class="settings-btn ghost" :disabled="!profileId" @click="deleteProfile">Delete</button>
      <button type="button" class="settings-btn ghost" :disabled="!profileId" @click="exportProfile">Export</button>
      <button type="button" class="settings-btn ghost" @click="pickImport">Import</button>
      <input ref="importInput" type="file" accept=".json,application/json" class="settings-file" @change="onImportFile" />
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
        <div v-if="loading" class="settings-note">Loading…</div>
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
 * What this conversation can use: the tools the build offers, the skills it may follow, the
 * scripts it may run, and the limits it cannot change.
 *
 * Read-only on purpose. The panel is where an agent profile will be edited; showing the real
 * lists first means the editable version can be judged against the truth.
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
  profile: { assetId: null, name: 'Built-in default', toolsAllow: [], skillsAllow: [], scriptsAllow: [] },
  tools: [],
  skills: [],
  scripts: [],
  limits: [],
})
const loading = ref(true)
const error = ref('')
const active = ref<'overview' | 'tools' | 'skills' | 'scripts'>('overview')
const scope = ref<'conversation' | 'defaults'>('conversation')

const scopeSubtitle = computed(() =>
  scope.value === 'conversation'
    ? (props.modelName?.trim() || 'This conversation')
    : 'For conversations created from now on',
)
const defaultModelLabel = computed(() =>
  props.defaultModelName?.trim() || 'The default configured for this instance',
)

function selectScope(next: 'conversation' | 'defaults') {
  scope.value = next
  query.value = ''
}
const query = ref('')

/** What the conversation may use, as checkboxes the reader can change. */
const enabledTools = ref(new Set<string>())
const enabledSkills = ref(new Set<string>())
const profileName = ref('')
const profileId = ref<string | null>(null)
const dirty = ref(false)
const saving = ref(false)
const status = ref('')
const statusIsError = ref(false)

/** Every saved profile, for the picker. */
const profiles = ref<AgentProfileSummary[]>([])
/** What the picker shows; it differs from [profileId] until Switch is pressed. */
const pendingProfileId = ref('')
const switching = ref(false)
const naming = ref(false)
const newName = ref('')
const importInput = ref<HTMLInputElement | null>(null)

const modelLabel = computed(() => props.modelName?.trim() || 'No model recorded for this conversation')
const contextLabel = computed(() =>
  props.contextLength ? `${props.contextLength.toLocaleString()} tokens` : '',
)

const sections = computed(() => [
  { id: 'overview' as const, label: 'Overview', count: null as number | null },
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

/**
 * Loads the catalogue and the profile in force.
 *
 * The lists come back marked with what is enabled, which is also how the checkboxes start:
 * the panel must show what the agent can actually do now, not a guess at it.
 */
async function load() {
  error.value = ''
  try {
    const response = await agentApi.getAgentCapabilities(props.sessionId)
    capabilities.value = response.data
    profileId.value = response.data.profile?.assetId ?? null
    profileName.value = response.data.profile?.name ?? 'Built-in default'
    pendingProfileId.value = profileId.value ?? ''
    if (response.data.profileError) {
      statusIsError.value = true
      status.value = response.data.profileError
    }
    enabledTools.value = new Set(response.data.tools.filter((t) => t.enabled).map((t) => t.name))
    enabledSkills.value = new Set(response.data.skills.filter((s) => s.enabled).map((s) => s.id))
    dirty.value = false
  } catch (e: any) {
    error.value = e?.response?.data?.error || e?.message || 'Could not load what the agent can use.'
  } finally {
    loading.value = false
  }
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

function reset() {
  void load()
  status.value = ''
}

/**
 * Saves the checked sets as the conversation's profile.
 *
 * A conversation on the built-in default has no row to edit, so the first save writes a copy
 * and points the conversation at it — changing the default would change every other
 * conversation that has never chosen one.
 */
async function save() {
  saving.value = true
  status.value = ''
  statusIsError.value = false
  try {
    const meta: Record<string, unknown> = {
      tools: { allow: [...enabledTools.value].sort() },
      skills: { allow: [...enabledSkills.value].sort() },
    }
    const name = profileId.value ? profileName.value : `${profileName.value} (copy)`
    const saved = await agentApi.saveAgentProfile({ assetId: profileId.value, name, meta })
    profileId.value = saved.data.assetId
    profileName.value = saved.data.name
    if (props.sessionId) {
      await agentApi.updateSession(props.sessionId, { profileId: saved.data.assetId })
    }
    dirty.value = false
    status.value = 'Saved — applies from the next turn.'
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

/**
 * Point the conversation at the profile the picker shows.
 *
 * Choosing in the list changes nothing by itself: a switch is a real change of what the agent
 * may do, and unsaved ticks would be lost with it, so the reader confirms both.
 */
async function applySwitch() {
  const next = pendingProfileId.value
  if (!props.sessionId) return
  if (dirty.value && !window.confirm('The unsaved ticks will be lost. Switch anyway?')) {
    pendingProfileId.value = profileId.value ?? ''
    return
  }
  switching.value = true
  status.value = ''
  statusIsError.value = false
  try {
    await agentApi.updateSession(props.sessionId, { profileId: next })
    await Promise.all([load(), loadProfiles()])
    const label = next ? (profiles.value.find((p) => p.assetId === next)?.name ?? 'profile') : 'Built-in default'
    status.value = `Switched to '${label}' — applies from the next turn.`
    note('ok', `Agent profile switched to '${label}'.`)
  } catch (e: any) {
    pendingProfileId.value = profileId.value ?? ''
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

/** Creates a profile: from the ticked boxes, or as a copy of the one in force. */
async function createProfile(name: string) {
  const meta: Record<string, unknown> = {
    tools: { allow: [...enabledTools.value].sort() },
    skills: { allow: [...enabledSkills.value].sort() },
  }
  const saved = await agentApi.saveAgentProfile({ name, meta })
  if (props.sessionId) await agentApi.updateSession(props.sessionId, { profileId: saved.data.assetId })
  await Promise.all([load(), loadProfiles()])
  statusIsError.value = false
  status.value = `Created '${saved.data.name}' — applies from the next turn.`
}

async function commitNew() {
  const name = newName.value.trim()
  if (!name) return
  naming.value = false
  try {
    await createProfile(name)
  } catch (e: any) {
    statusIsError.value = true
    status.value = e?.response?.data?.error || e?.message || 'Could not create the profile.'
  }
}

async function duplicateProfile() {
  const name = `${profileName.value} (copy)`
  try {
    await createProfile(name)
  } catch (e: any) {
    statusIsError.value = true
    status.value = e?.response?.data?.error || e?.message || 'Could not duplicate the profile.'
  }
}

async function deleteProfile() {
  if (!profileId.value || !props.sessionId) return
  if (!window.confirm(`Delete the profile '${profileName.value}'? The conversation goes back to the built-in default.`)) return
  const doomed = profileId.value
  try {
    await agentApi.deleteAgentProfile(doomed)
    await agentApi.updateSession(props.sessionId, { profileId: '' })
    await Promise.all([load(), loadProfiles()])
    statusIsError.value = false
    status.value = `Deleted '${profileName.value}' — the conversation is back on the built-in default.`
  } catch (e: any) {
    statusIsError.value = true
    status.value = e?.response?.data?.error || e?.message || 'Could not delete the profile.'
  }
}

/** Downloads the profile as a file another instance can import. */
async function exportProfile() {
  if (!profileId.value) return
  try {
    const response = await agentApi.exportAgentProfile(profileId.value)
    const blob = new Blob([JSON.stringify(response.data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${profileName.value.replace(/[^a-zA-Z0-9._-]/g, '-')}.profile.json`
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
    if (props.sessionId) await agentApi.updateSession(props.sessionId, { profileId: response.data.assetId })
    await Promise.all([load(), loadProfiles()])
    statusIsError.value = false
    status.value = `Imported '${response.data.name}' — applies from the next turn.`
  } catch (e: any) {
    statusIsError.value = true
    status.value = e?.response?.data?.error || e?.message || 'Could not import that file.'
  }
}

// The panel can be opened before a conversation is chosen (a refresh lands on an empty
// page); without this it would keep showing the default profile for the session picked
// afterwards, and every save would copy the default instead of editing that session's own.
watch(
  () => props.sessionId,
  () => {
    void load()
  },
)

onMounted(() => {
  void loadProfiles()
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
