<script lang="ts">
import type { Editor, JSONContent } from 'viveeditor'
import ViveEditor from '../src/ViveEditor.svelte'

let { onready }: { onready: (editor: Editor) => void } = $props()
let json: JSONContent | null = $state({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }],
})
</script>

<ViveEditor format="json" bind:json {onready} />
<output data-testid="json">{JSON.stringify(json)}</output>
<button type="button" onclick={() => (json = null)}>clear</button>
