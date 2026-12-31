import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const source = fs.readFileSync(new URL('../client/client.js', import.meta.url), 'utf8')

function loadDefinition(overrides = {}) {
  let definition
  const sandbox = {
    window: { __ModuleLoader__: { load(value) { definition = value } } },
    navigator: { language: 'zh-CN', languages: ['zh-CN'] },
    console,
    Intl,
    Date,
    setInterval,
    clearInterval,
    setTimeout,
    clearTimeout,
    ...overrides,
  }
  vm.runInNewContext(source, sandbox, { filename: 'client/client.js' })
  return definition
}

test('client registers under the npm package name', () => {
  const definition = loadDefinition()
  assert.equal(definition.id, 'dsh-auto-recovery')
  assert.equal(typeof definition.factory, 'function')
})

test('client factory returns a mountable plugin and registers one settings section', () => {
  const definition = loadDefinition()
  const React = {
    createElement: () => null,
    Fragment: Symbol('Fragment'),
    useState: () => [],
    useEffect: () => {},
    useRef: () => ({}),
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
  }
  const mod = definition.factory(name => {
    assert.equal(name, 'react')
    return React
  })
  assert.equal(mod.name, 'dsh-auto-recovery')
  assert.deepEqual([...mod.inject], ['slots'])
  assert.equal(typeof mod.apply, 'function')

  const registrations = []
  const cleanups = []
  let injection
  let declared = false
  let disposed = false
  let releaseSection
  const ctx = {
    slots: {
      register(spec, render) {
        // The real DSH slot registry rejects registration before the settings
        // shell declares this slot; only slots.inject may invoke the callback.
        assert.equal(declared, true, 'register must wait for the slot declaration')
        registrations.push({ spec, render })
        releaseSection = () => { disposed = true }
        return releaseSection
      },
      inject(name, callback) {
        assert.equal(name, 'settings.section')
        injection = callback
        return () => {
          if (typeof releaseSection === 'function') releaseSection()
          releaseSection = undefined
        }
      },
    },
    effect(fn) { cleanups.push(fn()) },
  }
  mod.apply(ctx)
  assert.equal(registrations.length, 0, 'registration waits until the slot exists')
  assert.equal(typeof injection, 'function')
  declared = true
  injection()
  assert.equal(registrations.length, 1)
  const { spec, render } = registrations[0]
  assert.equal(spec.name, 'settings.section')
  assert.equal(spec.id, 'dsh-auto-recovery')
  assert.equal(spec.label(), '自动恢复')
  assert.equal(typeof render(), 'object')
  assert.equal(cleanups.length, 1)
  assert.equal(typeof cleanups[0], 'function')
  cleanups[0]()
  assert.equal(disposed, true)
})

test('every structured server history message has Chinese and English UI copy', () => {
  const server = fs.readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  const keys = [...new Set([...server.matchAll(/'(history[A-Z][A-Za-z]+)'/g)].map(match => match[1]))]
  assert.ok(keys.length >= 13)
  for (const key of keys) {
    const occurrences = source.split(`${key}:`).length - 1
    assert.equal(occurrences, 2, `${key} should exist in both TEXT.zh and TEXT.en`)
  }
})

const STATUS_FIXTURE = {
  ok: true,
  plugin: { name: 'dsh-auto-recovery', version: '0.1.8' },
  settings: {
    enabled: true,
    onError: true,
    onInterrupted: true,
    resumeOnUserStop: false,
    skipSubagents: true,
    maxRetries: 1,
    baseDelayMs: 1000,
    maxDelayMs: 8000,
    startupDelayMs: 2000,
    prompt: 'continue',
  },
  stats: { errors: 2, interruptions: 1, attempts: 1, recovered: 0, gaveUp: 1, skipped: 0 },
  pending: [],
  active: [],
  gaveUp: [{ sessionId: 's-gaveup', reason: 'error', detail: 'boom', attempt: 1, label: 'demo · g', nextInMs: 0 }],
  history: [],
  recoveredSinceStart: 0,
  updatedAt: 1,
}

function createRenderer(statusPayload) {
  const calls = []
  const timers = new Set()
  const states = []
  const refs = []
  const cleanups = []
  let idx = 0
  let ridx = 0
  let currentEffects = []
  let mounted = false
  const React = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) { return { type, props: props || {}, children: children.flat(Infinity) } },
    useState(init) {
      const i = idx++
      if (i >= states.length) states.push(typeof init === 'function' ? init() : init)
      return [states[i], (value) => { states[i] = typeof value === 'function' ? value(states[i]) : value }]
    },
    useRef(init) {
      const i = ridx++
      if (i >= refs.length) refs.push({ current: init })
      return refs[i]
    },
    useEffect(fn) { currentEffects.push(fn) },
    useCallback(fn) { return fn },
    useMemo(fn) { return fn() },
  }
  const definition = loadDefinition({
    fetch: async (url, init) => {
      const target = String(url)
      calls.push({ url: target, method: (init && init.method) || 'GET', body: init && init.body })
      if (target.endsWith('/retry-now')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, sent: true, status: statusPayload }) }
      }
      return { ok: true, status: 200, json: async () => statusPayload }
    },
    setInterval: (fn, ms) => { const id = setInterval(fn, ms); timers.add(id); return id },
    clearInterval: (id) => { clearInterval(id); timers.delete(id) },
    setTimeout: (fn, ms) => { const id = setTimeout(fn, ms); timers.add(id); return id },
    clearTimeout: (id) => { clearTimeout(id); timers.delete(id) },
  })
  const mod = definition.factory((name) => {
    assert.equal(name, 'react')
    return React
  })
  let pageType = null
  let pageProps = null
  mod.apply({
    slots: {
      register(spec, renderSection) {
        const element = renderSection()
        pageType = element.type
        pageProps = element.props
        return () => {}
      },
      inject(name, callback) {
        assert.equal(name, 'settings.section')
        callback()
        return () => {}
      },
    },
    effect(fn) { fn() },
  })

  async function render() {
    idx = 0
    ridx = 0
    currentEffects = []
    if (!mounted) {
      mounted = true
      pageType(pageProps)
      for (const fn of currentEffects) {
        const cleanup = fn()
        if (typeof cleanup === 'function') cleanups.push(cleanup)
      }
      await new Promise(resolve => setTimeout(resolve, 30))
    }
    idx = 0
    ridx = 0
    currentEffects = []
    return pageType(pageProps)
  }

  function unmount() {
    for (const cleanup of cleanups) {
      try { cleanup() } catch { /* ignore */ }
    }
    for (const id of timers) {
      clearInterval(id)
      clearTimeout(id)
    }
    timers.clear()
  }

  return { render, unmount, calls }
}

function findNode(node, predicate) {
  if (node === null || typeof node !== 'object') return null
  if (predicate(node)) return node
  for (const child of node.children || []) {
    const found = findNode(child, predicate)
    if (found) return found
  }
  return null
}

function textOf(node) {
  if (node === null || node === undefined || node === false || node === true) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'object') return (node.children || []).map(textOf).join('')
  return ''
}

test('renders the gave-up queue with a retry button and keeps status on saved settings', async () => {
  const view = createRenderer(structuredClone(STATUS_FIXTURE))
  try {
    let tree = await view.render()
    assert.ok(view.calls.some(call => call.url.endsWith('/status')), 'loads status on mount')
    const status = findNode(tree, node => node.props && node.props.className === 'dshar-status')
    assert.ok(status, 'status block rendered')
    assert.equal(status.props.className.includes('is-off'), false, 'saved enabled=true shows running')

    const gaveUp = findNode(tree, node =>
      typeof node.props?.className === 'string' && node.props.className.includes('dshar-pending is-gaveup'))
    assert.ok(gaveUp, 'gave-up item rendered')
    assert.match(textOf(gaveUp), /demo · g/)
    const button = findNode(gaveUp, node => node.type === 'button')
    assert.ok(button, 'manual retry button rendered for gave-up item')

    // Flipping the draft switch must not change the status block, which reflects
    // the saved configuration the server actually enforces.
    const toggle = findNode(tree, node =>
      typeof node.type === 'function' && node.props?.checked === true && typeof node.props.onChange === 'function')
    assert.ok(toggle, 'enabled switch present')
    toggle.props.onChange(false)
    tree = await view.render()
    const statusAfterDraftEdit = findNode(tree, node => node.props && node.props.className?.startsWith('dshar-status'))
    assert.equal(statusAfterDraftEdit.props.className.includes('is-off'), false, 'status ignores unsaved draft')

    await button.props.onClick()
    assert.ok(view.calls.some(call => call.url.endsWith('/retry-now') && call.method === 'POST'))
  } finally {
    view.unmount()
  }
})
