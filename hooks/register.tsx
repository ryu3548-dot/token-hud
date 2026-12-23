import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Snapshot } from '../types'

const PANE = 'token-hud'
const snap = atom({ plugin: 'token-hud', key: 'snap' } as const, { window: 0, limits: [] } as Snapshot)
const isHidden = atom({ plugin: 'token-hud', key: 'isHidden' } as const, false)
const base = atom({ plugin: 'token-hud', key: 'base' } as const, {} as Record<string, { usd: number; pct: number }>)
const calibAtom = atom({ plugin: 'token-hud', key: 'calib' } as const, {} as Record<string, { x: number; n: number }>)
const ctxHistory = atom({ plugin: 'token-hud', key: 'ctxHistory' } as const, [] as number[])
const limitHistory = atom({ plugin: 'token-hud', key: 'limitHistory' } as const, {} as Record<string, number[]>)

// Claude Pro window sizes in API-equivalent dollars, from one third-party measurement
// (wokey.ai: weekly ~$155, ~13 five-hour windows => ~$12 each). Used until this session's own spend teaches a better rate.
const CAP_USD: Record<string, number> = { five_hour: 12, seven_day: 155 }

// Cost relative to the same model's medium effort, as Claude Code's own /effort menu shows it ("~0.9x the
// estimated cost of medium"). The ratios differ by model. Sonnet 5.5, Opus 5.5 and Haiku 5.5: all read from the menu.
// Fable 5.1 has no menu reading yet, so it falls back to Sonnet's table (Artificial Analysis: Fable 5.1 output tokens span ~11x low to max, like Sonnet's menu).
const EFFORT_BY_MODEL: [RegExp, Record<string, number>][] = [
  [/opus/i, { low: 0.7, medium: 1, high: 1.5, xhigh: 2.5, max: 5.2 }],
  [/haiku/i, { low: 0.7, medium: 1, high: 1.9, xhigh: 3.9, max: 8.3 }],
  [/./, { low: 0.9, medium: 1, high: 1.9, xhigh: 3.5, max: 10.2 }],
]
const effortX = (model?: string, effort?: string) =>
  (EFFORT_BY_MODEL.find(([re]) => re.test(model ?? ''))?.[1] ?? {})[effort ?? 'medium'] ?? 1
const MODEL_X: [RegExp, number][] = [
  [/fable/i, 1.3],
]
const modelPrior = (model?: string) => MODEL_X.find(([re]) => re.test(model ?? ''))?.[1] ?? 1

// Daily calibration of the cross-model factor only (the menu does not compare models). Each turn's output tokens
// are divided by that model's menu ratio for the effort used, so models are compared at equal effort; the average
// per model, relative to Sonnet 5.5, is blended with the prior guess by sample size (full weight at 30 turns).
type Stat = { n: number; norm: number }
type Calib = Record<string, { x: number; n: number }>
const BASE_MODEL = 'sonnet-5-5'
const keyOf = (model?: string) =>
  (model ?? '').toLowerCase().replace(/^claude-/, '').replace(/\[.*\]$/, '').replace(/-\d{8}$/, '')
const calibrate = (stats: Record<string, Stat>): Calib => {
  const base = stats[BASE_MODEL]
  const out: Calib = {}
  if (!base || base.n < 5 || base.norm <= 0) return out
  const baseAvg = base.norm / base.n
  for (const [k, s] of Object.entries(stats)) {
    if (k === BASE_MODEL || s.n < 3) continue
    const w = Math.min(1, s.n / 30)
    out[k] = { x: modelPrior(k) * (1 - w) + (s.norm / s.n / baseAvg) * w, n: s.n }
  }
  return out
}
const multiplier = (model: string | undefined, effort: string | undefined, calib: Calib) => {
  const c = calib[keyOf(model)]
  return { x: (c ? c.x : modelPrior(model)) * effortX(model, effort), isMeasured: c !== undefined }
}
const p2 = (n: number) => String(n).padStart(2, '0')
const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
}
const short = (model?: string) => {
  const m = (model ?? '').replace(/^claude-/, '').replace(/\[.*\]$/, '').replace(/-\d{8}$/, '')
  const hit = m.match(/^(opus|sonnet|haiku|fable)-(\d+(?:-\d+)?)$/i) ?? m.match(/^(\d+(?:-\d+)?)-(opus|sonnet|haiku|fable)$/i)
  if (!hit) return model ?? '?'
  const [name, ver] = /^\d/.test(hit[1]!) ? [hit[2]!, hit[1]!] : [hit[1]!, hit[2]!]
  return `${name[0]!.toUpperCase()}${name.slice(1).toLowerCase()} ${ver.replace('-', '.')}`
}

const BLOCKS = '▁▂▃▄▅▆▇█'
const bar = (pct: number, width: number) => {
  const n = Math.round((Math.min(100, Math.max(0, pct)) / 100) * width)
  return '█'.repeat(n) + '░'.repeat(width - n)
}
const spark = (xs: number[], width: number) =>
  xs
    .slice(-width)
    .map(x => BLOCKS[Math.min(7, Math.max(0, Math.floor((x / 100) * 8)))])
    .join('')
const fmt = (n?: number) =>
  n === undefined ? '–' : n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n)
const color = (p: number) => (p >= 90 ? 'red' : p >= 70 ? 'yellow' : 'green')
const label = (kind: string) =>
  kind
    .replace('five_hour', '5-hour')
    .replace('seven_day', '주간')
    .replace(/_/g, ' ')
const until = (iso?: string) => {
  if (!iso) return ''
  const ms = Date.parse(iso) - Date.now()
  if (!(ms > 0)) return ''
  const m = Math.floor(ms / 60000)
  return m >= 1440 ? ` · resets ${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h` : ` · resets ${Math.floor(m / 60)}h ${m % 60}m`
}

const resetAt = (kind: string, iso?: string) => {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const hm = `${p2(d.getHours())}:${p2(d.getMinutes())}`
  return kind === 'five_hour' ? ` ${hm}↺` : ''
}

const labelsOf = (s: Snapshot, calib: Calib) => [
  `ctx ${bar(s.percent ?? 0, 8)} ${(s.percent ?? 0).toFixed(0)}%`,
  ...s.limits.map(l => `${label(l.kind)} ${bar(l.percentUsed, 8)} ${l.percentUsed.toFixed(0)}%${l.leftUsd === undefined ? '' : ` ~$${l.leftUsd.toFixed(1)} 남음`}${resetAt(l.kind, l.resetsAt)}`),
  short(s.model),
  s.effort ?? 'default',
  (m => `~x${m.x.toFixed(1)}${m.isMeasured ? '*' : ''}`)(multiplier(s.model, s.effort, calib)),
]

const refresh = async ($: Parameters<Parameters<Register>[0]>[0]) => {
  if ((await $.store.get('mday')) === today()) return
  const calib = calibrate(((await $.store.get('mstats')) ?? {}) as Record<string, Stat>)
  await $.store.set('mcalib', calib)
  await $.store.set('mday', today())
  await update($, calibAtom, () => calib)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'hud', description: 'Show/hide the usage graph band above the prompt' })
    const model = await $.session.model()
    await update($, snap, s => ({ ...s, model }))
    try {
      const saved = (await $.store.get('mcalib')) as Calib | undefined
      if (saved) await update($, calibAtom, () => saved)
      await refresh($)
    } catch {}
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const u = e.usage
    if (u && !e.agentId && e.reason === 'answer') {
      try {
        const s = await read($, snap)
        const k = keyOf(u.model)
        const stats = ((await $.store.get('mstats')) ?? {}) as Record<string, Stat>
        const cur = stats[k] ?? { n: 0, norm: 0 }
        stats[k] = { n: cur.n + 1, norm: cur.norm + u.output_tokens / effortX(u.model, s.effort) }
        await $.store.set('mstats', stats)
        await refresh($)
      } catch {}
    }
    return next(e)
  })

  on('command.run', { command: 'hud' }, async $ => {
    const hidden = await read($, isHidden)
    await update($, isHidden, () => !hidden)
    return { text: hidden ? 'Usage band shown.' : 'Usage band hidden.' }
  })

  on('turn.step', async function* ($, e, next) {
    await update($, snap, s => ({ ...s, model: e.model, effort: e.effort === undefined ? undefined : String(e.effort) }))
    return yield* next(e)
  })

  on('session.measure', async ($, e, next) => {
    // Dollar value of one limit point, learned from this session's spend vs. how far the window moved.
    const usd = e.cost?.usd
    const bases = await read($, base)
    const nextBase = { ...bases }
    const leftOf = (kind: string, pct: number) => {
      const b0 = bases[kind]
      if (usd === undefined) return undefined
      if (!b0 || pct < b0.pct) {
        nextBase[kind] = { usd, pct }
        return undefined
      }
      const dp = pct - b0.pct
      return dp >= 1 && usd > b0.usd ? ((usd - b0.usd) / dp) * (100 - pct) : undefined
    }
    const limits = e.rateLimits.map(r => ({
      kind: r.kind,
      percentUsed: r.percentUsed,
      resetsAt: r.resetsAt,
      leftUsd: leftOf(r.kind, r.percentUsed) ?? (CAP_USD[r.kind] === undefined ? undefined : (CAP_USD[r.kind]! * (100 - r.percentUsed)) / 100),
    }))
    await update($, base, () => nextBase)
    await update($, snap, old => ({
      ...old,
      tokens: e.context.tokens,
      window: e.context.window,
      percent: e.context.percent,
      limits,
      usd,
    }))
    $.ui.status(undefined)
    if (e.context.percent !== undefined) {
      const p = e.context.percent
      await update($, ctxHistory, h => [...h, p].slice(-60))
    }
    await update($, limitHistory, h => {
      const out = { ...h }
      for (const r of e.rateLimits) out[r.kind] = [...(out[r.kind] ?? []), r.percentUsed].slice(-60)
      return out
    })
    return next(e)
  })

  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    if (await read($, isHidden)) return next(e)
    const s = await read($, snap)
    const model = await $.session.model()
    // /effort is saved per model in settings, so reading it here shows a change before the next request.
    const cfg = (await $.settings.read()) as {
      effortLevel?: unknown
      modelSettings?: Record<string, { effortLevel?: unknown }>
    }
    const saved = cfg.modelSettings?.[model]?.effortLevel ?? cfg.effortLevel
    const effort = typeof saved === 'string' ? saved : s.effort
    const calib = await read($, calibAtom)
    const labels = labelsOf({ ...s, model, effort }, calib)
    return next({ ...e, props: { ...e.props, modes: [...e.props.modes, labels.join(' │ ')] } })
  })
}
