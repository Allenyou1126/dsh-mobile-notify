/** Model notices the Host lists for the page; the page polls this shape. */
import type { PendingItem } from './types.ts'

export interface NoticeView {
  readonly sessionId: string
  readonly key: string
  readonly title: string
  readonly body?: string
  readonly createdAt: number
}

const SESSION_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u
const NOTICE_KEY_PATTERN = /^[A-Za-z0-9._:-]{1,256}$/u

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Keep well-formed notices; malformed entries are dropped rather than shown. */
export function parseNoticeResponse(value: unknown): NoticeView[] {
  if (!isRecord(value) || !Array.isArray(value.notices)) return []
  const views: NoticeView[] = []
  for (const entry of value.notices) {
    if (!isRecord(entry)) continue
    const { sessionId, key, title, body, createdAt } = entry
    if (typeof sessionId !== 'string' || !SESSION_ID_PATTERN.test(sessionId)) continue
    if (typeof key !== 'string' || !NOTICE_KEY_PATTERN.test(key)) continue
    if (typeof title !== 'string' || title.trim() === '') continue
    if (typeof createdAt !== 'number' || !Number.isFinite(createdAt)) continue
    views.push({
      sessionId,
      key,
      title,
      ...(typeof body === 'string' && body !== '' ? { body } : {}),
      createdAt,
    })
  }
  return views
}

/** One pending-interaction payload for a model notice. */
export function noticeItem(view: NoticeView, label: string): PendingItem {
  return {
    key: `${view.sessionId}:${view.key}`,
    sessionId: view.sessionId,
    kind: 'notice',
    rawKind: 'notice',
    waitKey: view.key,
    callId: view.key,
    label,
    noticeTitle: view.title,
    ...(view.body === undefined ? {} : { noticeBody: view.body }),
    createdAt: view.createdAt,
  }
}
