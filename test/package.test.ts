/** Packaging contract: one bundle, three independently switchable Host rows. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
  version: string
  exports: Record<string, string>
  files: string[]
  engines: Record<string, string>
  dependencies: Record<string, string>
  peerDependencies: Record<string, string>
  dsh: { bundle: { patch: string }; client: { platform: string } }
}
const patch = readFileSync(resolve(ROOT, 'cordis.patch.yml'), 'utf8')

test('the bundle exports the core, events, tool, and client entry points', () => {
  assert.equal(pkg.exports['.'], './lib/index.js')
  assert.equal(pkg.exports['./events'], './lib/events.js')
  assert.equal(pkg.exports['./tool'], './lib/tool.js')
  assert.equal(pkg.exports['./client'], './lib/client.js')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.ok(pkg.files.includes('lib'))
  assert.equal(pkg.version, '0.5.0')
  assert.equal(pkg.engines.dsh, '^0.2.3-alpha.4 || ^0.3.0-alpha.1')
  assert.equal(pkg.dependencies['@deepseek-ai/schemastery'], '3.20.0-alpha.4')
  assert.equal(pkg.peerDependencies['@deepseek-ai/dsh-tools'], '^0.2.3-alpha.4 || ^0.3.0-alpha.1')
})

test('the bundle patch declares the three independently switchable rows', () => {
  const rows = [
    { id: 'dsh-mobile-notify', name: 'dsh-mobile-notify' },
    { id: 'dsh-mobile-notify-events', name: 'dsh-mobile-notify/events' },
    { id: 'dsh-mobile-notify-tool', name: 'dsh-mobile-notify/tool' },
  ]
  for (const row of rows) {
    assert.match(
      patch,
      new RegExp(`- id: ${row.id}\\n\\s+name: '${row.name.replaceAll('/', '\\/')}'`, 'u'),
      `missing row ${row.id}`,
    )
  }
  assert.match(patch, /publicBase: 'https:\/\/dsh\.allenyou\.top\/'/u)
  assert.equal((patch.match(/^ {4}- id: /gmu) ?? []).length, 3)
})
