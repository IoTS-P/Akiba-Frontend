<template>
  <div
    class="scripts-blank"
    :class="{ dropping: dragging }"
    @dragover.prevent="onDragOver"
    @dragleave="onDragLeave"
    @drop.prevent="onDropFiles"
  >
    <div v-if="dragging" class="drop-hint">Drop .kts scripts to import</div>
    <div v-else class="blank-hint">Select a script from the sidebar, or drop .kts files here to import.</div>
    <div v-if="error" class="hint error">{{ error }}</div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useFileDrop } from '@/composables/useFileDrop'
import { importScripts } from '@/services/scriptImport'

const error = ref('')

const { dragging, onDragOver, onDragLeave, onDrop: onDropFiles } = useFileDrop(async (picked) => {
  error.value = ''
  const message = await importScripts(picked)
  if (message) error.value = message
})
</script>

<style scoped>
.scripts-blank {
  box-sizing: border-box;
  height: 100%;
  padding: 24px;
  color: var(--akiba-chat-text-muted);
  font-size: 12px;
}

.scripts-blank.dropping {
  outline: 1px dashed var(--vscode-focusBorder, #7fb0ff);
  outline-offset: -8px;
}

.drop-hint {
  padding: 16px;
  border: 1px dashed var(--vscode-focusBorder, #7fb0ff);
  border-radius: 6px;
  color: var(--vscode-descriptionForeground, #9aa3b8);
}

.blank-hint {
  color: var(--akiba-chat-text-faint);
}

.hint.error {
  margin-top: 10px;
  color: var(--akiba-danger-text);
}
</style>
