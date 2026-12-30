import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const source = fs.readFileSync(new URL('../client/client.js', import.meta.url), 'utf8')

function loadDefinition() {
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
