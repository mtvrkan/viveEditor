import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import AxeBuilder from '@axe-core/playwright'
import {
  type BrowserContext,
  expect,
  type Page,
  type TestInfo,
  test,
  type WebSocketRoute,
} from '@playwright/test'

interface CollabWindow {
  viveEditor?: {
    focus(): void
    getText(): string
    commands: { setTextSelection(from: number, to?: number): boolean; toggleSuggesting(): boolean }
    query: {
      changes(): readonly { id: string; author: string; inserted: string }[]
      isSuggesting(): boolean
    }
  }
  viveCollab?: { status: string; access: string | null; synced: boolean }
  viveThreads?: {
    threads: readonly { comments: readonly { author: { name: string }; body: string }[] }[]
  }
}

const dist = fileURLToPath(new URL('../../packages/viveeditor/dist/', import.meta.url))
const CDN = 'https://cdn.viveeditor.test/viveeditor@0/dist/'
const SHARED = 'Ortak metin'
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

async function violations(page: Page): Promise<string[]> {
  const result = await new AxeBuilder({ page }).include('.ve-root').withTags(WCAG_TAGS).analyze()
  return result.violations.map(
    (violation) =>
      `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
  )
}

const documentFor = (info: TestInfo): string =>
  `e2e-${info.project.name}-${info.testId}-${info.retry}`
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .slice(0, 64)

const textbox = (page: Page, name = SHARED) => page.getByRole('textbox', { name })

const plainText = (page: Page, name: string) =>
  textbox(page, name).evaluate((element) => {
    const copy = element.cloneNode(true) as HTMLElement
    for (const caret of copy.querySelectorAll('.ve-collab-caret')) caret.remove()
    return copy.textContent
  })

async function openShared(
  context: BrowserContext,
  person: string,
  document: string,
  extra = '',
): Promise<Page> {
  const page = await context.newPage()
  await page.goto(`/collab.html?as=${person}&doc=${document}${extra}`)
  await waitConnected(page)
  return page
}

async function waitConnected(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const view = window as unknown as CollabWindow
    return (
      view.viveEditor !== undefined &&
      view.viveCollab?.status === 'connected' &&
      view.viveCollab.synced &&
      view.viveCollab.access !== null
    )
  })
}

async function typeAtEnd(page: Page, text: string, name = SHARED): Promise<void> {
  await textbox(page, name).click()
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End')
  await page.keyboard.type(text)
}

async function blockableSockets(page: Page) {
  const state = { blocked: false, open: [] as WebSocketRoute[] }
  await page.routeWebSocket(/\/collab$/, (socket) => {
    if (state.blocked) {
      void socket.close({ code: 1012, reason: 'blocked by the test' })
      return
    }
    socket.connectToServer()
    state.open.push(socket)
  })
  return {
    async drop() {
      state.blocked = true
      await Promise.all(
        state.open.splice(0).map((socket) => socket.close({ code: 1012, reason: 'dropped' })),
      )
    },
    allow() {
      state.blocked = false
    },
  }
}

async function serveCdn(page: Page): Promise<void> {
  await page.route(`${CDN}**`, async (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop() ?? ''
    await route.fulfill({
      status: 200,
      contentType: file.endsWith('.css') ? 'text/css' : 'text/javascript',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: await readFile(`${dist}${file}`),
    })
  })
}

async function openDropIn(
  context: BrowserContext,
  person: string,
  document: string,
): Promise<{ page: Page; errors: string[] }> {
  const page = await context.newPage()
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await serveCdn(page)
  await page.goto('/blank.html')
  await page.setContent(
    `<!doctype html><html lang="tr"><head><link rel="stylesheet" href="${CDN}viveeditor.css"></head><body><form><label>Makale <textarea name="body" data-editor data-collab-document="${document}" data-collab-token-url="/collab-token?as=${person}">Başlangıç metni</textarea></label></form><script src="${CDN}viveeditor.classic.iife.js"></script></body></html>`,
  )
  await expect(textbox(page, 'Makale')).toBeVisible()
  return { page, errors }
}

test.describe('shared editing', () => {
  test('two writers see each other type and see each other’s cursor', async ({ context }, info) => {
    const document = documentFor(info)
    const ada = await openShared(context, 'ada', document)
    const lin = await openShared(context, 'lin', document)

    await typeAtEnd(ada, 'Merhaba Lin.')
    await expect(textbox(lin)).toContainText('Merhaba Lin.')
    await typeAtEnd(lin, ' Selam Ada.')

    await expect(textbox(ada)).toContainText('Merhaba Lin. Selam Ada.')
    await expect(ada.locator('.ve-collab-name', { hasText: 'Lin' })).toBeAttached()
    await expect(lin.locator('.ve-collab-name', { hasText: 'Ada' })).toBeAttached()
    await expect(ada.getByRole('button', { name: /Burada 1 kişi daha var/ })).toBeVisible()
  })

  test('a reader sees the text but cannot change it', async ({ context }, info) => {
    const document = documentFor(info)
    const ada = await openShared(context, 'ada', document)
    await typeAtEnd(ada, 'Yalnızca yazarlar değiştirir.')
    const reader = await openShared(context, 'okur', document)
    await expect(textbox(reader)).toContainText('Yalnızca yazarlar değiştirir.')

    await textbox(reader).click()
    await reader.keyboard.type('okur yazdı')

    await expect(textbox(reader)).toHaveAttribute('contenteditable', 'false')
    await expect(
      reader.getByRole('button', { name: /okuyabilir ama düzenleyemezsiniz/ }),
    ).toBeVisible()
    await typeAtEnd(ada, ' Son.')
    await expect(textbox(reader)).toContainText('Yalnızca yazarlar değiştirir. Son.')
    expect(await textbox(ada).textContent()).not.toContain('okur yazdı')
    await reader
      .getByRole('toolbar', { name: 'Biçimlendirme' })
      .getByRole('button', { name: 'Yorumlar' })
      .click()
    await expect(reader.getByRole('complementary', { name: 'İnceleme' })).toBeVisible()
    await expect(
      reader
        .getByRole('toolbar', { name: 'Biçimlendirme' })
        .getByRole('button', { name: /^Kalın/ }),
    ).toBeHidden()
  })

  test('the people button, its panel and a reader’s editor pass WCAG checks', async ({
    context,
  }, info) => {
    const document = documentFor(info)
    const ada = await openShared(context, 'ada', document)
    const reader = await openShared(context, 'okur', document)
    const people = reader.getByRole('button', { name: /^Salt okunur\. / })

    await people.click()

    await expect(textbox(reader)).toHaveAttribute('aria-readonly', 'true')
    await expect(textbox(ada)).toHaveAttribute('aria-readonly', 'false')
    await expect(reader.getByRole('dialog', { name: 'Bu belgedekiler' })).toBeVisible()
    expect(await violations(reader)).toEqual([])
    expect(await violations(ada)).toEqual([])
  })

  test('changes made while the connection is down arrive after it comes back', async ({
    context,
  }, info) => {
    const document = documentFor(info)
    const ada = await openShared(context, 'ada', document)
    const lin = await context.newPage()
    const sockets = await blockableSockets(lin)
    await lin.goto(`/collab.html?as=lin&doc=${document}`)
    await waitConnected(lin)

    await sockets.drop()
    await expect(lin.getByRole('button', { name: /Bağlantı koptu/ })).toBeVisible()
    await typeAtEnd(lin, 'Lin çevrimdışıyken yazdı.')
    await typeAtEnd(ada, 'Ada bağlıyken yazdı.')
    await expect(textbox(ada)).not.toContainText('Lin çevrimdışıyken yazdı.')
    sockets.allow()

    await waitConnected(lin)
    await expect(textbox(ada)).toContainText('Lin çevrimdışıyken yazdı.')
    await expect(textbox(lin)).toContainText('Ada bağlıyken yazdı.')
    const text = (page: Page) =>
      page.evaluate(() => (window as unknown as CollabWindow).viveEditor?.getText())
    expect(await text(lin)).toBe(await text(ada))
  })

  test('a comment from one writer appears for the other', async ({ context }, info) => {
    const document = documentFor(info)
    const ada = await openShared(context, 'ada', document)
    const lin = await openShared(context, 'lin', document)
    await typeAtEnd(ada, 'Tarih kesin mi')
    await expect(textbox(lin)).toContainText('Tarih kesin mi')

    await ada.evaluate(() => {
      const editor = (window as unknown as CollabWindow).viveEditor
      editor?.focus()
      editor?.commands.setTextSelection(1, 6)
    })
    await ada
      .getByRole('toolbar', { name: 'Seçim araçları' })
      .getByRole('button', { name: /^Yorum ekle/ })
      .click()
    const review = (page: Page) => page.getByRole('complementary', { name: 'İnceleme' })
    await review(ada).getByRole('textbox', { name: 'Yorumunuzu yazın' }).fill('Kesin değil.')
    await review(ada).getByRole('button', { name: 'Kaydet' }).click()

    await expect(lin.locator('.vive-content [data-vive-comment]')).toHaveText('Tarih')
    await expect
      .poll(() =>
        lin.evaluate(() =>
          (window as unknown as CollabWindow).viveThreads?.threads.flatMap((thread) =>
            thread.comments.map((comment) => [comment.author.name, comment.body]),
          ),
        ),
      )
      .toEqual([['Ada', 'Kesin değil.']])
  })

  test('a suggestion is shared under the person who wrote it', async ({ context }, info) => {
    const document = documentFor(info)
    const ada = await openShared(context, 'ada', document)
    const lin = await openShared(context, 'lin', document)
    await typeAtEnd(ada, 'Rapor hazır.')
    await expect(textbox(lin)).toContainText('Rapor hazır.')

    await lin.evaluate(() => {
      const editor = (window as unknown as CollabWindow).viveEditor
      editor?.commands.toggleSuggesting()
    })
    await typeAtEnd(lin, ' Ek bölüm.')

    await expect(ada.locator('.vive-content ins[data-vive-change]').first()).toContainText(
      'Ek bölüm.',
    )
    const changes = await ada.evaluate(() =>
      (window as unknown as CollabWindow).viveEditor?.query.changes(),
    )
    expect(changes?.map((change) => change.author)).toEqual(['lin'])
  })

  test('typing inside someone else’s suggestion stays connected and stays yours', async ({
    context,
  }, info) => {
    const document = documentFor(info)
    const ada = await openShared(context, 'ada', document)
    const lin = await openShared(context, 'lin', document)
    await typeAtEnd(ada, 'Rapor hazır.')
    await lin.evaluate(() =>
      (window as unknown as CollabWindow).viveEditor?.commands.toggleSuggesting(),
    )
    await typeAtEnd(lin, ' Ek bölüm.')
    await expect(textbox(ada)).toContainText('Ek bölüm.')
    const typeInside = async (text: string) => {
      await textbox(ada).click()
      await ada.evaluate(() =>
        (window as unknown as CollabWindow).viveEditor?.commands.setTextSelection(16),
      )
      await ada.keyboard.type(text)
    }

    await typeInside('X')
    await ada.evaluate(() =>
      (window as unknown as CollabWindow).viveEditor?.commands.toggleSuggesting(),
    )
    await typeInside('Y')

    await expect.poll(() => plainText(lin, SHARED)).toContain('Rapor hazır. EkYX bölüm.')
    const changes = await lin.evaluate(() =>
      (window as unknown as CollabWindow).viveEditor?.query
        .changes()
        .map((change) => [change.author, change.inserted]),
    )
    expect(changes).toEqual([
      ['lin', ' Ek bölüm.'],
      ['ada', 'Y'],
    ])
    expect(await ada.evaluate(() => (window as unknown as CollabWindow).viveCollab?.status)).toBe(
      'connected',
    )
  })

  test('indenting a list to the depth limit keeps the writer connected', async ({
    context,
  }, info) => {
    const document = documentFor(info)
    const ada = await openShared(context, 'ada', document)
    const lin = await openShared(context, 'lin', document)
    const listLevels = (page: Page) =>
      textbox(page).evaluate((element) => {
        let deepest = 0
        for (const item of element.querySelectorAll('li')) {
          let levels = 0
          for (
            let node: Element | null = item;
            node && node !== element;
            node = node.parentElement
          ) {
            if (node.tagName === 'UL' || node.tagName === 'OL') levels++
          }
          deepest = Math.max(deepest, levels)
        }
        return deepest
      })
    const status = (page: Page) =>
      page.evaluate(() => (window as unknown as CollabWindow).viveCollab?.status)
    await typeAtEnd(ada, '')
    await ada.keyboard.press('Enter')
    await ada.keyboard.type('- 1')
    for (let level = 2; level <= 20; level++) {
      await ada.keyboard.press('Enter')
      await ada.keyboard.press('Tab')
      await ada.keyboard.type(String(level))
    }
    const before = await textbox(ada).innerHTML()

    await ada.keyboard.press('Tab')

    await expect.poll(() => listLevels(lin), { timeout: 15_000 }).toBe(15)
    await expect(textbox(lin)).toContainText('20')
    expect(await textbox(ada).innerHTML()).toBe(before)
    expect([await status(ada), await status(lin)]).toEqual(['connected', 'connected'])
    await expect(ada.getByText('Değişiklik reddedildi')).toHaveCount(0)
  })

  test('an offline copy opens without the server', async ({ context }, info) => {
    const document = documentFor(info)
    const first = await openShared(context, 'ada', document, '&offline')
    await typeAtEnd(first, 'Tarayıcıda saklandı.')
    await expect(textbox(first)).toContainText('Tarayıcıda saklandı.')

    const again = await context.newPage()
    const sockets = await blockableSockets(again)
    await sockets.drop()
    await again.goto(`/collab.html?as=ada&doc=${document}&offline`)

    await expect(textbox(again)).toContainText('Tarayıcıda saklandı.')
    await expect(textbox(again)).toHaveAttribute('contenteditable', 'true')
  })

  test('the offline copy is wiped when the token address refuses access', async ({
    context,
  }, info) => {
    const document = documentFor(info)
    const copies = (page: Page) =>
      page.evaluate(
        async () =>
          (await indexedDB.databases()).filter((database) =>
            database.name?.startsWith('viveeditor-collab-'),
          ).length,
      )
    const first = await openShared(context, 'ada', document, '&offline')
    await typeAtEnd(first, 'Silinecek kopya.')
    await expect.poll(() => copies(first)).toBeGreaterThan(0)
    await first.close()
    const again = await context.newPage()
    const sockets = await blockableSockets(again)
    await sockets.drop()
    let grants = 0
    await again.route('**/collab-token**', async (route) => {
      grants += 1
      if (grants === 1) await route.continue()
      else await route.fulfill({ status: 403, body: '' })
    })

    await again.goto(`/collab.html?as=ada&doc=${document}&offline`)

    await expect
      .poll(() => again.evaluate(() => (window as unknown as CollabWindow).viveCollab?.status), {
        timeout: 15_000,
      })
      .toBe('denied')
    await expect.poll(() => copies(again)).toBe(0)
  })
})

test.describe('drop-in collaboration', () => {
  test('two textareas share one document and the starting text is added once', async ({
    context,
  }, info) => {
    const document = documentFor(info)
    const ada = await openDropIn(context, 'ada', document)
    await expect
      .poll(async () => [
        ada.errors,
        await textbox(ada.page, 'Makale').getAttribute('contenteditable'),
      ])
      .toEqual([[], 'true'])
    await expect(textbox(ada.page, 'Makale')).toHaveText('Başlangıç metni')
    const lin = await openDropIn(context, 'lin', document)
    await expect(textbox(lin.page, 'Makale')).toHaveAttribute('contenteditable', 'true')
    await expect.poll(() => plainText(lin.page, 'Makale')).toBe('Başlangıç metni')

    await typeAtEnd(lin.page, ' ve Lin.', 'Makale')

    await expect.poll(() => plainText(ada.page, 'Makale')).toBe('Başlangıç metni ve Lin.')
    await expect.poll(() => plainText(lin.page, 'Makale')).toBe('Başlangıç metni ve Lin.')
    expect([...ada.errors, ...lin.errors]).toEqual([])
  })

  test('a refused token keeps the editor read-only', async ({ context }, info) => {
    const { page, errors } = await openDropIn(context, 'nobody', documentFor(info))

    await expect.poll(() => errors.some((text) => text.includes('stays read-only'))).toBe(true)
    await expect(textbox(page, 'Makale')).toHaveAttribute('contenteditable', 'false')
  })
})
