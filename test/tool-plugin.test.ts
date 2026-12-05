import assert from 'node:assert/strict'
import test from 'node:test'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { apply, inject, type ToolPluginContext } from '../src/tool-plugin.ts'
import type { MobileNotifyService, QueueNoticeInput } from '../src/host/service.ts'
import { makeConfig, quietLogger } from './helpers.ts'

interface Fake {
  ctx: ToolPluginContext
  services: Map<string, unknown>
  tools: ToolDefinition[]
  effects: Array<() => void>
  queued: QueueNoticeInput[]
  cancelled: string[][]
}

function makeContext(options: { withTools?: boolean } = {}): Fake {
  const services = new Map<string, unknown>()
  const tools: ToolDefinition[] = []
  const effects: Array<() => void> = []
  const queued: QueueNoticeInput[] = []
  const cancelled: string[][] = []
  const core: MobileNotifyService = {
    contract: 1,
    config: makeConfig(),
    begin: () => true,
    resolve: () => {},
    queueNotice: (input) => {
      queued.push(input)
      return true
    },
    turnDoneFor: () => null,
    sessionStateStatus: () => 'ready',
    layers: () => ({ events: false, tool: true }),
    cancelKinds: (kinds) => { cancelled.push([...kinds]) },
  }
  services.set('mobileNotify', core)
  if (options.withTools !== false) {
    services.set('tools', {
      register(definition: ToolDefinition) {
        tools.push(definition)
        return () => { tools.splice(tools.indexOf(definition), 1) }
      },
    })
  }
  const ctx = {
    get: (name: string) => services.get(name),
    provide: (name: string, value: unknown) => {
      services.set(name, value)
      return () => { services.delete(name) }
    },
    effect: (callback: () => (() => void) | void) => {
      const cleanup = callback()
      if (typeof cleanup === 'function') effects.push(cleanup)
    },
    logger: quietLogger,
  }
  return { ctx: ctx as unknown as ToolPluginContext, services, tools, effects, queued, cancelled }
}

test('tool row waits for core and registers mobile_notify through the tools service', () => {
  assert.deepEqual(inject, ['tools', 'mobileNotify'])
  const fake = makeContext()
  apply(fake.ctx)
  assert.equal(fake.services.has('mobileNotifyTool'), true)
  assert.deepEqual(fake.tools.map(tool => tool.name), ['mobile_notify'])
})

test('a tools service without the capability is not invented', () => {
  const fake = makeContext({ withTools: false })
  apply(fake.ctx)
  assert.equal(fake.services.has('mobileNotifyTool'), false)
  assert.deepEqual(fake.tools, [])
})

test('switching the tool row off cancels pending notices', () => {
  const fake = makeContext()
  apply(fake.ctx)
  for (const cleanup of fake.effects) cleanup()
  assert.deepEqual(fake.cancelled, [['notice']])
})
