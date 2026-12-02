// The guard's state contract: what it keeps for the panel during a session.
export type GuardEvent = {
  /** When it happened, ms since epoch. */
  at: number
  decision: 'deny' | 'ask'
  /** Rule id, e.g. force-push-main. */
  rule: string
  /** Tool name, e.g. Bash. */
  tool: string
  /** The command or file path, shortened. */
  target: string
  reason: string
}

declare module 'claude-code' {
  interface PluginState {
    'safety-guard': { events: Shaped<GuardEvent[]> }
  }
}
