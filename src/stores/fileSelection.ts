import { ref } from 'vue'

/**
 * The file the record panel is showing.
 *
 * The list lives in the sidebar and the record lives in the page, so the two need one
 * place to agree on which file is selected.
 */
export interface SelectedFile {
  id: number
  name: string
}

export const selectedFile = ref<SelectedFile | null>(null)

export function selectFile(file: SelectedFile) {
  selectedFile.value = file
}
