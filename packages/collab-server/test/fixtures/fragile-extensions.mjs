import { defineExtension } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'

function fillMemory(megabytes) {
  const held = []
  for (let used = 0; used < megabytes; used += 8) held.push(new Array(1 << 17).fill(used + 0.5))
  return held.length
}

const Fragile = defineExtension({
  name: 'fragile',
  defaultOptions: {},
  nodes: () => ({
    fragile: {
      group: 'block',
      atom: true,
      attrs: {
        kind: {
          default: 'plain',
          validate: (value) => {
            if (value === 'stop-worker') process.exit(1)
            if (value === 'fill-memory') fillMemory(512)
          },
        },
      },
      toDOM: () => ['div', 0],
    },
  }),
})

export const extensions = [...basicExtensions, Fragile]
