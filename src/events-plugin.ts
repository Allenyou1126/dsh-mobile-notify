/** Event-trigger layer: approval, questions, plan review, and optional turn completion. */
import type { EventKind } from './shared/tags.ts'
import {
  registerEventObservers,
  type EventContext,
  type EventSink,
  type ObserverOptions,
} from './host/events.ts'
import {
  mobileNotifyOf,
  MOBILE_NOTIFY_EVENTS_SERVICE,
  type MobileNotifyService,
} from './host/service.ts'

export const name = 'dsh-mobile-notify-events'

/** The core service must exist before this row runs; Cordis keeps it pending otherwise. */
export const inject = ['sessions', 'mobileNotify']

export interface EventsContext extends EventContext {
  provide: (name: string, value: unknown) => unknown
  effect: (callback: () => (() => void) | void, label?: string) => void
}

const EVENT_KINDS: readonly EventKind[] = ['approval', 'question', 'plan-review', 'turn']

function enabledFor(core: MobileNotifyService, kind: EventKind): boolean {
  switch (kind) {
    case 'approval': return core.config.notify.approval
    case 'question': return core.config.notify.question
    case 'plan-review': return core.config.notify.planReview
    default: return false
  }
}

/**
 * Register the DSH observers on this row. Every hook resolves the capability
 * per operation: a core restart replaces the service without leaving this row
 * pointing at a retired engine.
 */
export function apply(ctx: EventsContext): void {
  ctx.provide(MOBILE_NOTIFY_EVENTS_SERVICE, { contract: 1 })

  const sink: EventSink = {
    begin: event => mobileNotifyOf(ctx)?.begin(event) ?? false,
    resolve: event => { mobileNotifyOf(ctx)?.resolve(event) },
  }
  const options: ObserverOptions = {
    enabled: (kind) => {
      const core = mobileNotifyOf(ctx)
      return core === undefined ? false : enabledFor(core, kind)
    },
    turnDone: (session) => {
      const core = mobileNotifyOf(ctx)
      if (core === undefined) return false
      return core.turnDoneFor(session) ?? core.config.notify.turnDone
    },
  }

  registerEventObservers(ctx, sink, options)

  // Switching this layer off must not let a pending approval still fall back
  // to the phone after its grace window.
  ctx.effect(
    () => () => { mobileNotifyOf(ctx)?.cancelKinds(EVENT_KINDS) },
    'dsh-mobile-notify: events layer cleanup',
  )
}
