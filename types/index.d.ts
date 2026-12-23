export type Limit = { kind: string; percentUsed: number; resetsAt?: string; leftUsd?: number }
export type Snapshot = {
  tokens?: number
  window: number
  percent?: number
  limits: Limit[]
  usd?: number
  model?: string
  effort?: string
}

declare module 'claude-code' {
  interface PluginState {
    'token-hud': {
      snap: Snapshot
      isHidden: boolean
      calib: Record<string, { x: number; n: number }>
      base: Record<string, { usd: number; pct: number }>
      ctxHistory: number[]
      limitHistory: Record<string, number[]>
    }
  }
}
