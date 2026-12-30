import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import {
  DEFAULT_SETTINGS,
  PLUGIN_NAME,
  PLUGIN_VERSION,
  STATE_VERSION,
  SettingsError,
  backoffDelay,
  createInitialState,
  emptyStats,
  formatFailure,
  isPermanentResolveError,
  normalizeState,
  resolveErrorText,
  validateSettingsPatch,
} from './core.js'

export const name = PLUGIN_NAME

const API_ROOT = '/dsh-auto-recovery'
const HISTORY_LIMIT = 80
const MAX_BODY_BYTES = 64 * 1024
const BUSY_RECHECKS = 8
const MAX_RESOLVE_RETRIES = 5

function resolveProfileDir() {
  if (process.env.DSH_PROFILE_DIR) return process.env.DSH_PROFILE_DIR
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, 'profiles', process.env.DSH_PROFILE || 'desktop')
}

function resolveStateFile() {
  return path.join(resolveProfileDir(), '.dsh-auto-recovery', 'state.json')
}

function sendJson(response, status, payload) {
  response.writeHead(status, {
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
    'x-content-type-options': 'nosniff',
  })
  response.end(JSON.stringify(payload))
}

async function readJsonBody(request) {
  const chunks = []
  let bytes = 0
  for await (const chunk of request) {
    bytes += chunk.length
    if (bytes > MAX_BODY_BYTES) throw new SettingsError('request body is too large')
    chunks.push(chunk)
  }
  if (bytes === 0) return {}
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new SettingsError('request body must be a JSON object')
    }
    return value
  } catch (error) {
    if (error instanceof SettingsError) throw error
    throw new SettingsError('request body is not valid JSON')
  }
}

function isSubagentSession(session) {
  return session?.header?.origin === 'subagent'
}

function sessionLabel(session) {
  const cwd = session?.header?.cwd
  if (typeof cwd === 'string' && cwd.length > 0) {
    const base = path.basename(cwd)
    return `${base || cwd} · ${String(session.id).slice(-6)}`
  }
  return String(session?.id || '')
}

function errorDetail(reason) {
  return formatFailure(reason?.error ?? reason)
}

function abortCause(reason) {
  const cause = reason?.reason ?? reason?.cause ?? {}
  if (typeof cause === 'string') return { kind: cause }
  return cause && typeof cause === 'object' ? cause : {}
}

/** Read the latest turn boundary; used to verify a pending recovery still makes sense. */
async function inspectLatestTurn(session) {
  let events
  try {
    events = await session.readEvents()
  } catch {
    return { unknown: true }
  }
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i]
    if (event.type === 'turn/end') {
      return { closed: true, reason: event.data?.reason ?? {}, turn: event.data?.turn ?? null }
    }
    if (event.type === 'turn/start') {
      return { open: true, turn: event.data?.turn ?? null }
    }
  }
  return { empty: true }
}

function policyAllows(settings, kind, userStop) {
  if (!settings.enabled) return false
  if (kind === 'error') return settings.onError
  if (kind === 'interrupted') return userStop ? settings.resumeOnUserStop : settings.onInterrupted
  return false
}

function apply(ctx) {
  const stateFile = resolveStateFile()
  const stateDir = path.dirname(stateFile)
  let state = createInitialState()
  // Services listed in ctx.inject(...) are visible only on the child context
  // passed to mount(). Keep that context for every runtime call made by timers,
  // HTTP handlers and recovery attempts; the outer plugin context does not
  // declare webServer/agents/sessions/sessionController and Cordis correctly
  // throws "cannot get property ... without inject" when reading them there.
  let runtime = null

  function log(level, message, error) {
    try {
      const logger = runtime?.logger?.(PLUGIN_NAME) ?? runtime?.logger ?? ctx.logger
      const fn = logger?.[level] ?? logger?.info
      if (typeof fn === 'function') fn.call(logger, message, error)
    } catch {
      // Logging must never break recovery.
    }
  }

  // Load persisted settings, retry counters, pending failures and crash markers.
  try {
    if (fs.existsSync(stateFile)) {
      const raw = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
      state = normalizeState(raw)
    }
  } catch (error) {
    log('warn', 'state file could not be read; starting from defaults', error)
    state = createInitialState()
  }
  if (state.version !== STATE_VERSION) state.version = STATE_VERSION

  const timers = new Map()
  let disposed = false
  let settings = state.settings
  let recoveredSinceStart = 0
  const startedAt = Date.now()

  function persist() {
    state.updatedAt = Date.now()
    try {
      fs.mkdirSync(stateDir, { recursive: true })
      const temp = `${stateFile}.${process.pid}.tmp`
      fs.writeFileSync(temp, JSON.stringify(state, null, 2), 'utf8')
      fs.renameSync(temp, stateFile)
    } catch (error) {
      log('warn', 'could not persist state', error)
    }
  }

  function record(kind, action, fields = {}) {
    const entry = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      at: Date.now(),
      kind,
      action,
      ...fields,
    }
    state.history.unshift(entry)
    if (state.history.length > HISTORY_LIMIT) state.history.length = HISTORY_LIMIT
    return entry
  }

  function clearTimer(sessionId) {
    const timer = timers.get(sessionId)
    if (timer) {
      clearTimeout(timer)
      timers.delete(sessionId)
    }
  }

  function clearPending(sessionId, options = {}) {
    clearTimer(sessionId)
    delete state.pending[sessionId]
    if (options.resetRetries !== false) delete state.retries[sessionId]
    delete state.outcomes[sessionId]
  }

  /**
   * End the current failure streak on a completed turn. Clearing the outcome
   * marker and the per-session retry budget together is what lets a later,
   * independent interruption recover again from attempt 1. Persistent failures
   * never reach this helper, so they still share one bounded budget.
   */
  function settleCompletedTurn(sessionId, label) {
    const outcome = state.outcomes[sessionId]
    const recovered = outcome?.pending === true
    if (recovered) {
      state.stats.recovered += 1
      recoveredSinceStart += 1
      record('recovered', 'recovered', {
        sessionId,
        label,
        attempt: outcome.attempt,
        retryBudgetReset: true,
        message: `第 ${outcome.attempt} 次自动恢复后本轮已完成`,
        messageKey: 'historyRecovered',
        messageParams: { attempt: outcome.attempt },
      })
    }
    clearPending(sessionId)
    return recovered
  }

  function dropPendingWhere(predicate) {
    for (const [sid, pending] of Object.entries(state.pending)) {
      if (predicate(pending)) clearPending(sid)
    }
  }

  function armTimer(sessionId, pending) {
    clearTimer(sessionId)
    if (disposed) return
    const delay = Math.max(0, Math.min(2147483647, pending.nextAt - Date.now()))
    const timer = setTimeout(() => {
      timers.delete(sessionId)
      attemptRecovery(sessionId).catch(error => log('error', 'recovery attempt crashed', error))
    }, delay)
    timer.unref?.()
    timers.set(sessionId, timer)
  }

  function scheduleFailure(session, info) {
    const sid = session.id
    const settingsNow = settings
    const userStop = info.userStop === true
    if (info.subagent && settingsNow.skipSubagents) return false
    if (!policyAllows(settingsNow, info.kind, userStop)) {
      clearPending(sid)
      return false
    }
    const attempts = state.retries[sid] ?? 0
    if (attempts >= settingsNow.maxRetries) {
      clearTimer(sid)
      delete state.pending[sid]
      delete state.outcomes[sid]
      state.stats.gaveUp += 1
      record(info.kind, 'gaveUp', {
        sessionId: sid,
        label: info.label || sessionLabel(session),
        reason: info.detail,
        attempt: attempts,
        message: `已达到最大自动重试次数（${settingsNow.maxRetries}）`,
        messageKey: 'historyGaveUpMax',
        messageParams: { max: settingsNow.maxRetries },
      })
      persist()
      return false
    }
    const delay = info.kind === 'error'
      ? backoffDelay(attempts, settingsNow)
      : (info.startup ? settingsNow.startupDelayMs : Math.min(settingsNow.baseDelayMs, settingsNow.maxDelayMs))
    const now = Date.now()
    const pending = {
      sessionId: sid,
      reason: info.kind,
      detail: info.detail,
      attempts,
      scheduledAt: now,
      nextAt: now + delay,
      turn: info.turn ?? null,
      subagent: info.subagent === true,
      label: info.label || sessionLabel(session),
      source: info.startup ? 'startup' : (info.source || 'live'),
      busyChecks: 0,
      resolveChecks: 0,
      userStop,
    }
    state.pending[sid] = pending
    const seconds = Math.round(delay / 100) / 10
    record(info.kind, 'scheduled', {
      sessionId: sid,
      label: pending.label,
      reason: pending.detail,
      attempt: pending.attempts + 1,
      delayMs: delay,
      message: info.kind === 'error'
        ? `将在 ${seconds} 秒后进行第 ${pending.attempts + 1} 次恢复`
        : `检测到对话中断，将在 ${seconds} 秒后继续`,
      messageKey: info.kind === 'error' ? 'historyScheduledError' : 'historyScheduledInterrupted',
      messageParams: info.kind === 'error'
        ? { attempt: pending.attempts + 1, seconds }
        : { seconds },
    })
    persist()
    if (!info.hostClosing) armTimer(sid, pending)
    return true
  }

  async function attemptRecovery(sessionId, options = {}) {
    const pending = state.pending[sessionId]
    if (!pending || disposed) return
    clearTimer(sessionId)
    const settingsNow = settings
    if (!policyAllows(settingsNow, pending.reason, pending.userStop === true)) {
      clearPending(sessionId)
      persist()
      return
    }
    if (pending.subagent && settingsNow.skipSubagents) {
      clearPending(sessionId)
      persist()
      return
    }
    if ((state.retries[sessionId] ?? 0) >= settingsNow.maxRetries) {
      delete state.pending[sessionId]
      delete state.outcomes[sessionId]
      state.stats.gaveUp += 1
      record(pending.reason, 'gaveUp', {
        sessionId,
        label: pending.label,
        reason: pending.detail,
        attempt: state.retries[sessionId] ?? 0,
        message: `已达到最大自动重试次数（${settingsNow.maxRetries}）`,
        messageKey: 'historyGaveUpMax',
        messageParams: { max: settingsNow.maxRetries },
      })
      persist()
      return
    }

    let agent
    let resolveError
    try {
      const resolved = await runtime.sessionController.resolveAgent(sessionId)
      // SessionController returns the live Agent itself and throws on failure.
      // Also accept a { agent } / { error } result from compatible hosts.
      if (resolved && typeof resolved === 'object' && 'error' in resolved && resolved.error) {
        resolveError = resolved.error
      } else {
        agent = resolved?.agent ?? resolved
      }
    } catch (error) {
      resolveError = error
      log('warn', 'could not resolve session for recovery', error)
    }
    if (disposed) return
    if (!agent) {
      const detail = resolveErrorText(resolveError)
      const permanent = isPermanentResolveError(resolveError)
      pending.resolveChecks = (pending.resolveChecks ?? 0) + 1
      // A turn that just failed can still be releasing its writer or finishing
      // cleanup. Retry those transient failures instead of discarding the task.
      if (!permanent && pending.resolveChecks <= MAX_RESOLVE_RETRIES) {
        const delay = backoffDelay(pending.resolveChecks - 1, settingsNow)
        pending.nextAt = Date.now() + delay
        record(pending.reason, 'scheduled', {
          sessionId,
          label: pending.label,
          reason: pending.detail,
          attempt: pending.attempts + 1,
          delayMs: delay,
          message: `暂时无法打开会话（${detail}），${Math.round(delay / 100) / 10} 秒后重试（${pending.resolveChecks}/${MAX_RESOLVE_RETRIES}）`,
          messageKey: 'historyResolveRetry',
          messageParams: {
            detail,
            seconds: Math.round(delay / 100) / 10,
            check: pending.resolveChecks,
            limit: MAX_RESOLVE_RETRIES,
          },
        })
        persist()
        armTimer(sessionId, pending)
      } else {
        clearPending(sessionId, { resetRetries: false })
        state.stats.skipped += 1
        record(pending.reason, 'skipped', {
          sessionId,
          label: pending.label,
          reason: pending.detail,
          message: permanent ? `会话不存在：${detail}` : `多次尝试后仍无法打开会话：${detail}`,
          messageKey: permanent ? 'historySkippedMissing' : 'historySkippedUnresolvable',
          messageParams: { detail },
        })
        persist()
      }
      return
    }

    const liveSession = agent.session
    const label = sessionLabel(liveSession)
    if (isSubagentSession(liveSession) && settingsNow.skipSubagents) {
      clearPending(sessionId, { resetRetries: false })
      persist()
      return
    }
    if (agent.status === 'running') {
      pending.busyChecks = (pending.busyChecks ?? 0) + 1
      pending.label = label || pending.label
      if (pending.busyChecks > BUSY_RECHECKS) {
        clearPending(sessionId, { resetRetries: false })
        state.stats.skipped += 1
        record(pending.reason, 'skipped', {
          sessionId,
          label: pending.label,
          reason: pending.detail,
          message: '会话仍在运行，未重复发送恢复指令',
          messageKey: 'historySkippedBusy',
          messageParams: {},
        })
        persist()
      } else {
        pending.nextAt = Date.now() + 1500
        persist()
        armTimer(sessionId, pending)
      }
      return
    }

    // Re-read the durable log before acting. This protects against recovering a
    // turn that completed between scheduling and firing (especially on startup).
    const latest = await inspectLatestTurn(liveSession)
    if (disposed) return
    if (latest.closed) {
      const kind = latest.reason?.kind
      if (kind === 'completed') {
        settleCompletedTurn(sessionId, label || pending.label)
        persist()
        return
      }
      if (kind === 'max-tokens' || kind === 'blocked' || kind === 'forked') {
        // The turn is over even though it did not complete. Retire the old
        // failure streak without counting it as a successful recovery.
        clearPending(sessionId)
        persist()
        return
      }
      if (kind === 'aborted') {
        const cause = abortCause(latest.reason)
        const manual = cause.kind === 'user' && !settingsNow.resumeOnUserStop
        if (manual || cause.kind === 'parent') {
          clearPending(sessionId)
          persist()
          return
        }
      }
    }

    const attemptNumber = (state.retries[sessionId] ?? 0) + 1
    state.retries[sessionId] = attemptNumber
    state.stats.attempts += 1
    pending.attempts = attemptNumber
    pending.label = label || pending.label
    state.outcomes[sessionId] = { pending: true, attempt: attemptNumber, startedAt: Date.now() }
    let sent = false
    let persisted = true
    try {
      const message = createUserMessage({
        content: [{ type: 'text', text: settingsNow.prompt }],
        source: { kind: 'auto-recovery' },
      })
      await runtime.agents.withoutInitiator(async () => {
        agent.followup(message)
      })
      try {
        const flushed = await runtime.sessions?.flush?.(liveSession)
        if (flushed === false) persisted = false
      } catch (error) {
        persisted = false
        log('warn', 'continuation was sent but the session flush failed', error)
      }
      if (!persisted) log('warn', 'continuation was queued, but session persistence did not acknowledge it')
      sent = true
    } catch (error) {
      delete state.outcomes[sessionId]
      const detail = formatFailure(error)
      log('warn', 'automatic continuation could not be sent', error)
      record(pending.reason, 'triggerFailed', {
        sessionId,
        label: pending.label,
        reason: detail,
        attempt: attemptNumber,
      })
      if (attemptNumber >= settingsNow.maxRetries) {
        delete state.pending[sessionId]
        state.stats.gaveUp += 1
        record(pending.reason, 'gaveUp', {
          sessionId,
          label: pending.label,
          reason: detail,
          attempt: attemptNumber,
          message: '发送恢复指令失败，且已达到最大重试次数',
          messageKey: 'historyTriggerFailedMax',
          messageParams: {},
        })
      } else {
        pending.nextAt = Date.now() + backoffDelay(attemptNumber, settingsNow)
        pending.busyChecks = 0
        armTimer(sessionId, pending)
      }
      persist()
      return
    }
    if (!sent) return
    delete state.pending[sessionId]
    record(pending.reason, 'triggered', {
      sessionId,
      label: pending.label,
      reason: pending.detail,
      attempt: attemptNumber,
      persisted,
      message: options.manual ? '已手动触发恢复' : `第 ${attemptNumber} 次自动恢复已发出`,
      messageKey: options.manual ? 'historyTriggeredManual' : 'historyTriggeredAttempt',
      messageParams: options.manual ? {} : { attempt: attemptNumber },
    })
    persist()
  }

  function onSessionEvent(session, event) {
    if (disposed || !session || !event) return
    const sid = session.id
    const subagent = isSubagentSession(session)
    if (event.type === 'turn/start') {
      if (subagent && settings.skipSubagents) return
      state.flight[sid] = {
        turn: event.data?.turn ?? null,
        startedAt: Date.now(),
        subagent,
        label: sessionLabel(session),
      }
      persist()
      return
    }
    if (event.type === 'user/message') {
      const kind = event.data?.source?.kind
      if (kind === 'user') {
        // A real user message starts a fresh retry budget. It should also cancel
        // an obsolete scheduled continuation.
        clearPending(sid)
        delete state.retries[sid]
        state.outcomes[sid] && (delete state.outcomes[sid].pending)
        persist()
      }
      return
    }
    if (event.type !== 'turn/end') return
    const reason = event.data?.reason ?? {}
    const turn = event.data?.turn ?? null
    const label = sessionLabel(session)
    delete state.flight[sid]
    if (subagent && settings.skipSubagents) {
      persist()
      return
    }

    if (reason.kind === 'completed') {
      settleCompletedTurn(sid, label)
      persist()
      return
    }

    if (reason.kind === 'error') {
      state.stats.errors += 1
      const outcome = state.outcomes[sid]
      if (outcome?.pending) delete state.outcomes[sid].pending
      const detail = errorDetail(reason)
      scheduleFailure(session, {
        kind: 'error',
        detail,
        turn,
        subagent,
        label,
      })
      return
    }

    if (reason.kind === 'aborted') {
      const cause = abortCause(reason)
      const causeKind = typeof cause.kind === 'string' ? cause.kind : 'unknown'
      const userStop = causeKind === 'user'
      state.stats.interruptions += 1
      const outcome = state.outcomes[sid]
      if (outcome?.pending) delete state.outcomes[sid].pending
      const hostClosing = causeKind === 'disposed'
      const detail = userStop
        ? '用户手动停止了本轮对话'
        : causeKind === 'hook' && typeof cause.reason === 'string'
          ? `被 hook 中断：${cause.reason}`
          : causeKind === 'parent'
            ? '父任务取消了本轮对话'
            : causeKind === 'disposed'
              ? '宿主关闭或重启，对话被中断'
              : `对话意外中断（${causeKind}）`

      if (userStop && !settings.resumeOnUserStop) {
        clearPending(sid)
        record('interrupted', 'skipped', {
          sessionId: sid,
          label,
          reason: detail,
          message: '手动停止不自动恢复',
          messageKey: 'historySkippedUserStop',
          messageParams: {},
        })
        persist()
        return
      }
      scheduleFailure(session, {
        kind: 'interrupted',
        detail,
        turn,
        subagent,
        label,
        userStop,
        hostClosing,
        startup: hostClosing,
        source: hostClosing ? 'shutdown' : 'live',
      })
      return
    }

    // max-tokens, blocked, and forked are terminal choices, not transport
    // failures. Never continue them, but end the old failure streak so a later
    // independent interruption starts with a fresh recovery budget.
    if (reason.kind === 'max-tokens' || reason.kind === 'blocked' || reason.kind === 'forked') {
      clearPending(sid)
    }
    persist()
  }

  async function recoverPendingOnStartup() {
    const now = Date.now()
    // Turns that were open when the previous process died have no turn/end event.
    for (const [sid, flight] of Object.entries(state.flight)) {
      if (state.pending[sid]) continue
      if (flight.subagent && settings.skipSubagents) {
        delete state.flight[sid]
        continue
      }
      if (!settings.enabled || !settings.onInterrupted) continue
      const attempts = state.retries[sid] ?? 0
      state.pending[sid] = {
        sessionId: sid,
        reason: 'interrupted',
        detail: '上一次运行时对话未正常结束（进程退出或崩溃）',
        attempts,
        scheduledAt: now,
        nextAt: now + settings.startupDelayMs,
        turn: flight.turn,
        subagent: flight.subagent === true,
        label: flight.label || sid,
        source: 'startup',
        busyChecks: 0,
        userStop: false,
      }
      record('interrupted', 'scheduled', {
        sessionId: sid,
        label: flight.label || sid,
        reason: state.pending[sid].detail,
        attempt: attempts + 1,
        delayMs: settings.startupDelayMs,
        message: '发现上次运行中断的对话，准备继续',
        messageKey: 'historyScheduledStartup',
        messageParams: {},
      })
    }
    state.flight = {}
    persist()
    for (const [sid, pending] of Object.entries(state.pending)) {
      if (disposed) return
      if (!policyAllows(settings, pending.reason, pending.userStop === true)) {
        clearPending(sid)
        continue
      }
      if (pending.subagent && settings.skipSubagents) {
        clearPending(sid, { resetRetries: false })
        continue
      }
      // Leave a short calm-down window even if a timer became due while offline.
      pending.nextAt = Math.max(pending.nextAt, now + 300)
      armTimer(sid, pending)
    }
    persist()
  }

  function statusPayload() {
    const now = Date.now()
    const active = Object.entries(state.flight).map(([sid, flight]) => {
      const live = runtime?.agents?.get?.(sid)
      return {
        sessionId: sid,
        label: flight.label || sessionLabel(live?.session ?? { id: sid }),
        turn: flight.turn,
        startedAt: flight.startedAt,
      }
    })
    return {
      ok: true,
      plugin: { name: PLUGIN_NAME, version: PLUGIN_VERSION },
      now,
      startedAt,
      recoveredSinceStart,
      settings,
      stats: state.stats,
      pending: Object.values(state.pending).map(pending => ({
        ...pending,
        nextInMs: Math.max(0, pending.nextAt - now),
      })),
      active,
      history: state.history,
      stateFile,
    }
  }

  function updateSettings(patch) {
    const next = validateSettingsPatch(patch, settings)
    settings = next
    state.settings = next
    if (!next.enabled) {
      for (const sid of Object.keys(state.pending)) clearPending(sid)
    } else {
      dropPendingWhere(pending => !policyAllows(next, pending.reason, pending.userStop === true))
    }
    persist()
    return next
  }

  function resetData(scope) {
    const target = scope === 'logs' ? 'logs' : 'all'
    if (target === 'logs') {
      state.history = []
    } else {
      for (const sid of Object.keys(state.pending)) clearTimer(sid)
      state.pending = {}
      state.stats = emptyStats()
      state.history = []
      state.outcomes = {}
      // Keep retry counters for live work only when a turn is in flight.
      for (const sid of Object.keys(state.retries)) {
        if (!state.flight[sid]) delete state.retries[sid]
      }
      recoveredSinceStart = 0
    }
    persist()
    return statusPayload()
  }

  const server = {
    async handle(request, response, route, peer) {
      try {
        if (request.method === 'OPTIONS') {
          response.writeHead(204, { allow: 'GET, POST, OPTIONS' })
          response.end()
          return
        }
        // WebServer applies DSH's own login/Host/Origin policy (auth:
        // "required") and hands us the admitted peer. Only the local owner may
        // read recovery state or change recovery policy.
        if (peer?.principal?.kind !== 'owner') {
          sendJson(response, 403, { ok: false, error: 'owner access required' })
          return
        }
        if (route === 'status') {
          if (request.method !== 'GET') return sendJson(response, 405, { ok: false, error: 'GET required' })
          return sendJson(response, 200, statusPayload())
        }
        if (request.method !== 'POST') return sendJson(response, 405, { ok: false, error: 'POST required' })
        const body = await readJsonBody(request)
        if (route === 'settings') {
          const next = updateSettings(body)
          return sendJson(response, 200, { ok: true, settings: next, status: statusPayload() })
        }
        if (route === 'reset') {
          return sendJson(response, 200, { ok: true, status: resetData(body.scope) })
        }
        if (route === 'retry-now') {
          const sid = typeof body.sessionId === 'string' ? body.sessionId : ''
          const pending = sid ? state.pending[sid] : undefined
          if (!pending) return sendJson(response, 404, { ok: false, error: 'no pending recovery for this session' })
          clearTimer(sid)
          pending.nextAt = Date.now()
          persist()
          await attemptRecovery(sid, { manual: true })
          return sendJson(response, 200, { ok: true, status: statusPayload() })
        }
        return sendJson(response, 404, { ok: false, error: 'unknown action' })
      } catch (error) {
        if (error instanceof SettingsError) return sendJson(response, 400, { ok: false, error: error.message })
        log('error', 'request failed', error)
        if (!response.headersSent) sendJson(response, 500, { ok: false, error: 'internal plugin error' })
      }
    },
  }

  function mount(scoped) {
    runtime = scoped
    const routes = ['status', 'settings', 'reset', 'retry-now']
    for (const route of routes) {
      scoped.effect(() => {
        const dispose = scoped.webServer.register({
          kind: 'exact',
          auth: 'required',
          path: `${API_ROOT}/${route}`,
          handler: (request, response, peer) => server.handle(request, response, route, peer),
        })
        return () => {
          try {
            if (typeof dispose === 'function') dispose()
            else dispose?.dispose?.()
          } catch (error) {
            log('warn', 'route dispose failed', error)
          }
        }
      }, `dsh-auto-recovery: route ${route}`)
    }

    scoped.effect(() => {
      const off = scoped.on('session/event', onSessionEvent)
      return () => {
        try {
          if (typeof off === 'function') off()
          else off?.dispose?.()
        } catch {
          // ignore disposal errors
        }
      }
    }, 'dsh-auto-recovery: session events')

    persist()
    const startup = setTimeout(() => {
      recoverPendingOnStartup().catch(error => log('error', 'startup recovery scan failed', error))
    }, 1200)
    startup.unref?.()
    scoped.effect(() => () => clearTimeout(startup), 'dsh-auto-recovery: startup scan timer')
  }

  // Services may arrive in any order; wait for the HTTP server and agent runtime.
  try {
    ctx.inject(['webServer', 'agents', 'sessions', 'sessionController'], mount)
  } catch (error) {
    log('error', 'could not inject required DSH services', error)
  }

  ctx.effect(() => () => {
    disposed = true
    for (const sid of [...timers.keys()]) clearTimer(sid)
    persist()
  }, 'dsh-auto-recovery: lifecycle')
}

export default { name, apply }
