/** Parse the Host's client-facing config; malformed fields fall back to defaults. */
import { DEFAULT_CLIENT_CONFIG, type ClientConfig, type PendingKind } from './types.ts'

const SESSION_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseClientConfig(value: unknown): ClientConfig | undefined {
  if (!isRecord(value) || !isRecord(value.client)) return undefined
  const client = value.client
  const layers = isRecord(value.layers) ? value.layers : undefined
  const events = isRecord(client.events) ? client.events : undefined
  const bool = (key: keyof ClientConfig, fallback: boolean): boolean =>
    typeof client[key] === 'boolean' ? client[key] as boolean : fallback
  const layer = (clientKey: keyof ClientConfig, layerKey: 'events' | 'tool'): boolean => {
    const direct = client[clientKey]
    if (typeof direct === 'boolean') return direct
    const fallback = layers?.[layerKey]
    return typeof fallback === 'boolean' ? fallback : true
  }
  const event = (key: keyof ClientConfig['events']): boolean => {
    const direct = events?.[key]
    return typeof direct === 'boolean' ? direct : true
  }
  const detail = client.detail
  const settle = client.settleMs
  const sessions: Record<string, boolean> = {}
  if (isRecord(value.sessions)) {
    for (const [sessionId, turnDone] of Object.entries(value.sessions)) {
      if (typeof turnDone === 'boolean' && SESSION_ID_PATTERN.test(sessionId)) sessions[sessionId] = turnDone
    }
  }
  return {
    inPage: bool('inPage', DEFAULT_CLIENT_CONFIG.inPage),
    webNotification: bool('webNotification', DEFAULT_CLIENT_CONFIG.webNotification),
    inPageCountsAsDelivered: bool(
      'inPageCountsAsDelivered',
      DEFAULT_CLIENT_CONFIG.inPageCountsAsDelivered,
    ),
    turnDone: bool('turnDone', DEFAULT_CLIENT_CONFIG.turnDone),
    eventsLayer: layer('eventsLayer', 'events'),
    toolLayer: layer('toolLayer', 'tool'),
    sessions,
    events: {
      approval: event('approval'),
      question: event('question'),
      planReview: event('planReview'),
    },
    settleMs: typeof settle === 'number' && Number.isFinite(settle) && settle >= 0 && settle <= 2000
      ? Math.round(settle)
      : DEFAULT_CLIENT_CONFIG.settleMs,
    detail: detail === 'summary' || detail === 'title' || detail === 'generic'
      ? detail
      : DEFAULT_CLIENT_CONFIG.detail,
    includeSessionTitle: bool('includeSessionTitle', DEFAULT_CLIENT_CONFIG.includeSessionTitle),
    includeReason: bool('includeReason', DEFAULT_CLIENT_CONFIG.includeReason),
    includeToolName: bool('includeToolName', DEFAULT_CLIENT_CONFIG.includeToolName),
  }
}

/** Whether the active plugin layers allow a reminder of this kind. */
export function pendingKindAllowed(kind: PendingKind, config: ClientConfig): boolean {
  if (kind === 'notice') return config.toolLayer
  if (!config.eventsLayer) return false
  switch (kind) {
    case 'approval': return config.events.approval
    case 'question': return config.events.question
    case 'plan-review': return config.events.planReview
    case 'turn': return config.turnDone
  }
}
