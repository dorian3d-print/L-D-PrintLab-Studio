export type SparLast = {
  /** Modell-ID, wie die API sie gemeldet hat. */
  model: string
  /** Warum dieses Modell gewählt wurde. */
  reason: string
}

export type SparCounts = { small: number; big: number }

declare module 'claude-code' {
  interface PluginState {
    'spar-modus': {
      isOn: boolean
      last: SparLast | null
      counts: SparCounts
    }
  }
}
