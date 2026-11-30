import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

interface ReviewWindow {
  viveEditor: {
    focus(): void
    getHTML(): string
    commands: { setTextSelection(from: number, to?: number): boolean }
    query: {
      activeComment(): string | null
      comments(): readonly { id: string; from: number; to: number }[]
      changes(): readonly { id: string; from: number }[]
      changesAt(): readonly string[]
      isSuggesting(): boolean
    }
  }
  viveThreads: {
    threads: readonly { id: string; resolved: boolean; comments: { body: string }[] }[]
  }
}

const panel = (page: Page) => page.getByRole('complementary', { name: 'İnceleme' })
const changeCard = (page: Page, id: string) => page.locator(`.ve-review [data-change="${id}"]`)
const suggestionsTab = (page: Page) => panel(page).getByRole('tab', { name: /^Öneriler/ })
const card = (page: Page, id: string) => page.locator(`.ve-review [data-thread="${id}"]`)
const anchor = (page: Page, id: string) => page.locator(`[data-vive-comment="${id}"]`)
const active = (page: Page) => page.locator('.vive-content .vive-comment-active')

const select = (page: Page, from: number, to: number) =>
  page.evaluate(
    ([start, end]) => {
      const editor = (window as unknown as ReviewWindow).viveEditor
      editor.focus()
      editor.commands.setTextSelection(start, end)
    },
    [from, to] as const,
  )

const placeCursorIn = (page: Page, id: string) =>
  page.evaluate((target) => {
    const editor = (window as unknown as ReviewWindow).viveEditor
    const found = editor.query.comments().find((item) => item.id === target)
    editor.focus()
    if (found) editor.commands.setTextSelection(found.from + 1)
  }, id)

const threads = (page: Page) =>
  page.evaluate(() => (window as unknown as ReviewWindow).viveThreads.threads)

const activeComment = (page: Page) =>
  page.evaluate(() => (window as unknown as ReviewWindow).viveEditor.query.activeComment())

test('adds a comment to the selected text from the bubble toolbar', async ({ page }) => {
  await page.goto('/review.html?empty')
  await select(page, 1, 6)

  await page
    .getByRole('toolbar', { name: 'Seçim araçları' })
    .getByRole('button', { name: /^Yorum ekle/ })
    .click()
  const composer = panel(page).getByRole('textbox', { name: 'Yorumunuzu yazın' })
  await expect(composer).toBeFocused()
  await composer.fill('İlk satır\nikinci satır')
  await panel(page).getByRole('button', { name: 'Kaydet' }).click()

  await expect(page.locator('.vive-content [data-vive-comment]')).toHaveText('Yorum')
  await expect(panel(page).locator('.ve-review-body')).toHaveText('İlk satır\nikinci satır')
  const [saved] = await threads(page)
  expect(saved?.comments.map((comment) => comment.body)).toEqual(['İlk satır\nikinci satır'])
})

test('cancels the composer with Escape without adding an anchor', async ({ page }) => {
  await page.goto('/review.html?empty')
  await select(page, 1, 6)
  await page
    .getByRole('toolbar', { name: 'Seçim araçları' })
    .getByRole('button', { name: /^Yorum ekle/ })
    .click()

  await panel(page).getByRole('textbox', { name: 'Yorumunuzu yazın' }).press('Escape')

  await expect(page.locator('.vive-content [data-vive-comment]')).toHaveCount(0)
  expect(await threads(page)).toEqual([])
})

test('replies to a thread and resolves it into the resolved filter', async ({ page }) => {
  await page.goto('/review.html?open')
  const thread = card(page, 'thread_hours')

  await thread.getByRole('button', { name: 'Yanıtla' }).click()
  await thread.getByRole('textbox', { name: 'Yanıt yazın' }).fill('Evet, 10.00–18.00')
  await thread.getByRole('button', { name: 'Yanıtla' }).click()
  await expect(thread.locator('.ve-review-body')).toHaveText([
    'Hafta sonu saatleri farklı mı?',
    'Evet, 10.00–18.00',
  ])

  await thread.getByRole('button', { name: 'Çöz' }).click()
  await expect(card(page, 'thread_hours')).toHaveCount(0)
  await panel(page).getByRole('button', { name: 'Çözülen' }).click()
  await expect(card(page, 'thread_hours')).toBeVisible()
  await expect(card(page, 'thread_title')).toBeVisible()
  expect((await threads(page)).find((item) => item.id === 'thread_hours')?.resolved).toBe(true)
})

test('links cards and anchors in both directions', async ({ page, isMobile }) => {
  await page.goto('/review.html?open')
  await expect(panel(page)).toBeVisible()

  if (isMobile) await placeCursorIn(page, 'thread_hours')
  else await anchor(page, 'thread_hours').click()
  await expect(card(page, 'thread_hours')).toHaveClass(/is-active/)
  await expect(active(page)).toHaveText('çalışma salonları gece yarısına kadar')

  await card(page, 'thread_budget').locator('.ve-review-body').first().click()
  await expect(card(page, 'thread_budget')).toHaveClass(/is-active/)
  await expect(active(page)).toHaveText('eski un fabrikasını')
  expect(await activeComment(page)).toBe('thread_budget')

  await card(page, 'thread_hours')
    .getByRole('button', { name: /salonları/ })
    .click()
  await expect(page.getByRole('textbox', { name: 'Makale metni' })).toBeFocused()
  expect(await activeComment(page)).toBe('thread_hours')
})

test('lists detached threads and hides actions from a read-only viewer', async ({ page }) => {
  await page.goto('/review.html?open&viewer')

  await expect(panel(page).getByText('Metinden ayrılmış yorumlar')).toBeVisible()
  await expect(card(page, 'thread_removed')).toBeVisible()
  await expect(panel(page).getByRole('button', { name: 'Yanıtla' })).toHaveCount(0)
  await expect(panel(page).getByRole('button', { name: 'Yorum ekle' })).toBeHidden()
})

test('closes with Escape and returns focus to the toolbar button', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the comments button is in the More menu on a phone')
  await page.goto('/review.html')
  const button = page
    .getByRole('toolbar', { name: 'Biçimlendirme' })
    .getByRole('button', { name: 'Yorumlar' })

  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await expect(panel(page)).toBeFocused()
  await page.keyboard.press('Escape')

  await expect(panel(page)).toBeHidden()
  await expect(button).toBeFocused()
  await expect(button).toHaveAttribute('aria-pressed', 'false')
})

test('sits beside the text on a wide screen without covering it', async ({ page, isMobile }) => {
  test.skip(isMobile, 'wide layout only')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/review.html?open')

  const side = await panel(page).boundingBox()
  const text = await page.locator('.vive-content').boundingBox()
  expect(side && text && text.x + text.width <= side.x + 1).toBe(true)
  await expect(panel(page)).toHaveAttribute('data-mode', 'side')
})

test('folds toolbar tools into More while the side panel is open', async ({ page, isMobile }) => {
  test.skip(isMobile, 'wide layout only')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/review.html')
  const toolbar = page.getByRole('toolbar', { name: 'Biçimlendirme' })
  const more = toolbar.getByRole('button', { name: 'Diğer araçlar' })
  const fits = () => toolbar.evaluate((pill) => pill.scrollWidth <= pill.clientWidth + 1)
  await expect(more).toBeHidden()

  await toolbar.getByRole('button', { name: 'Yorumlar' }).click()

  await expect(more).toBeVisible()
  await expect.poll(fits).toBe(true)
  await page.keyboard.press('Escape')
  await expect(more).toBeHidden()
  await expect.poll(fits).toBe(true)
})

test('opens as a bottom sheet above the toolbar on a phone', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'phone layout only')
  await page.goto('/review.html?open')

  await expect(panel(page)).toHaveAttribute('data-mode', 'sheet')
  const sheet = await panel(page).boundingBox()
  const dock = await page.getByRole('toolbar', { name: 'Biçimlendirme' }).boundingBox()
  const viewport = page.viewportSize()
  expect(sheet && dock && sheet.y + sheet.height <= dock.y + 2).toBe(true)
  expect(sheet && viewport && sheet.height <= viewport.height * 0.6 + 1).toBe(true)
  expect(sheet && viewport && sheet.x >= 0 && sheet.x + sheet.width <= viewport.width).toBe(true)
})

test('keeps the text of a card above the bottom sheet after going to it', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'phone layout only')
  await page.goto('/review.html?open')
  await expect(panel(page)).toHaveAttribute('data-mode', 'sheet')
  const last = await page.evaluate(() => {
    const editor = (window as unknown as ReviewWindow).viveEditor
    const items = [...editor.query.comments()].sort((a, b) => b.from - a.from)
    return items[0]?.id ?? ''
  })
  await page.evaluate(() => {
    const editor = (window as unknown as ReviewWindow).viveEditor
    editor.focus()
    editor.commands.setTextSelection(1)
    window.scrollTo(0, 0)
  })

  await card(page, last).getByRole('button').filter({ hasText: /\S/ }).first().click()
  await expect(page.getByRole('textbox', { name: 'Makale metni' })).toBeFocused()

  const sheet = await panel(page).boundingBox()
  const caret = await page.evaluate(() => {
    const rect = window.getSelection()?.getRangeAt(0).getBoundingClientRect()
    return rect ? { top: rect.top, bottom: rect.bottom } : null
  })
  expect(sheet && caret && caret.bottom <= sheet.y).toBe(true)
})

for (const theme of ['light', 'dark'] as const) {
  test(`keeps the panel readable in the ${theme} theme`, async ({ page }) => {
    await page.goto(`/review.html?open&theme=${theme}`)
    const colors = await panel(page).evaluate((element) => {
      const body = element.querySelector('.ve-review-body') as HTMLElement
      const cardElement = element.querySelector('.ve-review-card') as HTMLElement
      return {
        text: getComputedStyle(body).color,
        card: getComputedStyle(cardElement).backgroundColor,
        root: element.closest('.ve-root')?.getAttribute('data-theme'),
      }
    })
    expect(colors.root).toBe(theme)
    const lightness = (value: string) => {
      const [r = 0, g = 0, b = 0] = (value.match(/[\d.]+/g) ?? []).map(Number)
      return (Math.max(r, g, b) + Math.min(r, g, b)) / 2 / 255
    }
    const text = lightness(colors.text)
    const background = lightness(colors.card)
    if (theme === 'light') expect(background - text).toBeGreaterThan(0.6)
    else expect(text - background).toBeGreaterThan(0.6)
  })
}

const changes = (page: Page) =>
  page.evaluate(() => (window as unknown as ReviewWindow).viveEditor.query.changes())

test.describe('suggestions', () => {
  test('lists the seeded suggestions in a second tab', async ({ page }) => {
    await page.goto('/review.html?open')
    const comments = panel(page).getByRole('tab', { name: /^Yorumlar/ })
    await expect(comments).toHaveAttribute('aria-selected', 'true')

    await comments.focus()
    await page.keyboard.press('ArrowRight')

    await expect(suggestionsTab(page)).toBeFocused()
    await expect(suggestionsTab(page)).toHaveAttribute('aria-selected', 'true')
    await expect(panel(page).getByRole('tabpanel')).toBeVisible()
    await expect(panel(page).locator('.ve-review-change')).toHaveText([
      'Değiştirdi: «gelecek yılın ilk aylarında» → «önümüzdeki bahar»',
      'Ekledi: «bir kafe ve »',
      'Sildi: «, ancak bütçe henüz netleşmedi»',
    ])
    await expect(changeCard(page, 'change_cafe').locator('.ve-review-author')).toHaveText(
      'Cem Kaya',
    )
  })

  test('accepts one suggestion and rejects the rest', async ({ page }) => {
    await page.goto('/review.html?open')
    await suggestionsTab(page).click()

    await page.getByRole('button', { name: "Cem Kaya'nın önerisini kabul et" }).first().click()

    await expect(changeCard(page, 'change_cafe')).toHaveCount(0)
    await expect(page.locator('.vive-content')).toContainText('Kütüphanede bir kafe ve açık hava')
    await panel(page).getByRole('button', { name: 'Tümünü reddet' }).click()
    await expect(panel(page).locator('[data-change]')).toHaveCount(0)
    await expect(panel(page).getByText('Bekleyen öneri yok.', { exact: false })).toBeVisible()
    expect(await changes(page)).toEqual([])
    await expect(page.locator('.vive-content')).toContainText('gelecek yılın ilk aylarında')
  })

  test('tracks typing in suggestion mode as the panel user', async ({ page }) => {
    await page.goto('/review.html?open&suggest')
    await suggestionsTab(page).click()
    await page.evaluate(() => {
      const editor = (window as unknown as ReviewWindow).viveEditor
      editor.focus()
      editor.commands.setTextSelection(5)
    })

    await page.keyboard.type('Yeni ')

    const typed = panel(page).locator('.ve-review-card', { hasText: 'Ekledi: «Yeni »' })
    await expect(typed).toBeVisible()
    await expect(typed.locator('.ve-review-author')).toHaveText('Ayşe Yılmaz (Siz)')
    await expect(typed).toHaveClass(/is-active/)
  })

  test('moves the cursor to a suggestion from its card', async ({ page }) => {
    await page.goto('/review.html?open')
    await suggestionsTab(page).click()

    await changeCard(page, 'change_note')
      .getByRole('button', { name: /^Sildi/ })
      .click()

    await expect(page.getByRole('textbox', { name: 'Makale metni' })).toBeFocused()
    await expect(changeCard(page, 'change_note')).toHaveClass(/is-active/)
    const at = await page.evaluate(() =>
      (window as unknown as ReviewWindow).viveEditor.query.changesAt(),
    )
    expect(at).toContain('change_note')
  })

  test('hides accept and reject while suggestions are locked', async ({ page }) => {
    await page.goto('/review.html?open&locked')
    await suggestionsTab(page).click()

    await expect(panel(page).locator('[data-change]')).toHaveCount(3)
    await expect(panel(page).getByRole('button', { name: /kabul et$/ })).toHaveCount(0)
    await expect(panel(page).getByRole('button', { name: 'Tümünü reddet' })).toBeHidden()
  })

  for (const theme of ['light', 'dark'] as const) {
    test(`suggestions tab has no WCAG violations in the ${theme} theme`, async ({ page }) => {
      await page.goto(`/review.html?open&theme=${theme}`)
      await suggestionsTab(page).click()
      await expect(panel(page).locator('[data-change]')).toHaveCount(3)

      const { violations } = await new AxeBuilder({ page })
        .include('.ve-review')
        .withTags(WCAG_TAGS)
        .analyze()

      expect(violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([])
    })

    test(`comments tab has no WCAG violations in the ${theme} theme`, async ({ page }) => {
      await page.goto(`/review.html?open&theme=${theme}`)
      await expect(card(page, 'thread_hours')).toBeVisible()

      const { violations } = await new AxeBuilder({ page })
        .include('.ve-review')
        .withTags(WCAG_TAGS)
        .analyze()

      expect(violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([])
    })
  }
})
