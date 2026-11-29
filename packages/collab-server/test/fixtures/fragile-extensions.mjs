import { defineExtension } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'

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
          },
        },
      },
      toDOM: () => ['div', 0],
    },
  }),
})

export const extensions = [...basicExtensions, Fragile]
