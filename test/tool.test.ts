import assert from 'node:assert/strict'
import test from 'node:test'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { createNotifyToolDefinition } from '../src/host/tool.ts'
import type { MobileNotifyService, QueueNoticeInput } from '../src/host/service.ts'
import { makeConfig } from './helpers.ts'

type Exec = Parameters<ToolDefinition['execute']>[1]

function makeDefinition(options: { queue?: boolean; missing?: boolean } = {}) {
  const queued: QueueNoticeInput[] = []
  const service: MobileNotifyService = {
    contract: 1,
    config: makeConfig(),
    begin: () => true,
    resolve: () => {},
    queueNotice: (input) => {
      queued.push(input)
      return options.queue !== false
    },
    turnDoneFor: () => null,
    sessionStateStatus: () => 'ready',
    layers: () => ({ events: false, tool: true }),
    cancelKinds: () => {},
  }
  const definition = createNotifyToolDefinition({
    notify: () => options.missing === true ? undefined : service,
  })
  return { definition, queued }
}

function sessionAgent(): unknown {
  return {
    session: {
      id: 'session-1',
      append: () => {},
    },
  }
}

function exec(agent: unknown): Exec {
  return { agent, signal: new AbortController().signal } as unknown as Exec
}

test('mobile_notify queues a notice through the capability service', async () => {
  const { definition, queued } = makeDefinition()
  assert.equal(definition.name, 'mobile_notify')
  assert.deepEqual(definition.parameters.required, ['title'])

  const result = await definition.execute({ title: 'Build done', body: 'All tests pass.' }, exec(sessionAgent()))
  assert.deepEqual(result, { ok: true, queued: true })
  assert.equal(queued.length, 1)
  assert.equal(queued[0]?.title, 'Build done')
  assert.equal(queued[0]?.body, 'All tests pass.')
  assert.equal(queued[0]?.session?.id, 'session-1')
})

test('mobile_notify without a body or owning session omits them', async () => {
  const { definition, queued } = makeDefinition()
  await definition.execute({ title: 'Build done' }, exec(undefined))
  assert.equal(queued[0]?.body, undefined)
  assert.equal(queued[0]?.session, undefined)
})

test('mobile_notify reports a duplicate queue as a tool error', async () => {
  const { definition } = makeDefinition({ queue: false })
  await assert.rejects(
    definition.execute({ title: 'Build done' }, exec(sessionAgent())),
    /already pending/u,
  )
})

test('mobile_notify reports a missing notification capability', async () => {
  const { definition } = makeDefinition({ missing: true })
  await assert.rejects(
    definition.execute({ title: 'Build done' }, exec(sessionAgent())),
    /capability layer is disabled/u,
  )
})

test('mobile_notify rejects empty, overlong, and non-string content', async () => {
  const { definition } = makeDefinition()
  await assert.rejects(definition.execute({ title: '   ' }, exec(sessionAgent())), /title must not be empty/u)
  await assert.rejects(definition.execute({ title: 'a'.repeat(61) }, exec(sessionAgent())), /title must be at most 60/u)
  await assert.rejects(definition.execute({ title: 'ok', body: 'a'.repeat(1001) }, exec(sessionAgent())), /body must be at most 1000/u)
  await assert.rejects(definition.execute({ title: 42 }, exec(sessionAgent())), /title/u)
})
