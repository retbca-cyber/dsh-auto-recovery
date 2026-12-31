/**
 * Pure configuration and state helpers for dsh-auto-recovery.
 * Kept free of DSH imports so the retry policy can be unit-tested anywhere.
 */

export const PLUGIN_NAME = 'dsh-auto-recovery'
export const PLUGIN_VERSION = '0.1.9'
export const STATE_VERSION = 2
export const HISTORY_LIMIT = 80

export const DEFAULT_PROMPT = [
  '上一条回复因为错误或意外中断而停止了。请从中断处继续完成用户的原始任务，不要从头重做，也不要重复已经确认的内容。',
  '先检查会话中已有结果和中断前工具调用的实际状态：已经成功的不要重复执行，结果不确定的先核实，再继续未完成的部分。',
  '如果无法继续，请明确说明原因和已经完成的内容。',
].join('\n\n')

export const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  onError: true,
  onInterrupted: false,
  resumeOnUserStop: false,
  skipSubagents: true,
  maxRetries: 2,
  baseDelayMs: 2000,
  maxDelayMs: 30000,
  startupDelayMs: 2500,
  prompt: DEFAULT_PROMPT,
})

// Version 1 persisted the complete defaults when a profile first loaded. Keeping
// that exact signature lets an untouched upgrade pick up the new retry default
// without overwriting a retry limit the user chose themselves.
const LEGACY_DEFAULT_SETTINGS = Object.freeze({ ...DEFAULT_SETTINGS, maxRetries: 3 })

export const LIMITS = Object.freeze({
  maxRetries: [1, 10],
  baseDelayMs: [250, 300000],
  maxDelayMs: [500, 900000],
  startupDelayMs: [250, 60000],
  prompt: [1, 4000],
})

export class SettingsError extends Error {
  constructor(message) {
    super(message)
    this.name = 'SettingsError'
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isUntouchedLegacySettings(raw) {
  if (!isPlainObject(raw)) return false
  const keys = Object.keys(LEGACY_DEFAULT_SETTINGS)
  return Object.keys(raw).length === keys.length
    && keys.every(key => raw[key] === LEGACY_DEFAULT_SETTINGS[key])
}

/**
 * Validate a settings patch against the current settings and return a fresh object.
 * Unknown keys and wrongly typed values are rejected instead of being silently dropped.
 */
export function validateSettingsPatch(patch, current = DEFAULT_SETTINGS) {
  if (!isPlainObject(patch)) throw new SettingsError('settings must be an object')
  const next = { ...current }
  const booleanKeys = ['enabled', 'onError', 'onInterrupted', 'resumeOnUserStop', 'skipSubagents']
  for (const key of Object.keys(patch)) {
    if (!Object.hasOwn(DEFAULT_SETTINGS, key)) throw new SettingsError(`unknown setting: ${key}`)
  }
  for (const key of booleanKeys) {
    if (!Object.hasOwn(patch, key)) continue
    if (typeof patch[key] !== 'boolean') throw new SettingsError(`${key} must be a boolean`)
    next[key] = patch[key]
  }
  for (const key of ['maxRetries', 'baseDelayMs', 'maxDelayMs', 'startupDelayMs']) {
    if (!Object.hasOwn(patch, key)) continue
    const value = patch[key]
    const [min, max] = LIMITS[key]
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new SettingsError(`${key} must be an integer between ${min} and ${max}`)
    }
    next[key] = value
  }
  if (Object.hasOwn(patch, 'prompt')) {
    if (typeof patch.prompt !== 'string') throw new SettingsError('prompt must be a string')
    const prompt = patch.prompt.trim()
    const [min, max] = LIMITS.prompt
    if (prompt.length < min || prompt.length > max) {
      throw new SettingsError(`prompt length must be between ${min} and ${max} characters`)
    }
    next.prompt = prompt
  }
  if (next.maxDelayMs < next.baseDelayMs) {
    throw new SettingsError('maxDelayMs must be greater than or equal to baseDelayMs')
  }
  return next
}

/** Lenient loader for state written by an older or manually edited version. */
export function loadableSettings(raw) {
  let next = { ...DEFAULT_SETTINGS }
  if (!isPlainObject(raw)) return next
  for (const [key, fallback] of Object.entries(DEFAULT_SETTINGS)) {
    if (!(key in raw)) continue
    try {
      next = validateSettingsPatch({ [key]: raw[key] }, next)
    } catch {
      next[key] = fallback
    }
  }
  if (next.maxDelayMs < next.baseDelayMs) next.maxDelayMs = Math.max(next.baseDelayMs, DEFAULT_SETTINGS.maxDelayMs)
  return next
}

/** Delay before the next continuation. `attempts` counts attempts already made. */
export function backoffDelay(attempts, settings) {
  const exponent = Math.max(0, Math.min(20, Math.trunc(attempts)))
  const raw = settings.baseDelayMs * (2 ** exponent)
  return Math.max(settings.baseDelayMs, Math.min(settings.maxDelayMs, raw))
}

/** Turn a DSH turn/end error payload into a short, UI-friendly string. */
export function formatFailure(error) {
  if (typeof error === 'string') return clip(error)
  if (!isPlainObject(error)) return 'Unknown error'
  const code = typeof error.code === 'string' && error.code !== 'UNKNOWN' ? error.code : ''
  const message = typeof error.message === 'string' ? error.message : ''
  const status = Number.isInteger(error.status) ? `HTTP ${error.status}` : ''
  const parts = [code, status, message].filter(Boolean)
  return clip(parts.length > 0 ? parts.join(' · ') : 'Unknown error')
}

function clip(text) {
  const value = String(text).replace(/\s+/g, ' ').trim()
  return value.length > 360 ? `${value.slice(0, 357)}…` : value
}

export function createInitialState(settings = { ...DEFAULT_SETTINGS }) {
  return {
    version: STATE_VERSION,
    settings: { ...settings },
    stats: emptyStats(),
    retries: {},
    pending: {},
    flight: {},
    crashed: {},
    exhausted: {},
    outcomes: {},
    history: [],
    updatedAt: Date.now(),
  }
}

export function emptyStats() {
  return { errors: 0, interruptions: 0, attempts: 0, recovered: 0, gaveUp: 0, skipped: 0 }
}

/** Stable, user-readable text for a failed session resolution. */
export function resolveErrorText(error) {
  if (error === null || error === undefined) return '会话暂时无法打开'
  if (typeof error === 'string') return error || '会话暂时无法打开'
  const code = typeof error.code === 'string' ? error.code : ''
  const message = typeof error.message === 'string' && error.message ? error.message : String(error)
  return code && !message.includes(code) ? `${code}: ${message}` : message
}

/**
 * Only "session does not exist" is permanent. Writer contention and gateway
 * failures right after an error are usually transient and deserve a retry.
 */
export function isPermanentResolveError(error) {
  return error?.code === 'session/not-found'
}

function sanitizeHistoryItem(item) {
  if (!isPlainObject(item) || typeof item.kind !== 'string' || typeof item.action !== 'string') return null
  const entry = {
    id: typeof item.id === 'string' ? item.id.slice(0, 64) : '',
    at: Number.isFinite(item.at) ? item.at : 0,
    kind: item.kind.slice(0, 32),
    action: item.action.slice(0, 32),
  }
  const textFields = { sessionId: 200, label: 300, reason: 400, message: 500 }
  for (const [key, max] of Object.entries(textFields)) {
    if (typeof item[key] === 'string') entry[key] = item[key].slice(0, max)
  }
  if (typeof item.messageKey === 'string' && /^history[A-Z][A-Za-z]+$/.test(item.messageKey)) {
    entry.messageKey = item.messageKey
  }
  if (isPlainObject(item.messageParams)) {
    const params = {}
    for (const [key, value] of Object.entries(item.messageParams).slice(0, 12)) {
      if (typeof value === 'string') params[key.slice(0, 32)] = value.slice(0, 400)
      else if (typeof value === 'number' && Number.isFinite(value)) params[key.slice(0, 32)] = value
      else if (typeof value === 'boolean') params[key.slice(0, 32)] = value
    }
    if (Object.keys(params).length > 0) entry.messageParams = params
  }
  for (const key of ['attempt', 'delayMs']) {
    if (Number.isFinite(item[key])) entry[key] = item[key]
  }
  for (const key of ['persisted', 'retryBudgetReset']) {
    if (typeof item[key] === 'boolean') entry[key] = item[key]
  }
  return entry
}

/** Repair a persisted state, dropping anything malformed but keeping useful history. */
export function normalizeState(raw) {
  const settings = loadableSettings(raw?.settings)
  if (raw?.version === 1 && isUntouchedLegacySettings(raw.settings)) {
    settings.maxRetries = DEFAULT_SETTINGS.maxRetries
  }
  const state = createInitialState(settings)
  if (!isPlainObject(raw)) return state
  if (isPlainObject(raw.stats)) {
    for (const key of Object.keys(state.stats)) {
      const value = raw.stats[key]
      if (Number.isInteger(value) && value >= 0) state.stats[key] = value
    }
  }
  const retries = {}
  if (isPlainObject(raw.retries)) {
    for (const [sid, value] of Object.entries(raw.retries)) {
      if (Number.isInteger(value) && value >= 0) retries[sid] = value
    }
  }
  if (isPlainObject(raw.pending)) {
    for (const [sid, value] of Object.entries(raw.pending)) {
      if (!isPlainObject(value)) continue
      if (value.reason !== 'error' && value.reason !== 'interrupted') continue
      state.pending[sid] = {
        sessionId: sid,
        reason: value.reason,
        detail: typeof value.detail === 'string' ? value.detail : '',
        attempts: Number.isInteger(value.attempts) && value.attempts >= 0 ? value.attempts : 0,
        scheduledAt: Number.isFinite(value.scheduledAt) ? value.scheduledAt : Date.now(),
        nextAt: Number.isFinite(value.nextAt) ? value.nextAt : Date.now(),
        turn: Number.isFinite(value.turn) ? value.turn : null,
        subagent: value.subagent === true,
        label: typeof value.label === 'string' ? value.label : '',
        source: typeof value.source === 'string' ? value.source : 'live',
        busyChecks: Number.isInteger(value.busyChecks) ? value.busyChecks : 0,
        resolveChecks: Number.isInteger(value.resolveChecks) && value.resolveChecks >= 0 ? value.resolveChecks : 0,
        unknownChecks: Number.isInteger(value.unknownChecks) && value.unknownChecks >= 0 ? value.unknownChecks : 0,
        userStop: value.userStop === true,
      }
    }
  }
  if (isPlainObject(raw.flight)) {
    for (const [sid, value] of Object.entries(raw.flight)) {
      if (!isPlainObject(value)) continue
      state.flight[sid] = {
        turn: Number.isFinite(value.turn) ? value.turn : null,
        startedAt: Number.isFinite(value.startedAt) ? value.startedAt : Date.now(),
        subagent: value.subagent === true,
        label: typeof value.label === 'string' ? value.label : '',
      }
    }
  }
  if (isPlainObject(raw.crashed)) {
    for (const [sid, value] of Object.entries(raw.crashed)) {
      if (!isPlainObject(value)) continue
      state.crashed[sid] = {
        turn: Number.isFinite(value.turn) ? value.turn : null,
        startedAt: Number.isFinite(value.startedAt) ? value.startedAt : Date.now(),
        subagent: value.subagent === true,
        label: typeof value.label === 'string' ? value.label : '',
      }
    }
  }
  if (isPlainObject(raw.exhausted)) {
    for (const [sid, value] of Object.entries(raw.exhausted)) {
      if (!isPlainObject(value)) continue
      state.exhausted[sid] = {
        at: Number.isFinite(value.at) ? value.at : Date.now(),
        reason: value.reason === 'interrupted' ? 'interrupted' : 'error',
        detail: typeof value.detail === 'string' ? value.detail : '',
        attempt: Number.isInteger(value.attempt) && value.attempt >= 0 ? value.attempt : 0,
        turn: Number.isFinite(value.turn) ? value.turn : null,
        subagent: value.subagent === true,
        label: typeof value.label === 'string' ? value.label : '',
        userStop: value.userStop === true,
      }
    }
  }
  if (isPlainObject(raw.outcomes)) {
    for (const [sid, value] of Object.entries(raw.outcomes)) {
      if (isPlainObject(value) && value.pending === true) {
        state.outcomes[sid] = {
          pending: true,
          attempt: Number.isInteger(value.attempt) ? value.attempt : 0,
          startedAt: Number.isFinite(value.startedAt) ? value.startedAt : Date.now(),
        }
      }
    }
  }
  // A retry counter is only meaningful while a session still has queued work,
  // an open turn, or a continuation waiting to finish. Anything else is a
  // leftover from an older version or a deleted session and would silently
  // eat into a future failure's budget.
  for (const [sid, value] of Object.entries(retries)) {
    if (state.pending[sid] || state.flight[sid] || state.outcomes[sid]?.pending) state.retries[sid] = value
  }
  if (Array.isArray(raw.history)) {
    state.history = raw.history
      .map(sanitizeHistoryItem)
      .filter(Boolean)
      .slice(0, HISTORY_LIMIT)
  }
  if (Number.isFinite(raw.updatedAt)) state.updatedAt = raw.updatedAt
  return state
}
