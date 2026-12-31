import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  DEFAULT_PROMPT,
  DEFAULT_SETTINGS,
  HISTORY_LIMIT,
  PLUGIN_VERSION,
  STATE_VERSION,
  SettingsError,
  backoffDelay,
  createInitialState,
  formatFailure,
  isPermanentResolveError,
  loadableSettings,
  normalizeState,
  resolveErrorText,
  validateSettingsPatch,
} from '../lib/core.js'

test('defaults are valid and coherent', () => {
  assert.deepEqual(validateSettingsPatch({}, DEFAULT_SETTINGS), DEFAULT_SETTINGS)
  assert.ok(DEFAULT_SETTINGS.enabled)
  assert.ok(DEFAULT_SETTINGS.onError)
  assert.equal(DEFAULT_SETTINGS.onInterrupted, false)
  assert.equal(validateSettingsPatch({ onInterrupted: true }).onInterrupted, true)
  assert.equal(DEFAULT_SETTINGS.resumeOnUserStop, false)
  assert.equal(DEFAULT_SETTINGS.maxRetries, 2)
  assert.ok(DEFAULT_PROMPT.length > 20)
})

test('a partial patch preserves every other setting', () => {
  const next = validateSettingsPatch({ maxRetries: 5, enabled: false }, DEFAULT_SETTINGS)
  assert.equal(next.maxRetries, 5)
  assert.equal(next.enabled, false)
  assert.equal(next.onError, DEFAULT_SETTINGS.onError)
  assert.equal(next.prompt, DEFAULT_PROMPT)
  assert.equal(DEFAULT_SETTINGS.maxRetries, 2, 'the default object is not mutated')
})

test('settings reject wrong types, unknown keys and out-of-range numbers', () => {
  for (const patch of [
    { enabled: 'yes' },
    { maxRetries: 0 },
    { maxRetries: 11 },
    { maxRetries: 2.5 },
    { maxRetries: '3' },
    { baseDelayMs: 100 },
    { maxDelayMs: 400 },
    { startupDelayMs: 100000 },
    { prompt: '' },
    { prompt: '   ' },
    { prompt: 42 },
    { prompt: 'x'.repeat(4001) },
    { mystery: true },
  ]) {
    assert.throws(() => validateSettingsPatch(patch, DEFAULT_SETTINGS), SettingsError, JSON.stringify(patch))
  }
})

test('max delay cannot be lower than base delay', () => {
  assert.throws(
    () => validateSettingsPatch({ baseDelayMs: 5000, maxDelayMs: 4000 }, DEFAULT_SETTINGS),
    /maxDelayMs must be greater than or equal to baseDelayMs/,
  )
  const next = validateSettingsPatch({ baseDelayMs: 5000, maxDelayMs: 5000 }, DEFAULT_SETTINGS)
  assert.equal(next.baseDelayMs, 5000)
  assert.equal(next.maxDelayMs, 5000)
})

test('prompt is trimmed before saving', () => {
  const next = validateSettingsPatch({ prompt: '  continue safely  ' }, DEFAULT_SETTINGS)
  assert.equal(next.prompt, 'continue safely')
})

test('backoff doubles per attempt, starts at base and is capped', () => {
  const settings = { ...DEFAULT_SETTINGS, baseDelayMs: 1000, maxDelayMs: 5000 }
  assert.equal(backoffDelay(0, settings), 1000)
  assert.equal(backoffDelay(1, settings), 2000)
  assert.equal(backoffDelay(2, settings), 4000)
  assert.equal(backoffDelay(3, settings), 5000)
  assert.equal(backoffDelay(50, settings), 5000)
  assert.equal(backoffDelay(-4, settings), 1000)
})

test('transient session resolution failures are distinguished from a missing session', () => {
  const notFound = Object.assign(new Error('session "abc" not found'), { code: 'session/not-found' })
  const held = Object.assign(new Error('already owned'), { code: 'session/writer-held' })
  const internal = Object.assign(new Error('resume failed'), { code: 'gateway/internal' })
  assert.equal(isPermanentResolveError(notFound), true)
  assert.equal(isPermanentResolveError(held), false)
  assert.equal(isPermanentResolveError(internal), false)
  assert.equal(isPermanentResolveError(undefined), false)
  assert.equal(resolveErrorText(held), 'session/writer-held: already owned')
  assert.equal(resolveErrorText(new Error('boom')), 'boom')
  assert.equal(resolveErrorText(undefined), '会话暂时无法打开')
})

test('unknown or malformed errors never throw in formatFailure', () => {
  assert.equal(formatFailure(undefined), 'Unknown error')
  assert.equal(formatFailure('boom'), 'boom')
  assert.equal(formatFailure({ code: 'UNKNOWN', message: 'socket closed' }), 'socket closed')
  assert.equal(formatFailure({ code: 'RATE_LIMIT', status: 429, message: 'slow down' }), 'RATE_LIMIT · HTTP 429 · slow down')
  assert.ok(formatFailure({ message: 'x'.repeat(1000) }).length <= 360)
  assert.ok(formatFailure({ code: 'UNKNOWN' }).length > 0)
})

test('initial state has empty counters, queues and history', () => {
  const state = createInitialState()
  assert.equal(state.version, STATE_VERSION)
  assert.deepEqual(state.stats, { errors: 0, interruptions: 0, attempts: 0, recovered: 0, gaveUp: 0, skipped: 0 })
  assert.deepEqual(state.pending, {})
  assert.deepEqual(state.flight, {})
  assert.deepEqual(state.history, [])
})

test('loadableSettings keeps good fields and substitutes bad ones', () => {
  const settings = loadableSettings({ enabled: false, maxRetries: 12, baseDelayMs: 1200, maxDelayMs: 900, prompt: '  keep going  ', nope: 1 })
  assert.equal(settings.enabled, false)
  assert.equal(settings.maxRetries, DEFAULT_SETTINGS.maxRetries)
  assert.equal(settings.baseDelayMs, 1200)
  assert.ok(settings.maxDelayMs >= settings.baseDelayMs)
  assert.equal(settings.prompt, 'keep going')
  assert.equal('nope' in settings, false)
})

test('normalizeState drops malformed entries and keeps valid crash evidence', () => {
  const raw = {
    settings: { enabled: false, maxRetries: 4 },
    stats: { errors: 7, interruptions: 'bad', recovered: -1, attempts: 2, unknown: 9 },
    retries: { 's-one': 2, 's-bad': -2, 's-str': '3' },
    pending: {
      's-one': { reason: 'error', detail: '429', attempts: 1, nextAt: 1234, userStop: false },
      's-two': { reason: 'nonsense' },
      's-three': 'oops',
    },
    flight: {
      's-one': { turn: 3, startedAt: 100 },
      's-four': { turn: null, startedAt: 200, subagent: true, label: 'worker' },
    },
    outcomes: {
      's-one': { pending: true, attempt: 2, startedAt: 90 },
      's-five': { pending: false },
    },
    history: [
      { kind: 'error', action: 'scheduled', attempt: 1 },
      { kind: 'error' },
      null,
      'oops',
    ],
  }
  const state = normalizeState(raw)
  assert.equal(state.settings.enabled, false)
  assert.equal(state.settings.maxRetries, 4)
  assert.equal(state.stats.errors, 7)
  assert.equal(state.stats.interruptions, 0)
  assert.equal(state.stats.recovered, 0)
  assert.deepEqual(state.retries, { 's-one': 2 })
  assert.deepEqual(Object.keys(state.pending), ['s-one'])
  assert.equal(state.pending['s-one'].busyChecks, 0)
  assert.deepEqual(Object.keys(state.flight).sort(), ['s-four', 's-one'])
  assert.equal(state.flight['s-four'].subagent, true)
  assert.deepEqual(Object.keys(state.outcomes), ['s-one'])
  assert.equal(state.history.length, 1)
})

test('normalizeState survives non-object input', () => {
  for (const raw of [null, undefined, 42, 'state', []]) {
    const state = normalizeState(raw)
    assert.equal(state.version, STATE_VERSION)
    assert.deepEqual(state.pending, {})
  }
})

test('version 1 state with untouched defaults adopts the new retry limit', () => {
  const raw = {
    version: 1,
    settings: { ...DEFAULT_SETTINGS, maxRetries: 3 },
    stats: { errors: 4, interruptions: 1, attempts: 2, recovered: 1, gaveUp: 0, skipped: 0 },
    history: [{ kind: 'error', action: 'recovered', at: 10 }],
  }
  const state = normalizeState(raw)
  assert.equal(state.version, STATE_VERSION)
  assert.equal(state.settings.maxRetries, 2)
  assert.equal(state.stats.errors, 4)
  assert.equal(state.stats.recovered, 1)
  assert.equal(state.history.length, 1)
})

test('version 1 state with user changes keeps an explicit retry limit', () => {
  const customizedPolicy = normalizeState({
    version: 1,
    settings: { ...DEFAULT_SETTINGS, maxRetries: 3, onInterrupted: true },
  })
  assert.equal(customizedPolicy.settings.maxRetries, 3)
  const customizedPrompt = normalizeState({
    version: 1,
    settings: { ...DEFAULT_SETTINGS, maxRetries: 3, prompt: 'keep going from the last good step' },
  })
  assert.equal(customizedPrompt.settings.maxRetries, 3)
})

test('package, server and client versions stay in sync', () => {
  const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8')
  const pkg = JSON.parse(read('../package.json'))
  assert.equal(pkg.version, PLUGIN_VERSION)
  assert.ok(read('../client/client.js').includes(`data.plugin?.version || '${pkg.version}'`))
  for (const relative of ['../README.md', '../README.en.md']) {
    const text = read(relative)
    assert.ok(text.includes(`releases/tag/v${pkg.version}`), `${relative} release link`)
    assert.ok(text.includes(`dsh-auto-recovery-${pkg.version}.tgz`), `${relative} tarball name`)
  }
  assert.ok(read('../installer/使用说明.txt').includes(`releases/tag/v${pkg.version}`))
  assert.ok(read('../marketplace/entry.template.yml').includes(`/v${pkg.version}/dsh-auto-recovery-${pkg.version}.tgz`))
})

test('normalizeState sanitizes history entries and caps the log at HISTORY_LIMIT', () => {
  const items = Array.from({ length: HISTORY_LIMIT + 50 }, (_, i) => ({
    id: `h-${i}`, at: i, action: 'triggered', kind: 'error', sessionId: 's-one',
    label: 'x', message: 'ok', attempt: 1, delayMs: 0,
  }))
  items.push({ id: 'bad-key', at: 1, action: 'triggered', kind: 'error', sessionId: 's-one', message: 'x', messageKey: 'notAKey' })
  items.push({ id: 'bad-action', at: 1, action: 42, kind: 'error', sessionId: 's-one', message: 'x' })
  const state = normalizeState({ version: STATE_VERSION, history: items })
  assert.equal(state.history.length, HISTORY_LIMIT)
  assert.ok(state.history.every(item => item.id !== 'bad-key' && item.id !== 'bad-action'))
  assert.equal(state.history[0].id, 'h-0')
  assert.equal(state.history[HISTORY_LIMIT - 1].id, `h-${HISTORY_LIMIT - 1}`)
})
