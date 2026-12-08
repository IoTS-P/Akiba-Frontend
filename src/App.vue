<template>
  <!-- A setup error used to leave a blank page with nothing to read. Say what broke. -->
  <div v-if="failure" class="boot-error">
    <h1>The interface failed to start</h1>
    <pre>{{ failure }}</pre>
    <p>Reload the page. If it happens again, the build is at fault — the server is fine.</p>
  </div>
  <router-view v-else />
</template>

<script setup lang="ts">
import { onErrorCaptured, onMounted, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'

const authStore = useAuthStore()

/** First error raised while rendering, kept verbatim so it can be read and reported. */
const failure = ref('')

onErrorCaptured((error) => {
  failure.value = error instanceof Error ? (error.stack || error.message) : String(error)
  // Stop the propagation: a stack trace on screen is more useful than an empty document.
  return false
})

onMounted(async () => {
  await authStore.checkAuth()
})
</script>

<style>
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen,
    Ubuntu, Cantarell, 'Helvetica Neue', sans-serif;
  background: var(--vscode-editor-background);
  color: var(--vscode-editor-foreground);
}

#app {
  min-height: 100vh;
}

.boot-error {
  padding: 24px;
  font-family: ui-monospace, monospace;
  color: #ff8f8f;
}

.boot-error h1 {
  font-size: 15px;
  margin-bottom: 10px;
}

.boot-error pre {
  white-space: pre-wrap;
  font-size: 12px;
  line-height: 1.5;
  color: #e6e9f5;
}

.boot-error p {
  margin-top: 12px;
  font-size: 12px;
  color: #9aa3b8;
}
</style>