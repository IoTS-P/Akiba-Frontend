import { ref } from 'vue'

/**
 * Which conversation the agent page is showing.
 *
 * The page used to read `route.query.sessionId`, which tied the conversation to the
 * route: the moment the sidebar and the editor stop following the same route, that
 * query no longer describes what is on screen. The selection is state, so it lives here.
 */
export const activeSessionId = ref<string | null>(null)

/** Set when the sidebar asks for the new-conversation dialog. */
export const newSessionRequested = ref(false)

export function setActiveSession(id: string | null) {
  activeSessionId.value = id
}

export function requestNewSession() {
  newSessionRequested.value = true
}

export function clearNewSessionRequest() {
  newSessionRequested.value = false
}
