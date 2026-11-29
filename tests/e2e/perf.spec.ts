import { type Browser, expect, type Page, test } from '@playwright/test'
import {
  articleHtml,
  reviewHtml,
  reviewThreads,
  tableHtml,
  wordPasteHtml,
} from '../../scripts/perf-doc.mjs'

const BUDGET = {
  loadMs: 1500,
  typingP95Ms: 50,
  pasteMs: 1000,
  exportMs: 2000,
  refreshMs: 16,
  pauseTaskMs: 50,
  panelMs: 1000,
  acceptAllMs: 1000,
}

const COLLAB_BUDGET = {
  openMs: 3000,
  typingP95Ms: 50,
  remoteP95Ms: 100,
}
const REMOTE_EDITS = 30

const SUGGESTIONS = 3000
const THREADS = 1000

const KEYSTROKES = 60
const UNREPORTED_EVENT_MS = 16

interface PerfApi {
  loadMs: number
  documentSize(): number
  paste(html: string): Promise<number>
  refreshTimes(samples: number): number[]
  markdownMs(): Promise<number>
  docxMs(): Promise<number>
  changeCount(): number
  openPanelMs(): Promise<number>
  acceptAllMs(): Promise<number>
}

interface PerfWindow {
  perf: PerfApi
  perfContent?: string
  perfThreads?: unknown[]
  perfEvents?: { id: number; duration: number }[]
  perfTasks?: number[]
  viveEditor: {
    dom: HTMLElement
    focus(): void
    getText(): string
    setContent(html: string): void
    getSelection(): { to: number }
    commands: {
      setTextSelection(from: number): boolean
      setSuggesting(on: boolean): boolean
      selectAll(): boolean
      insertContent(text: string): boolean
    }
  }
  viveCollab?: {
    status: string
    synced: boolean
    access: string | null
    doc: { on(event: string, listener: (transaction: { origin: unknown }) => void): void }
  }
  perfArrivals?: number[]
}

test.skip(!process.env.PERF, 'set PERF=1 to run the performance budgets')

test.beforeEach(({ browserName }) => {
  test.skip(browserName !== 'chromium', 'performance budgets are measured in Chromium only')
})

const percentile = (values: readonly number[], rank: number): number => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil((rank / 100) * sorted.length) - 1)] ?? 0
}

function report(name: string, value: number, budget: number): void {
  const line = `${name}: ${value.toFixed(1)} ms (budget ${budget} ms)`
  test.info().annotations.push({ type: 'perf', description: line })
  console.log(line)
}

const CPU_SLOWDOWN = Number(process.env.PERF_CPU) || 1

async function openWith(page: Page, content: string, threads?: unknown[]): Promise<void> {
  if (CPU_SLOWDOWN > 1) {
    const session = await page.context().newCDPSession(page)
    await session.send('Emulation.setCPUThrottlingRate', { rate: CPU_SLOWDOWN })
  }
  await page.addInitScript(
    ({ html, list }) => {
      const target = window as unknown as PerfWindow
      target.perfContent = html
      if (list) target.perfThreads = list
    },
    { html: content, list: threads },
  )
  await page.goto('/perf.html')
  await expect(page.locator('body[data-ready="true"]')).toBeAttached({ timeout: 30_000 })
}

async function typingDurations(page: Page, fraction: number): Promise<number[]> {
  await page.evaluate((at) => {
    const target = window as unknown as PerfWindow
    target.perfEvents = []
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as PerformanceEventTiming[]) {
        if (entry.interactionId) {
          target.perfEvents?.push({ id: entry.interactionId, duration: entry.duration })
        }
      }
    }).observe({ type: 'event', durationThreshold: 16 } as PerformanceObserverInit)
    target.viveEditor.focus()
    target.viveEditor.commands.setTextSelection(Math.floor(target.perf.documentSize() * at))
  }, fraction)

  await page.keyboard.type('hızlı yazı testi '.repeat(4).slice(0, KEYSTROKES), { delay: 40 })
  await page.waitForTimeout(300)

  const events = await page.evaluate(() => (window as unknown as PerfWindow).perfEvents ?? [])
  const slowest = new Map<number, number>()
  for (const { id, duration } of events) slowest.set(id, Math.max(slowest.get(id) ?? 0, duration))
  const reported = [...slowest.values()]
  const unreported = Math.max(0, KEYSTROKES - reported.length)
  return [...reported, ...Array.from({ length: unreported }, () => UNREPORTED_EVENT_MS)]
}

const textLength = (page: Page) =>
  page.evaluate(() => (window as unknown as PerfWindow).viveEditor.getText().length)

const perf = (page: Page) => ({
  loadMs: () => page.evaluate(() => (window as unknown as PerfWindow).perf.loadMs),
  markdownMs: () => page.evaluate(() => (window as unknown as PerfWindow).perf.markdownMs()),
  docxMs: () => page.evaluate(() => (window as unknown as PerfWindow).perf.docxMs()),
  refreshTimes: (samples: number) =>
    page.evaluate((count) => (window as unknown as PerfWindow).perf.refreshTimes(count), samples),
  changeCount: () => page.evaluate(() => (window as unknown as PerfWindow).perf.changeCount()),
  openPanelMs: () => page.evaluate(() => (window as unknown as PerfWindow).perf.openPanelMs()),
  acceptAllMs: () => page.evaluate(() => (window as unknown as PerfWindow).perf.acceptAllMs()),
  paste: (html: string) =>
    page.evaluate((data) => (window as unknown as PerfWindow).perf.paste(data), html),
})

test('loads a 1 MB article within budget', async ({ page }) => {
  await openWith(page, articleHtml())

  const loadMs = await perf(page).loadMs()

  report('load 1 MB article', loadMs, BUDGET.loadMs)
  expect(await textLength(page)).toBeGreaterThan(500_000)
  expect(loadMs).toBeLessThan(BUDGET.loadMs)
})

test('keeps typing latency in a 1 MB article within budget', async ({ page }) => {
  await openWith(page, articleHtml())

  const durations = await typingDurations(page, 0.5)

  const p95 = percentile(durations, 95)
  report('typing p95 in 1 MB article', p95, BUDGET.typingP95Ms)
  await expect(page.getByTestId('perf-editor')).toContainText('hızlı yazı testi')
  expect(p95).toBeLessThan(BUDGET.typingP95Ms)
})

test('loads a 200 row table and types in it within budget', async ({ page }) => {
  await openWith(page, tableHtml())
  const loadMs = await perf(page).loadMs()

  const durations = await typingDurations(page, 0.5)

  const p95 = percentile(durations, 95)
  report('load 200 row table', loadMs, BUDGET.loadMs)
  report('typing p95 in 200 row table', p95, BUDGET.typingP95Ms)
  await expect(page.getByTestId('perf-editor').locator('tr')).toHaveCount(201)
  await expect(page.getByTestId('perf-editor')).toContainText('hızlı yazı testi')
  expect(loadMs).toBeLessThan(BUDGET.loadMs)
  expect(p95).toBeLessThan(BUDGET.typingP95Ms)
})

test('pastes 500 KB of Word HTML within budget', async ({ page }) => {
  await openWith(page, '')

  const pasteMs = await perf(page).paste(wordPasteHtml())

  report('paste 500 KB Word HTML', pasteMs, BUDGET.pasteMs)
  expect(await textLength(page)).toBeGreaterThan(100_000)
  expect(pasteMs).toBeLessThan(BUDGET.pasteMs)
})

test('exports a 1 MB article to Markdown and Word within budget', async ({ page }) => {
  await openWith(page, articleHtml())

  const markdownMs = await perf(page).markdownMs()
  const docxMs = await perf(page).docxMs()

  report('Markdown export of 1 MB article', markdownMs, BUDGET.exportMs)
  report('Word export of 1 MB article', docxMs, BUDGET.exportMs)
  expect(markdownMs).toBeLessThan(BUDGET.exportMs)
  expect(docxMs).toBeLessThan(BUDGET.exportMs)
})

test('refreshes the toolbar within one frame in a 1 MB article', async ({ page }) => {
  await openWith(page, articleHtml())

  const times = await perf(page).refreshTimes(40)

  const p95 = percentile(times, 95)
  report('toolbar refresh p95 in 1 MB article', p95, BUDGET.refreshMs)
  expect(p95).toBeLessThan(BUDGET.refreshMs)
})

test('updates the word count after typing pauses without long tasks in a 1 MB article', async ({
  page,
}) => {
  await openWith(page, articleHtml())
  await page.evaluate(() => {
    const target = window as unknown as PerfWindow
    target.perfTasks = []
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) target.perfTasks?.push(entry.duration)
    }).observe({ type: 'longtask' })
    target.viveEditor.focus()
    target.viveEditor.commands.setTextSelection(Math.floor(target.perf.documentSize() / 2))
  })
  const counter = page.getByRole('button', { name: /kelime\. Metin ölçümü$/ })
  const before = await counter.getAttribute('aria-label')

  for (const word of ['bir ', 'iki ', 'üç ', 'dört ', 'beş ']) {
    await page.keyboard.type(word)
    await page.waitForTimeout(250)
  }

  await expect(counter).not.toHaveAttribute('aria-label', before ?? '')
  const tasks = await page.evaluate(() => (window as unknown as PerfWindow).perfTasks ?? [])
  const longest = Math.max(0, ...tasks)
  report('longest task while typing with pauses', longest, BUDGET.pauseTaskMs)
  expect(longest).toBeLessThan(BUDGET.pauseTaskMs)
})

const openReview = (page: Page) =>
  openWith(
    page,
    reviewHtml({ suggestions: SUGGESTIONS, threads: THREADS }),
    reviewThreads({ threads: THREADS }),
  )

test('loads an article with 3000 suggestions and 1000 comment threads within budget', async ({
  page,
}) => {
  await openReview(page)

  const loadMs = await perf(page).loadMs()
  const changes = await perf(page).changeCount()

  report('load review article', loadMs, BUDGET.loadMs)
  expect(changes).toBe(SUGGESTIONS)
  expect(loadMs).toBeLessThan(BUDGET.loadMs)
})

test('keeps typing latency in suggestion mode within budget with 3000 suggestions', async ({
  page,
}) => {
  await openReview(page)
  await page.evaluate(() =>
    (window as unknown as PerfWindow).viveEditor.commands.setSuggesting(true),
  )

  const p95 = percentile(await typingDurations(page, 0.5), 95)

  report('typing p95 in suggestion mode', p95, BUDGET.typingP95Ms)
  expect(p95).toBeLessThan(BUDGET.typingP95Ms)
})

test('keeps typing latency within budget with the review panel open', async ({ page }) => {
  await openReview(page)
  await perf(page).openPanelMs()

  const p95 = percentile(await typingDurations(page, 0.5), 95)

  report('typing p95 with the review panel open', p95, BUDGET.typingP95Ms)
  expect(p95).toBeLessThan(BUDGET.typingP95Ms)
})

test('keeps typing latency in suggestion mode with the suggestions tab open', async ({ page }) => {
  await openReview(page)
  await perf(page).openPanelMs()
  await page
    .getByRole('complementary', { name: 'İnceleme' })
    .getByRole('tab', { name: /Öneriler/ })
    .click()
  await page.evaluate(() =>
    (window as unknown as PerfWindow).viveEditor.commands.setSuggesting(true),
  )

  const p95 = percentile(await typingDurations(page, 0.5), 95)

  report('typing p95 in suggestion mode with the suggestions tab open', p95, BUDGET.typingP95Ms)
  expect(p95).toBeLessThan(BUDGET.typingP95Ms)
})

test('opens the review panel with 1000 threads within budget', async ({ page }) => {
  await openReview(page)

  const panelMs = await perf(page).openPanelMs()

  report('open review panel', panelMs, BUDGET.panelMs)
  await expect(page.getByRole('complementary', { name: 'İnceleme' })).toBeVisible()
  expect(panelMs).toBeLessThan(BUDGET.panelMs)
})

test('accepts 3000 suggestions at once within budget', async ({ page }) => {
  await openReview(page)
  await perf(page).openPanelMs()

  const acceptMs = await perf(page).acceptAllMs()
  const changes = await perf(page).changeCount()

  report('accept all 3000 suggestions', acceptMs, BUDGET.acceptAllMs)
  expect(changes).toBe(0)
  expect(acceptMs).toBeLessThan(BUDGET.acceptAllMs)
})

async function openShared(browser: Browser, person: string, document: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage()
  await page.goto(`/collab.html?as=${person}&doc=${document}`)
  await page.waitForFunction(() => {
    const view = window as unknown as PerfWindow
    return (
      view.viveEditor !== undefined &&
      view.viveCollab?.status === 'connected' &&
      view.viveCollab.synced &&
      view.viveCollab.access === 'write'
    )
  })
  await openSharedTools(page)
  return page
}

async function sharedArticle(browser: Browser): Promise<{ ada: Page; lin: Page; openMs: number }> {
  const document = `perf-${Date.now().toString(36)}`
  const ada = await openShared(browser, 'ada', document)
  await ada.evaluate(
    (html) => (window as unknown as PerfWindow).viveEditor.setContent(html),
    articleHtml(),
  )
  const linContext = await browser.newContext()
  const lin = await linContext.newPage()
  const began = Date.now()
  await lin.goto(`/collab.html?as=lin&doc=${document}`)
  await lin.waitForFunction(
    () => ((window as unknown as PerfWindow).viveEditor?.getText().length ?? 0) > 500_000,
    undefined,
    { timeout: 30_000 },
  )
  const openMs = Date.now() - began
  await openSharedTools(lin)
  return { ada, lin, openMs }
}

async function openSharedTools(page: Page): Promise<void> {
  await page.waitForFunction(() => (window as unknown as PerfWindow).viveCollab?.synced === true)
  await page.evaluate(() => {
    const view = window as unknown as PerfWindow
    view.perf = {
      documentSize: () => {
        view.viveEditor.commands.selectAll()
        return view.viveEditor.getSelection().to
      },
    } as PerfApi
  })
}

test('opens a shared 1 MB article for a second person within budget', async ({ browser }) => {
  const { lin, openMs } = await sharedArticle(browser)

  report('second person opens a shared 1 MB article', openMs, COLLAB_BUDGET.openMs)
  expect(await textLength(lin)).toBeGreaterThan(500_000)
  expect(openMs).toBeLessThan(COLLAB_BUDGET.openMs)
})

test('keeps typing latency in a shared 1 MB article within budget', async ({ browser }) => {
  const { ada, lin } = await sharedArticle(browser)

  const p95 = percentile(await typingDurations(lin, 0.5), 95)

  report('typing p95 in a shared 1 MB article', p95, COLLAB_BUDGET.typingP95Ms)
  await expect
    .poll(() => ada.evaluate(() => (window as unknown as PerfWindow).viveEditor.getText()))
    .toContain('hızlı yazı testi')
  expect(p95).toBeLessThan(COLLAB_BUDGET.typingP95Ms)
})

test('carries each keystroke to the other person within budget in a shared 1 MB article', async ({
  browser,
}) => {
  const { ada, lin } = await sharedArticle(browser)
  await lin.evaluate(() => {
    const view = window as unknown as PerfWindow
    view.perfArrivals = []
    view.viveCollab?.doc.on('afterTransactionCleanup', (transaction) => {
      if (transaction.origin === view.viveCollab) {
        view.perfArrivals?.push(performance.timeOrigin + performance.now())
      }
    })
  })
  await ada.evaluate(() => {
    const view = window as unknown as PerfWindow
    view.viveEditor.focus()
    view.viveEditor.commands.setTextSelection(Math.floor(view.perf.documentSize() / 2))
  })

  const durations: number[] = []
  for (let index = 0; index < REMOTE_EDITS; index++) {
    const sent = await ada.evaluate(() => {
      const at = performance.timeOrigin + performance.now()
      ;(window as unknown as PerfWindow).viveEditor.commands.insertContent('a')
      return at
    })
    await lin.waitForFunction(
      (count) => ((window as unknown as PerfWindow).perfArrivals?.length ?? 0) >= count,
      index + 1,
    )
    const arrived = await lin.evaluate(
      (at) => (window as unknown as PerfWindow).perfArrivals?.[at] ?? 0,
      index,
    )
    durations.push(arrived - sent)
  }

  const p95 = percentile(durations, 95)
  report('remote keystroke p95 in a shared 1 MB article', p95, COLLAB_BUDGET.remoteP95Ms)
  expect(p95).toBeLessThan(COLLAB_BUDGET.remoteP95Ms)
})
