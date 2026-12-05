import assert from 'node:assert/strict'
import test from 'node:test'
import type { DecisionEngine } from '../src/host/decision.ts'
import type { SessionAppendLike, SessionState, SessionStateStatus } from '../src/host/session-state.ts'
import {
  createMobileNotifyService,
  MOBILE_NOTIFY_EVENTS_SERVICE,
  mobileNotifyOf,
} from '../src/host/service.ts'
import type { NormalizedEvent } from '../src/host/types.ts'
import { FakeClock, makeConfig } from './helpers.ts'

interface Appended {
  session: SessionAppendLike
  notice: { key: string; title: string; body?: string; createdAt: number }
}

function harness(options: { accept?: boolean; appendError?: Error; turnDone?: boolean | null } = {}) {
  const clock = new FakeClock()
  const began: NormalizedEvent[] = []
  const resolved: NormalizedEvent[] = []
  const cancelled: NormalizedEvent[] = []
  const appended: Appended[] = []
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
  const sessionState: SessionState = {
    appendNotice: (session, notice) => {
      if (options.appendError !== undefined) throw options.appendError
      appended.push({ session, notice })
    },
    clearNotice: () => {},
    setTurnDone: () => {},
    turnDoneFor: () => options.turnDone ?? null,
    status: () => 'ready' as SessionStateStatus,
  }
  const service = createMobileNotifyService({
    config: makeConfig(),
    clock,
    engine,
    sessionState,
    hasService: name => name === MOBILE_NOTIFY_EVENTS_SERVICE,
  })
  return { clock, service, began, resolved, cancelled, appended, get cancelPredicate() { return cancelPredicate } }
}

function session(id = 'session-1'): SessionAppendLike {
  return { id }
}

test('queueNotice starts the engine and appends the Session projection', () => {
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
  assert.equal(h.appended.length, 1)
  assert.equal(h.appended[0]?.session.id, 'session-1')
  assert.equal(h.appended[0]?.notice.title, 'Build done')
  assert.equal(h.appended[0]?.notice.body, 'All tests pass.')
})

test('queueNotice without a body omits it from the event and projection', () => {
  const h = harness()
  assert.equal(h.service.queueNotice({ title: 'Build done', session: session() }), true)
  assert.equal(h.began[0]?.noticeBody, undefined)
  assert.equal(h.appended[0]?.notice.body, undefined)
})

test('queueNotice without an owning session stays queued without a projection', () => {
  const h = harness()
  assert.equal(h.service.queueNotice({ title: 'Build done' }), true)
  assert.equal(h.began[0]?.sessionId, '')
  assert.equal(h.appended.length, 0)
})

test('queueNotice reports a duplicate as not queued', () => {
  const h = harness({ accept: false })
  assert.equal(h.service.queueNotice({ title: 'Build done', session: session() }), false)
  assert.equal(h.appended.length, 0)
})

test('queueNotice resolves the engine when the projection append fails', () => {
  const h = harness({ appendError: new Error('append failed') })
  assert.throws(() => h.service.queueNotice({ title: 'Build done', session: session() }), /append failed/u)
  assert.equal(h.resolved.length, 1)
})

test('layers reads the marker services and turnDoneFor delegates', () => {
  const h = harness({ turnDone: true })
  assert.deepEqual(h.service.layers(), { events: true, tool: false })
  assert.equal(h.service.turnDoneFor({}), true)
  assert.equal(h.service.sessionStateStatus(), 'ready')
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
