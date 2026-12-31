import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import {
  DEFAULT_SETTINGS,
  HISTORY_LIMIT,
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
const MAX_BODY_BYTES = 64 * 1024
const MAX_DRAIN_BYTES = 1024 * 1024
const BUSY_RECHECKS = 8
const MAX_RESOLVE_RETRIES = 5
const MAX_UNKNOWN_CHECKS = 3
const PERSIST_DEBOUNCE_MS = 200
const PERSIST_RETRY_MS = 500
const PERSIST_RETRY_MAX_MS = 30000
const HOST_CALL_TIMEOUT_MS = 10000
const MIN_HOST_CALL_TIMEOUT_MS = 50
const MAX_HOST_CALL_TIMEOUT_MS = 120000
const STARTUP_SCAN_DELAY_MS = 1200
const CRASH_DETAIL = '上一次运行时对话未正常结束（进程退出或崩溃）'

function hostCallTimeoutMs() {
  const configured = Number(process.env.DSH_AUTO_RECOVERY_HOST_TIMEOUT_MS)
  if (Number.isFinite(configured)) {
    return Math.max(MIN_HOST_CALL_TIMEOUT_MS, Math.min(MAX_HOST_CALL_TIMEOUT_MS, Math.trunc(configured)))
  }
  return HOST_CALL_TIMEOUT_MS
}

/** Bound a host call so a stuck service cannot hold the per-session attempt forever. */
function hostCall(promise, label) {
  const timeoutMs = hostCallTimeoutMs()
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`${label} timed out after ${timeoutMs} ms`)
      error.code = 'host/timeout'
      reject(error)
    }, timeoutMs)
    timer.unref?.()
  })
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer))
}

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

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let bytes = 0
    let tooLarge = false
    let settled = false
    const finish = (error, value) => {
      if (settled) return
      settled = true
      request.off('data', onData)
      request.off('end', onEnd)
      request.off('error', onError)
      if (error) reject(error)
      else resolve(value)
    }
    function onData(chunk) {
      bytes += chunk.length
      if (bytes > MAX_BODY_BYTES) tooLarge = true
      if (tooLarge) {
        chunks.length = 0
        // Keep draining a moderately oversized body so the 400 response can
        // still be delivered on the same connection; cut off only a flood.
        if (bytes > MAX_DRAIN_BYTES) {
          finish(new SettingsError('request body is too large'))
          request.destroy?.()
        }
        return
      }
      chunks.push(chunk)
    }
    function onEnd() {
      if (tooLarge) return finish(new SettingsError('request body is too large'))
      if (bytes === 0) return finish(null, {})
      let value
      try {
        value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      } catch {
        return finish(new SettingsError('request body is not valid JSON'))
      }
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return finish(new SettingsError('request body must be a JSON object'))
      }
      finish(null, value)
    }
    function onError(error) {
      finish(new SettingsError(`request body could not be read: ${error?.message ?? 'stream error'}`))
    }
    request.on('data', onData)
    request.on('end', onEnd)
    request.on('error', onError)
  })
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
    events = await hostCall(session.readEvents(), 'session.readEvents')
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
  let persistTimer = null
  let persistDirty = false
  let persistFailures = 0

  function schedulePersist(delay) {
    if (persistTimer || disposed) return
    persistTimer = setTimeout(() => {
      persistTimer = null
      persistNow()
    }, delay)
    persistTimer.unref?.()
  }

  function persistNow() {
    if (persistTimer) {
      clearTimeout(persistTimer)
      persistTimer = null
    }
    if (!persistDirty) return
    persistDirty = false
    state.updatedAt = Date.now()
    const temp = `${stateFile}.${process.pid}.tmp`
    try {
      fs.mkdirSync(stateDir, { recursive: true })
      fs.writeFileSync(temp, JSON.stringify(state, null, 2), 'utf8')
      fs.renameSync(temp, stateFile)
      persistFailures = 0
    } catch (error) {
      // Keep the dirty flag set: a transient disk error must not turn a
      // successful retry into a no-op. Retry with capped exponential backoff;
      // an explicit flush can still try immediately.
      persistDirty = true
      persistFailures += 1
      try {
        fs.rmSync(temp, { force: true })
      } catch {
        // Best-effort cleanup only.
      }
      const delay = Math.min(PERSIST_RETRY_MS * (2 ** Math.min(persistFailures - 1, 6)), PERSIST_RETRY_MAX_MS)
      log('warn', `could not persist state (failure ${persistFailures}); retrying in ${delay} ms`, error)
      schedulePersist(delay)
    }
  }

  // Hot-path events only mark the state dirty; one coalesced write follows.
  // HTTP handlers, shutdown and process exit flush synchronously.
  function persist() {
    persistDirty = true
    schedulePersist(PERSIST_DEBOUNCE_MS)
  }

  function flushPersist() {
    persist()
    persistNow()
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
    delete state.exhausted[sessionId]
  }

  /**
   * Record that a failure streak used up its budget. The marker survives until
   * a real user message, a finished turn, a reset, a higher retry limit or an
   * explicit manual retry, so repeated turn/end errors for the same streak do
   * not inflate the gave-up counter.
   */
  function markExhausted(sessionId, info) {
    clearTimer(sessionId)
    delete state.pending[sessionId]
    delete state.outcomes[sessionId]
    const attempts = info.attempt ?? state.retries[sessionId] ?? 0
    state.exhausted[sessionId] = {
      at: Date.now(),
      reason: info.reason === 'interrupted' ? 'interrupted' : 'error',
      detail: info.detail || '',
      attempt: attempts,
      turn: info.turn ?? null,
      subagent: info.subagent === true,
      label: info.label || sessionId,
      userStop: info.userStop === true,
    }
    state.stats.gaveUp += 1
    record(info.reason, 'gaveUp', {
      sessionId,
      label: info.label || sessionId,
      reason: info.detail || '',
      attempt: attempts,
      message: info.message,
      messageKey: info.messageKey,
      messageParams: info.messageParams ?? {},
    })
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
    if (state.exhausted[sid]) {
      // This failure streak already gave up; further end-of-turn errors are
      // part of the same incident and must not count again.
      clearTimer(sid)
      delete state.pending[sid]
      return false
    }
    const attempts = state.retries[sid] ?? 0
    if (attempts >= settingsNow.maxRetries) {
      markExhausted(sid, {
        reason: info.kind,
        detail: info.detail,
        label: info.label || sessionLabel(session),
        attempt: attempts,
        turn: info.turn ?? null,
        subagent: info.subagent === true,
        userStop,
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
      unknownChecks: 0,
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
    flushPersist()
    // Arm even for a host-closing abort: if this process survives, recovery
    // still happens; if it exits, the hostClosing source is simply ignored
    // after a restart and the persisted queue takes over.
    armTimer(sid, pending)
    return true
  }

  const inflight = new Set()

  function result(reason, sent = false) {
    return { sent, reason }
  }

  /**
   * Single entry point for every recovery attempt. Only one attempt per session
   * may be in flight; every await inside re-checks that the pending entry it
   * started from is still the current one, so a user message, completed turn,
   * settings change or reset that lands mid-flight wins over the stale attempt.
   */
  async function attemptRecovery(sessionId, options = {}) {
    if (inflight.has(sessionId)) return result('busy')
    const pending = state.pending[sessionId]
    if (!pending) return result('not-pending')
    if (disposed) return result('disposed')
    inflight.add(sessionId)
    try {
      return await runRecovery(sessionId, pending, options)
    } catch (error) {
      log('error', 'recovery attempt crashed', error)
      return result('crashed')
    } finally {
      inflight.delete(sessionId)
    }
  }

  async function runRecovery(sessionId, pending, options) {
    clearTimer(sessionId)
    const settingsNow = settings
    const stale = () => disposed || state.pending[sessionId] !== pending
    if (!policyAllows(settingsNow, pending.reason, pending.userStop === true)) {
      clearPending(sessionId)
      persist()
      return result('policy')
    }
    if (pending.subagent && settingsNow.skipSubagents) {
      clearPending(sessionId, { resetRetries: false })
      persist()
      return result('subagent')
    }
    if ((state.retries[sessionId] ?? 0) >= settingsNow.maxRetries) {
      markExhausted(sessionId, {
        reason: pending.reason,
        detail: pending.detail,
        label: pending.label,
        attempt: state.retries[sessionId] ?? 0,
        turn: pending.turn ?? null,
        subagent: pending.subagent === true,
        userStop: pending.userStop === true,
        message: `已达到最大自动重试次数（${settingsNow.maxRetries}）`,
        messageKey: 'historyGaveUpMax',
        messageParams: { max: settingsNow.maxRetries },
      })
      persist()
      return result('gave-up')
    }

    let agent
    let resolveError
    try {
      const resolved = await hostCall(runtime.sessionController.resolveAgent(sessionId), 'sessionController.resolveAgent')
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
    if (disposed) return result('disposed')
    if (stale()) return result('stale')
    if (!agent) {
      const detail = resolveErrorText(resolveError)
      const permanent = isPermanentResolveError(resolveError)
      pending.resolveChecks = (pending.resolveChecks ?? 0) + 1
      // A turn that just failed can still be releasing its writer or finishing
      // cleanup. Retry those transient failures instead of discarding the task.
      if (!permanent && pending.resolveChecks <= MAX_RESOLVE_RETRIES) {
        const delay = backoffDelay(pending.resolveChecks - 1, settings)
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
        return result('resolve-retry')
      }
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
      return result(permanent ? 'missing' : 'unresolvable')
    }

    const liveSession = agent.session
    const label = sessionLabel(liveSession)
    if (isSubagentSession(liveSession) && settings.skipSubagents) {
      clearPending(sessionId, { resetRetries: false })
      persist()
      return result('subagent')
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
        return result('session-busy')
      }
      pending.nextAt = Date.now() + 1500
      persist()
      armTimer(sessionId, pending)
      return result('session-busy')
    }

    // Re-read the durable log before acting. This protects against recovering a
    // turn that completed between scheduling and firing (especially on startup).
    const latest = await inspectLatestTurn(liveSession)
    if (disposed) return result('disposed')
    if (stale()) return result('stale')
    if (latest.unknown) {
      // Never guess from an unreadable log: sending a continuation could
      // duplicate work that actually finished. Re-check a few times, then skip.
      pending.unknownChecks = (pending.unknownChecks ?? 0) + 1
      if (pending.unknownChecks <= MAX_UNKNOWN_CHECKS) {
        const delay = backoffDelay(pending.unknownChecks - 1, settings)
        pending.nextAt = Date.now() + delay
        persist()
        armTimer(sessionId, pending)
        return result('inspect-retry')
      }
      clearPending(sessionId, { resetRetries: false })
      state.stats.skipped += 1
      record(pending.reason, 'skipped', {
        sessionId,
        label: pending.label,
        reason: pending.detail,
        message: '无法读取会话记录，已放弃本次自动恢复',
        messageKey: 'historySkippedUnknown',
        messageParams: {},
      })
      persist()
      return result('unknown')
    }
    if (latest.closed) {
      const kind = latest.reason?.kind
      if (kind === 'completed') {
        settleCompletedTurn(sessionId, label || pending.label)
        persist()
        return result('completed')
      }
      if (kind === 'max-tokens' || kind === 'blocked' || kind === 'forked') {
        // The turn is over even though it did not complete. Retire the old
        // failure streak without counting it as a successful recovery.
        clearPending(sessionId)
        persist()
        return result('terminal')
      }
      if (kind === 'aborted') {
        const cause = abortCause(latest.reason)
        const manual = cause.kind === 'user' && !settingsNow.resumeOnUserStop
        if (manual || cause.kind === 'parent') {
          clearPending(sessionId)
          persist()
          return result('superseded')
        }
      }
    }

    const attemptNumber = (state.retries[sessionId] ?? 0) + 1
    state.retries[sessionId] = attemptNumber
    state.stats.attempts += 1
    pending.attempts = attemptNumber
    pending.label = label || pending.label
    const outcome = { pending: true, attempt: attemptNumber, startedAt: Date.now() }
    state.outcomes[sessionId] = outcome
    let persisted = true
    try {
      const message = createUserMessage({
        content: [{ type: 'text', text: settings.prompt }],
        source: { kind: 'auto-recovery' },
      })
      await runtime.agents.withoutInitiator(async () => {
        agent.followup(message)
      })
      try {
        const flushed = await hostCall(runtime.sessions?.flush?.(liveSession), 'sessions.flush')
        if (flushed === false) persisted = false
      } catch (error) {
        persisted = false
        log('warn', 'continuation was sent but the session flush failed', error)
      }
      if (!persisted) log('warn', 'continuation was queued, but session persistence did not acknowledge it')
    } catch (error) {
      if (state.outcomes[sessionId] === outcome) delete state.outcomes[sessionId]
      const detail = formatFailure(error)
      log('warn', 'automatic continuation could not be sent', error)
      record(pending.reason, 'triggerFailed', {
        sessionId,
        label: pending.label,
        reason: detail,
        attempt: attemptNumber,
      })
      if (attemptNumber >= settingsNow.maxRetries) {
        markExhausted(sessionId, {
          reason: pending.reason,
          detail,
          label: pending.label,
          attempt: attemptNumber,
          turn: pending.turn ?? null,
          subagent: pending.subagent === true,
          userStop: pending.userStop === true,
          message: '发送恢复指令失败，且已达到最大重试次数',
          messageKey: 'historyTriggerFailedMax',
          messageParams: {},
        })
      } else if (!stale()) {
        pending.nextAt = Date.now() + backoffDelay(attemptNumber, settingsNow)
        pending.busyChecks = 0
        armTimer(sessionId, pending)
      }
      flushPersist()
      return result('trigger-failed')
    }
    // A followup may deliver turn events synchronously. Only retire the pending
    // entry we started from; a fresh one queued by those events must survive.
    if (state.pending[sessionId] === pending) delete state.pending[sessionId]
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
    // This is the durability point: the continuation is already queued in the
    // host, so the pending entry must be retired on disk before we return.
    flushPersist()
    return { sent: true, reason: options.manual ? 'manual' : 'sent', attempt: attemptNumber }
  }

  function onSessionEvent(session, event) {
    if (disposed || !session || !event) return
    const sid = session.id
    const subagent = isSubagentSession(session)
    if (event.type === 'turn/start') {
      if (subagent && settings.skipSubagents) return
      // A new turn owns the session now; an older crash marker is obsolete.
      delete state.crashed[sid]
      state.flight[sid] = {
        turn: event.data?.turn ?? null,
        startedAt: Date.now(),
        subagent,
        label: sessionLabel(session),
      }
      flushPersist()
      return
    }
    if (event.type === 'user/message') {
      const kind = event.data?.source?.kind
      if (kind === 'user') {
        // A real user message starts a fresh retry budget. It should also cancel
        // an obsolete scheduled continuation.
        clearPending(sid)
        delete state.retries[sid]
        delete state.crashed[sid]
        state.outcomes[sid] && (delete state.outcomes[sid].pending)
        flushPersist()
      }
      return
    }
    if (event.type !== 'turn/end') return
    const reason = event.data?.reason ?? {}
    const turn = event.data?.turn ?? null
    const label = sessionLabel(session)
    delete state.flight[sid]
    if (subagent && settings.skipSubagents) {
      flushPersist()
      return
    }

    if (reason.kind === 'completed') {
      settleCompletedTurn(sid, label)
      flushPersist()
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
    flushPersist()
  }

  /**
   * Convert crash markers into scheduled recoveries wherever the current policy
   * allows it. Markers stay put while the plugin is disabled or while resuming
   * interruptions is off, so turning the feature back on still picks them up.
   */
  function adoptCrashed(now = Date.now()) {
    if (!settings.enabled || !settings.onInterrupted) return 0
    let adopted = 0
    for (const [sid, info] of Object.entries(state.crashed)) {
      if (state.pending[sid]) {
        delete state.crashed[sid]
        continue
      }
      if (info.subagent === true && settings.skipSubagents) {
        delete state.crashed[sid]
        continue
      }
      const attempts = state.retries[sid] ?? 0
      delete state.crashed[sid]
      if (attempts >= settings.maxRetries) {
        markExhausted(sid, {
          reason: 'interrupted',
          detail: CRASH_DETAIL,
          label: info.label || sid,
          attempt: attempts,
          turn: info.turn ?? null,
          subagent: info.subagent === true,
          message: `已达到最大自动重试次数（${settings.maxRetries}）`,
          messageKey: 'historyGaveUpMax',
          messageParams: { max: settings.maxRetries },
        })
        continue
      }
      const pending = {
        sessionId: sid,
        reason: 'interrupted',
        detail: CRASH_DETAIL,
        attempts,
        scheduledAt: now,
        nextAt: now + settings.startupDelayMs,
        turn: info.turn ?? null,
        subagent: info.subagent === true,
        label: info.label || sid,
        source: 'startup',
        busyChecks: 0,
        resolveChecks: 0,
        unknownChecks: 0,
        userStop: false,
      }
      state.pending[sid] = pending
      record('interrupted', 'scheduled', {
        sessionId: sid,
        label: pending.label,
        reason: pending.detail,
        attempt: attempts + 1,
        delayMs: settings.startupDelayMs,
        message: '发现上次运行中断的对话，准备继续',
        messageKey: 'historyScheduledStartup',
        messageParams: {},
      })
      adopted += 1
    }
    return adopted
  }

  async function recoverPendingOnStartup() {
    const now = Date.now()
    // Turns that were open when the previous process died have no turn/end
    // event. Park them as crash markers first, then let the shared adoption
    // path decide whether they become scheduled recoveries.
    for (const [sid, flight] of Object.entries(state.flight)) {
      if (!state.crashed[sid]) {
        state.crashed[sid] = {
          turn: flight.turn ?? null,
          startedAt: flight.startedAt ?? now,
          subagent: flight.subagent === true,
          label: flight.label || sid,
        }
      }
    }
    state.flight = {}
    const adopted = adoptCrashed(now)
    if (adopted === 0 && Object.keys(state.crashed).length === 0 && Object.keys(state.pending).length === 0) {
      flushPersist()
      return
    }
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
    flushPersist()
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
      gaveUp: Object.entries(state.exhausted).map(([sid, info]) => ({
        ...info,
        sessionId: sid,
        nextInMs: 0,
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
      dropPendingWhere(pending => pending.subagent === true && next.skipSubagents)
      // A higher retry limit grants given-up streaks another chance. The
      // pending entry is rebuilt from the stored failure details.
      for (const [sid, ex] of Object.entries(state.exhausted)) {
        if (ex.subagent === true && next.skipSubagents) {
          delete state.exhausted[sid]
          continue
        }
        if (!policyAllows(next, ex.reason, ex.userStop === true)) continue
        const used = state.retries[sid] ?? ex.attempt ?? 0
        if (used >= next.maxRetries) continue
        delete state.exhausted[sid]
        const pending = {
          sessionId: sid,
          reason: ex.reason,
          detail: ex.detail,
          attempts: used,
          scheduledAt: Date.now(),
          nextAt: Date.now(),
          turn: ex.turn ?? null,
          subagent: ex.subagent === true,
          label: ex.label || sid,
          source: 'settings',
          busyChecks: 0,
          resolveChecks: 0,
          unknownChecks: 0,
          userStop: ex.userStop === true,
        }
        state.pending[sid] = pending
        armTimer(sid, pending)
      }
      // Crash markers parked while the plugin was off can be adopted now.
      if (next.onInterrupted && adoptCrashed()) {
        for (const pending of Object.values(state.pending)) {
          if (pending.source === 'startup') armTimer(pending.sessionId, pending)
        }
      }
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
      state.exhausted = {}
      state.crashed = {}
      // Keep retry counters for live work only when a turn is in flight.
      for (const sid of Object.keys(state.retries)) {
        if (!state.flight[sid]) delete state.retries[sid]
      }
      recoveredSinceStart = 0
    }
    flushPersist()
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
          flushPersist()
          return sendJson(response, 200, { ok: true, settings: next, status: statusPayload() })
        }
        if (route === 'reset') {
          return sendJson(response, 200, { ok: true, status: resetData(body.scope) })
        }
        if (route === 'retry-now') {
          const sid = typeof body.sessionId === 'string' ? body.sessionId : ''
          if (!sid) return sendJson(response, 404, { ok: false, error: 'no pending recovery for this session' })
          let pending = state.pending[sid]
          if (!pending) {
            // A streak that already gave up can be revived explicitly: this
            // clears its exhausted marker and runs it like a manual retry.
            const ex = state.exhausted[sid]
            if (!ex) return sendJson(response, 404, { ok: false, error: 'no pending recovery for this session' })
            delete state.exhausted[sid]
            delete state.retries[sid]
            pending = {
              sessionId: sid,
              reason: ex.reason,
              detail: ex.detail,
              attempts: 0,
              scheduledAt: Date.now(),
              nextAt: Date.now(),
              turn: ex.turn ?? null,
              subagent: ex.subagent === true,
              label: ex.label || sid,
              source: 'manual',
              busyChecks: 0,
              resolveChecks: 0,
              unknownChecks: 0,
              userStop: ex.userStop === true,
            }
            state.pending[sid] = pending
          }
          clearTimer(sid)
          pending.nextAt = Date.now()
          flushPersist()
          const outcome = await attemptRecovery(sid, { manual: true })
          flushPersist()
          if (outcome.reason === 'busy') {
            return sendJson(response, 409, {
              ok: false,
              error: 'recovery already in progress',
              result: outcome.reason,
              status: statusPayload(),
            })
          }
          return sendJson(response, 200, {
            ok: true,
            sent: outcome.sent === true,
            result: outcome.reason,
            status: statusPayload(),
          })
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
    }, STARTUP_SCAN_DELAY_MS)
    startup.unref?.()
    const onExit = () => persistNow()
    process.on('exit', onExit)
    scoped.effect(() => () => {
      clearTimeout(startup)
      process.off?.('exit', onExit)
    }, 'dsh-auto-recovery: startup scan timer')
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
    persistNow()
  }, 'dsh-auto-recovery: lifecycle')
}

export default { name, apply }
