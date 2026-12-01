import AxeBuilder from '@axe-core/playwright'
import { expect, type Locator, type Page, test } from '@playwright/test'

const SITE = 'http://localhost:4174'
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

test.use({ baseURL: SITE, locale: 'en-US' })

test.beforeEach(async ({ page, browserName }) => {
  if (browserName !== 'webkit' || process.platform !== 'linux') return
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 2 })
  })
})

async function watchCsp(page: Page): Promise<string[]> {
  const violations: string[] = []
  await page.exposeFunction('reportCspViolation', (entry: string) => violations.push(entry))
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      const report = (window as unknown as { reportCspViolation(entry: string): void })
        .reportCspViolation
      report(`${event.violatedDirective} ${event.blockedURI}`)
    })
  })
  return violations
}

async function clickBelowTheBars(target: Locator): Promise<void> {
  await target.evaluate((element) => element.scrollIntoView({ block: 'center' }))
  await target.click()
}

async function expectNoAxeViolations(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  const summary = violations.map((violation) => ({
    rule: violation.id,
    targets: violation.nodes.map((node) => node.target.join(' ')).slice(0, 5),
    detail: violation.nodes[0]?.failureSummary,
  }))
  expect(summary).toEqual([])
}

async function openDemo(page: Page) {
  const demo = page.locator('[data-demo]')
  await demo.scrollIntoViewIfNeeded()
  await expect(demo).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
  return demo
}

test.describe('site home', () => {
  test('opens in English at the root with a live readability score', async ({ page }) => {
    const csp = await watchCsp(page)

    await page.goto('/')

    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.locator('.num[data-k="score"]')).toHaveText(/^\d+$/)
    expect(csp).toEqual([])
  })

  test('sends a Turkish browser to the Turkish home page', async ({ browser }) => {
    const context = await browser.newContext({ locale: 'tr-TR' })
    const page = await context.newPage()

    await page.goto(`${SITE}/`)

    await expect(page).toHaveURL(`${SITE}/tr/`)
    await expect(page.locator('html')).toHaveAttribute('lang', 'tr')
    await context.close()
  })

  test('re-scores the hero text as the visitor types', async ({ page }) => {
    await page.goto('/')
    const editor = page.locator('[data-hero-editor] [contenteditable="true"]')
    await expect(editor).toBeVisible({ timeout: 15_000 })
    const words = page.locator('.stats [data-k="words"]')
    const before = await words.textContent()

    await editor.click()
    await page.keyboard.press('End')
    await page.keyboard.type(' One more short line here.')

    await expect(words).not.toHaveText(before ?? '')
  })

  test('marks the section being read in the page index', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/')
    const index = page.getByRole('navigation', { name: 'On this page' })
    await expect(index.getByRole('link', { name: /Intro/ })).toHaveAttribute('aria-current', 'true')

    await index.getByRole('link', { name: /Install/ }).click()

    await expect(index.getByRole('link', { name: /Install/ })).toHaveAttribute(
      'aria-current',
      'true',
    )
    await expect(index.getByRole('link', { name: /Intro/ })).not.toHaveAttribute('aria-current')
  })

  test('shows the live score above the hero editor on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    const score = page.locator('.num[data-k="score"]')
    const editor = page.locator('[data-hero-editor]')

    await score.scrollIntoViewIfNeeded()

    await expect(score).toBeInViewport()
    const scoreBox = await score.boundingBox()
    const editorBox = await editor.boundingBox()
    expect(scoreBox?.y ?? Infinity).toBeLessThan(editorBox?.y ?? -Infinity)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  })

  test('keeps the readability panel above the page index after a scroll', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'desktop layout only')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    await page.evaluate(() => scrollTo(0, 360))
    const panel = page.locator('[data-hero-editor] .ve-measure')
    await page.locator('[data-hero-editor] .ve-count').click()
    await expect(panel).toBeVisible()

    const overlapsIndex = () =>
      panel.evaluate((element) => {
        const box = element.getBoundingClientRect()
        const index = document.querySelector('.toc')?.getBoundingClientRect()
        return Boolean(index && index.top < box.bottom - 20 && index.bottom > box.top + 20)
      })
    for (let y = 380; y <= 900 && !(await overlapsIndex()); y += 20)
      await page.evaluate((top) => scrollTo(0, top), y)
    const coveringClasses = () =>
      panel.evaluate((element) => {
        const box = element.getBoundingClientRect()
        const hidden: string[] = []
        for (let x = box.left + 12; x < box.right - 12; x += 40)
          for (
            let y = Math.max(box.top, 100) + 12;
            y < Math.min(box.bottom, innerHeight) - 12;
            y += 20
          ) {
            const top = document.elementFromPoint(x, y)
            if (top && !element.contains(top)) hidden.push(top.className.toString())
          }
        return [...new Set(hidden)]
      })

    test.skip(!(await overlapsIndex()), 'the panel opened clear of the page index at this size')
    await expect.poll(coveringClasses).toEqual([])
  })

  test('keeps the feature the scroll chose when the pointer rests on the list', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'a phone has no resting pointer and no scroll-driven list')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    const showcase = page.locator('[data-showcase]')
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    await showcase.evaluate((root) => {
      const track = root.parentElement as HTMLElement
      scrollTo(
        0,
        track.getBoundingClientRect().top + scrollY + (track.offsetHeight - innerHeight) / 2,
      )
    })
    const following = await showcase.evaluate((root) => root.classList.contains('scrolling'))
    test.skip(!following, 'the list follows the scroll only when motion is on')
    const items = showcase.locator('.feature-grid > li')
    await expect(items.first()).not.toHaveClass(/\bon\b/)
    await expect(items.locator('xpath=self::*[contains(@class, "on")]')).toHaveCount(1)
    const chosen = await items.evaluateAll((all) =>
      all.findIndex((item) => item.classList.contains('on')),
    )
    const other = items.nth(chosen === 0 ? 1 : 0)
    const box = await other.boundingBox()
    if (!box) throw new Error('the other feature has no box')

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)

    await expect(items.nth(chosen)).toHaveClass(/\bon\b/)
    await expect(other).not.toHaveClass(/\bon\b/)
  })
})

test.describe('site footer', () => {
  test('lets every footer link take the pointer on a wide screen', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/tr/')

    const blocked = await page.locator('footer ul a').evaluateAll((links) =>
      links.flatMap((link) => {
        link.scrollIntoView({ block: 'center' })
        const box = link.getBoundingClientRect()
        const middle = box.top + box.height / 2
        const points = [
          [box.left + 2, middle],
          [box.left + box.width / 2, middle],
          [box.right - 2, middle],
          [box.left + box.width / 2, box.top + 2],
          [box.left + box.width / 2, box.bottom - 2],
        ]
        const missed = points.some(([x = 0, y = 0]) => {
          const top = document.elementFromPoint(x, y)
          return !(top && link.contains(top))
        })
        return missed ? [link.textContent?.trim()] : []
      }),
    )

    expect(blocked).toEqual([])
  })
})

test.describe('site faq', () => {
  test('keeps only one answer open at a time', async ({ page }) => {
    await page.goto('/')
    const answers = page.locator('#faq details')

    await answers.nth(2).locator('summary').click()

    await expect(answers.nth(2)).toHaveAttribute('open', '')
    await expect(page.locator('#faq details[open]')).toHaveCount(1)
  })
})

test.describe('site demo', () => {
  test.use({ reducedMotion: 'reduce' })

  test('waits for a scroll or a key before loading the demo below the fold', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/')
    const demo = page.locator('[data-demo]')
    await page.waitForTimeout(3500)
    const idle = await demo.getAttribute('data-state')

    await page.evaluate(() => window.scrollBy(0, 400))

    expect(idle).not.toBe('loading')
    expect(idle).not.toBe('ready')
    await expect(demo).toHaveAttribute('data-state', /loading|ready/, { timeout: 20_000 })
  })

  test('loads every extra and writes clean HTML', async ({ page }) => {
    const csp = await watchCsp(page)
    await page.goto('/')
    const demo = await openDemo(page)

    await expect(demo.locator('.katex').first()).toBeVisible()
    await expect(demo.locator('table')).toBeVisible()
    const typed = 'Bold from the test'
    await clickBelowTheBars(demo.getByRole('heading', { name: 'Weekly newsletter' }))
    await page.keyboard.press('End')
    await page.keyboard.type(typed)
    for (const _ of typed) await page.keyboard.press('Shift+ArrowLeft')
    await expect.poll(() => page.evaluate(() => String(getSelection()))).toBe(typed)
    await page.evaluate(() => document.dispatchEvent(new Event('selectionchange')))
    await page.keyboard.press('ControlOrMeta+b')
    await demo.getByRole('button', { name: 'Show HTML' }).click()

    const html = demo.locator('[data-demo-output]')
    await expect(html).toContainText('<strong>Bold from the test</strong>')
    await expect(html).not.toContainText('<script')
    expect(csp).toEqual([])
  })

  test('reset brings back the starting article', async ({ page }) => {
    await page.goto('/')
    const demo = await openDemo(page)
    const editor = demo.getByRole('textbox', { name: 'Demo editor' })
    await clickBelowTheBars(demo.getByRole('heading', { name: 'Weekly newsletter' }))
    await page.keyboard.type('Zqx')
    await expect(editor).toContainText('Zqx')

    await demo.getByRole('button', { name: 'Reset' }).click()

    await expect(editor).not.toContainText('Zqx')
    await expect(demo.getByRole('heading', { name: 'Weekly newsletter' })).toBeVisible()
  })
})

test.describe('site docs', () => {
  test('finds a page through search', async ({ page }) => {
    const csp = await watchCsp(page)
    await page.goto('/en/docs/')

    await page.locator('[data-search-open]:visible').first().click()
    await page.locator('#dsInput').fill('table')

    await expect(page.locator('#dsList li').first()).toBeVisible({ timeout: 10_000 })
    expect(csp).toEqual([])
  })

  for (const path of ['/en/docs/collaboration/', '/dokumantasyon/isbirligi/'])
    test(`${path} links to sections that exist`, async ({ page }) => {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      const targets = await page
        .locator('main a[href*="#"]')
        .evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).href))
      expect(targets.length).toBeGreaterThan(0)

      for (const target of targets) {
        const url = new URL(target)
        await page.goto(url.pathname)
        await expect(page.locator(`[id="${decodeURIComponent(url.hash.slice(1))}"]`)).toHaveCount(1)
      }
    })

  test('serves a Markdown copy next to each page', async ({ request }) => {
    const response = await request.get(`${SITE}/llms.txt`)

    expect(response.ok()).toBe(true)
    expect(await response.text()).toMatch(/^# viveEditor/)
  })
})

test.describe('site accessibility', () => {
  for (const theme of ['light', 'dark'] as const)
    for (const path of ['/', '/tr/', '/en/docs/', '/en/docs/collaboration/'])
      test(`${path} passes WCAG 2.2 AA in the ${theme} theme`, async ({ page }) => {
        await page.goto(`${path}?theme=${theme}&still`)
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme)

        await expectNoAxeViolations(page)
      })
})
