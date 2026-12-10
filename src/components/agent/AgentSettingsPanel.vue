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
      <span class="settings-readonly">Read-only for now</span>
    </header>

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
import { computed, onMounted, ref } from 'vue'
import { agentApi } from '@/services/api'
import type { AgentCapabilities } from '@/types'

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
}>()
defineEmits<{ close: [] }>()

const capabilities = ref<AgentCapabilities>({ tools: [], skills: [], scripts: [], limits: [] })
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

onMounted(async () => {
  try {
    const response = await agentApi.getAgentCapabilities()
    capabilities.value = response.data
  } catch (e: any) {
    error.value = e?.response?.data?.error || e?.message || 'Could not load what the agent can use.'
  } finally {
    loading.value = false
  }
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
