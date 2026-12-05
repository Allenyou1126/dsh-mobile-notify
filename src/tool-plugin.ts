/** Model-tool layer: owns the `mobile_notify` tool registration. */
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import {
  createNotifyToolDefinition,
  type ToolsServiceLike,
} from './host/tool.ts'
import {
  mobileNotifyOf,
  MOBILE_NOTIFY_TOOL_SERVICE,
} from './host/service.ts'
import type { Logger } from './host/types.ts'

export const name = 'dsh-mobile-notify-tool'

/** The notification capability must exist before this row runs. */
export const inject = ['tools', 'mobileNotify']

export interface ToolPluginContext {
  get: (name: string) => unknown
  provide: (name: string, value: unknown) => unknown
  effect: (callback: () => (() => void) | void, label?: string) => void
  logger: Logger
}

function toolsOf(ctx: { get: (name: string) => unknown }): ToolsServiceLike | undefined {
  const candidate = ctx.get('tools')
  if (typeof candidate !== 'object' || candidate === null) return undefined
  if (typeof (candidate as { register?: unknown }).register !== 'function') return undefined
  return candidate as unknown as ToolsServiceLike
}

function definitionFor(ctx: ToolPluginContext): ToolDefinition {
  return createNotifyToolDefinition({ notify: () => mobileNotifyOf(ctx) })
}

export function apply(ctx: ToolPluginContext): void {
  const tools = toolsOf(ctx)
  if (tools === undefined) {
    ctx.logger.warn('dsh-mobile-notify: tools service missing; mobile_notify was not registered')
    return
  }

  ctx.provide(MOBILE_NOTIFY_TOOL_SERVICE, { contract: 1 })
  ctx.effect(
    () => tools.register(definitionFor(ctx)),
    'dsh-mobile-notify: mobile_notify tool',
  )
  // Switching the tool row off must cancel notices that are still waiting for
  // an ack; the core clears their Session projection through onNoticeEnd.
  ctx.effect(
    () => () => { mobileNotifyOf(ctx)?.cancelKinds(['notice']) },
    'dsh-mobile-notify: tool layer cleanup',
  )
}
