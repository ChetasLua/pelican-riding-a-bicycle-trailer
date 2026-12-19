// Sound effects synthesized from the shot event list, rendered offline to one buffer, mixed under the score.
// Every effect has its own source recipe (not one template), and the bus is low-passed and kept soft.
const SR = 48000

function noiseBuffer(ctx, sec, seed = 1) {
  const b = ctx.createBuffer(1, Math.ceil(sec * ctx.sampleRate), ctx.sampleRate)
  const d = b.getChannelData(0)
  let s = seed * 2654435761 >>> 0
  for (let i = 0; i < d.length; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; d[i] = ((s >>> 0) / 4294967296) * 2 - 1 }
  return b
}
function env(g, t, a, peak, d, end = 0.0001) {
  g.gain.setValueAtTime(0.0001, t)
  g.gain.linearRampToValueAtTime(peak, t + a)
  g.gain.exponentialRampToValueAtTime(Math.max(end, 0.0001), t + a + d)
}
function osc(ctx, type, f0, f1, t, dur) {
  const o = ctx.createOscillator(); o.type = type
  o.frequency.setValueAtTime(f0, t)
  if (f1 != null && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur)
  o.start(t); o.stop(t + dur + 0.05)
  return o
}
function noise(ctx, nb, t, dur, type = 'lowpass', f = 1000, q = 0.7, f1) {
  const s = ctx.createBufferSource(); s.buffer = nb; s.loop = true
  const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.setValueAtTime(f, t); flt.Q.value = q
  if (f1) flt.frequency.exponentialRampToValueAtTime(f1, t + dur)
  s.connect(flt); s.start(t, (t * 0.37) % 1.5); s.stop(t + dur + 0.05)
  return flt
}
const R = (n) => { const x = Math.sin(n * 91.7 + 13.1) * 43758.5453; return x - Math.floor(x) }

const FX = {
  type(c, o, t, e) { const g = c.createGain(); env(g, t, 0.001, 0.35 * e.gain, 0.03); noise(c, c.nb, t, 0.04, 'bandpass', 1800 + 600 * R(t), 2).connect(g); const g2 = c.createGain(); env(g2, t, 0.001, 0.25 * e.gain, 0.05); osc(c, 'sine', 180, 120, t, 0.06).connect(g2); g2.connect(o); return g },
  enter(c, o, t, e) { const g = c.createGain(); env(g, t, 0.001, 0.6 * e.gain, 0.12); noise(c, c.nb, t, 0.15, 'bandpass', 1200, 1.5).connect(g); const g2 = c.createGain(); env(g2, t, 0.002, 0.7 * e.gain, 0.2); osc(c, 'sine', 140, 60, t, 0.22).connect(g2); g2.connect(o); return g },
  whoosh(c, o, t, e) { const d = e.dur || 0.6, g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.5 * e.gain, t + d * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + d); noise(c, c.nb, t, d, 'bandpass', 250, 1.2, 1400).connect(g); return g },
  thud(c, o, t, e) { const g = c.createGain(); env(g, t, 0.003, 1.0 * e.gain, 0.35); osc(c, 'sine', 90, 38, t, 0.35).connect(g); const g2 = c.createGain(); env(g2, t, 0.002, 0.5 * e.gain, 0.18); noise(c, c.nb, t, 0.2, 'lowpass', 500).connect(g2); g2.connect(o); return g },
  sand(c, o, t, e) { const g = c.createGain(); env(g, t, 0.01, 0.5 * e.gain, 0.6); noise(c, c.nb, t, 0.7, 'lowpass', 1600, 0.5, 400).connect(g); return g },
  clunk(c, o, t, e) { const g = c.createGain(); g.gain.value = 1; [210, 563, 1290, 1870].forEach((f, i) => { const gg = c.createGain(); env(gg, t, 0.001, (0.4 / (i + 1)) * e.gain, 0.25 / (1 + i * 0.4)); osc(c, 'sine', f * (1 + 0.02 * R(t + i)), null, t, 0.4).connect(gg); gg.connect(g) }); FX.thud(c, o, t, { gain: 0.6 * e.gain }).connect(o); return g },
  crash(c, o, t, e) { const g = c.createGain(); env(g, t, 0.002, 0.7 * e.gain, 0.6); noise(c, c.nb, t, 0.7, 'bandpass', 900, 0.6).connect(g); for (let i = 0; i < 7; i++) FX.clunk(c, o, t + 0.03 * i + 0.05 * R(t + i), { gain: 0.35 * e.gain * (1 - i / 8) }).connect(o); FX.thud(c, o, t, { gain: e.gain }).connect(o); return g },
  snap(c, o, t, e) { const g = c.createGain(); env(g, t, 0.0005, 0.9 * e.gain, 0.05); noise(c, c.nb, t, 0.06, 'highpass', 2000).connect(g); FX.clunk(c, o, t + 0.01, { gain: 0.6 * e.gain }).connect(o); return g },
  boing(c, o, t, e) { const g = c.createGain(); env(g, t, 0.005, 0.4 * e.gain, 0.5); const ol = osc(c, 'sine', 260, 180, t, 0.5); const lfo = c.createOscillator(); lfo.frequency.value = 14; const lg = c.createGain(); lg.gain.value = 30; lfo.connect(lg); lg.connect(ol.frequency); lfo.start(t); lfo.stop(t + 0.55); ol.connect(g); return g },
  flop(c, o, t, e) { const g = c.createGain(); g.gain.value = 1; for (let i = 0; i < 3; i++) { const gg = c.createGain(); env(gg, t + i * 0.09, 0.001, (0.45 - i * 0.1) * e.gain, 0.06); noise(c, c.nb, t + i * 0.09, 0.08, 'bandpass', 700 + 200 * i, 1.5).connect(gg); gg.connect(g) } return g },
  growl(c, o, t, e) { const d = e.dur || 0.9, g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.45 * e.gain, t + 0.1); g.gain.linearRampToValueAtTime(0.3 * e.gain, t + d * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + d); const s = osc(c, 'sawtooth', 62, 48, t, d); const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260; const am = c.createGain(); am.gain.value = 0.6; const lfo = c.createOscillator(); lfo.frequency.value = 11; const lg = c.createGain(); lg.gain.value = 0.4; lfo.connect(lg); lg.connect(am.gain); lfo.start(t); lfo.stop(t + d); s.connect(f); f.connect(am); am.connect(g); return g },
  scream(c, o, t, e) { // raspy pelican hiss-honk
    const d = e.dur || 1.4, g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.55 * e.gain, t + 0.08); g.gain.setValueAtTime(0.5 * e.gain, t + d * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + d)
    const src = osc(c, 'sawtooth', 240, 150, t, d); const vib = c.createOscillator(); vib.frequency.value = 23; const vg = c.createGain(); vg.gain.value = 18; vib.connect(vg); vg.connect(src.frequency); vib.start(t); vib.stop(t + d)
    const mix = c.createGain(); src.connect(mix); noise(c, c.nb, t, d, 'bandpass', 1500, 0.8).connect(mix)
    ;[750, 1250, 2300].forEach((f, i) => { const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = 5; const bg = c.createGain(); bg.gain.value = [1, 0.7, 0.35][i]; mix.connect(bp); bp.connect(bg); bg.connect(g) })
    return g
  },
  impact(c, o, t, e) { const g = c.createGain(); env(g, t, 0.004, 1.1 * e.gain, 2.2); osc(c, 'sine', 62, 28, t, 2.2).connect(g); const g2 = c.createGain(); env(g2, t, 0.002, 0.7 * e.gain, 0.9); noise(c, c.nb, t, 1.0, 'lowpass', 900, 0.5, 120).connect(g2); g2.connect(c.verb); g2.connect(o); return g },
  braam(c, o, t, e) { const d = e.dur || 3.5, g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.5 * e.gain, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + d); const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(1800, t); f.frequency.exponentialRampToValueAtTime(200, t + d); [55, 55.6, 82.4, 110.3].forEach((fr) => osc(c, 'sawtooth', fr, null, t, d).connect(f)); f.connect(g); g.connect(c.verb); return g },
  riser(c, o, t, e) { const d = e.dur || 4, g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.45 * e.gain, t + d); g.gain.linearRampToValueAtTime(0.0001, t + d + 0.02); noise(c, c.nb, t, d, 'bandpass', 300, 2, 3000).connect(g); osc(c, 'sine', 150, 900, t, d).connect(g); return g },
  chain(c, o, t, e) { const g = c.createGain(); g.gain.value = 1; for (let i = 0; i < 9; i++) { const tt = t + i * 0.035 + 0.02 * R(t * 3 + i); const gg = c.createGain(); env(gg, tt, 0.0005, 0.25 * e.gain, 0.06); osc(c, 'triangle', 1900 + 700 * R(i + t), null, tt, 0.07).connect(gg); gg.connect(g) } return g },
  spark(c, o, t, e) { const g = c.createGain(); g.gain.value = 1; for (let i = 0; i < 16; i++) { const tt = t + 0.4 * R(t + i * 1.7) * (e.dur || 1); const gg = c.createGain(); env(gg, tt, 0.0003, 0.3 * e.gain * R(i + 4), 0.02); noise(c, c.nb, tt, 0.03, 'highpass', 2500).connect(gg); gg.connect(g) } return g },
  lava(c, o, t, e) { const d = e.dur || 1.5, g = c.createGain(); env(g, t, 0.2, 0.5 * e.gain, d); noise(c, c.nb, t, d + 0.2, 'lowpass', 220, 0.8).connect(g); for (let i = 0; i < 5; i++) { const tt = t + d * R(t + i); const gg = c.createGain(); env(gg, tt, 0.002, 0.25 * e.gain, 0.08); osc(c, 'sine', 180 + 200 * R(i), 90, tt, 0.1).connect(gg); gg.connect(g) } return g },
  thunder(c, o, t, e) { const g = c.createGain(); env(g, t, 0.01, 0.9 * e.gain, 3.0); noise(c, c.nb, t, 3.2, 'lowpass', 700, 0.4, 90).connect(g); FX.snap(c, o, t, { gain: 0.6 * e.gain }).connect(o); g.connect(c.verb); return g },
  glitch(c, o, t, e) { const d = e.dur || 0.5, g = c.createGain(); g.gain.value = 1; for (let i = 0; i < 10; i++) { const tt = t + d * i / 10; const gg = c.createGain(); env(gg, tt, 0.001, 0.22 * e.gain * (0.5 + R(i + t)), 0.04); osc(c, 'square', 200 + 1600 * R(t + i * 3), null, tt, 0.05).connect(gg); gg.connect(g) } return g },
  shatter(c, o, t, e) { const g = c.createGain(); env(g, t, 0.001, 0.6 * e.gain, 0.4); noise(c, c.nb, t, 0.5, 'highpass', 1800).connect(g); for (let i = 0; i < 20; i++) { const tt = t + 0.8 * R(i * 2.3 + t) * R(i); const gg = c.createGain(); env(gg, tt, 0.0005, 0.2 * e.gain, 0.12); osc(c, 'sine', 1500 + 1300 * R(i + 9), null, tt, 0.15).connect(gg); gg.connect(g) } FX.glitch(c, o, t, { gain: 0.6 * e.gain, dur: 0.6 }).connect(o); return g },
  wind(c, o, t, e) { const d = e.dur || 4, g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.3 * e.gain, t + d * 0.3); g.gain.linearRampToValueAtTime(0.0001, t + d); noise(c, c.nb, t, d, 'bandpass', 500, 0.9, 900).connect(g); return g },
  bell(c, o, t, e) { const g = c.createGain(); g.gain.value = 1; for (const tt of [t, t + 0.16]) [1720, 2510, 2960].forEach((f, i) => { const gg = c.createGain(); env(gg, tt, 0.001, (0.3 / (i + 1)) * e.gain, 1.1 - i * 0.3); osc(c, 'sine', f, null, tt, 1.2).connect(gg); gg.connect(g) }); return g },
  chirp(c, o, t, e) { const g = c.createGain(); g.gain.value = 1; for (let i = 0; i < (e.n || 2); i++) { const tt = t + i * 0.13; const gg = c.createGain(); env(gg, tt, 0.004, 0.25 * e.gain, 0.08); osc(c, 'sine', 2100, 2900, tt, 0.09).connect(gg); gg.connect(g) } return g },
  horn(c, o, t, e) { const d = e.dur || 1.6, g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.35 * e.gain, t + 0.08); g.gain.setValueAtTime(0.35 * e.gain, t + d - 0.2); g.gain.linearRampToValueAtTime(0.0001, t + d); const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400; [311, 370, 466].forEach((fr) => osc(c, 'sawtooth', fr, null, t, d).connect(f)); f.connect(g); g.connect(c.verb); return g },
  tick(c, o, t, e) { const g = c.createGain(); env(g, t, 0.0005, 0.3 * e.gain, 0.02); noise(c, c.nb, t, 0.03, 'bandpass', 3000, 6).connect(g); return g },
  heart(c, o, t, e) { const g = c.createGain(); g.gain.value = 1; for (const [dt, a] of [[0, 1], [0.18, 0.7]]) { const gg = c.createGain(); env(gg, t + dt, 0.003, 0.7 * a * e.gain, 0.15); osc(c, 'sine', 70, 45, t + dt, 0.16).connect(gg); gg.connect(g) } return g },
  gulp(c, o, t, e) { const g = c.createGain(); env(g, t, 0.005, 0.45 * e.gain, 0.18); osc(c, 'sine', 400, 120, t, 0.18).connect(g); return g },
  sigh(c, o, t, e) { const d = e.dur || 1.4, g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.4 * e.gain, t + 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + d); noise(c, c.nb, t, d, 'bandpass', 900, 3, 380).connect(g); return g },
  swoosh(c, o, t, e) { return FX.whoosh(c, o, t, { ...e, dur: e.dur || 0.35 }) },
  hit(c, o, t, e) { const g = c.createGain(); env(g, t, 0.002, 0.9 * e.gain, 0.25); osc(c, 'sine', 120, 50, t, 0.25).connect(g); const g2 = c.createGain(); env(g2, t, 0.001, 0.4 * e.gain, 0.1); noise(c, c.nb, t, 0.12, 'bandpass', 1500, 0.8).connect(g2); g2.connect(o); return g },
  zap(c, o, t, e) { const g = c.createGain(); env(g, t, 0.001, 0.5 * e.gain, 0.5); noise(c, c.nb, t, 0.6, 'bandpass', 2400, 1.5, 300).connect(g); osc(c, 'sawtooth', 900, 80, t, 0.5).connect(g); g.connect(c.verb); return g },
  train(c, o, t, e) { const d = e.dur || 5, g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.4 * e.gain, t + d * 0.4); g.gain.linearRampToValueAtTime(0.0001, t + d); const ch = noise(c, c.nb, t, d, 'lowpass', 400, 0.8); const am = c.createGain(); am.gain.value = 0.5; const lfo = c.createOscillator(); lfo.frequency.value = 7; const lg = c.createGain(); lg.gain.value = 0.5; lfo.connect(lg); lg.connect(am.gain); lfo.start(t); lfo.stop(t + d); ch.connect(am); am.connect(g); return g },
}

export async function renderSfx(events, duration) {
  const ctx = new OfflineAudioContext(2, Math.ceil(duration * SR), SR)
  ctx.nb = noiseBuffer(ctx, 2.0, 7)
  const bus = ctx.createGain(); bus.gain.value = 0.9
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3600; lp.Q.value = 0.5
  const lp2 = ctx.createBiquadFilter(); lp2.type = 'lowpass'; lp2.frequency.value = 5200; lp2.Q.value = 0.5
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2
  // room: generated decaying-noise impulse response
  const ir = ctx.createBuffer(2, SR * 2.2, SR)
  for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (R(i * 0.731 + ch * 11.3) * 2 - 1) * Math.pow(1 - i / d.length, 3.2) }
  const verb = ctx.createConvolver(); verb.buffer = ir
  const verbGain = ctx.createGain(); verbGain.gain.value = 0.22
  ctx.verb = ctx.createGain(); ctx.verb.connect(verb); verb.connect(verbGain); verbGain.connect(bus)
  bus.connect(lp); lp.connect(lp2); lp2.connect(comp); comp.connect(ctx.destination)
  for (const e of events) {
    const f = FX[e.type]; if (!f) continue
    const pan = ctx.createStereoPanner(); pan.pan.value = e.pan || 0
    const node = f(ctx, pan, e.t, { gain: 1, ...e })
    node.connect(pan); pan.connect(bus)
    if (e.verb) node.connect(ctx.verb)
  }
  return ctx.startRendering()
}

// Final mix: score + sfx, with the 1 s breath at 125-126 and gentle ducking of the score under big effects.
export function mixdown(ctxRate, score, sfx, { mute = [[125.0, 126.0]], sfxGain = 0.42, scoreGain = 0.88, duration } = {}) {
  const n = Math.ceil(duration * ctxRate)
  const L = new Float32Array(n), Rr = new Float32Array(n)
  const sc = [score.getChannelData(0), score.getChannelData(score.numberOfChannels > 1 ? 1 : 0)]
  const fx = [sfx.getChannelData(0), sfx.getChannelData(1)]
  for (let i = 0; i < n; i++) {
    const t = i / ctxRate
    let g = scoreGain
    for (const [a, b] of mute) { if (t > a - 0.03 && t < b) g *= t < a ? (a - t) / 0.03 : 0 ; if (t >= b && t < b + 0.005) g *= (t - b) / 0.005 }
    const s0 = i < sc[0].length ? sc[0][i] : 0, s1 = i < sc[1].length ? sc[1][i] : 0
    const f0 = i < fx[0].length ? fx[0][i] : 0, f1 = i < fx[1].length ? fx[1][i] : 0
    L[i] = s0 * g + f0 * sfxGain; Rr[i] = s1 * g + f1 * sfxGain
  }
  // Master: +makeup gain into a smooth look-ahead peak limiter (no clipping), ceiling 0.89.
  const makeup = Math.pow(10, 4.5 / 20), ceil = 0.89, look = Math.round(0.004 * ctxRate)
  const rel = Math.exp(-1 / (0.12 * ctxRate))
  const need = new Float32Array(n)
  for (let i = 0; i < n; i++) { const p = Math.max(Math.abs(L[i]), Math.abs(Rr[i])) * makeup; need[i] = p > ceil ? ceil / p : 1 }
  // look-ahead minimum, then release smoothing
  const gmin = new Float32Array(n)
  let dq = []
  for (let i = n - 1; i >= 0; i--) { // sliding window min over [i, i+look]
    while (dq.length && need[dq[dq.length - 1]] >= need[i]) dq.pop()
    dq.push(i)
    while (dq[0] > i + look) dq.shift()
    gmin[i] = need[dq[0]]
  }
  const att = Math.exp(-1 / (0.001 * ctxRate))
  let g = 1
  for (let i = 0; i < n; i++) {
    const tgt = gmin[i]; g = tgt + (g - tgt) * (tgt < g ? att : rel)
    L[i] = Math.max(-ceil, Math.min(ceil, L[i] * makeup * g)); Rr[i] = Math.max(-ceil, Math.min(ceil, Rr[i] * makeup * g))
  }
  return [L, Rr]
}
export const SAMPLE_RATE = SR
