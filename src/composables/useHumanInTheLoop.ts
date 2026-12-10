import { computed, ref } from 'vue'
import { agentApi } from '@/services/api'
import type { PendingConfirmation, PendingUserChoice } from '@/types'

/** How often the global queue is polled (ms). */
export const GLOBAL_CONFIRMATION_POLL_MS = 3000

/**
 * Human-in-the-loop prompts for **all** sessions, not just the one on screen.
 *
 * A prompt belongs to the conversation that asked for it: several agents may be waiting at
 * once, so they are kept per session and answered from inside that conversation. The
 * sidebar notice only says that somebody is waiting.
 *
 * The state is module-level: the page that renders a box and the shell that counts them
 * must read the same maps, and only one poller may run.
 */
const confirmations = ref<Record<string, PendingConfirmation>>({})
const choices = ref<Record<string, PendingUserChoice>>({})
const busy = ref<Record<string, boolean>>({})

let pollInterval: number | null = null

/** The entry that has been waiting longest, with the session it belongs to. */
function oldestEntry<T extends { createdAt: number }>(
  map: Record<string, T>,
): [string, T] | null {
  let best: [string, T] | null = null
  for (const [sessionId, entry] of Object.entries(map)) {
    if (!best || entry.createdAt < best[1].createdAt) best = [sessionId, entry]
  }
  return best
}

/** The longest-waiting confirmation, for the notice that says somebody is blocked. */
const pendingConfirmation = computed(() => {
  const found = oldestEntry(confirmations.value)
  return found ? { ...found[1], sessionId: found[0] } : null
})
const pendingChoice = computed(() => {
  const found = oldestEntry(choices.value)
  return found ? { ...found[1], sessionId: found[0] } : null
})

async function refresh() {
  try {
    const [confRes, choiceRes] = await Promise.all([
      agentApi.listPendingConfirmations(),
      agentApi.listPendingUserChoices()
    ])
    // The server is the authority: a prompt it no longer reports was answered
    // elsewhere, timed out, or belongs to a turn that is gone.
    confirmations.value = confRes.data.pending || {}
    choices.value = choiceRes.data.pending || {}
  } catch {
    /* next tick retries */
  }
}

function startPolling() {
  if (pollInterval != null) return
  void refresh()
  pollInterval = window.setInterval(refresh, GLOBAL_CONFIRMATION_POLL_MS)
}

function stopPolling() {
  if (pollInterval == null) return
  clearInterval(pollInterval)
  pollInterval = null
}

/** Drops one entry without waiting for the poll to agree. */
function without<T>(map: Record<string, T>, key: string): Record<string, T> {
  const next = { ...map }
  delete next[key]
  return next
}

/**
 * Answering must feel immediate. The server drops the prompt as soon as the answer is
 * delivered, but the screen only learns that on the next poll, so the click used to hang for
 * up to three seconds. The entry leaves at once and comes back only if the call fails.
 */
async function approve(sessionId?: string) {
  const target = sessionId ?? Object.keys(confirmations.value)[0]
  if (!target || busy.value[target]) return
  const before = confirmations.value[target]
  confirmations.value = without(confirmations.value, target)
  busy.value = { ...busy.value, [target]: true }
  try {
    await agentApi.respondConfirmation(target, true)
  } catch {
    if (before) confirmations.value = { ...confirmations.value, [target]: before }
  } finally {
    busy.value = { ...busy.value, [target]: false }
  }
}

async function deny(sessionId?: string) {
  const target = sessionId ?? Object.keys(confirmations.value)[0]
  if (!target || busy.value[target]) return
  const before = confirmations.value[target]
  confirmations.value = without(confirmations.value, target)
  busy.value = { ...busy.value, [target]: true }
  try {
    await agentApi.respondConfirmation(target, false)
  } catch {
    if (before) confirmations.value = { ...confirmations.value, [target]: before }
  } finally {
    busy.value = { ...busy.value, [target]: false }
  }
}

async function respondChoice(
  reply: string | null,
  cancelled: boolean,
  sessionId?: string,
) {
  const target = sessionId ?? Object.keys(choices.value)[0]
  if (!target || busy.value[target]) return
  const before = choices.value[target]
  choices.value = without(choices.value, target)
  busy.value = { ...busy.value, [target]: true }
  try {
    await agentApi.respondUserChoice(target, reply, cancelled)
  } catch {
    if (before) choices.value = { ...choices.value, [target]: before }
  } finally {
    busy.value = { ...busy.value, [target]: false }
  }
}

export function useHumanInTheLoop() {
  return {
    /** Longest-waiting prompt of any session, for the sidebar notice. */
    pendingConfirmation,
    pendingChoice,
    /** The prompt belonging to one conversation, for the box inside it. */
    confirmationFor: (sessionId: string | null | undefined) => {
      if (!sessionId) return null
      const found = confirmations.value[sessionId]
      return found ? { ...found, sessionId } : null
    },
    choiceFor: (sessionId: string | null | undefined) => {
      if (!sessionId) return null
      const found = choices.value[sessionId]
      return found ? { ...found, sessionId } : null
    },
    busyFor: (sessionId: string | null | undefined) =>
      sessionId ? busy.value[sessionId] === true : false,
    /** How many conversations are waiting, for the sidebar count. */
    waitingCount: computed(() => Object.keys(confirmations.value).length + Object.keys(choices.value).length),
    start: startPolling,
    stop: stopPolling,
    refresh,
    approve,
    deny,
    respondChoice,
  }
}
