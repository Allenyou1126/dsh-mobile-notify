import assert from 'node:assert/strict'
import test from 'node:test'
import { apply, inject, type EventsContext } from '../src/events-plugin.ts'
import type { NotifyConfig } from '../src/config.ts'
import type { MobileNotifyService } from '../src/host/service.ts'
import type { NormalizedEvent } from '../src/host/types.ts'
import { makeConfig, quietLogger } from './helpers.ts'

type Listener = (...args: unknown[]) => unknown

interface Fake {
  ctx: EventsContext
  listeners: Map<string, Listener>
  services: Map<string, unknown>
  effects: Array<() => void>
  began: NormalizedEvent[]
  resolved: NormalizedEvent[]
  cancelled: string[][]
}

function makeContext(options: {
  notify?: Partial<NotifyConfig>
  turnDone?: boolean | null
} = {}): Fake {
  const listeners = new Map<string, Listener>()
  const services = new Map<string, unknown>()
  const effects: Array<() => void> = []
  const began: NormalizedEvent[] = []
  const resolved: NormalizedEvent[] = []
  const cancelled: string[][] = []
  const core: MobileNotifyService = {
    contract: 1,
    config: makeConfig(options.notify),
    begin: (event) => {
      began.push(event)
      return true
    },
    resolve: (event) => { resolved.push(event) },
    queueNotice: () => true,
    turnDoneFor: () => options.turnDone ?? null,
    sessionStateStatus: () => 'ready',
    layers: () => ({ events: true, tool: false }),
    cancelKinds: (kinds) => { cancelled.push([...kinds]) },
  }
  services.set('mobileNotify', core)
  const ctx = {
    on: (event: string, listener: Listener) => { listeners.set(event, listener) },
    sessions: { get: () => ({ id: 'session-1', header: {} }) },
    get: (name: string) => services.get(name),
    logger: quietLogger,
    provide: (name: string, value: unknown) => {
      services.set(name, value)
      return () => { services.delete(name) }
    },
    effect: (callback: () => (() => void) | void) => {
      const cleanup = callback()
      if (typeof cleanup === 'function') effects.push(cleanup)
    },
  }
  return { ctx: ctx as unknown as EventsContext, listeners, services, effects, began, resolved, cancelled }
}

type Waterfall = (req: unknown, next: () => Promise<unknown>) => Promise<unknown>
type Emit = (session: unknown, event: unknown) => void

test('events row waits for the core service and provides its layer marker', () => {
  assert.deepEqual(inject, ['sessions', 'mobileNotify'])
  const fake = makeContext()
  apply(fake.ctx)
  assert.equal(fake.services.has('mobileNotifyEvents'), true)
  assert.deepEqual([...fake.listeners.keys()].sort(), [
    'approval/request',
    'session/event',
    'user-questions/request',
  ])
})

test('the approval observer goes through the core service', async () => {
  const fake = makeContext()
  apply(fake.ctx)
  const listener = fake.listeners.get('approval/request') as unknown as Waterfall
  const result = await listener({
    agent: { id: 'session-1' },
    toolName: 'bash',
    callId: 'call-1',
  }, async () => 'allowed')
  assert.equal(result, 'allowed')
  assert.equal(fake.began.length, 1)
  assert.equal(fake.began[0]?.kind, 'approval')
  assert.equal(fake.resolved.length, 1)
})

test('a disabled event kind still calls next but skips the core', async () => {
  const fake = makeContext({ notify: { approval: false } })
  apply(fake.ctx)
  const listener = fake.listeners.get('approval/request') as unknown as Waterfall
  let nextCalls = 0
  const result = await listener({ agent: { id: 'session-1' } }, async () => {
    nextCalls += 1
    return 'allowed'
  })
  assert.equal(result, 'allowed')
  assert.equal(nextCalls, 1)
  assert.deepEqual(fake.began, [])
  assert.deepEqual(fake.resolved, [])
})

test('turn notifications follow the per-session override, then the global default', () => {
  const override = makeContext({ notify: { turnDone: false }, turnDone: true })
  apply(override.ctx)
  const overrideListener = override.listeners.get('session/event') as unknown as Emit
  overrideListener({ id: 'session-1', header: {} }, { type: 'turn/end', data: { turn: 1 } })
  assert.equal(override.began.length, 1)

  const global = makeContext({ notify: { turnDone: true }, turnDone: null })
  apply(global.ctx)
  const globalListener = global.listeners.get('session/event') as unknown as Emit
  globalListener({ id: 'session-1', header: {} }, { type: 'turn/end', data: { turn: 2 } })
  assert.equal(global.began.length, 1)

  const off = makeContext({ notify: { turnDone: true }, turnDone: false })
  apply(off.ctx)
  const offListener = off.listeners.get('session/event') as unknown as Emit
  offListener({ id: 'session-1', header: {} }, { type: 'turn/end', data: { turn: 3 } })
  assert.equal(off.began.length, 0)
})

test('switching the events layer off cancels its live kinds', () => {
  const fake = makeContext()
  apply(fake.ctx)
  for (const cleanup of fake.effects) cleanup()
  assert.deepEqual(fake.cancelled, [['approval', 'question', 'plan-review', 'turn']])
})
