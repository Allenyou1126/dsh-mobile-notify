import assert from 'node:assert/strict'
import test from 'node:test'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { apply, inject, type HostContext } from '../src/index.ts'
import { quietLogger } from './helpers.ts'

interface Route {
  path: string
  auth?: 'anonymous' | 'required' | 'deny'
  handler: (req: IncomingMessage, res: ServerResponse, peer?: unknown) => void | Promise<void>
}

interface FakeResponse extends ServerResponse {
  status: number
  headers: Record<string, string>
  body: string
}

function makeResponse(): FakeResponse {
  const out = {
    status: 0,
    headers: {} as Record<string, string>,
    body: '',
    writableEnded: false,
    writeHead(status: number, headers?: Record<string, string>) {
      this.status = status
      if (headers !== undefined) this.headers = { ...this.headers, ...headers }
      return this
    },
    end(body?: string | Buffer) {
      if (body !== undefined) this.body += String(body)
      this.writableEnded = true
      return this
    },
  }
  return out as unknown as FakeResponse
}

function makeRequest(
  method: string,
  body?: unknown,
  headers: Record<string, string> = {},
): IncomingMessage {
  const text = body === undefined ? '' : JSON.stringify(body)
  const req = {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(text)) }),
      ...headers,
    },
    socket: { remoteAddress: '127.0.0.1' },
    resume: () => {},
    destroy: () => {},
    async *[Symbol.asyncIterator]() {
      if (text !== '') yield Buffer.from(text)
    },
  }
  return req as unknown as IncomingMessage
}

interface FakeContext {
  ctx: HostContext
  routes: Map<string, Route>
  listeners: Map<string, (...args: unknown[]) => unknown>
  tools: ToolDefinition[]
  services: Map<string, unknown>
  cleanups: Array<() => void>
}

function makeContext(extra: Record<string, unknown> = {}): FakeContext {
  const routes = new Map<string, Route>()
  const listeners = new Map<string, (...args: unknown[]) => unknown>()
  const tools: ToolDefinition[] = []
  const services = new Map<string, unknown>()
  const cleanups: Array<() => void> = []
  const toolsService = {
    register(definition: ToolDefinition) {
      tools.push(definition)
      return () => { tools.splice(tools.indexOf(definition), 1) }
    },
  }
  const ctx = {
    logger: quietLogger,
    webServer: {
      register(route: Route) {
        routes.set(route.path, route)
        return () => { routes.delete(route.path) }
      },
    },
    sessions: { get: (id: string) => id === 'session-1' ? { id, header: {} } : undefined },
    get: (name: string) => name === 'tools' ? toolsService : extra[name],
    on: (event: string, listener: (...args: unknown[]) => unknown) => {
      listeners.set(event, listener)
    },
    provide: (name: string, value: unknown) => {
      services.set(name, value)
      return () => { services.delete(name) }
    },
    effect: (callback: () => (() => void) | void) => {
      const cleanup = callback()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
    },
  }
  return { ctx: ctx as unknown as HostContext, routes, listeners, tools, services, cleanups }
}

test('apply registers routes and provides the capability service without events or tools', () => {
  const fake = makeContext()
  apply(fake.ctx, { publicBase: 'https://dsh.example/', transport: 'dryRun' })
  assert.ok(fake.services.has('mobileNotify'))
  assert.deepEqual(inject, ['webServer', 'sessions'])
  assert.deepEqual([...fake.routes.keys()].sort(), [
    '/mobile/ack',
    '/mobile/bootstrap',
    '/mobile/config',
    '/mobile/health',
    '/mobile/notices',
    '/mobile/presence',
    '/mobile/push/test',
    '/mobile/session-settings',
    '/mobile/settings',
  ])
  assert.equal(fake.routes.get('/mobile/bootstrap')?.auth, 'anonymous')
  for (const [path, route] of fake.routes) {
    if (path === '/mobile/bootstrap') continue
    assert.equal(route.auth, 'required')
  }
  assert.deepEqual([...fake.listeners.keys()], [])
  assert.deepEqual(fake.tools, [])
  for (const cleanup of fake.cleanups.reverse()) cleanup()
})

test('bootstrap redirects to the configured publicBase with no-store headers', async () => {
  const fake = makeContext()
  apply(fake.ctx, { publicBase: 'https://dsh.example/', transport: 'dryRun' })
  const route = fake.routes.get('/mobile/bootstrap')
  assert.ok(route !== undefined)
  const res = makeResponse()
  await route.handler(makeRequest('GET'), res)
  assert.equal(res.status, 302)
  assert.equal(res.headers.location, 'https://dsh.example/')
  assert.equal(res.headers['cache-control'], 'no-store')
  for (const cleanup of fake.cleanups.reverse()) cleanup()
})

test('presence and health routes work through the fake web server', async () => {
  const fake = makeContext()
  apply(fake.ctx, { publicBase: 'https://dsh.example/', transport: 'dryRun' })
  const presence = fake.routes.get('/mobile/presence')
  const health = fake.routes.get('/mobile/health')
  assert.ok(presence !== undefined && health !== undefined)

  const presenceRes = makeResponse()
  await presence.handler(makeRequest('POST', {
    contract: 1,
    clientId: 'client-1',
    platform: 'web',
    visibility: 'visible',
    focused: true,
    notification: 'granted',
    at: new Date(0).toISOString(),
  }), presenceRes)
  assert.equal(presenceRes.status, 204)

  const healthRes = makeResponse()
  await health.handler(makeRequest('GET'), healthRes)
  assert.equal(healthRes.status, 200)
  const payload = JSON.parse(healthRes.body) as {
    transport: string
    pending: number
    presence: { web: number }
    layers: { events: boolean; tool: boolean }
  }
  assert.equal(payload.transport, 'dryRun')
  assert.equal(payload.pending, 0)
  assert.equal(payload.presence.web, 1)
  assert.deepEqual(payload.layers, { events: false, tool: false })
  assert.doesNotMatch(healthRes.body, /sctp|sendkey|publicBase/u)
  for (const cleanup of fake.cleanups.reverse()) cleanup()
})

test('per-session turn-done route updates the current session', async () => {
  const fake = makeContext()
  apply(fake.ctx, { publicBase: 'https://dsh.example/', transport: 'dryRun' })
  const route = fake.routes.get('/mobile/session-settings')
  assert.ok(route !== undefined)
  const res = makeResponse()
  await route.handler(makeRequest('PUT', { sessionId: 'session-1', turnDone: true }), res)
  assert.equal(res.status, 200)
  const body = JSON.parse(res.body) as { ok: boolean; sessionId: string; turnDone: boolean }
  assert.deepEqual(body, { ok: true, sessionId: 'session-1', turnDone: true })

  const missing = makeResponse()
  await route.handler(makeRequest('PUT', { sessionId: 'session-2', turnDone: true }), missing)
  assert.equal(missing.status, 404)
  for (const cleanup of fake.cleanups.reverse()) cleanup()
})

test('settings route shares one path for GET and PUT', async () => {
  const fake = makeContext()
  apply(fake.ctx, { publicBase: 'https://dsh.example/', transport: 'dryRun' })
  const route = fake.routes.get('/mobile/settings')
  assert.ok(route !== undefined)

  const getRes = makeResponse()
  await route.handler(makeRequest('GET'), getRes)
  assert.equal(getRes.status, 200)
  const view = JSON.parse(getRes.body) as { editable: boolean; settings: object; layers: { events: boolean; tool: boolean } }
  assert.equal(view.editable, false)
  assert.deepEqual(view.layers, { events: false, tool: false })

  const putRes = makeResponse()
  await route.handler(makeRequest('PUT', { settings: view.settings }), putRes)
  assert.equal(putRes.status, 503)
  for (const cleanup of fake.cleanups.reverse()) cleanup()
})

test('client config exposes layer availability and event switches', async () => {
  const fake = makeContext()
  apply(fake.ctx, { publicBase: 'https://dsh.example/', transport: 'dryRun' })
  const route = fake.routes.get('/mobile/config')
  assert.ok(route !== undefined)
  const res = makeResponse()
  await route.handler(makeRequest('GET'), res)
  assert.equal(res.status, 200)
  const payload = JSON.parse(res.body) as {
    layers: { events: boolean; tool: boolean }
    client: {
      eventsLayer: boolean
      toolLayer: boolean
      events: { approval: boolean; question: boolean; planReview: boolean }
    }
  }
  assert.deepEqual(payload.layers, { events: false, tool: false })
  assert.equal(payload.client.eventsLayer, false)
  assert.equal(payload.client.toolLayer, false)
  assert.deepEqual(payload.client.events, { approval: true, question: true, planReview: true })
  for (const cleanup of fake.cleanups.reverse()) cleanup()
})

test('client config reports markers from the active events and tool rows', async () => {
  const fake = makeContext({
    mobileNotifyEvents: { contract: 1 },
    mobileNotifyTool: { contract: 1 },
  })
  apply(fake.ctx, { publicBase: 'https://dsh.example/', transport: 'dryRun' })
  const route = fake.routes.get('/mobile/config')
  assert.ok(route !== undefined)
  const res = makeResponse()
  await route.handler(makeRequest('GET'), res)
  const payload = JSON.parse(res.body) as { layers: { events: boolean; tool: boolean } }
  assert.deepEqual(payload.layers, { events: true, tool: true })
  for (const cleanup of fake.cleanups.reverse()) cleanup()
})

test('invalid presence JSON is rejected without touching the store', async () => {
  const fake = makeContext()
  apply(fake.ctx, { publicBase: 'https://dsh.example/', transport: 'dryRun' })
  const route = fake.routes.get('/mobile/presence')
  assert.ok(route !== undefined)
  const res = makeResponse()
  await route.handler(makeRequest('POST', { contract: 1, clientId: 'bad id' }), res)
  assert.equal(res.status, 400)
  const healthRes = makeResponse()
  const health = fake.routes.get('/mobile/health')
  assert.ok(health !== undefined)
  await health.handler(makeRequest('GET'), healthRes)
  const payload = JSON.parse(healthRes.body) as { presence: { web: number } }
  assert.equal(payload.presence.web, 0)
  for (const cleanup of fake.cleanups.reverse()) cleanup()
})

test('per-session turn-done overrides persist through the storage domain', async () => {
  const records = new Map<string, unknown>()
  const fake = makeContext({
    storageDomain: {
      async open() {
        const table = {
          get: (key: string) => records.get(key),
          entries: () => records.entries(),
          async put(key: string, value: unknown) { records.set(key, value) },
          async delete(key: string) { return records.delete(key) },
        }
        return { table: () => table, async close() {} }
      },
    },
  })
  apply(fake.ctx, { publicBase: 'https://dsh.example/', transport: 'dryRun' })

  const configRoute = fake.routes.get('/mobile/config')
  const settingsRoute = fake.routes.get('/mobile/session-settings')
  assert.ok(configRoute !== undefined && settingsRoute !== undefined)

  const put = makeResponse()
  await settingsRoute.handler(makeRequest('PUT', { sessionId: 'session-1', turnDone: true }), put)
  assert.equal(put.status, 200)
  assert.deepEqual(records.get('session-1'), { turnDone: true })

  const config = makeResponse()
  await configRoute.handler(makeRequest('GET'), config)
  const payload = JSON.parse(config.body) as { sessions: Record<string, boolean> }
  assert.deepEqual(payload.sessions, { 'session-1': true })
  for (const cleanup of fake.cleanups.reverse()) cleanup()
})

test('queued model notices are listed for the page and leave after delivery', async () => {
  const fake = makeContext()
  apply(fake.ctx, { publicBase: 'https://dsh.example/', transport: 'dryRun' })
  const noticesRoute = fake.routes.get('/mobile/notices')
  const ackRoute = fake.routes.get('/mobile/ack')
  assert.ok(noticesRoute !== undefined && ackRoute !== undefined)

  const empty = makeResponse()
  await noticesRoute.handler(makeRequest('GET'), empty)
  assert.deepEqual(JSON.parse(empty.body), { notices: [] })

  const core = fake.services.get('mobileNotify') as {
    queueNotice: (input: { title: string; body?: string; session?: { id: string } }) => boolean
  }
  assert.equal(core.queueNotice({ title: 'Build done', body: 'All tests pass.', session: { id: 'session-1' } }), true)

  const listed = makeResponse()
  await noticesRoute.handler(makeRequest('GET'), listed)
  const payload = JSON.parse(listed.body) as {
    notices: Array<{ sessionId: string; key: string; title: string; body?: string }>
  }
  assert.equal(payload.notices.length, 1)
  assert.equal(payload.notices[0]?.sessionId, 'session-1')
  assert.equal(payload.notices[0]?.title, 'Build done')
  assert.equal(payload.notices[0]?.body, 'All tests pass.')

  const key = payload.notices[0]?.key ?? ''
  const ack = makeResponse()
  await ackRoute.handler(makeRequest('POST', {
    contract: 1,
    clientId: 'client-1',
    platform: 'web',
    sessionId: 'session-1',
    kind: 'notice',
    key,
    callId: key,
    delivered: true,
    via: 'in-page',
    reason: 'none',
    at: new Date(0).toISOString(),
  }), ack)
  assert.equal(ack.status, 204)

  const after = makeResponse()
  await noticesRoute.handler(makeRequest('GET'), after)
  assert.deepEqual(JSON.parse(after.body), { notices: [] })
  for (const cleanup of fake.cleanups.reverse()) cleanup()
})
