import type { DemoConfig } from './demo'

function copyButtons() {
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy]')) {
    button.addEventListener('click', async () => {
      const status =
        button.parentElement?.querySelector<HTMLElement>('.copy-state') ??
        button.querySelector<HTMLElement>('span')
      try {
        await navigator.clipboard.writeText(button.dataset.copy ?? '')
      } catch {
        return
      }
      if (!status) return
      const before = status.textContent
      status.textContent = button.dataset.copied ?? ''
      button.dataset.done = ''
      setTimeout(() => {
        status.textContent = status.classList.contains('copy-state') ? '' : before
        delete button.dataset.done
      }, 1600)
    })
  }
}

function tabs() {
  for (const list of document.querySelectorAll<HTMLElement>('[role="tablist"]')) {
    const items = [...list.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    const select = (tab: HTMLButtonElement, focus: boolean) => {
      for (const item of items) {
        const active = item === tab
        item.setAttribute('aria-selected', String(active))
        item.tabIndex = active ? 0 : -1
        const panel = document.getElementById(item.getAttribute('aria-controls') ?? '')
        if (panel) panel.hidden = !active
      }
      if (focus) tab.focus()
    }
    list.addEventListener('click', (event) => {
      const tab = (event.target as Element).closest<HTMLButtonElement>('[role="tab"]')
      if (tab) select(tab, false)
    })
    list.addEventListener('keydown', (event) => {
      const index = items.indexOf(document.activeElement as HTMLButtonElement)
      if (index < 0) return
      const keys: Record<string, number> = {
        ArrowRight: index + 1,
        ArrowLeft: index - 1,
        Home: 0,
        End: items.length - 1,
      }
      const next = keys[event.key]
      if (next === undefined) return
      event.preventDefault()
      const tab = items[(next + items.length) % items.length]
      if (tab) select(tab, true)
    })
  }
}

const INTERACTIONS = ['scroll', 'wheel', 'pointerdown', 'keydown', 'touchstart'] as const

function whenIdle(run: () => void) {
  if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 2500 })
  else setTimeout(run, 1200)
}

function hero() {
  const stage = document.querySelector<HTMLElement>('[data-hero-stage]')
  if (!stage) return
  whenIdle(() => {
    import('./hero-editor').then(({ mountHero }) => mountHero(stage)).catch(() => {})
  })
}

function demo() {
  const root = document.querySelector<HTMLElement>('[data-demo]')
  if (!root) return
  const config = JSON.parse(root.dataset.config ?? '{}') as DemoConfig
  const start = async () => {
    if (root.dataset.state === 'loading' || root.dataset.state === 'ready') return
    root.dataset.state = 'loading'
    try {
      const { mountDemo } = await import('./demo')
      await mountDemo(root, config)
      root.dataset.state = 'ready'
    } catch {
      root.dataset.state = 'error'
    }
  }
  root.querySelector('[data-demo-retry]')?.addEventListener('click', start)
  const watch = (rootMargin: string) => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        observer.disconnect()
        start()
      },
      { rootMargin },
    )
    observer.observe(root)
  }
  const arm = () => {
    for (const name of INTERACTIONS) window.removeEventListener(name, arm)
    watch('600px 0px')
  }
  if (window.scrollY > 0) arm()
  else for (const name of INTERACTIONS) window.addEventListener(name, arm, { passive: true })
  whenIdle(() => watch('0px'))
}

function sectionIndex() {
  const links = [...document.querySelectorAll<HTMLAnchorElement>('.toc a[data-section]')]
  if (!links.length) return
  const targets = links.map((link) => document.getElementById(link.dataset.section ?? ''))
  let frame = 0
  const update = () => {
    frame = 0
    const line = innerHeight * 0.35
    let active = 0
    targets.forEach((target, index) => {
      if (index > 0 && target && target.getBoundingClientRect().top <= line) active = index
    })
    links.forEach((link, index) => {
      if (index === active) link.setAttribute('aria-current', 'true')
      else link.removeAttribute('aria-current')
    })
  }
  addEventListener(
    'scroll',
    () => {
      if (!frame) frame = requestAnimationFrame(update)
    },
    { passive: true },
  )
  update()
}

const moving =
  document.documentElement.classList.contains('motion') &&
  !document.documentElement.classList.contains('lite')

function countUp() {
  const el = document.querySelector<HTMLElement>('.meter .num')
  const target = Number(el?.textContent)
  if (!moving || !el || !Number.isFinite(target) || target <= 0) return
  const start = performance.now()
  let written = '0'
  el.textContent = written
  const step = (now: number) => {
    if (el.textContent !== written) return
    const p = Math.min(1, (now - start) / 1300)
    written = String(Math.round(target * (1 - (1 - p) ** 4)))
    el.textContent = written
    if (p < 1) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

function magnetic() {
  if (!moving || !matchMedia('(hover: hover) and (pointer: fine)').matches) return
  for (const button of document.querySelectorAll<HTMLElement>('.hero-cta .btn, .cta .btn')) {
    button.classList.add('magnetic')
    button.addEventListener('pointermove', (e) => {
      const r = button.getBoundingClientRect()
      const x = Math.max(-10, Math.min(10, (e.clientX - r.left - r.width / 2) * 0.22))
      const y = Math.max(-8, Math.min(8, (e.clientY - r.top - r.height / 2) * 0.32))
      button.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`
    })
    button.addEventListener('pointerleave', () => {
      button.style.translate = ''
    })
  }
}

function tiltIn() {
  const panel = document.querySelector<HTMLElement>('[data-demo]')
  if (!moving || !panel) return
  let frame = 0
  const update = () => {
    frame = 0
    const top = panel.getBoundingClientRect().top
    const p = Math.max(0, Math.min(1, (innerHeight - top) / (innerHeight * 0.8)))
    const t = 1 - p * (2 - p)
    panel.style.transform =
      t > 0.002
        ? `perspective(1600px) rotateX(${(t * 20).toFixed(2)}deg) translateY(${(t * 90).toFixed(1)}px) scale(${(1 - t * 0.08).toFixed(4)})`
        : ''
  }
  addEventListener(
    'scroll',
    () => {
      if (!frame) frame = requestAnimationFrame(update)
    },
    { passive: true },
  )
  update()
}

function showcase() {
  const root = document.querySelector<HTMLElement>('[data-showcase]')
  if (!root) return
  const items = [...root.querySelectorAll<HTMLElement>('.feature-grid > li')]
  const scenes = [...root.querySelectorAll<HTMLElement>('.sc')]
  let current = 0
  let replay = 0
  let looping = false
  const restart = () => {
    const scene = scenes[current]
    if (!scene) return
    scene.classList.remove('on')
    void scene.offsetWidth
    scene.classList.add('on')
  }
  const loop = () => {
    clearInterval(replay)
    replay = looping ? window.setInterval(restart, 5600) : 0
  }
  const show = (index: number) => {
    if (index === current) return
    current = index
    for (const [i, item] of items.entries()) item.classList.toggle('on', i === index)
    for (const [i, scene] of scenes.entries()) scene.classList.toggle('on', i === index)
    loop()
  }
  items.forEach((item, index) => {
    item.addEventListener('pointerenter', () => {
      if (!looping) show(index)
    })
    item.addEventListener('focusin', () => show(index))
    item
      .querySelector('.feature-bar')
      ?.addEventListener('animationend', () => show((index + 1) % items.length))
  })
  root.addEventListener('pointerenter', () => root.classList.add('paused'))
  root.addEventListener('pointerleave', () => root.classList.remove('paused'))
  root.addEventListener('focusin', () => root.classList.add('paused'))
  root.addEventListener('focusout', () => root.classList.remove('paused'))
  if (!moving || !('IntersectionObserver' in window)) return
  const track = root.parentElement
  const scrollMode = matchMedia('(min-width: 1000px) and (min-height: 680px)')
  let inView = false
  let frame = 0
  const follow = () => {
    frame = 0
    if (!track || !scrollMode.matches) return
    const barHeight =
      Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bar-h')) ||
      84
    const box = track.getBoundingClientRect()
    const span = box.height - (innerHeight - barHeight)
    if (span <= 0) return
    const progress = Math.min(1, Math.max(0, (barHeight - box.top) / span)) * items.length
    const index = Math.min(items.length - 1, Math.floor(progress))
    show(index)
    root.style.setProperty('--sp', String(Math.min(1, progress - index).toFixed(3)))
  }
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(follow)
  }
  const sync = () => {
    const wasLooping = looping
    looping = inView && scrollMode.matches
    root.classList.toggle('scrolling', scrollMode.matches)
    root.classList.toggle('playing', inView && !scrollMode.matches)
    if (looping !== wasLooping) {
      if (looping) restart()
      loop()
    }
    schedule()
  }
  addEventListener('scroll', schedule, { passive: true })
  addEventListener('resize', schedule, { passive: true })
  scrollMode.addEventListener('change', sync)
  new IntersectionObserver(
    ([entry]) => {
      const entering = Boolean(entry?.isIntersecting) && !inView
      inView = Boolean(entry?.isIntersecting)
      if (entering && !scrollMode.matches) restart()
      sync()
    },
    { threshold: 0.35 },
  ).observe(root)
  sync()
}

copyButtons()
showcase()
tabs()
sectionIndex()
countUp()
magnetic()
tiltIn()
hero()
demo()
