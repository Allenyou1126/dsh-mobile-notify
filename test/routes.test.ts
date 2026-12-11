import assert from 'node:assert/strict'
import test from 'node:test'
import { __test, parseAck, parsePresence, parseSessionTurnDone } from '../src/host/routes.ts'
import { makeConfig } from './helpers.ts'

const validPresence = {
  contract: 1,
  clientId: 'client-1',
  platform: 'web',
  visibility: 'visible',
  focused: true,
  notification: 'granted',
  at: new Date(0).toISOString(),
}

const validAck = {
  contract: 1,
  clientId: 'client-1',
  platform: 'web',
  sessionId: 'session-1',
  kind: 'approval',
  key: 'wait-1',
  delivered: true,
  via: 'in-page',
  reason: 'none',
  at: new Date(0).toISOString(),
}

test('parsePresence accepts a valid payload and optional activeSessionId', () => {
  const parsed = parsePresence(validPresence)
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.value.clientId, 'client-1')
  assert.equal(parsed.value.activeSessionId, undefined)

  const withSession = parsePresence({ ...validPresence, activeSessionId: 'session-1' })
  assert.equal(withSession.ok, true)
  if (withSession.ok) assert.equal(withSession.value.activeSessionId, 'session-1')
})

test('parsePresence rejects bad contract, client id, enums, and timestamps', () => {
  assert.equal(parsePresence({ ...validPresence, contract: 0 }).ok, false)
  assert.equal(parsePresence({ ...validPresence, clientId: 'bad id' }).ok, false)
  assert.equal(parsePresence({ ...validPresence, platform: 'desktop' }).ok, false)
  assert.equal(parsePresence({ ...validPresence, visibility: 'away' }).ok, false)
  assert.equal(parsePresence({ ...validPresence, focused: 'yes' }).ok, false)
  assert.equal(parsePresence({ ...validPresence, notification: 'maybe' }).ok, false)
  assert.equal(parsePresence({ ...validPresence, at: 'not-a-date' }).ok, false)
  assert.equal(parsePresence({ ...validPresence, activeSessionId: 'bad id' }).ok, false)
  assert.equal(parsePresence(null).ok, false)
})

test('parseAck accepts delivered and failed acknowledgements', () => {
  const delivered = parseAck({ ...validAck, callId: 'call-1' })
  assert.equal(delivered.ok, true)
  if (delivered.ok) {
    assert.equal(delivered.value.delivered, true)
    assert.equal(delivered.value.via, 'in-page')
    assert.equal(delivered.value.callId, 'call-1')
  }
  const failed = parseAck({
    ...validAck,
    delivered: false,
    via: 'none',
    reason: 'permission-denied',
  })
  assert.equal(failed.ok, true)
  const notice = parseAck({ ...validAck, kind: 'notice', key: 'notice-1', callId: 'notice-1' })
  assert.equal(notice.ok, true)
  if (notice.ok) assert.equal(notice.value.kind, 'notice')
})

test('parseAck rejects inconsistent delivery flags and invalid fields', () => {
  assert.equal(parseAck({ ...validAck, via: 'none' }).ok, false)
  assert.equal(parseAck({ ...validAck, reason: 'permission-denied' }).ok, false)
  assert.equal(parseAck({ ...validAck, delivered: false, via: 'in-page', reason: 'none' }).ok, false)
  assert.equal(parseAck({ ...validAck, delivered: false, via: 'none', reason: 'none' }).ok, false)
  assert.equal(parseAck({ ...validAck, kind: 'test' }).ok, false)
  assert.equal(parseAck({ ...validAck, key: '' }).ok, false)
  assert.equal(parseAck({ ...validAck, key: 'x'.repeat(257) }).ok, false)
  assert.equal(parseAck({ ...validAck, sessionId: 'bad id' }).ok, false)
  assert.equal(parseAck({ ...validAck, callId: '' }).ok, false)
})

test('parseSessionTurnDone accepts boolean and null overrides', () => {
  const on = parseSessionTurnDone({ sessionId: 'session-1', turnDone: true })
  assert.equal(on.ok, true)
  if (on.ok) assert.equal(on.value.turnDone, true)
  const off = parseSessionTurnDone({ sessionId: 'session-1', turnDone: false })
  assert.equal(off.ok, true)
  if (off.ok) assert.equal(off.value.turnDone, false)
  const follow = parseSessionTurnDone({ sessionId: 'session-1', turnDone: null })
  assert.equal(follow.ok, true)
  if (follow.ok) assert.equal(follow.value.turnDone, null)
  assert.equal(parseSessionTurnDone({ sessionId: 'bad id', turnDone: true }).ok, false)
  assert.equal(parseSessionTurnDone({ sessionId: 'session-1', turnDone: 'yes' }).ok, false)
  assert.equal(parseSessionTurnDone(null).ok, false)
})

test('client config carries explicit per-session turn-done overrides', () => {
  const payload = __test.clientConfig(makeConfig(), { events: true, tool: true }, { 'session-1': true }) as {
    sessions: Record<string, boolean>
  }
  assert.deepEqual(payload.sessions, { 'session-1': true })
})

test('notice views expose exactly what the page publishes', () => {
  const views = __test.noticeViews([
    {
      eventId: 'evt-1',
      kind: 'notice',
      sessionId: 'session-1',
      callId: 'notice-1',
      sessionTitle: '',
      noticeTitle: 'Build done',
      noticeBody: 'All tests pass.',
      createdAt: 42,
    },
    { eventId: 'evt-2', kind: 'approval', sessionId: 'session-1', sessionTitle: '', createdAt: 43 },
    { eventId: 'evt-3', kind: 'notice', sessionId: '', callId: 'notice-3', sessionTitle: '', createdAt: 44 },
    { eventId: 'evt-4', kind: 'notice', sessionId: 'session-2', callId: 'notice-4', sessionTitle: '', createdAt: 45 },
  ])
  assert.deepEqual(views, [
    { sessionId: 'session-1', key: 'notice-1', title: 'Build done', body: 'All tests pass.', createdAt: 42 },
  ])
})
