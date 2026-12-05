/** Resolve the plugin-record append API across DSH package layouts. */
export type AppendRecord = (session: unknown, type: string, data: unknown) => unknown

const CANDIDATES: readonly string[] = [
  '@deepseek-ai/dsh-session-store',
  '@deepseek-ai/dsh-session',
]

function appendOf(value: unknown): AppendRecord | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const candidate = (value as { appendPluginRecord?: unknown }).appendPluginRecord
  return typeof candidate === 'function' ? candidate as AppendRecord : undefined
}

async function resolveAppendRecord(): Promise<AppendRecord> {
  for (const specifier of CANDIDATES) {
    try {
      const module: unknown = await import(specifier)
      const append = appendOf(module)
      if (append !== undefined) return append
    } catch {
      // The running DSH may expose only one of the two package layouts.
    }
  }
  return () => {
    throw new Error('dsh-mobile-notify: DSH exposes no appendPluginRecord API')
  }
}

/**
 * DSH 0.2.3-alpha.4 moved `appendPluginRecord` from `dsh-session` to
 * `dsh-session-store`. Resolve the specifier at runtime so the plugin loads
 * on either layout instead of failing at module instantiation.
 */
export const appendPluginRecord: AppendRecord = await resolveAppendRecord()
