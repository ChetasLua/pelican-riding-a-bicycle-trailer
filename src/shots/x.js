// Lead's lane: shots that are pure overlay (black cards, the typed prompt, the title).
import { PROMPT } from '../timeline.js'

// Typing cadence: a human at a terminal, deterministic.
const TYPE_START = 1.3
const typeTimes = (() => {
  const out = []; let t = TYPE_START
  for (let i = 0; i < PROMPT.length; i++) {
    const ch = PROMPT[i]
    out.push(t)
    const j = Math.sin(i * 12.9898) * 43758.5453
    t += 0.075 + 0.06 * (j - Math.floor(j)) + (ch === ' ' ? 0.05 : 0) + (i === 11 || i === 20 ? 0.22 : 0)
  }
  return out
})()
const ENTER = 7.0

export const A01 = {
  events: [...typeTimes.map((t, i) => ({ t, type: 'type', gain: 0.55 + 0.2 * ((i * 7) % 3) / 2, pan: -0.1 + 0.2 * ((i * 5) % 4) / 3 })), { t: ENTER, type: 'enter', gain: 1 }, { t: ENTER + 0.05, type: 'whoosh', gain: 0.6, dur: 0.9 }],
  build() {
    return {
      overlay(t, o) {
        let n = 0
        while (n < typeTimes.length && t >= typeTimes[n]) n++
        const after = t - ENTER
        const alpha = after > 0 ? Math.max(0, 1 - after / 0.6) : 1
        o.prompt(PROMPT, n, t, { alpha, glow: after > 0 ? 1 + after * 4 : 1, solidCursor: t > typeTimes[0] && t < ENTER, cursor: after < 0.2 })
        if (t < 1.0) { const g = o.g; g.fillStyle = `rgba(200,255,220,${0.25 * (1 - t)})`; g.fillRect(0, 0, 1920, 1080) }
      },
      post(t) { return { bars: 0.1, grain: 0.05, flash: t > ENTER && t < ENTER + 0.12 ? 0.25 * (1 - (t - ENTER) / 0.12) : 0, vignette: 0.5 } },
    }
  },
}

export const A17 = {
  events: [{ t: 0.0, type: 'impact', gain: 1.0 }, { t: 0.02, type: 'crash', gain: 0.5, pan: 0.2 }],
  build() { return { post: () => ({ bars: 0.1, grain: 0.05 }) } },
}

export const C10 = {
  events: [],
  build() { return { post: () => ({ bars: 0.1, grain: 0.04 }) } },
}

export const D07 = {
  events: [{ t: 0.0, type: 'impact', gain: 1.2 }, { t: 0.0, type: 'braam', gain: 1.0, dur: 4.0 }],
  build() {
    return {
      overlay(t, o) { o.title(t / 4.0, t) },
      post(t) { return { bars: 0.1, grain: 0.04, flash: t < 0.15 ? 0.6 * (1 - t / 0.15) : 0 } },
    }
  },
}

export const D09 = {
  events: [],
  build() { return { post: () => ({ bars: 0.1, grain: 0.04 }) } },
}
