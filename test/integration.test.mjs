/**
 * End-to-end backend tests against the real Cordis dependency-injection
 * container used by DSH. They deliberately call the plugin's services only
 * through the context passed to ctx.inject(), and drive recovery through
 * real timers, durable session events and the HTTP handler.
 *
 * Requires DSH's runtime dependencies to be resolvable (node_modules linked
 * to an installed DSH checkout), because lib/index.js imports the host's
 * createUserMessage helper.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { Context } from '@deepseek-ai/cordis'
import plugin from '../lib/index.js'
import {
  DEFAULT_SETTINGS,
  PLUGIN_VERSION,
  STATE_VERSION,
  createInitialState,
} from '../lib/core.js'

const OWNER = { principal: { kind: 'owner' } }
const GUEST = { principal: { kind: 'guest' } }

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function waitFor(predicate, { timeout = 7000, interval = 25, label = 'condition' } = {}) {
  const deadline = Date.now() + timeout
  for (;;) {
    if (await predicate()) return
    if (Date.now() >= deadline) throw new Error(`timed out waiting for ${label}`)
    await sleep(interval)
  }
}

function makeAgent(id, { cwd = 'C:\\work\\demo', origin, events = [], startStatus = 'idle' } = {}) {
  const agent = {
    id,
    status: startStatus,
    followups: [],
    followup(message) {
      agent.followups.push(message)
    },
    session: {
      id,
      header: { cwd, ...(origin ? { origin } : {}) },
      events,
      readEvents: async () => agent.session.events,
    },
  }
  return agent
}

function event(type, turn, reason) {
  return {
    type,
    data: {
      turn,
      ...(reason ? { reason } : {}),
    },
  }
}

async function createHarness(t, { initialState, agents = [], resolveAgent } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-auto-recovery-it-'))
  if (initialState) {
    const file = path.join(profile, '.dsh-auto-recovery', 'state.json')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(initialState), 'utf8')
  }
  process.env.DSH_PROFILE_DIR = profile

  const routes = new Map()
  const disposedRoutes = []
  const calls = { resolve: 0, flush: 0, withoutInitiator: 0 }
  const byId = new Map(agents.map(agent => [agent.session.id, agent]))

  const webServer = {
    register(spec) {
      routes.set(spec.path, spec)
      return () => {
        disposedRoutes.push(spec.path)
        routes.delete(spec.path)
      }
    },
  }
  const fakeAgents = {
    get: id => byId.get(id),
    async withoutInitiator(operation) {
      calls.withoutInitiator += 1
      return await operation()
    },
  }
  const fakeController = {
    async resolveAgent(id) {
      calls.resolve += 1
      if (resolveAgent) return await resolveAgent(id, byId)
      const agent = byId.get(id)
      if (!agent) {
        const error = new Error('session not found')
        error.code = 'session/not-found'
        throw error
      }
      return agent
    },
  }
  const fakeSessions = {
    async flush() {
      calls.flush += 1
      return true
    },
  }

  const root = new Context()
  root.provide('webServer', webServer)
  root.provide('agents', fakeAgents)
  root.provide('sessions', fakeSessions)
  root.provide('sessionController', fakeController)

  let disposed = false
  t.after(async () => {
    if (!disposed) await root.fiber.dispose()
    delete process.env.DSH_PROFILE_DIR
    fs.rmSync(profile, { recursive: true, force: true })
  })

  const fiber = await root.plugin(plugin)
  disposed = false

  async function call(route, { method = 'GET', body, rawBody, peer = OWNER } = {}) {
    const spec = routes.get(`/dsh-auto-recovery/${route}`)
    assert.ok(spec, `route ${route} is registered`)
    const chunks = rawBody !== undefined
      ? [Buffer.from(rawBody)]
      : body !== undefined
        ? [Buffer.from(JSON.stringify(body))]
        : []
    const request = Readable.from(chunks)
    request.method = method
    request.headers = {}
    let status = null
    let headers = {}
    let text = ''
    const response = {
      get headersSent() { return status !== null },
      writeHead(code, values) {
        status = code
        headers = values
      },
      end(value) {
        if (value !== undefined) text += Buffer.isBuffer(value) ? value.toString('utf8') : String(value)
      },
    }
    await spec.handler(request, response, peer)
    return { status, headers, text, json: text ? JSON.parse(text) : null }
  }

  const emit = (session, sessionEvent) => root.emit('session/event', session, sessionEvent)

  return {
    root,
    fiber,
    profile,
    routes,
    disposedRoutes,
    calls,
    byId,
    call,
    emit,
    stateFile: path.join(profile, '.dsh-auto-recovery', 'state.json'),
    async dispose() {
      disposed = true
      await root.fiber.dispose()
    },
  }
}

const FAST_SETTINGS = {
  enabled: true,
  onError: true,
  onInterrupted: true,
  resumeOnUserStop: false,
  skipSubagents: true,
  maxRetries: 3,
  baseDelayMs: 250,
  maxDelayMs: 500,
  startupDelayMs: 250,
}

async function configure(h, patch = {}) {
  const response = await h.call('settings', { method: 'POST', body: { ...FAST_SETTINGS, ...patch } })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  return response.json
}

function readState(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

test('mounts on real Cordis context and exposes owner-only status/settings routes', async t => {
  const h = await createHarness(t)
  assert.deepEqual([...h.routes.keys()].sort(), [
    '/dsh-auto-recovery/reset',
    '/dsh-auto-recovery/retry-now',
    '/dsh-auto-recovery/settings',
    '/dsh-auto-recovery/status',
  ])

  const status = await h.call('status')
  assert.equal(status.status, 200, JSON.stringify(status.json))
  assert.equal(status.json.ok, true)
  assert.equal(status.json.plugin.name, 'dsh-auto-recovery')
  assert.equal(status.json.plugin.version, PLUGIN_VERSION)
  assert.deepEqual(status.json.pending, [])
  assert.deepEqual(status.json.active, [])
  assert.equal(status.headers['cache-control'], 'no-store')

  const guest = await h.call('status', { peer: GUEST })
  assert.equal(guest.status, 403)
  assert.equal(guest.json.ok, false)

  const options = await h.call('status', { method: 'OPTIONS', peer: GUEST })
  assert.equal(options.status, 204)

  const wrongMethod = await h.call('settings')
  assert.equal(wrongMethod.status, 405)

  const invalid = await h.call('settings', { method: 'POST', body: { maxRetries: 0 } })
  assert.equal(invalid.status, 400)
  assert.match(invalid.json.error, /maxRetries must be an integer between 1 and 10/)

  const malformed = await h.call('settings', { method: 'POST', rawBody: '{not json' })
  assert.equal(malformed.status, 400)
  assert.match(malformed.json.error, /valid JSON/)

  const updated = await configure(h, { enabled: false, maxRetries: 2, baseDelayMs: 250, maxDelayMs: 500, startupDelayMs: 250 })
  assert.equal(updated.settings.enabled, false)
  assert.equal(updated.settings.maxRetries, 2)
  assert.equal(readState(h.stateFile).settings.enabled, false)
})

test('live error schedules, resolves, queues and flushes an auto-recovery turn through injected services', async t => {
  const agent = makeAgent('session-live', { events: [event('turn/start', 1)] })
  const h = await createHarness(t, { agents: [agent] })
  await configure(h)
  const initial = await h.call('status')
  const baseline = initial.json.stats.attempts

  h.emit(agent.session, event('turn/start', 1))
  assert.equal(agent.status, 'idle', 'fixture does not mark itself running')
  const active = await h.call('status')
  assert.equal(active.status, 200)
  assert.equal(active.json.active.length, 1)
  assert.equal(active.json.active[0].sessionId, 'session-live')
  assert.match(active.json.active[0].label, /demo · n-live$/)

  h.emit(agent.session, event('turn/end', 1, {
    kind: 'error',
    error: { code: 'E_FIXTURE', message: 'provider exploded' },
  }))
  const pending = await h.call('status')
  assert.equal(pending.json.pending.length, 1)
  assert.equal(pending.json.pending[0].reason, 'error')
  assert.match(pending.json.pending[0].detail, /E_FIXTURE.*provider exploded/)

  await waitFor(() => agent.followups.length === 1, { label: 'first recovery followup' })
  assert.equal(h.calls.resolve, 1)
  assert.equal(h.calls.withoutInitiator, 1)
  assert.equal(h.calls.flush, 1)

  const message = agent.followups[0]
  assert.equal(message.role, 'user')
  assert.equal(message.source.kind, 'auto-recovery')
  assert.match(message.content[0].text, /从中断处继续完成用户的原始任务/)

  const afterSend = await h.call('status')
  assert.equal(afterSend.json.pending.length, 0)
  assert.equal(afterSend.json.stats.attempts, baseline + 1)
  assert.equal(afterSend.json.stats.errors, 1)
  assert.equal(afterSend.json.stats.recovered, 0)
  assert.equal(afterSend.json.history[0].action, 'triggered')
  assert.equal(afterSend.json.history[0].attempt, 1)

  agent.session.events = [event('turn/start', 1), event('turn/end', 2, { kind: 'completed' })]
  h.emit(agent.session, event('turn/start', 2))
  h.emit(agent.session, event('turn/end', 2, { kind: 'completed' }))
  const completed = await h.call('status')
  assert.equal(completed.json.stats.recovered, 1)
  assert.equal(completed.json.active.length, 0)
  assert.equal(completed.json.history[0].action, 'recovered')
  assert.equal(readState(h.stateFile).outcomes['session-live'], undefined)
})

test('retries stop at maxRetries and record gaveUp instead of looping forever', async t => {
  const agent = makeAgent('session-bounded', { events: [event('turn/start', 1)] })
  const h = await createHarness(t, { agents: [agent] })
  await configure(h, { maxRetries: 2 })
  const error = event('turn/end', 1, { kind: 'error', error: { message: 'still broken' } })

  h.emit(agent.session, event('turn/start', 1))
  h.emit(agent.session, error)
  await waitFor(() => agent.followups.length === 1, { label: 'first retry' })
  h.emit(agent.session, error)
  await waitFor(() => agent.followups.length === 2, { label: 'second retry' })
  h.emit(agent.session, error)

  const exhausted = await h.call('status')
  assert.equal(exhausted.status, 200)
  assert.equal(exhausted.json.pending.length, 0)
  assert.equal(exhausted.json.stats.attempts, 2)
  assert.equal(exhausted.json.stats.gaveUp, 1)
  assert.equal(exhausted.json.history[0].action, 'gaveUp')
  assert.match(exhausted.json.history[0].message, /最大自动重试次数（2）/)
  await sleep(700)
  assert.equal(agent.followups.length, 2)
})

test('a completed recovery resets the retry budget for the next independent interruption', async t => {
  const agent = makeAgent('session-budget-cycle', { events: [event('turn/start', 1)] })
  const h = await createHarness(t, { agents: [agent] })
  await configure(h, { maxRetries: 1 })

  // First incident: use the only allowed attempt, then finish the resumed turn.
  h.emit(agent.session, event('turn/start', 1))
  h.emit(agent.session, event('turn/end', 1, { kind: 'error', error: { message: 'first outage' } }))
  await waitFor(() => agent.followups.length === 1, { label: 'first incident recovery' })
  assert.equal(readState(h.stateFile).retries['session-budget-cycle'], 1)

  agent.session.events = [event('turn/start', 2), event('turn/end', 2, { kind: 'completed' })]
  h.emit(agent.session, event('turn/start', 2))
  h.emit(agent.session, event('turn/end', 2, { kind: 'completed' }))
  let status = await h.call('status')
  assert.equal(status.json.stats.recovered, 1)
  assert.match(status.json.history[0].message, /自动恢复后本轮已完成/)
  let persisted = readState(h.stateFile)
  assert.equal(persisted.retries['session-budget-cycle'], undefined)
  assert.equal(persisted.outcomes['session-budget-cycle'], undefined)

  // Second independent incident: maxRetries is 1, but it must get attempt 1 again.
  agent.session.events = [event('turn/start', 3), event('turn/end', 3, { kind: 'error', error: { message: 'second outage' } })]
  h.emit(agent.session, event('turn/start', 3))
  h.emit(agent.session, event('turn/end', 3, { kind: 'error', error: { message: 'second outage' } }))
  await waitFor(() => agent.followups.length === 2, { label: 'second incident recovery' })
  status = await h.call('status')
  assert.equal(status.json.stats.attempts, 2)
  assert.equal(status.json.stats.recovered, 1)
  assert.equal(status.json.stats.gaveUp, 0)
  assert.equal(status.json.pending.length, 0)
  assert.equal(status.json.history[0].action, 'triggered')
  assert.equal(status.json.history[0].attempt, 1)
  persisted = readState(h.stateFile)
  assert.equal(persisted.retries['session-budget-cycle'], 1)
})

test('a terminal non-completed turn ends the old failure streak without counting as recovered', async t => {
  const agent = makeAgent('session-terminal-budget', { events: [event('turn/start', 1)] })
  const h = await createHarness(t, { agents: [agent] })
  await configure(h, { maxRetries: 1 })

  h.emit(agent.session, event('turn/start', 1))
  h.emit(agent.session, event('turn/end', 1, { kind: 'error', error: { message: 'first outage' } }))
  await waitFor(() => agent.followups.length === 1, { label: 'recovery before max-tokens' })
  h.emit(agent.session, event('turn/start', 2))
  h.emit(agent.session, event('turn/end', 2, { kind: 'max-tokens' }))

  let status = await h.call('status')
  assert.equal(status.json.stats.recovered, 0)
  let persisted = readState(h.stateFile)
  assert.equal(persisted.retries['session-terminal-budget'], undefined)
  assert.equal(persisted.outcomes['session-terminal-budget'], undefined)

  // max-tokens itself is not auto-continued, but a later unrelated failure gets a fresh budget.
  h.emit(agent.session, event('turn/start', 3))
  h.emit(agent.session, event('turn/end', 3, { kind: 'error', error: { message: 'later outage' } }))
  await waitFor(() => agent.followups.length === 2, { label: 'recovery after terminal turn' })
  status = await h.call('status')
  assert.equal(status.json.stats.attempts, 2)
  assert.equal(status.json.stats.gaveUp, 0)
  persisted = readState(h.stateFile)
  assert.equal(persisted.retries['session-terminal-budget'], 1)
})

test('a transient session-open failure is retried and never reported as a missing session', async t => {
  const agent = makeAgent('session-racing', { events: [event('turn/start', 1), event('turn/end', 1, { kind: 'error', error: { message: 'boom' } })] })
  let failuresLeft = 1
  const h = await createHarness(t, {
    agents: [agent],
    resolveAgent: async id => {
      if (id === 'session-racing' && failuresLeft > 0) {
        failuresLeft -= 1
        throw new Error('session writer is still releasing')
      }
      return agent
    },
  })
  await configure(h)
  h.emit(agent.session, event('turn/end', 1, { kind: 'error', error: { message: 'boom' } }))

  await waitFor(() => agent.followups.length === 1, { label: 'followup after transient resolve failure' })
  assert.equal(h.calls.resolve, 2)
  assert.equal(agent.followups.length, 1)
  const status = await h.call('status')
  assert.equal(status.json.pending.length, 0)
  assert.equal(status.json.stats.attempts, 1)
  assert.equal(status.json.stats.skipped, 0)
  assert.equal(status.json.history[0].action, 'triggered')
  assert.ok(status.json.history.some(item => item.action === 'scheduled' && /暂时无法打开会话.*writer is still releasing/.test(item.message)))
})

test('a followup that throws is retried with the same bounded retry budget', async t => {
  const agent = makeAgent('session-queue-fail', { events: [event('turn/start', 1), event('turn/end', 1, { kind: 'error', error: { message: 'first failure' } })] })
  const original = agent.followup
  let failuresLeft = 1
  agent.followup = message => {
    if (failuresLeft > 0) {
      failuresLeft -= 1
      throw new Error('queue temporarily unavailable')
    }
    original(message)
  }
  const h = await createHarness(t, { agents: [agent] })
  await configure(h, { maxRetries: 3 })
  h.emit(agent.session, event('turn/end', 1, { kind: 'error', error: { message: 'first failure' } }))

  await waitFor(() => agent.followups.length === 1, { label: 'followup after queue failure' })
  const status = await h.call('status')
  assert.equal(status.json.stats.attempts, 2)
  assert.equal(status.json.pending.length, 0)
  assert.ok(status.json.history.some(item => item.action === 'triggerFailed' && /queue temporarily unavailable/.test(item.reason)))
  assert.ok(status.json.history.some(item => item.action === 'triggered' && item.attempt === 2))
})

test('startup scan resumes a durable in-flight turn left by a crashed host through the real timer', async t => {
  const agent = makeAgent('session-crashed', {
    events: [event('turn/start', 4), event('turn/end', 4, { kind: 'error', error: { message: 'before crash' } })],
  })
  const initial = createInitialState({
    ...DEFAULT_SETTINGS,
    ...FAST_SETTINGS,
  })
  initial.flight['session-crashed'] = { turn: 4, startedAt: Date.now() - 5000, subagent: false, label: 'project · crashed' }
  const h = await createHarness(t, { initialState: initial, agents: [agent] })

  const before = await h.call('status')
  assert.equal(before.status, 200)
  assert.equal(before.json.active.length, 1)
  assert.equal(before.json.active[0].label, 'project · crashed')

  await waitFor(() => agent.followups.length === 1, { timeout: 4500, label: 'crash recovery followup' })
  const status = await h.call('status')
  assert.equal(status.json.pending.length, 0)
  assert.equal(status.json.active.length, 0)
  assert.equal(status.json.stats.attempts, 1)
  const persisted = readState(h.stateFile)
  assert.deepEqual(persisted.flight, {})
  assert.equal(persisted.pending['session-crashed'], undefined)
  assert.equal(agent.followups[0].source.kind, 'auto-recovery')
  assert.match(status.json.history[0].message, /第 1 次自动恢复已发出/)
})

test('manual stop stays stopped, while a hook interruption is resumed', async t => {
  const agent = makeAgent('session-abort', { events: [event('turn/start', 1)] })
  const h = await createHarness(t, { agents: [agent] })
  await configure(h, { onInterrupted: true, resumeOnUserStop: false })

  h.emit(agent.session, event('turn/start', 1))
  h.emit(agent.session, event('turn/end', 1, { kind: 'aborted', reason: { kind: 'user' } }))
  await sleep(700)
  assert.equal(agent.followups.length, 0)
  let status = await h.call('status')
  assert.equal(status.json.pending.length, 0)
  assert.equal(status.json.history[0].action, 'skipped')
  assert.equal(status.json.history[0].message, '手动停止不自动恢复')

  h.emit(agent.session, event('turn/start', 2))
  h.emit(agent.session, event('turn/end', 2, { kind: 'aborted', reason: { kind: 'hook', reason: 'stream reset' } }))
  await waitFor(() => agent.followups.length === 1, { label: 'hook recovery followup' })
  status = await h.call('status')
  assert.ok(status.json.history.some(item => item.action === 'triggered' && /被 hook 中断：stream reset/.test(item.reason)))
})

test('a stale scheduled recovery is skipped when the durable log already shows completion', async t => {
  const agent = makeAgent('session-stale', { events: [event('turn/start', 1)] })
  const h = await createHarness(t, { agents: [agent] })
  await configure(h)

  h.emit(agent.session, event('turn/start', 1))
  h.emit(agent.session, event('turn/end', 1, { kind: 'error', error: { message: 'looks failed' } }))
  agent.session.events = [event('turn/start', 1), event('turn/end', 1, { kind: 'completed' })]
  await sleep(700)

  const status = await h.call('status')
  assert.equal(agent.followups.length, 0)
  assert.equal(h.calls.resolve, 1)
  assert.equal(status.json.pending.length, 0)
  assert.equal(status.json.stats.attempts, 0)
  assert.equal(status.json.stats.errors, 1)
})

test('subagent sessions stay untouched by default', async t => {
  const agent = makeAgent('session-child', { origin: 'subagent', events: [event('turn/start', 1)] })
  const h = await createHarness(t, { agents: [agent] })
  await configure(h, { skipSubagents: true })

  h.emit(agent.session, event('turn/start', 1))
  h.emit(agent.session, event('turn/end', 1, { kind: 'error', error: { message: 'child failed' } }))
  await sleep(700)
  assert.equal(agent.followups.length, 0)
  const status = await h.call('status')
  assert.equal(status.json.pending.length, 0)
  assert.equal(status.json.active.length, 0)
})

test('manual retry-now bypasses a long delay and reset only clears the requested data', async t => {
  const agent = makeAgent('session-manual', { events: [event('turn/start', 1)] })
  const h = await createHarness(t, { agents: [agent] })
  await configure(h, { baseDelayMs: 300000, maxDelayMs: 300000 })

  h.emit(agent.session, event('turn/start', 1))
  h.emit(agent.session, event('turn/end', 1, { kind: 'error', error: { message: 'waiting long' } }))
  const queued = await h.call('status')
  assert.equal(queued.json.pending.length, 1)
  assert.ok(queued.json.pending[0].nextInMs > 200000)

  const manual = await h.call('retry-now', { method: 'POST', body: { sessionId: 'session-manual' } })
  assert.equal(manual.status, 200, JSON.stringify(manual.json))
  assert.equal(manual.json.ok, true)
  assert.equal(agent.followups.length, 1)
  assert.equal(manual.json.status.pending.length, 0)
  assert.match(manual.json.status.history[0].message, /已手动触发恢复/)

  const missing = await h.call('retry-now', { method: 'POST', body: { sessionId: 'does-not-exist' } })
  assert.equal(missing.status, 404)

  const logs = await h.call('reset', { method: 'POST', body: { scope: 'logs' } })
  assert.equal(logs.status, 200)
  assert.deepEqual(logs.json.status.history, [])
  assert.equal(logs.json.status.stats.attempts, 1)

  const all = await h.call('reset', { method: 'POST', body: { scope: 'all' } })
  assert.equal(all.status, 200)
  assert.equal(all.json.status.stats.attempts, 0)
  assert.deepEqual(all.json.status.history, [])
})

test('disabling at runtime cancels queued work and disposal removes routes and timers', async t => {
  const agent = makeAgent('session-disabled', { events: [event('turn/start', 1)] })
  const h = await createHarness(t, { agents: [agent] })
  await configure(h, { baseDelayMs: 300000, maxDelayMs: 300000 })

  h.emit(agent.session, event('turn/start', 1))
  h.emit(agent.session, event('turn/end', 1, { kind: 'error', error: { message: 'queued' } }))
  assert.equal((await h.call('status')).json.pending.length, 1)

  const off = await h.call('settings', { method: 'POST', body: { enabled: false } })
  assert.equal(off.status, 200)
  assert.equal(off.json.status.pending.length, 0)
  await sleep(350)
  assert.equal(agent.followups.length, 0)

  await h.dispose()
  assert.equal(h.routes.size, 0)
  assert.equal(h.disposedRoutes.length, 4)
  assert.equal(readState(h.stateFile).version, STATE_VERSION)
})

test('repeated turn-end errors after giving up do not inflate the gave-up counter', async t => {
  const agent = makeAgent('session-exhausted-once', { events: [event('turn/start', 1)] })
  const h = await createHarness(t, { agents: [agent] })
  await configure(h, { maxRetries: 1 })
  h.emit(agent.session, event('turn/start', 1))
  h.emit(agent.session, event('turn/end', 1, { kind: 'error', error: { message: 'outage' } }))
  await waitFor(() => agent.followups.length === 1, { label: 'first retry' })
  h.emit(agent.session, event('turn/start', 2))
  h.emit(agent.session, event('turn/end', 2, { kind: 'error', error: { message: 'outage again' } }))
  let status = await h.call('status')
  assert.equal(status.json.stats.gaveUp, 1)
  assert.equal(status.json.gaveUp.length, 1)
  assert.equal(status.json.gaveUp[0].sessionId, 'session-exhausted-once')

  // More errors from the same streak must neither count again nor send again.
  for (const turn of [3, 4]) {
    h.emit(agent.session, event('turn/start', turn))
    h.emit(agent.session, event('turn/end', turn, { kind: 'error', error: { message: 'still down' } }))
  }
  status = await h.call('status')
  assert.equal(status.json.stats.gaveUp, 1)
  assert.equal(agent.followups.length, 1)
  assert.equal(status.json.pending.length, 0)

  // A real user message opens a fresh retry budget.
  h.emit(agent.session, { type: 'user/message', data: { source: { kind: 'user' } } })
  status = await h.call('status')
  assert.equal(status.json.gaveUp.length, 0)
  h.emit(agent.session, event('turn/start', 5))
  h.emit(agent.session, event('turn/end', 5, { kind: 'error', error: { message: 'fresh outage' } }))
  await waitFor(() => agent.followups.length === 2, { label: 'retry after a user message' })
})

test('a gave-up session can be revived manually or by raising the retry limit', async t => {
  const agent = makeAgent('session-revive', {
    events: [event('turn/start', 1), event('turn/end', 1, { kind: 'error', error: { message: 'outage' } })],
  })
  const h = await createHarness(t, { agents: [agent] })
  await configure(h, { maxRetries: 1 })
  h.emit(agent.session, event('turn/start', 1))
  h.emit(agent.session, event('turn/end', 1, { kind: 'error', error: { message: 'outage' } }))
  await waitFor(() => agent.followups.length === 1, { label: 'first retry' })
  h.emit(agent.session, event('turn/start', 2))
  h.emit(agent.session, event('turn/end', 2, { kind: 'error', error: { message: 'still down' } }))
  let status = await h.call('status')
  assert.equal(status.json.stats.gaveUp, 1)

  const manual = await h.call('retry-now', { method: 'POST', body: { sessionId: 'session-revive' } })
  assert.equal(manual.status, 200, JSON.stringify(manual.json))
  assert.equal(manual.json.sent, true)
  assert.equal(agent.followups.length, 2)
  assert.equal(manual.json.status.gaveUp.length, 0)
  assert.equal(manual.json.status.stats.attempts, 2)

  // Exhaust again, then raise the limit: the marker is revived automatically.
  h.emit(agent.session, event('turn/start', 3))
  h.emit(agent.session, event('turn/end', 3, { kind: 'error', error: { message: 'down' } }))
  status = await h.call('status')
  assert.equal(status.json.stats.gaveUp, 2)
  const raised = await h.call('settings', { method: 'POST', body: { maxRetries: 2 } })
  assert.equal(raised.status, 200)
  await waitFor(() => agent.followups.length === 3, { label: 'revived by a higher limit' })
  status = await h.call('status')
  assert.equal(status.json.gaveUp.length, 0)
})

test('oversized request bodies are rejected cleanly without breaking later requests', async t => {
  const h = await createHarness(t)
  const tooLarge = JSON.stringify({ prompt: 'x'.repeat(70 * 1024) })
  const big = await h.call('settings', { method: 'POST', rawBody: tooLarge })
  assert.equal(big.status, 400)
  assert.match(big.json.error, /too large/)
  const status = await h.call('status')
  assert.equal(status.status, 200)
})

test('an unreadable session log is never guessed at and is skipped after bounded rechecks', async t => {
  const agent = makeAgent('session-unreadable', { events: [event('turn/start', 1)] })
  agent.session.readEvents = async () => { throw new Error('disk unreadable') }
  const h = await createHarness(t, { agents: [agent] })
  await configure(h)
  h.emit(agent.session, event('turn/start', 1))
  h.emit(agent.session, event('turn/end', 1, { kind: 'error', error: { message: 'boom' } }))

  await waitFor(async () => (await h.call('status')).json.pending.length === 0, { timeout: 6000, label: 'unknown log skipped' })
  const status = await h.call('status')
  assert.equal(agent.followups.length, 0)
  assert.equal(status.json.stats.skipped, 1)
  assert.equal(status.json.stats.attempts, 0)
  assert.equal(h.calls.resolve, 4, 'one resolve plus three bounded rechecks')
  assert.ok(status.json.history.some(item => item.action === 'skipped' && item.messageKey === 'historySkippedUnknown'))
})

test('a failed state write stays dirty and is retried automatically', async t => {
  const h = await createHarness(t)
  const originalWrite = fs.writeFileSync
  let failures = 1
  fs.writeFileSync = (file, data, ...rest) => {
    if (typeof data === 'string' && data.includes('"maxRetries": 4') && failures > 0) {
      failures -= 1
      throw Object.assign(new Error('simulated disk full'), { code: 'ENOSPC' })
    }
    return originalWrite(file, data, ...rest)
  }
  t.after(() => {
    fs.writeFileSync = originalWrite
  })

  const response = await h.call('settings', { method: 'POST', body: { maxRetries: 4 } })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(failures, 0, 'the first write failed')
  await waitFor(
    () => fs.existsSync(h.stateFile) && readState(h.stateFile).settings.maxRetries === 4,
    { timeout: 3000, label: 'state retry after a transient write failure' },
  )
})

test('a hung session lookup times out and a later scheduled try recovers', async t => {
  process.env.DSH_AUTO_RECOVERY_HOST_TIMEOUT_MS = '120'
  t.after(() => {
    delete process.env.DSH_AUTO_RECOVERY_HOST_TIMEOUT_MS
  })
  const agent = makeAgent('session-resolve-timeout', { events: [event('turn/start', 1)] })
  let lookups = 0
  const h = await createHarness(t, {
    agents: [agent],
    resolveAgent: async () => {
      lookups += 1
      if (lookups === 1) return await new Promise(() => {})
      return agent
    },
  })
  await configure(h)

  h.emit(agent.session, event('turn/start', 1))
  h.emit(agent.session, event('turn/end', 1, { kind: 'error', error: { message: 'boom' } }))
  await waitFor(() => agent.followups.length === 1, { timeout: 2500, label: 'recovery after timed out resolve' })
  const status = await h.call('status')
  assert.equal(lookups, 2)
  assert.equal(status.json.pending.length, 0)
  assert.ok(status.json.history.some(item => item.action === 'scheduled' && /timed out/.test(item.message)))
})

test('a hung session log read times out and is retried without sending twice', async t => {
  process.env.DSH_AUTO_RECOVERY_HOST_TIMEOUT_MS = '120'
  t.after(() => {
    delete process.env.DSH_AUTO_RECOVERY_HOST_TIMEOUT_MS
  })
  const agent = makeAgent('session-read-timeout', {
    events: [event('turn/start', 1), event('turn/end', 1, { kind: 'error', error: { message: 'boom' } })],
  })
  let reads = 0
  agent.session.readEvents = async () => {
    reads += 1
    if (reads === 1) return await new Promise(() => {})
    return agent.session.events
  }
  const h = await createHarness(t, { agents: [agent] })
  await configure(h)

  h.emit(agent.session, event('turn/end', 1, { kind: 'error', error: { message: 'boom' } }))
  await waitFor(() => agent.followups.length === 1, { timeout: 2500, label: 'recovery after timed out log read' })
  assert.equal(reads, 2)
  assert.equal(agent.followups.length, 1)
  const status = await h.call('status')
  assert.equal(status.json.pending.length, 0)
  assert.equal(status.json.stats.attempts, 1)
})
