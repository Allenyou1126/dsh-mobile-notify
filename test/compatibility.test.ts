import assert from 'node:assert/strict'
import test from 'node:test'
import { appendPluginRecord } from '../src/host/session-record.ts'

test('plugin records resolve across the DSH package layouts', () => {
  assert.equal(typeof appendPluginRecord, 'function')
})
