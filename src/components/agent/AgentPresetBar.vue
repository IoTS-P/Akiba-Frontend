<template>
  <div class="preset-bar">
    <span class="preset-label">Preset</span>
    <select v-model="picked" class="preset-select" :disabled="busy || !presets.length">
      <option value="">{{ presets.length ? 'Choose one…' : 'None saved yet' }}</option>
      <option v-for="preset in presets" :key="preset.assetId" :value="preset.assetId">
        {{ preset.name }}
      </option>
    </select>
    <button type="button" class="settings-btn ghost" :disabled="!picked || busy" @click="applyPicked">
      Apply
    </button>
    <button type="button" class="settings-btn ghost" :disabled="busy || disabled" @click="saveAs">
      Save as…
    </button>
    <button type="button" class="settings-btn ghost" :disabled="!picked || busy" @click="removePicked">
      Delete
    </button>
    <span v-if="error" class="preset-error">{{ error }}</span>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { agentApi } from '../../services/api'

/**
 * A preset is one section of a profile stored on its own.
 *
 * The point is assembly: a new profile is usually mostly a copy of parts that already work — a
 * prompt from one, a hook script from another, a tool selection from a third — and rebuilding
 * them by hand is where mistakes come from.
 */
const props = defineProps<{
  /** Which section: prompt, iteration or capabilities. */
  kind: 'prompt' | 'iteration' | 'capabilities'
  /** What would be saved right now. */
  payload: { body: string; meta: Record<string, unknown> }
  /** True when the panel is looking at something that cannot be written to. */
  disabled?: boolean
}>()

const emit = defineEmits<{
  apply: [value: { name: string; body: string; meta: Record<string, unknown> }]
}>()

const presets = ref<{ assetId: string; name: string; description: string }[]>([])
const picked = ref('')
const busy = ref(false)
const error = ref('')

async function load() {
  try {
    const response = await agentApi.listAgentPresets()
    presets.value = response.data[props.kind] ?? []
  } catch {
    /* the presets are a convenience; the section still works without them */
  }
}

async function applyPicked() {
  if (!picked.value) return
  busy.value = true
  error.value = ''
  try {
    const response = await agentApi.getAgentPreset(picked.value)
    emit('apply', {
      name: response.data.name,
      body: response.data.body ?? '',
      meta: (response.data.meta ?? {}) as Record<string, unknown>,
    })
  } catch (e: any) {
    error.value = e?.response?.data?.error || e?.message || 'Could not open that preset.'
  } finally {
    busy.value = false
  }
}

async function saveAs() {
  const name = window.prompt('Name for this preset', '')
  if (!name || !name.trim()) return
  busy.value = true
  error.value = ''
  try {
    await agentApi.saveAgentPreset({
      kind: props.kind,
      name: name.trim(),
      body: props.payload.body,
      meta: props.payload.meta,
    })
    await load()
  } catch (e: any) {
    error.value = e?.response?.data?.error || e?.message || 'Could not save that preset.'
  } finally {
    busy.value = false
  }
}

async function removePicked() {
  if (!picked.value) return
  const target = presets.value.find((preset) => preset.assetId === picked.value)
  if (!window.confirm(`Delete the preset '${target?.name ?? ''}'? Profiles that used it keep their copy.`)) return
  busy.value = true
  try {
    await agentApi.deleteAgentPreset(picked.value)
    picked.value = ''
    await load()
  } catch (e: any) {
    error.value = e?.response?.data?.error || e?.message || 'Could not delete that preset.'
  } finally {
    busy.value = false
  }
}

onMounted(load)
</script>

<style scoped>
.preset-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}

.preset-label {
  font-size: 11.5px;
  color: var(--akiba-text-muted, #9aa3b8);
}

.preset-select {
  min-width: 160px;
  max-width: 260px;
  background: var(--vscode-input-background, #11111b);
  color: var(--akiba-text, #e6e9f5);
  border: 1px solid var(--akiba-border, #333346);
  border-radius: 4px;
  font-size: 12px;
  padding: 4px 6px;
}

.preset-error {
  font-size: 11.5px;
  color: var(--akiba-danger, #ff8f8f);
}

.preset-select:disabled {
  opacity: 0.6;
}
</style>
