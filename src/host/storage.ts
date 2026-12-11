/**
 * Durable per-session turn-done overrides in the plugin's own storage domain.
 *
 * DSH reserves Session plugin records for its experimental packages, so this
 * plugin keeps its own data in the schema-validated domain form of the storage
 * service (`ctx.storageDomain`). Reads are synchronous from the in-memory
 * mirror; writes reach the medium first and only then update that mirror.
 */
import type { Logger } from './types.ts'

export const DOMAIN_NAME = 'mobile_notify'
export const TABLE_NAME = 'turn_done'
export const DOMAIN_VERSION = 1

export type StorageStatus = 'unavailable' | 'loading' | 'ready' | 'error'

export interface TurnDoneRecord {
  readonly turnDone: boolean
}

/** Duck-typed Standard-Schema subset the storage domain calls at the durable read boundary. */
export interface RecordSchemaLike {
  parse: (value: unknown) => TurnDoneRecord
}

export interface TurnDoneDomainSpec {
  readonly name: string
  readonly version: number
  readonly tables: {
    readonly [TABLE_NAME]: { readonly valueSchema: RecordSchemaLike }
  }
}

export interface TurnDoneTable {
  get: (key: string) => unknown
  entries: () => IterableIterator<[string, unknown]>
  put: (key: string, value: unknown) => Promise<void>
  delete: (key: string) => Promise<boolean>
}

export interface TurnDoneDomain {
  table: (name: string) => TurnDoneTable
  close: () => Promise<void>
}

/** The slice of `ctx.storageDomain` this plugin needs. */
export interface TurnDoneDomainOpener {
  open: (spec: TurnDoneDomainSpec) => Promise<TurnDoneDomain>
}

export interface TurnDoneStoreOptions {
  readonly logger: Logger
  readonly retryDelayMs?: number
  readonly retries?: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseRecord(value: unknown): TurnDoneRecord {
  if (!isRecord(value)) throw new Error('turn-done record must be an object')
  const turnDone = value.turnDone
  if (typeof turnDone !== 'boolean') throw new Error('turn-done record turnDone must be a boolean')
  return { turnDone }
}

export const DOMAIN_SPEC: TurnDoneDomainSpec = {
  name: DOMAIN_NAME,
  version: DOMAIN_VERSION,
  tables: {
    [TABLE_NAME]: { valueSchema: { parse: parseRecord } },
  },
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms)
    ;(timer as ReturnType<typeof setTimeout> & { unref?: () => void }).unref?.()
  })
}

function errorCode(error: unknown): unknown {
  return isRecord(error) ? error.code : undefined
}

/** Per-session overrides with a durable medium behind them. */
export class TurnDoneStore {
  private readonly values = new Map<string, boolean>()
  private readonly opener: TurnDoneDomainOpener | undefined
  private readonly options: TurnDoneStoreOptions
  private domain: TurnDoneDomain | undefined
  private state: StorageStatus
  private readiness: Promise<void> | undefined
  private closing = false

  public constructor(opener: TurnDoneDomainOpener | undefined, options: TurnDoneStoreOptions) {
    this.opener = opener
    this.options = options
    this.state = 'unavailable'
  }

  /** Open the domain once; safe to call repeatedly. Resolves when the outcome is known. */
  public open(): Promise<void> {
    if (this.readiness !== undefined) return this.readiness
    if (this.opener === undefined) {
      this.readiness = Promise.resolve()
      return this.readiness
    }
    this.state = 'loading'
    this.readiness = this.start()
    return this.readiness
  }

  public status(): StorageStatus {
    return this.state
  }

  /** Explicit overrides only; an absent session follows the global turn-done default. */
  public get(sessionId: string): boolean | null {
    return this.values.get(sessionId) ?? null
  }

  public snapshot(): Record<string, boolean> {
    return Object.fromEntries([...this.values])
  }

  /**
   * Persist one override (or clear it with `null`). A durable failure rejects
   * before the in-memory value changes.
   */
  public async set(sessionId: string, value: boolean | null): Promise<void> {
    if (this.readiness !== undefined) await this.readiness
    const table = this.domain?.table(TABLE_NAME)
    if (table === undefined) {
      if (value === null) this.values.delete(sessionId)
      else this.values.set(sessionId, value)
      return
    }
    if (value === null) {
      await table.delete(sessionId)
      this.values.delete(sessionId)
      return
    }
    await table.put(sessionId, { turnDone: value })
    this.values.set(sessionId, value)
  }

  /** Release the domain; later calls degrade to the in-memory mirror. */
  public async close(): Promise<void> {
    this.closing = true
    await this.readiness
    const domain = this.domain
    this.domain = undefined
    if (domain !== undefined) {
      try {
        await domain.close()
      } catch (error) {
        this.options.logger.warn('dsh-mobile-notify: turn-done storage close failed', error)
      }
    }
    this.state = 'unavailable'
  }

  private async start(): Promise<void> {
    const opener = this.opener
    if (opener === undefined) return
    const retries = Math.max(1, this.options.retries ?? 3)
    const retryDelayMs = this.options.retryDelayMs ?? 250
    for (let attempt = 0; attempt < retries; attempt += 1) {
      try {
        const domain = await opener.open(DOMAIN_SPEC)
        if (this.closing) {
          await domain.close()
          return
        }
        this.domain = domain
        this.hydrate(domain)
        this.state = 'ready'
        return
      } catch (error) {
        const transient = errorCode(error) === 'already-open' && attempt < retries - 1
        if (transient) {
          await delay(retryDelayMs)
          continue
        }
        this.state = 'error'
        this.options.logger.warn(
          'dsh-mobile-notify: turn-done storage unavailable; overrides live in memory only',
          error,
        )
        return
      }
    }
  }

  private hydrate(domain: TurnDoneDomain): void {
    try {
      for (const [sessionId, value] of domain.table(TABLE_NAME).entries()) {
        try {
          this.values.set(sessionId, parseRecord(value).turnDone)
        } catch (error) {
          this.options.logger.debug('dsh-mobile-notify: ignoring an invalid turn-done record', sessionId, error)
        }
      }
    } catch (error) {
      this.options.logger.warn('dsh-mobile-notify: turn-done storage read failed', error)
    }
  }
}
