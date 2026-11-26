import { Editor } from '@viveeditor/core'
import { basicExtensions } from '@viveeditor/ext-basic'
import { describe, expect, it, vi } from 'vitest'
import { TrackChanges } from '../src/index.js'

vi.mock('../src/suggest.js', async (original) => ({
  ...(await original<typeof import('../src/suggest.js')>()),
  suggest: () => {
    throw new Error('unexpected')
  },
}))

describe('a failing suggestion transform', () => {
  it('refuses the edit instead of applying it untracked', async () => {
    const element = document.createElement('div')
    document.body.append(element)
    const editor = await Editor.create(element, {
      extensions: [
        ...basicExtensions,
        TrackChanges.configure({ user: { id: 'u1', name: 'Ada' }, suggesting: true }),
      ],
      content: '<p>ab</p>',
    })

    editor.commands.setTextSelection(2)
    editor.commands.insertContent('x')

    expect(editor.getHTML()).toBe('<p>ab</p>')
    expect(editor.query.suggestionRefusals()).toBe(1)
    editor.destroy()
  })
})
