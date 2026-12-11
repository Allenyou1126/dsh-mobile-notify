/** Observable per-Session turn-done overrides; absence follows the global default. */
export class SessionOverrides {
  private values: Readonly<Record<string, boolean>> = {}
  private version = 0
  private readonly listeners = new Set<() => void>()

  public get(sessionId: string): boolean | undefined {
    return this.values[sessionId]
  }

  /** Replace the whole map (one config refresh); readers wake only on a real change. */
  public replaceAll(next: Readonly<Record<string, boolean>>): void {
    const previous = this.values
    const keys = Object.keys(next)
    let changed = keys.length !== Object.keys(previous).length
    if (!changed) {
      for (const key of keys) {
        if (previous[key] !== next[key]) {
          changed = true
          break
        }
      }
    }
    if (!changed) return
    this.values = { ...next }
    this.publish()
  }

  /** Apply one toggle result; `null` means "follow the global default". */
  public set(sessionId: string, value: boolean | null): void {
    if (value === null) {
      if (!(sessionId in this.values)) return
      const next = { ...this.values }
      delete next[sessionId]
      this.values = next
      this.publish()
      return
    }
    if (this.values[sessionId] === value) return
    this.values = { ...this.values, [sessionId]: value }
    this.publish()
  }

  public readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  public readonly getSnapshot = (): number => this.version

  private publish(): void {
    this.version += 1
    for (const listener of [...this.listeners]) {
      try {
        listener()
      } catch {
        // A broken subscriber must not stop the others.
      }
    }
  }
}
