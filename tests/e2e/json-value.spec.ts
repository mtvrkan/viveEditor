import { expect, type Page, test } from '@playwright/test'
import { dispatchPaste } from './clipboard'

interface Node {
  type: string
  text?: string
  attrs?: Record<string, unknown>
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>
  content?: Node[]
}

const ALLOWED_NODES = new Set([
  'doc',
  'paragraph',
  'text',
  'heading',
  'bulletList',
  'orderedList',
  'listItem',
])
const ALLOWED_MARKS = new Set(['bold', 'italic', 'link'])

const surface = (page: Page) => page.getByRole('textbox', { name: 'Makale metni' })
const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Biçimlendirme' })

async function bound(page: Page): Promise<Node | null> {
  return JSON.parse((await page.getByTestId('output').textContent()) ?? 'null') as Node | null
}

function walk(node: Node, visit: (node: Node) => void): void {
  visit(node)
  for (const child of node.content ?? []) walk(child, visit)
}

function typesOf(doc: Node): { nodes: Set<string>; marks: Set<string>; text: string } {
  const nodes = new Set<string>()
  const marks = new Set<string>()
  let text = ''
  walk(doc, (node) => {
    nodes.add(node.type)
    for (const mark of node.marks ?? []) marks.add(mark.type)
    text += node.text ?? ''
  })
  return { nodes, marks, text }
}

test.beforeEach(async ({ page }) => {
  await page.goto('/react-json.html')
  await expect(surface(page)).toHaveAttribute('contenteditable', 'true')
})

test('binds the editor JSON with the schema version', async ({ page }) => {
  await surface(page).click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Duyuru metni')

  await expect.poll(async () => typesOf((await bound(page)) as Node).text).toBe('Duyuru metni')
  expect(await bound(page)).toEqual({
    type: 'doc',
    schemaVersion: 1,
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Duyuru metni' }] }],
  })
})

test('offers only the tools the allowed features provide', async ({ page }) => {
  await expect(toolbar(page)).toBeVisible()

  await expect(toolbar(page).getByRole('button', { name: /^Kalın/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Tablo/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Görsel/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Altı çizili/ })).toHaveCount(0)
})

test('keeps only allowed nodes and marks from pasted rich content and drops unsafe links', async ({
  page,
}) => {
  await surface(page).click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')
  await dispatchPaste(surface(page), {
    'text/html': [
      '<h2>Başlık</h2>',
      '<p><u>altı çizili</u> <span style="color:red">kırmızı</span> <strong>kalın</strong></p>',
      '<table><tr><td>hücre</td></tr></table>',
      '<p><img src="https://example.org/a.png" alt="görsel"></p>',
      '<p><a href="javascript:alert(1)">kötü</a> <a href="https://example.org">iyi</a></p>',
      '<blockquote>alıntı</blockquote><pre><code>kod</code></pre>',
      '<ul><li>madde</li></ul>',
    ].join(''),
    'text/plain': 'Başlık',
  })

  await expect.poll(async () => typesOf((await bound(page)) as Node).text).toContain('madde')
  const doc = (await bound(page)) as Node
  const { nodes, marks, text } = typesOf(doc)
  const hrefs: unknown[] = []
  walk(doc, (node) => {
    for (const mark of node.marks ?? []) if (mark.type === 'link') hrefs.push(mark.attrs?.href)
  })

  expect([...nodes].filter((type) => !ALLOWED_NODES.has(type))).toEqual([])
  expect([...marks].filter((type) => !ALLOWED_MARKS.has(type))).toEqual([])
  expect(hrefs).toEqual(['https://example.org'])
  for (const kept of ['Başlık', 'altı çizili', 'kırmızı', 'kalın', 'hücre', 'kötü', 'iyi', 'madde'])
    expect(text).toContain(kept)
  expect(nodes.has('heading')).toBe(true)
  expect(nodes.has('bulletList')).toBe(true)
  expect(marks.has('bold')).toBe(true)
})

test('shows a value set by the page and empties to null', async ({ page }) => {
  await page.getByTestId('set-value').click()

  await expect(surface(page).getByRole('heading', { name: 'Örnek başlık' })).toBeVisible()

  await page.getByTestId('clear-value').click()

  await expect(surface(page)).toHaveText('')
  await expect(page.getByTestId('output')).toHaveText('null')
})

test('reports null when the text is deleted', async ({ page }) => {
  await surface(page).click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Backspace')

  await expect(page.getByTestId('output')).toHaveText('null')
})

for (const [width, height] of [
  [320, 640],
  [844, 390],
  [1280, 800],
] as const) {
  test.describe(`at ${width}×${height}`, () => {
    test.use({ viewport: { width, height } })

    test('keeps every toolbar button on screen without a horizontal scrollbar', async ({
      page,
    }) => {
      await expect(toolbar(page)).toBeVisible()

      await expect
        .poll(() =>
          toolbar(page).evaluate((bar) =>
            [...bar.querySelectorAll('button')]
              .filter((button) => button.getClientRects().length > 0)
              .every((button) => {
                const box = button.getBoundingClientRect()
                return box.left >= 0 && box.right <= window.innerWidth
              }),
          ),
        )
        .toBe(true)
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(0)
      await expect(toolbar(page).getByRole('button', { name: /^Kalın/ })).toBeVisible()
    })
  })
}
