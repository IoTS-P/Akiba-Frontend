<template>
  <div class="notice-bar" :class="{ open: expanded }">
    <button class="summary" @click="expanded = !expanded">
      <span class="dot" :class="dotClass"></span>
      <span class="text">{{ summary }}</span>
      <span v-if="problemCount" class="badge error">{{ problemCount }}</span>
      <span v-else-if="runningCount" class="badge">{{ runningCount }}</span>
      <span class="chevron">{{ expanded ? '▾' : '▴' }}</span>
    </button>

    <div v-if="expanded" class="list">
      <div v-if="!notices.length" class="empty">Nothing has happened yet.</div>
      <div
        v-for="n in notices"
        :key="n.id"
        class="row"
        :class="[n.kind, { clickable: !!n.sessionId }]"
        @click="n.sessionId && emit('open-session', n.sessionId)"
      >
        <span class="mark">{{ markFor(n.kind) }}</span>
        <span class="body">{{ n.text }}</span>
        <span v-if="n.sessionId" class="go">Open ›</span>
        <button
          v-if="n.actionLabel"
          class="act"
          @click.stop="n.action?.()"
        >{{ n.actionLabel }}</button>
        <span class="at">{{ clock(n.at) }}</span>
        <button class="drop" title="Dismiss" @click.stop="dismiss(n.id)">×</button>
      </div>
      <div v-if="notices.length" class="footer">
        <button class="link" @click="clearFinished">Clear finished</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { notices, dismiss, clearFinished, runningCount, problemCount } from '@/stores/notices'

const emit = defineEmits<{ 'open-session': [sessionId: string] }>()
const expanded = ref(false)

/** The line a reader sees without opening anything: the newest notice, or a count. */
const summary = computed(() => {
  const pending = notices.value.find(n => n.kind === 'action')
  if (pending) return pending.text
  const newest = notices.value[0]
  return newest ? newest.text : 'No activity'
})

const dotClass = computed(() => {
  if (notices.value.some(n => n.kind === 'action')) return 'action'
  if (problemCount.value) return 'error'
  if (runningCount.value) return 'busy'
  return notices.value.length ? 'ok' : 'idle'
})

function markFor(kind: string): string {
  if (kind === 'progress') return '•'
  if (kind === 'action') return '?'
  return kind === 'error' ? '!' : '✓'
}

function clock(at: number): string {
  const d = new Date(at)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
</script>

<style scoped>
.notice-bar {
  flex: 0 0 auto;
  border-top: 1px solid var(--akiba-chat-border);
  font-size: 11px;
  color: var(--akiba-chat-text-muted);
  background: transparent;
}

.summary {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 5px 10px;
  background: transparent;
  border: 0;
  color: inherit;
  font-size: 11px;
  cursor: pointer;
  text-align: left;
}

.summary:hover {
  background: var(--vscode-list-hoverBackground, rgba(255, 255, 255, 0.05));
}

.dot {
  flex: 0 0 7px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--akiba-chat-text-muted);
}

.dot.busy {
  background: var(--vscode-progressBar-background, #7fb0ff);
}

.dot.ok {
  background: var(--vscode-testing-iconPassed, #8bd18b);
}

.dot.action {
  background: var(--akiba-warning, #ffce80);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--akiba-warning, #ffce80) 25%, transparent);
}

.dot.error {
  background: var(--vscode-errorForeground, #ff8f8f);
}

.text {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.badge {
  flex: 0 0 auto;
  min-width: 14px;
  padding: 0 4px;
  border-radius: 7px;
  background: var(--akiba-chat-surface);
  color: var(--akiba-chat-text);
  text-align: center;
}

.badge.error {
  background: var(--vscode-errorForeground, #ff8f8f);
  color: #1e1e2e;
}

.chevron {
  flex: 0 0 auto;
  opacity: 0.6;
}

.list {
  max-height: 40vh;
  overflow-y: auto;
  border-top: 1px solid var(--akiba-chat-border);
  padding: 2px 0;
}

.row {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 3px 10px;
}

.row .mark {
  flex: 0 0 10px;
  text-align: center;
}

.row.action .mark {
  color: var(--akiba-warning, #ffce80);
}

.row.action {
  background: color-mix(in srgb, var(--akiba-warning, #ffce80) 10%, transparent);
}

.row.clickable {
  cursor: pointer;
}

.row.clickable:hover {
  background: var(--akiba-hover, rgba(255, 255, 255, 0.06));
}

.act {
  flex: 0 0 auto;
  border: 1px solid var(--akiba-chat-border, #333346);
  border-radius: 4px;
  background: transparent;
  color: var(--akiba-info, #7fb0ff);
  font: inherit;
  font-size: 0.72rem;
  padding: 1px 6px;
  cursor: pointer;
}

.act:hover {
  background: var(--akiba-hover, rgba(255, 255, 255, 0.06));
}

.go {
  flex: 0 0 auto;
  color: var(--akiba-info, #7fb0ff);
  font-size: 0.72rem;
}

.row.error .mark {
  color: var(--vscode-errorForeground, #ff8f8f);
}

.row.ok .mark {
  color: var(--vscode-testing-iconPassed, #8bd18b);
}

.row.progress .mark {
  color: var(--vscode-progressBar-background, #7fb0ff);
}

.row .body {
  flex: 1;
  color: var(--akiba-chat-text);
  overflow-wrap: anywhere;
}

.row .at {
  flex: 0 0 auto;
  opacity: 0.6;
  font-variant-numeric: tabular-nums;
}

.row .drop {
  flex: 0 0 auto;
  background: transparent;
  border: 0;
  color: inherit;
  cursor: pointer;
  opacity: 0;
  font-size: 12px;
}

.row:hover .drop {
  opacity: 0.7;
}

.empty {
  padding: 6px 10px;
}

.footer {
  padding: 4px 10px 6px;
  text-align: right;
}

.link {
  background: transparent;
  border: 0;
  color: var(--vscode-textLink-foreground, #7fb0ff);
  font-size: 11px;
  cursor: pointer;
}
</style>
