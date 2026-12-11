import assert from 'node:assert/strict'
import test from 'node:test'
import { TurnDoneStore, DOMAIN_NAME, DOMAIN_SPEC, TABLE_NAME } from '../src/host/storage.ts'

const logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
}

interface FakeOptions {
  failPut?: boolean
  failDelete?: boolean
}

function fakeDomain(initial: Record<string, unknown> = {}, options: FakeOptions = {}) {
  const records = new Map<string, unknown>(Object.entries(initial))
  const calls = { put: [] as Array<[string, unknown]>, deleted: [] as string[], closed: 0 }
  const table = {
    get: (key: string) => records.get(key),
    entries: () => records.entries(),
    async put(key: string, value: unknown) {
      if (options.failPut === true) throw new Error('backend unavailable')
      records.set(key, value)
      calls.put.push([key, value])
    },
    async delete(key: string) {
      if (options.failDelete === true) throw new Error('backend unavailable')
      calls.deleted.push(key)
      return records.delete(key)
    },
  }
  const domain = {
    table: () => table,
    async close() {
      calls.closed += 1
    },
  }
  return { domain, records, calls }
}

test('the store hydrates explicit overrides from the domain', async () => {
  const fake = fakeDomain({
    'session-1': { turnDone: true },
    'session-2': { turnDone: false },
    'session-3': { turnDone: 'bogus' },
  })
  const store = new TurnDoneStore({ open: async () => fake.domain }, { logger })
  await store.open()

  assert.equal(store.status(), 'ready')
  assert.equal(store.get('session-1'), true)
  assert.equal(store.get('session-2'), false)
  assert.equal(store.get('session-3'), null)
  assert.equal(store.get('missing'), null)
  assert.deepEqual(store.snapshot(), { 'session-1': true, 'session-2': false })
})

test('setting and clearing an override writes through the domain', async () => {
  const fake = fakeDomain()
  const store = new TurnDoneStore({ open: async () => fake.domain }, { logger })
  await store.open()

  await store.set('session-1', true)
  assert.deepEqual(fake.calls.put, [['session-1', { turnDone: true }]])
  assert.equal(store.get('session-1'), true)

  await store.set('session-1', false)
  assert.deepEqual(fake.calls.put.at(-1), ['session-1', { turnDone: false }])
  assert.equal(store.get('session-1'), false)

  await store.set('session-1', null)
  assert.deepEqual(fake.calls.deleted, ['session-1'])
  assert.equal(store.get('session-1'), null)
})

test('a failed durable write leaves memory unchanged and rejects', async () => {
  const fake = fakeDomain({}, { failPut: true })
  const store = new TurnDoneStore({ open: async () => fake.domain }, { logger })
  await store.open()

  await assert.rejects(store.set('session-1', true), /backend unavailable/u)
  assert.equal(store.get('session-1'), null)
  assert.equal(store.status(), 'ready')
})

test('a failed durable delete leaves memory unchanged and rejects', async () => {
  const fake = fakeDomain({ 'session-1': { turnDone: true } }, { failDelete: true })
  const store = new TurnDoneStore({ open: async () => fake.domain }, { logger })
  await store.open()

  await assert.rejects(store.set('session-1', null), /backend unavailable/u)
  assert.equal(store.get('session-1'), true)
})

test('an already-open domain is retried instead of failing the plugin', async () => {
  const fake = fakeDomain()
  let attempts = 0
  const store = new TurnDoneStore({
    open: async () => {
      attempts += 1
      if (attempts === 1) throw Object.assign(new Error('already open'), { code: 'already-open' })
      return fake.domain
    },
  }, { logger, retryDelayMs: 0, retries: 3 })
  await store.open()

  assert.equal(attempts, 2)
  assert.equal(store.status(), 'ready')
})

test('a persistent open failure degrades to in-memory overrides', async () => {
  const store = new TurnDoneStore({
    open: async () => {
      throw new Error('storage offline')
    },
  }, { logger, retryDelayMs: 0 })
  await store.open()

  assert.equal(store.status(), 'error')
  await store.set('session-1', true)
  assert.equal(store.get('session-1'), true)
  assert.deepEqual(store.snapshot(), { 'session-1': true })
})

test('without a storage domain the store still answers in memory', async () => {
  const store = new TurnDoneStore(undefined, { logger })
  await store.open()

  assert.equal(store.status(), 'unavailable')
  await store.set('session-1', false)
  assert.equal(store.get('session-1'), false)
})

test('closing the store releases the domain once', async () => {
  const fake = fakeDomain()
  const store = new TurnDoneStore({ open: async () => fake.domain }, { logger })
  await store.open()
  await store.close()
  await store.close()

  assert.equal(fake.calls.closed, 1)
  assert.equal(store.status(), 'unavailable')
})

test('the domain spec names the plugin-owned storage unit', () => {
  assert.equal(DOMAIN_NAME, 'mobile_notify')
  assert.equal(DOMAIN_SPEC.name, 'mobile_notify')
  assert.equal(DOMAIN_SPEC.version, 1)
  assert.ok(TABLE_NAME in DOMAIN_SPEC.tables)
  assert.deepEqual(DOMAIN_SPEC.tables[TABLE_NAME].valueSchema.parse({ turnDone: true }), { turnDone: true })
  assert.throws(() => DOMAIN_SPEC.tables[TABLE_NAME].valueSchema.parse({ turnDone: 'yes' }), /turnDone/u)
})
