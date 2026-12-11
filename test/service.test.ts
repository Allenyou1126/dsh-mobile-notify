import assert from 'node:assert/strict'
import test from 'node:test'
import type { DecisionEngine } from '../src/host/decision.ts'
import {
  createMobileNotifyService,
  MOBILE_NOTIFY_EVENTS_SERVICE,
  mobileNotifyOf,
} from '../src/host/service.ts'
import type { TurnDoneOverrides } from '../src/host/service.ts'
import type { StorageStatus } from '../src/host/storage.ts'
import type { NormalizedEvent, SessionRef } from '../src/host/types.ts'
import { FakeClock, makeConfig } from './helpers.ts'

function harness(options: { accept?: boolean; turnDone?: boolean | null } = {}) {
  const clock = new FakeClock()
  const began: NormalizedEvent[] = []
  const resolved: NormalizedEvent[] = []
  const cancelled: NormalizedEvent[] = []
  const wantedSessions: string[] = []
  let cancelPredicate: ((event: NormalizedEvent) => boolean) | undefined
  const engine = {
    begin: (event: NormalizedEvent) => {
      began.push(event)
      return options.accept !== false
    },
    resolve: (event: NormalizedEvent) => { resolved.push(event) },
    cancelWhere: (predicate: (event: NormalizedEvent) => boolean) => {
      cancelPredicate = predicate
    },
  } as unknown as DecisionEngine
  const turnDone: TurnDoneOverrides = {
    get: (sessionId) => {
      wantedSessions.push(sessionId)
      return options.turnDone ?? null
    },
    status: () => 'ready' as StorageStatus,
  }
  const service = createMobileNotifyService({
    config: makeConfig(),
    clock,
    engine,
    turnDone,
    hasService: name => name === MOBILE_NOTIFY_EVENTS_SERVICE,
  })
  return {
    clock,
    service,
    began,
    resolved,
    cancelled,
    wantedSessions,
    get cancelPredicate() { return cancelPredicate },
  }
}

function session(id = 'session-1'): SessionRef {
  return { id }
}

test('queueNotice starts the engine without touching the Session log', () => {
  const h = harness()
  h.clock.advance(123)
  assert.equal(h.service.queueNotice({ title: 'Build done', body: 'All tests pass.', session: session() }), true)
  assert.equal(h.began.length, 1)
  const event = h.began[0]
  assert.equal(event?.kind, 'notice')
  assert.equal(event?.sessionId, 'session-1')
  assert.equal(event?.oneShot, true)
  assert.equal(event?.noticeTitle, 'Build done')
  assert.equal(event?.noticeBody, 'All tests pass.')
  assert.match(event?.callId ?? '', /^notice-123-/u)
})

test('queueNotice without a body omits it from the event', () => {
  const h = harness()
  assert.equal(h.service.queueNotice({ title: 'Build done', session: session() }), true)
  assert.equal(h.began[0]?.noticeBody, undefined)
})

test('queueNotice without an owning session stays queued for the phone fallback', () => {
  const h = harness()
  assert.equal(h.service.queueNotice({ title: 'Build done' }), true)
  assert.equal(h.began[0]?.sessionId, '')
})

test('queueNotice reports a duplicate as not queued', () => {
  const h = harness({ accept: false })
  assert.equal(h.service.queueNotice({ title: 'Build done', session: session() }), false)
})

test('layers reads the marker services and turnDoneFor reads the store by Session id', () => {
  const h = harness({ turnDone: true })
  assert.deepEqual(h.service.layers(), { events: true, tool: false })
  assert.equal(h.service.turnDoneFor({ id: 'session-1' }), true)
  assert.deepEqual(h.wantedSessions, ['session-1'])
  assert.equal(h.service.turnDoneFor({}), null)
  assert.equal(h.service.storageStatus(), 'ready')
})

test('cancelKinds filters live records by kind', () => {
  const h = harness()
  h.service.cancelKinds(['approval', 'turn'])
  assert.ok(h.cancelPredicate !== undefined)
  assert.equal(h.cancelPredicate({ kind: 'approval' } as NormalizedEvent), true)
  assert.equal(h.cancelPredicate({ kind: 'turn' } as NormalizedEvent), true)
  assert.equal(h.cancelPredicate({ kind: 'notice' } as NormalizedEvent), false)
})

test('mobileNotifyOf accepts the provided contract and rejects other values', () => {
  const h = harness()
  assert.equal(mobileNotifyOf({ get: () => h.service }), h.service)
  assert.equal(mobileNotifyOf({ get: () => ({ contract: 2 }) }), undefined)
  assert.equal(mobileNotifyOf({ get: () => ({ contract: 1 }) }), undefined)
  assert.equal(mobileNotifyOf({ get: () => { throw new Error('missing') } }), undefined)
  assert.equal(h.service.config.notify.detail, 'summary')
})
