import { ref } from 'vue'

/** Bumped whenever the script library changes outside the sidebar's own actions. */
export const scriptsVersion = ref(0)

export function markScriptsChanged() {
  scriptsVersion.value += 1
}
