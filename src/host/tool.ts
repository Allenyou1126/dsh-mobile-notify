/** Model-facing `mobile_notify` tool: queue a notice through the core web-first flow. */
import { defineTool, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import { cleanMultiline, cleanText } from '../shared/text.ts'
import type { MobileNotifyService } from './service.ts'
import type { SessionAppendLike } from './session-state.ts'

const TITLE_MAX = 60
const BODY_MAX = 1000
const SESSION_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u

/** The subset of `ctx.tools` this row needs, kept structural for Host tests. */
export interface ToolsServiceLike {
  register: (definition: ToolDefinition) => () => void
}

export interface NotifyToolDeps {
  /** Resolved per execution so a core restart cannot leave a retired service behind. */
  readonly notify: () => MobileNotifyService | undefined
}

function requireTitle(value: unknown): string {
  if (typeof value !== 'string') throw new Error('title must be a string')
  const raw = value.trim()
  if (raw === '') throw new Error('title must not be empty')
  if (Array.from(raw).length > TITLE_MAX) {
    throw new Error(`title must be at most ${TITLE_MAX} characters`)
  }
  const cleaned = cleanText(raw, TITLE_MAX)
  if (cleaned === undefined) throw new Error('title must not be empty')
  return cleaned
}

function optionalBody(value: unknown): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw new Error('body must be a string')
  if (Array.from(value.trim()).length > BODY_MAX) {
    throw new Error(`body must be at most ${BODY_MAX} characters`)
  }
  return cleanMultiline(value, BODY_MAX)
}

function callingSession(agent: unknown): SessionAppendLike | undefined {
  if (typeof agent !== 'object' || agent === null) return undefined
  const session = (agent as { session?: unknown }).session
  if (typeof session !== 'object' || session === null) return undefined
  const candidate = session as { id?: unknown; append?: unknown }
  if (typeof candidate.id !== 'string' || !SESSION_ID_PATTERN.test(candidate.id)) return undefined
  if (typeof candidate.append !== 'function') return undefined
  return candidate as unknown as SessionAppendLike
}

/** Build one model notification definition; shared with tests. */
export function createNotifyToolDefinition(deps: NotifyToolDeps): ToolDefinition {
  return defineTool({
    name: 'mobile_notify',
    description:
      'Queue a notification through the same web-first flow as approval/question reminders: the open page '
      + 'gets the in-page card or browser notification first, and Server酱³ is only a fallback. Use it only '
      + 'when the user explicitly asks to be notified, or when the user asked to hear about a long-running '
      + 'result. The title is prefixed with "DSH ·"; body line breaks are preserved. The notice follows the '
      + 'configured detail/privacy level, debounce/grace timing, presence/ack, and push rate limits.',
    parameters: {
      title: {
        type: 'string',
        required: true,
        description: `Short notification title, at most ${TITLE_MAX} characters. Do not include secrets.`,
      },
      body: {
        type: 'string',
        description:
          `Plain-text notification body, at most ${BODY_MAX} characters. Line breaks are preserved. `
          + 'Defaults to the title.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          queued: { type: 'boolean', required: true },
        },
      },
      render: (args, value) => [{
        type: 'text',
        text: value.queued
          ? `Notification queued through the web-first flow: ${args.title}`
          : `Notification was not queued: ${args.title}`,
      }],
    },
    async execute(args, exec) {
      const title = requireTitle(args.title)
      const body = optionalBody(args.body)
      const session = callingSession(exec.agent)
      const notify = deps.notify()
      if (notify === undefined) {
        throw new Error('mobile_notify is unavailable: the notification capability layer is disabled')
      }
      if (!notify.queueNotice({
        title,
        ...(body === undefined ? {} : { body }),
        ...(session === undefined ? {} : { session }),
      })) {
        throw new Error('mobile_notify could not start: a notification is already pending')
      }
      return { ok: true, queued: true }
    },
  })
}
