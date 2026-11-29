import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { countStructs } from '../src/struct-count.js'

function richUpdate(): Uint8Array {
  const doc = new Y.Doc()
  const fragment = doc.getXmlFragment('default')
  const paragraph = new Y.XmlElement('paragraph')
  paragraph.setAttribute('change', { kind: 'insert', author: 'u1' } as never)
  const text = new Y.XmlText()
  paragraph.insert(0, [text])
  fragment.insert(0, [paragraph, new Y.XmlHook('hook') as unknown as Y.XmlElement])
  text.insert(0, 'plain ')
  text.insert(6, 'bold', { bold: true })
  text.insert(10, ' tail', { insertion: { id: 'c1', author: 'u2' } })
  text.insertEmbed(3, { image: 'x' })
  text.delete(1, 2)
  const map = doc.getMap('meta')
  map.set('number', 4)
  map.set('nested', { list: [1, 'two', null, true] })
  map.set('bytes', new Uint8Array([1, 2, 3]))
  map.set('child', new Y.Doc())
  doc.getArray('list').push(['a', 1, { b: 2 }])
  doc.getArray('list').delete(0, 1)
  return Y.encodeStateAsUpdate(doc)
}

describe('counting structs without building them', () => {
  it('counts the same structs as decodeUpdate for every kind of content', () => {
    const update = richUpdate()

    const counted = countStructs(update, Number.POSITIVE_INFINITY)

    expect(counted).toBe(Y.decodeUpdate(update).structs.length)
  })

  it('counts skipped gaps in a merged update', () => {
    const doc = new Y.Doc()
    const updates: Uint8Array[] = []
    doc.on('update', (update: Uint8Array) => updates.push(update))
    for (const word of ['one', 'two', 'three']) doc.getText('t').insert(0, word)
    const merged = Y.mergeUpdates([updates[0] as Uint8Array, updates[2] as Uint8Array])

    const counted = countStructs(merged, Number.POSITIVE_INFINITY)

    expect(counted).toBe(Y.decodeUpdate(merged).structs.length)
  })

  it('stops as soon as the count passes the limit and gives up on a broken update', () => {
    const update = richUpdate()

    const early = countStructs(update, 1)
    const broken = countStructs(update.slice(0, update.length - 20), Number.POSITIVE_INFINITY)

    expect(early).toBeGreaterThan(1)
    expect(broken).toBeNull()
  })
})
