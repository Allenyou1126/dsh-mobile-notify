/**
 * Timing shared by the Host decision engine and the Client notice poll.
 *
 * A model notice reaches the page through `GET /mobile/notices`, so the Host
 * must keep the phone fallback open for at least one poll interval. Keep both
 * values together: changing the poll cadence without the ack window would push
 * to the phone while an open page is about to show the notice.
 */
export const NOTICE_POLL_MS = 5_000
export const NOTICE_ACK_MS = 15_000
