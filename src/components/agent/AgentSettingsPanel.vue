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

    <div v-if="scope === 'conversation' && isBuiltin" class="settings-scope-note">
      The built-in default is read-only. Duplicate it (or press New) to make a profile you can
      change.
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

    <!-- Saving over a fixed block asks here, at the top, where the Save button is. -->
    <div v-if="confirmingRules" class="rules-dialog-backdrop">
      <div class="rules-dialog">
        <div class="rules-dialog-title">Blocks the agent depends on were changed</div>
        <p class="rules-dialog-text">
          You changed <strong>{{ protectedChanged.join(', ') }}</strong>. The parser and the
          safety floor live in those blocks; a mistake there fails quietly.
        </p>
        <div class="rules-dialog-actions">
          <button type="button" class="settings-btn ghost" @click="confirmingRules = false">Cancel</button>
          <button type="button" class="settings-btn" @click="confirmSaveRules">Save anyway</button>
        </div>
      </div>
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
                :disabled="isBuiltin"
                @input="markIterations"
              />
            </div>

            <div v-if="scope === 'conversation'" class="settings-block">
              <div class="settings-block-title">Context compaction</div>
              <div class="settings-block-hint">
                Compact the conversation when it reaches this share of the model's context
                window. Blank uses 50%; lower values compact earlier.
              </div>
              <input
                v-model.number="compactThresholdInput"
                class="settings-number"
                type="number"
                min="10"
                max="95"
                step="1"
                placeholder="50"
                :disabled="isBuiltin"
                @input="markCompactThreshold"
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
          <!-- Prompt: the system prompt and the agent rules are the profile's to change.
               Blocks that the runtime depends on are marked and confirmed before saving. -->
          <template v-else-if="active === 'prompt'">
            <div class="settings-block-hint">
              A blank box keeps the built-in text. Blocks marked
              <span class="rules-badge protected">mostly fixed</span> are what the runtime relies
              on — the protocol block especially, since it defines the tool-call shape; you may
              edit them, but saving asks again.
            </div>

            <AgentPresetBar
              kind="prompt"
              :payload="promptPreset"
              :disabled="isBuiltin"
              @apply="applyPromptPreset"
            />

            <div class="settings-block">
              <div class="settings-block-title">System prompt</div>
              <div class="settings-block-hint">
                Who the agent is and what it is for. The built-in text pins it to binary
                analysis; replace it when that is not what this profile is for.
              </div>
              <textarea
                v-model="systemPromptText"
                class="settings-textarea"
                rows="8"
                spellcheck="false"
                placeholder="Built-in system prompt (leave blank to keep it)"
                :disabled="isBuiltin"
                @input="markPrompt"
              />
              <div class="settings-row-actions">
                <button type="button" class="settings-btn ghost" :disabled="isBuiltin || !promptDefaults.systemPrompt" @click="insertDefault()">
                  Insert built-in
                </button>
                <button type="button" class="settings-btn ghost" :disabled="isBuiltin || !systemPromptText" @click="clearField()">Clear</button>
              </div>
            </div>

            <div class="settings-block">
              <div class="settings-block-title">Agent rules</div>
              <div class="settings-block-hint">
                One card per block; the tag around it is written for you. Editing any card
                stores the whole rule set in this profile, so later framework changes to the
                rules will not reach it.
              </div>
              <div class="settings-row-actions">
                <button type="button" class="settings-btn ghost" :disabled="isBuiltin" @click="addRuleBlock">Add block</button>
                <button
                  type="button"
                  class="settings-btn ghost"
                  :disabled="isBuiltin || !promptDefaults.agentRules"
                  @click="restoreAllRules"
                >Restore all defaults</button>
              </div>
            </div>

            <div
              v-for="(block, index) in rulesBlocks"
              :key="block.key"
              class="rules-block"
              :class="{ protected: isProtected(block.tag), changed: isChanged(block), custom: !defaultBlock(block.tag) }"
            >
              <div class="rules-block-head">
                <input
                  v-model="block.tag"
                  class="rules-tag-input mono"
                  :class="{ invalid: block.tag && !validTag(block.tag) }"
                  spellcheck="false"
                  placeholder="no tag"
                  :disabled="isBuiltin"
                  @input="markRules"
                />
                <span class="rules-badge" :class="isProtected(block.tag) ? 'protected' : 'tunable'">
                  {{ isProtected(block.tag) ? 'mostly fixed' : (defaultBlock(block.tag) ? 'tunable' : 'custom') }}
                </span>
                <span v-if="isChanged(block)" class="rules-block-changed">edited</span>
                <button
                  v-if="defaultBlock(block.tag)"
                  type="button"
                  class="settings-btn ghost rules-block-reset"
                  :disabled="isBuiltin || block.text.trim() === defaultBlock(block.tag)?.trim()"
                  @click="restoreRuleBlock(index)"
                >Restore default</button>
                <button
                  type="button"
                  class="settings-btn ghost"
                  title="Remove this block"
                  :disabled="isBuiltin"
                  @click="removeRuleBlock(index)"
                >✕</button>
              </div>
              <textarea
                v-model="block.text"
                class="settings-textarea rules-block-text"
                :rows="block.tag ? 6 : 3"
                spellcheck="false"
                :disabled="isBuiltin"
                @input="markRules"
              />
              <!-- The question belongs to this card: at the bottom of a long list it reads as
                   nothing having happened. -->
              <div v-if="restoringRule === index" class="rules-confirm">
                <span>Discard the current text of this block and put the built-in text back?</span>
                <button type="button" class="settings-btn" @click="confirmRestore()">Restore</button>
                <button type="button" class="settings-btn ghost" @click="restoringRule = null">Cancel</button>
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
                :disabled="isBuiltin"
                @input="markPrompt"
              />
            </div>

          </template>

          <template v-else-if="active === 'hooks'">
            <div class="settings-heading">
              <div>
                <div class="settings-title">Iteration &amp; Hooks</div>
                <div class="settings-subtitle">The loop this profile runs, and the points it offers.</div>
              </div>
              <span class="settings-chip" :class="{ on: !!hooksScript.trim() }">
                {{ hooksScript.trim() ? `${hooksScript.trim().length} chars` : 'none' }}
              </span>
            </div>

            <AgentPresetBar
              kind="iteration"
              :payload="iterationPreset"
              :disabled="isBuiltin"
              @apply="applyIterationPreset"
            />

            <div class="settings-block">
              <div class="settings-block-title">Iteration</div>
              <div v-if="iterationSpecs.length" class="settings-kv">
                <span class="settings-k">Loop</span>
                <span class="settings-v">{{ currentIteration?.label }}</span>
              </div>
              <div v-if="currentIteration" class="settings-block-hint">{{ currentIteration.summary }}</div>
              <div v-if="iterationSpecs.length <= 1" class="settings-block-hint">
                This build runs one loop, so there is nothing to choose yet. A hook is written
                against its points, which is why the two sit together: choosing another loop would
                change both the loop and the methods worth defining.
              </div>
            </div>

            <div class="settings-block">
              <div class="settings-block-title">Script</div>
              <div class="settings-block-hint">
                Define <code>class Hooks</code> with one method per point. A method takes
                <code>ctx: Map&lt;String, Any?&gt;</code> and returns directions, any of
                <code>userMessages</code>, <code>systemPromptAppend</code>, <code>rejectAnswer</code>,
                <code>skipCurrentAction</code>, <code>blockCurrentAction</code>,
                <code>forceCompaction</code>, <code>loopBreakReason</code>. A point without a method
                does nothing. Each call gets two seconds; a hook that throws is logged and ignored —
                a hook is advice, never a precondition, and it cannot stop a turn on its own.
              </div>
              <!-- A tab around the editor: the file has a name, so it reads as one the agent
                   will load rather than a text field. -->
              <div class="settings-tabbar">
                <div class="settings-tab" :class="{ active: true }">
                  <span class="settings-tab-name">Hooks.kts</span>
                  <span v-if="hooksDirty" class="settings-tab-dot" />
                </div>
                <div class="settings-tabbar-actions">
                  <button
                    type="button"
                    class="settings-btn ghost"
                    :disabled="isBuiltin || checkingHooks"
                    @click="checkHooksNow"
                  >{{ checkingHooks ? 'Checking…' : 'Check' }}</button>
                  <button
                    type="button"
                    class="settings-btn ghost"
                    :disabled="isBuiltin || !promptDefaults.hookScript"
                    @click="copyBuiltinHooks"
                  >Copy built-in</button>
                  <button
                    type="button"
                    class="settings-btn ghost"
                    :disabled="isBuiltin || !hooksScript.trim()"
                    @click="clearHooks"
                  >Clear</button>
                </div>
              </div>
              <!-- A plain box: the shared Monaco component did not take its text in this panel and
                   left an empty, uneditable area. Highlighting can come back when that is fixed. -->
              <textarea
                class="settings-textarea rules-block-text hooks-textarea"
                rows="18"
                spellcheck="false"
                :value="hooksScript"
                :disabled="isBuiltin"
                placeholder="class Hooks {&#10;    fun afterToolExecution(ctx: Map&lt;String, Any?&gt;): Map&lt;String, Any?&gt; = emptyMap()&#10;}"
                @input="onHooksInput(($event.target as HTMLTextAreaElement).value)"
              />
              <div v-if="isBuiltin && !hooksScript.trim()" class="settings-block-hint warn">
                The default script did not arrive with the rest of the panel — reload the page
                once. The box stays read-only either way.
              </div>
              <div v-else-if="isBuiltin" class="settings-block-hint">
                This is the script the built-in default shows. It runs only once a profile copies
                it — the default itself stores no script.
              </div>
            </div>

            <div class="settings-block">
              <div class="settings-block-title">Points this loop calls</div>
              <table class="settings-table">
                <thead>
                  <tr><th>Point</th><th>Context keys</th></tr>
                </thead>
                <tbody>
                  <tr v-for="point in currentIteration?.hooks ?? []" :key="point.name">
                    <td><code>{{ point.name }}</code></td>
                    <td>{{ point.context }}</td>
                  </tr>
                </tbody>
              </table>
              <div v-if="unusedHooks.length" class="settings-block-hint warn">
                Not called by {{ currentIteration?.label ?? 'this loop' }}:
                <code v-for="name in unusedHooks" :key="name">{{ name }}</code> — the method is
                harmless, it just never runs.
              </div>
            </div>
          </template>

          <!-- Tools: the catalogue the build offers, with the risk it carries. -->
          <template v-else-if="active === 'tools'">
            <div v-if="scope === 'defaults'" class="settings-scope-note">
              What a new conversation starts with. Until profiles exist this is the same
              built-in catalogue this conversation is using.
            </div>
            <AgentPresetBar
              kind="capabilities"
              :payload="capabilitiesPreset"
              :disabled="isBuiltin"
              @apply="applyCapabilitiesPreset"
            />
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
                    :disabled="scope === 'defaults' || isBuiltin"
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
                    :disabled="scope === 'defaults' || isBuiltin"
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
            <div class="settings-block-hint">
              Unticking a script hides it from search, reading and running: the agent cannot reach
              it even if it knows the name. Left alone, a profile allows the shipped library only;
              <strong>workspace</strong> scripts an agent wrote stay reachable as files through
              <code>run_script</code>, which is how they were meant to be used.
            </div>
            <div class="settings-toolbar">
              <input v-model="query" class="settings-search" type="search" placeholder="Filter scripts…" />
              <span class="settings-toolbar-count">{{ filteredScripts.length }} of {{ capabilities.scripts.length }}</span>
              <button
                type="button"
                class="settings-btn ghost"
                :disabled="scope === 'defaults' || isBuiltin"
                @click="selectOfficialScripts"
              >Official only</button>
            </div>
            <div v-if="!capabilities.scripts.length" class="settings-note">
              The script library is empty. The agent can add one with <code>register_script</code>.
            </div>
            <ul v-else class="settings-list">
              <li v-for="script in filteredScripts" :key="script.id" class="settings-row">
                <div class="settings-row-head">
                  <input
                    class="settings-check"
                    type="checkbox"
                    :checked="enabledScripts.has(script.name)"
                    :disabled="scope === 'defaults' || isBuiltin"
                    @change="toggleScript(script.name)"
                  />
                  <span class="settings-name mono">{{ script.name }}</span>
                  <span class="settings-meta">
                    {{ script.official ? 'official' : 'workspace' }} · {{ script.language }} · #{{ script.id }}
                  </span>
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
const active = ref<'overview' | 'prompt' | 'hooks' | 'tools' | 'skills' | 'scripts'>('overview')
const scope = ref<'conversation' | 'defaults'>('conversation')
const query = ref('')

/** Ticks for the profile being looked at, not necessarily the one running. */
const enabledTools = ref(new Set<string>())
const enabledSkills = ref(new Set<string>())
const enabledScripts = ref(new Set<string>())
/** Loop budget the profile asks for; null leaves the agent's own default alone. */
const iterations = ref<number | null>(null)
/** Context compaction share from the profile, as a percentage; null uses the 50% default. */
const compactThresholdPercent = ref<number | null>(null)
/** The profile's own instructions; empty adds nothing. */
const promptText = ref('')
/** The system prompt the profile replaces; empty keeps the built-in text. */
const systemPromptText = ref('')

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
/** The profile's hook script, empty when it has none. */
const hooksScript = ref('')



/** The text as loaded, so the tab can show whether the box has unsaved edits. */
const hooksSaved = ref('')

const hooksDirty = computed(() => hooksScript.value !== hooksSaved.value)

function onHooksInput(value: string) {
  hooksScript.value = value
  markPrompt()
}

/** Set while the compiler is being asked about the script. */
const checkingHooks = ref(false)

/**
 * Asks the server whether the script compiles, before it is saved.
 *
 * Saving a script that does not compile would leave the profile looking configured while the
 * turn quietly ran on the default harness; the answer belongs on screen, with the line number.
 */
async function auditHooks(force = false): Promise<boolean> {
  const source = hooksScript.value.trim()
  // Compiling costs a second; an unchanged script was already accepted by the compiler.
  if (!source || (!force && !hooksDirty.value)) return true
  checkingHooks.value = true
  try {
    const response = await agentApi.checkAgentHooks(hooksScript.value)
    if (response.data.ok) return true
    const lines = response.data.problems
      .slice(0, 3)
      .map((problem) => (problem.line ? `line ${problem.line}: ${problem.message}` : problem.message))
    const more = response.data.problems.length > 3 ? ` (+${response.data.problems.length - 3} more)` : ''
    statusIsError.value = true
    status.value = `Hooks.kts does not compile — ${lines.join('; ')}${more}`
    return false
  } catch (e: any) {
    statusIsError.value = true
    status.value = e?.response?.data?.error || e?.message || 'Could not check the hooks script.'
    return false
  } finally {
    checkingHooks.value = false
  }
}

/** The Check button: the same audit, with a plain answer when it is clean. */
async function checkHooksNow() {
  statusIsError.value = false
  status.value = ''
  if (!hooksScript.value.trim()) {
    status.value = 'Nothing to check: the box is empty.'
    return
  }
  if (await auditHooks(true)) status.value = 'Hooks.kts compiles.'
}

/** What the prompt section would save: the system prompt and rules live in meta, extras in body. */
const promptPreset = computed(() => ({
  body: promptText.value,
  meta: {
    ...(systemPromptText.value.trim() ? { systemPrompt: systemPromptText.value } : {}),
    ...(rulesChanged.value ? { agentRules: rulesText() } : {}),
  } as Record<string, unknown>,
}))

/** The hook script is the iteration preset; the loop it was written for travels with it. */
const iterationPreset = computed(() => ({
  body: hooksScript.value,
  meta: { iteration: currentIteration.value?.id ?? 'react' } as Record<string, unknown>,
}))

/** Tools, skills and the budget: what a conversation is allowed to do. */
const capabilitiesPreset = computed(() => ({
  body: '',
  meta: {
    tools: { allow: [...enabledTools.value].sort() },
    skills: { allow: [...enabledSkills.value].sort() },
    scripts: { allow: [...enabledScripts.value].sort() },
    maxIterations: iterations.value,
    compactThreshold: compactThresholdPercent.value == null ? null : compactThresholdPercent.value / 100,
  } as Record<string, unknown>,
}))

function applyPromptPreset(value: { body: string; meta: Record<string, unknown> }) {
  promptText.value = value.body
  systemPromptText.value = typeof value.meta.systemPrompt === 'string' ? value.meta.systemPrompt : ''
  seedRules(typeof value.meta.agentRules === 'string' ? value.meta.agentRules : null)
  markRules()
}

function applyIterationPreset(value: { body: string; meta: Record<string, unknown> }) {
  hooksScript.value = value.body ?? ''
  markPrompt()
}

function applyCapabilitiesPreset(value: { body: string; meta: Record<string, unknown> }) {
  const allowOf = (key: string): string[] | null => {
    const list = (value.meta[key] as { allow?: unknown } | undefined)?.allow
    return Array.isArray(list) ? (list as string[]) : null
  }
  const tools = allowOf('tools')
  const skills = allowOf('skills')
  const scripts = allowOf('scripts')
  enabledTools.value = new Set(tools ?? capabilities.value.tools.map((tool) => tool.name))
  enabledSkills.value = new Set(skills ?? capabilities.value.skills.map((skill) => skill.id))
  enabledScripts.value = new Set(scripts ?? officialScriptNames.value)
  iterations.value = typeof value.meta.maxIterations === 'number' ? value.meta.maxIterations : null
  compactThresholdPercent.value = typeof value.meta.compactThreshold === 'number'
    ? Math.round(value.meta.compactThreshold * 100)
    : null
  dirty.value = true
  status.value = ''
}

/** Brings the built-in example into this profile; the profile then owns its copy. */
function copyBuiltinHooks() {
  hooksScript.value = promptDefaults.value.hookScript ?? ''
  markPrompt()
}

function clearHooks() {
  hooksScript.value = ''
  markPrompt()
}

/**
 * The iterations this build offers, read from the server.
 *
 * The points belong to the iteration rather than to the panel: a different loop offers a
 * different set, and the editor should show the set that will actually be called.
 */
const iterationSpecs = ref<{ id: string; label: string; summary: string; hooks: { name: string; context: string }[] }[]>([])

const currentIteration = computed(() => iterationSpecs.value[0] ?? null)

/** Methods the script defines that this iteration never calls. */
const unusedHooks = computed(() => {
  if (!currentIteration.value) return []
  const known = new Set(currentIteration.value.hooks.map((point) => point.name))
  const found = [...hooksScript.value.matchAll(/fun\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/g)].map((m) => m[1])
  return [...new Set(found)].filter((name) => !known.has(name))
})

/** The built-in default has no row to write to: it is shown, not edited. */
const isBuiltin = computed(() => editTarget.value === '')

/** True when the panel is looking at a profile the conversation is not running on. */
const editingElsewhere = computed(() => editTarget.value !== (boundId.value ?? ''))

const sections = computed(() => [
  { id: 'overview' as const, label: 'Overview', count: null as number | null },
  { id: 'prompt' as const, label: 'Prompt', count: null as number | null },
  { id: 'hooks' as const, label: 'Iteration & Hooks', count: null as number | null },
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

/** The input is a percentage; empty means "use the 50% default". */
const compactThresholdInput = computed({
  get: () => (compactThresholdPercent.value == null ? '' : String(compactThresholdPercent.value)),
  set: (value: string | number) => {
    const parsed = Number(value)
    compactThresholdPercent.value = Number.isFinite(parsed) && parsed > 0
      ? Math.min(95, Math.max(10, Math.round(parsed)))
      : null
  },
})

function markIterations() {
  dirty.value = true
  status.value = ''
}

function markCompactThreshold() {
  dirty.value = true
  status.value = ''
}

function markPrompt() {
  dirty.value = true
  status.value = ''
}

/** One editable card of the agent rules; the tag is written for the reader on save. */
interface RuleBlock {
  /** Stable key: the tag can be renamed, the card must not be re-created by Vue. */
  key: number
  tag: string
  text: string
}
const rulesBlocks = ref<RuleBlock[]>([])
const confirmingRules = ref(false)
/** Index of the card waiting for its restore confirmation. */
const restoringRule = ref<number | null>(null)
let ruleKeySeed = 0

/** Blocks the runtime leans on: the parser, the safety floor, and the failure rules. */
const PROTECTED_TAGS = [
  'protocol',
  'capability_boundary',
  'tools_usage_policy',
  'tool_output_truncation',
  'error_handling',
]

/** The built-in text, for the "insert default" buttons and the protocol block. */
const promptDefaults = ref({ systemPrompt: '', agentRules: '', protocol: '', hookScript: '' })

/** Built-in block texts, keyed by tag. */
const defaultBlocks = computed<Map<string, string>>(() => {
  const map = new Map<string, string>()
  for (const block of parseRuleBlocks(promptDefaults.value.agentRules || '')) {
    if (block.tag) map.set(block.tag, block.text)
  }
  return map
})

function defaultBlock(tag: string): string | null {
  return tag ? defaultBlocks.value.get(tag) ?? null : null
}

function isProtected(tag: string): boolean {
  return PROTECTED_TAGS.includes(tag)
}

/** Whether a card differs from the built-in text for its tag (custom cards: any text). */
function isChanged(block: RuleBlock): boolean {
  const builtin = defaultBlock(block.tag)
  if (builtin == null) return block.text.trim().length > 0
  return block.text.trim() !== builtin.trim()
}

function validTag(tag: string): boolean {
  return /^[a-z_][a-z0-9_]*$/.test(tag)
}

/** Splits rules text into `<tag>` blocks; untagged text stays as a block of its own. */
function parseRuleBlocks(text: string): { tag: string; text: string }[] {
  const blocks: { tag: string; text: string }[] = []
  const pattern = /<([a-z_][a-z0-9_]*)>([\s\S]*?)<\/\1>/g
  let lastEnd = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text)) !== null) {
    const before = text.slice(lastEnd, match.index).trim()
    if (before) blocks.push({ tag: '', text: before })
    blocks.push({ tag: match[1], text: match[2].trim() })
    lastEnd = pattern.lastIndex
  }
  const tail = text.slice(lastEnd).trim()
  if (tail) blocks.push({ tag: '', text: tail })
  if (!blocks.length && text.trim()) blocks.push({ tag: '', text: text.trim() })
  return blocks
}

/** Shows [rules] (or the built-in rules when the profile has none) as editable cards. */
function seedRules(rules: string | null | undefined) {
  const source = (rules && rules.trim()) || promptDefaults.value.agentRules || ''
  rulesBlocks.value = parseRuleBlocks(source).map((block) => ({
    key: ruleKeySeed++,
    tag: block.tag,
    text: block.text,
  }))
}

/** The cards back into one text, with the tags restored; blank means "keep the built-in". */
function rulesText(): string {
  return rulesBlocks.value
    .map((block) => {
      const body = block.text.trim()
      if (!block.tag.trim()) return body
      return `<${block.tag.trim()}>\n${body}\n</${block.tag.trim()}>`
    })
    .filter(Boolean)
    .join('\n\n')
}

const rulesChanged = computed(() => rulesBlocks.value.some((block) => isChanged(block)))

/** Protected blocks the reader has changed or removed, for the save confirmation. */
const protectedChanged = computed(() => {
  const changed: string[] = []
  for (const tag of PROTECTED_TAGS) {
    const card = rulesBlocks.value.find((block) => block.tag === tag)
    if (!card) {
      if (defaultBlock(tag) != null) changed.push(tag)
      continue
    }
    if (isChanged(card)) changed.push(tag)
  }
  return changed
})

function markRules() {
  markPrompt()
}

function addRuleBlock() {
  rulesBlocks.value = [...rulesBlocks.value, { key: ruleKeySeed++, tag: '', text: '' }]
  markRules()
}

function removeRuleBlock(index: number) {
  rulesBlocks.value = rulesBlocks.value.filter((_, i) => i !== index)
  markRules()
}

/** Asks first: the built-in text of a card can be long, and losing it is silent otherwise. */
function restoreRuleBlock(index: number) {
  restoringRule.value = index
}

function confirmRestore() {
  const index = restoringRule.value
  restoringRule.value = null
  if (index == null) return
  const block = rulesBlocks.value[index]
  if (!block) return
  const builtin = defaultBlock(block.tag)
  if (builtin == null) return
  block.text = builtin
  markRules()
}

/**
 * Puts every built-in block back to its default text, in the built-in order, and brings back
 * any that were removed. Blocks the profile added are left alone.
 */
function restoreAllRules() {
  const builtin = parseRuleBlocks(promptDefaults.value.agentRules || '').filter((block) => block.tag)
  if (!builtin.length) return
  const ok = window.confirm(
    'Put every built-in block back to its default text? Blocks you added stay as they are.',
  )
  if (!ok) return
  const custom = rulesBlocks.value.filter((block) => !block.tag || defaultBlock(block.tag) == null)
  rulesBlocks.value = [
    ...builtin.map((block) => ({ key: ruleKeySeed++, tag: block.tag, text: block.text })),
    ...custom,
  ]
  markRules()
}

function insertDefault() {
  systemPromptText.value = promptDefaults.value.systemPrompt
  markPrompt()
}

function clearField() {
  systemPromptText.value = ''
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

function toggleScript(name: string) {
  const next = new Set(enabledScripts.value)
  if (next.has(name)) next.delete(name)
  else next.add(name)
  enabledScripts.value = next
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

/** The shipped library: what a profile allows when it says nothing about scripts. */
const officialScriptNames = computed(() =>
  capabilities.value.scripts.filter((script) => script.official).map((script) => script.name),
)

/** Back to the shipped library only, dropping the scripts written in workspaces. */
function selectOfficialScripts() {
  enabledScripts.value = new Set(officialScriptNames.value)
  dirty.value = true
  status.value = ''
}

/** Everything the build offers, which is what the built-in default allows. */
function enableEverything() {
  enabledTools.value = new Set(capabilities.value.tools.map((tool) => tool.name))
  enabledSkills.value = new Set(capabilities.value.skills.map((skill) => skill.id))
  enabledScripts.value = new Set(officialScriptNames.value)
}

/** Reads one profile's allow lists, or everything for the built-in default. */
async function applyProfile(assetId: string | null) {
  if (!assetId) {
    editName.value = 'Built-in default'
    iterations.value = null
    compactThresholdPercent.value = null
    promptText.value = ''
    // The default's prompt is the one the framework compiles in, so showing it is the honest
    // answer to "what does this profile say"; the box is read-only here.
    systemPromptText.value = promptDefaults.value.systemPrompt
    hooksScript.value = promptDefaults.value.hookScript ?? ''
    hooksSaved.value = hooksScript.value
    seedRules(null)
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
  compactThresholdPercent.value = typeof meta.compactThreshold === 'number'
    ? Math.round(meta.compactThreshold * 100)
    : null
  promptText.value = response.data.body ?? ''
  systemPromptText.value = typeof meta.systemPrompt === 'string' ? meta.systemPrompt : ''
  seedRules(typeof meta.agentRules === 'string' ? meta.agentRules : null)
  hooksScript.value = typeof meta.hooksScript === 'string' ? meta.hooksScript : ''
  hooksSaved.value = hooksScript.value
  const tools = allowOf('tools')
  const skills = allowOf('skills')
  const scripts = allowOf('scripts')
  enabledTools.value = new Set(tools ?? capabilities.value.tools.map((tool) => tool.name))
  enabledSkills.value = new Set(skills ?? capabilities.value.skills.map((skill) => skill.id))
  enabledScripts.value = new Set(scripts ?? officialScriptNames.value)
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
    scripts: { allow: [...enabledScripts.value].sort() },
  }
  if (iterations.value != null) meta.maxIterations = iterations.value
  if (compactThresholdPercent.value != null) {
    meta.compactThreshold = Math.round(compactThresholdPercent.value) / 100
  }
  if (systemPromptText.value.trim()) meta.systemPrompt = systemPromptText.value
  // Only when a card was actually edited: otherwise the profile keeps following the built-in
  // rules instead of freezing a copy of them.
  if (rulesChanged.value) meta.agentRules = rulesText()
  if (hooksScript.value.trim()) meta.hooksScript = hooksScript.value
  return meta
}

/**
 * Writes the ticks to the profile being edited.
 *
 * The built-in default cannot be edited — every conversation that never chose a profile uses
 * it — so saving on it writes a copy and hands this conversation to that copy.
 */
async function save() {
  const bad = rulesBlocks.value.find((block) => block.tag.trim() && !validTag(block.tag.trim()))
  if (bad) {
    statusIsError.value = true
    status.value = `'${bad.tag}' is not a usable tag: use lowercase letters, digits and underscores.`
    return
  }
  if (!(await auditHooks())) return
  // Editing what the runtime leans on is allowed, but it is worth one more question.
  if (protectedChanged.value.length > 0) {
    confirmingRules.value = true
    return
  }
  await performSave()
}

function confirmSaveRules() {
  confirmingRules.value = false
  void performSave()
}

async function performSave() {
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
      dirty.value = false
      hooksSaved.value = hooksScript.value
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
    hooksSaved.value = hooksScript.value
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
    // The built-in default's script arrives with the defaults, so a conversation already bound
    // to it can be showing an empty box by this point; fill it in now.
    if (editTarget.value === '' && !hooksSaved.value) {
      hooksScript.value = promptDefaults.value.hookScript ?? ''
      hooksSaved.value = hooksScript.value
    }
  } catch {
    /* the editor still works, it just cannot prefill */
  }
  try {
    const response = await agentApi.getAgentIterations()
    iterationSpecs.value = response.data
  } catch {
    /* the point list is documentation; the script still saves without it */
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

.rules-block {
  border: 1px solid var(--akiba-border, #333346);
  border-left: 3px solid color-mix(in srgb, var(--akiba-info, #7fb0ff) 45%, transparent);
  border-radius: 6px;
  padding: 8px 10px;
  margin-bottom: 10px;
}

.rules-block.protected {
  border-left-color: color-mix(in srgb, var(--akiba-warning, #ffce80) 70%, transparent);
}

.rules-block.changed {
  border-color: color-mix(in srgb, var(--akiba-warning, #ffce80) 35%, transparent);
}

.rules-block-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}

.settings-block-hint.warn {
  color: var(--akiba-warning, #ffce80);
}

.settings-block-hint code {
  margin: 0 2px;
}

.settings-tabbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: -1px;
}

.settings-tab {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  font-size: 12px;
  color: var(--akiba-text-secondary, #b8c0d8);
  background: color-mix(in srgb, var(--akiba-border, #333346) 35%, transparent);
  border: 1px solid var(--akiba-border, #333346);
  border-bottom-color: transparent;
  border-radius: 6px 6px 0 0;
}

.settings-tab.active {
  color: var(--akiba-text, #e6e9f5);
  background: var(--vscode-editor-background, #181825);
}

.settings-tab-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--akiba-warning, #ffce80);
}

.settings-tabbar-actions {
  display: flex;
  gap: 6px;
  padding-bottom: 4px;
}

.hooks-textarea {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12.5px;
  line-height: 1.5;
  tab-size: 4;
  min-height: 320px;
  resize: vertical;
  white-space: pre;
  overflow-wrap: normal;
  overflow-x: auto;
}

.settings-editor {
  height: 340px;
  border: 1px solid var(--akiba-border, #333346);
  border-radius: 0 6px 6px 6px;
  overflow: hidden;
}

.rules-tag-input {
  background: transparent;
  border: 1px dashed transparent;
  border-radius: 4px;
  color: var(--akiba-text, #e6e9f5);
  font-size: 12px;
  padding: 2px 5px;
  min-width: 120px;
  max-width: 260px;
}

.rules-tag-input:hover,
.rules-tag-input:focus {
  border-color: var(--akiba-border, #333346);
  outline: none;
}

.rules-tag-input.invalid {
  border-color: var(--akiba-danger, #ff8f8f);
  color: var(--akiba-danger, #ff8f8f);
}

.rules-badge {
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  border-radius: 9px;
  padding: 1px 7px;
  border: 1px solid currentColor;
}

.rules-badge.protected {
  color: var(--akiba-warning, #ffce80);
}

.rules-badge.tunable {
  color: var(--akiba-muted, #9aa3b8);
}

.rules-block-changed {
  font-size: 10.5px;
  color: var(--akiba-warning, #ffce80);
}

.rules-block-reset {
  margin-left: auto;
}

.rules-block-text {
  margin-top: 2px;
}

.rules-dialog-backdrop {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding-top: 64px;
  background: color-mix(in srgb, #000 45%, transparent);
}

.rules-dialog {
  width: min(520px, calc(100% - 40px));
  background: var(--vscode-editorWidget-background, #1e1e2e);
  border: 1px solid color-mix(in srgb, var(--akiba-warning, #ffce80) 45%, transparent);
  border-radius: 8px;
  padding: 16px 18px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
}

.rules-dialog-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--akiba-text, #e6e9f5);
  margin-bottom: 8px;
}

.rules-dialog-text {
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--akiba-text-secondary, #b8c0d8);
  margin: 0 0 14px;
}

.rules-dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.rules-confirm {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 10px;
  margin: 8px 0 0;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--akiba-warning, #ffce80) 45%, transparent);
  background: color-mix(in srgb, var(--akiba-warning, #ffce80) 10%, transparent);
  color: var(--akiba-text, #e6e9f5);
  font-size: 12px;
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

.settings-textarea:disabled,
.rules-tag-input:disabled {
  opacity: 0.75;
  cursor: not-allowed;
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
