/** The internal capability layer other bundle rows consume. */
import type { EffectiveConfig } from '../config.ts'
import type { EventKind } from '../shared/tags.ts'
import type { Clock } from './clock.ts'
import type { DecisionEngine } from './decision.ts'
import type { SessionAppendLike, SessionState, SessionStateStatus } from './session-state.ts'
import type { NormalizedEvent } from './types.ts'

export const MOBILE_NOTIFY_SERVICE = 'mobileNotify'
export const MOBILE_NOTIFY_EVENTS_SERVICE = 'mobileNotifyEvents'
export const MOBILE_NOTIFY_TOOL_SERVICE = 'mobileNotifyTool'

export interface LayerStatus {
  readonly events: boolean
  readonly tool: boolean
}

export interface QueueNoticeInput {
  readonly title: string
  readonly body?: string
  readonly session?: SessionAppendLike
}

/**
 * Capability exposed by the core row. The events and tool rows resolve it per
 * operation so a core restart never leaves them holding a retired engine.
 */
export interface MobileNotifyService {
  readonly contract: 1
  readonly config: EffectiveConfig
  begin(event: NormalizedEvent): boolean
  resolve(event: NormalizedEvent): void
  queueNotice(input: QueueNoticeInput): boolean
  turnDoneFor(session: unknown): boolean | null
  sessionStateStatus(): SessionStateStatus
  layers(): LayerStatus
  cancelKinds(kinds: readonly EventKind[]): void
}

export interface MobileNotifyServiceDeps {
  readonly config: EffectiveConfig
  readonly clock: Clock
  readonly engine: DecisionEngine
  readonly sessionState: SessionState
  readonly hasService: (name: string) => boolean
}

/** Build one model notice event; kept here so the tool row stays a thin interface. */
export function createNoticeEvent(
  input: QueueNoticeInput,
  createdAt: number,
): NormalizedEvent {
  const key = `notice-${createdAt}-${Math.random().toString(36).slice(2, 10)}`
  return {
    eventId: key,
    kind: 'notice',
    sessionId: input.session?.id ?? '',
    callId: key,
    sessionTitle: '',
    noticeTitle: input.title,
    ...(input.body === undefined ? {} : { noticeBody: input.body }),
    createdAt,
    oneShot: true,
  }
}

export function createMobileNotifyService(deps: MobileNotifyServiceDeps): MobileNotifyService {
  return {
    contract: 1,
    config: deps.config,
    begin: event => deps.engine.begin(event),
    resolve: event => { deps.engine.resolve(event) },
    queueNotice: (input) => {
      const createdAt = deps.clock.now()
      const event = createNoticeEvent(input, createdAt)
      if (!deps.engine.begin(event)) return false
      try {
        if (input.session !== undefined) {
          deps.sessionState.appendNotice(input.session, {
            key: event.callId as string,
            title: input.title,
            ...(input.body === undefined ? {} : { body: input.body }),
            createdAt,
          })
        }
      } catch (error) {
        deps.engine.resolve(event)
        throw error
      }
      return true
    },
    turnDoneFor: session => deps.sessionState.turnDoneFor(session),
    sessionStateStatus: () => deps.sessionState.status(),
    layers: () => ({
      events: deps.hasService(MOBILE_NOTIFY_EVENTS_SERVICE),
      tool: deps.hasService(MOBILE_NOTIFY_TOOL_SERVICE),
    }),
    cancelKinds: (kinds) => {
      const wanted = new Set<EventKind>(kinds)
      deps.engine.cancelWhere(event => wanted.has(event.kind))
    },
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Read the capability from a Cordis context without importing its full type surface. */
export function mobileNotifyOf(ctx: { get: (name: string) => unknown }): MobileNotifyService | undefined {
  let value: unknown
  try {
    value = ctx.get(MOBILE_NOTIFY_SERVICE)
  } catch {
    return undefined
  }
  if (!isRecord(value) || value.contract !== 1) return undefined
  if (
    typeof value.begin !== 'function'
    || typeof value.resolve !== 'function'
    || typeof value.queueNotice !== 'function'
    || typeof value.turnDoneFor !== 'function'
    || typeof value.cancelKinds !== 'function'
    || typeof value.layers !== 'function'
  ) return undefined
  return value as unknown as MobileNotifyService
}
