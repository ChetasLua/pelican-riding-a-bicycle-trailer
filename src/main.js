// Player + render API. Live: plays the whole film in real time, locked to the audio clock.
// ?render : exposes window.film for the headless encoder (tools/render.mjs).
import { Director } from './core/director.js'
import { DURATION, FPS, SHOTS, shotAt } from './timeline.js'
import { renderSfx, mixdown, SAMPLE_RATE } from './audio/sfx.js'
import { startRide } from './ride.js'

const q = new URLSearchParams(location.search)
const RENDER = q.has('render')
const W = +(q.get('w') || (RENDER ? 1920 : Math.min(1920, Math.round(innerWidth * devicePixelRatio))))
const H = Math.round(W * 9 / 16)
const canvas = document.getElementById('film')
const ui = document.getElementById('ui')
const say = (s) => { if (ui) ui.textContent = s }

const dir = new Director(canvas, W, H)
window.__dir = dir
let audio = null, mixL = null, mixR = null

async function buildAudio() {
  const ev = dir.events()
  const sfx = await renderSfx(ev, DURATION)
  let score
  const url = globalThis.__INLINE_SCORE || 'audio/score.mp3'
  try {
    let buf
    if (url.startsWith('data:')) { const b = atob(url.slice(url.indexOf(',') + 1)); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); buf = u.buffer }
    else buf = await (await fetch(url)).arrayBuffer()
    const oc = new OfflineAudioContext(2, SAMPLE_RATE * DURATION, SAMPLE_RATE)
    score = await oc.decodeAudioData(buf)
  } catch (e) { console.warn('score', e); score = new AudioBuffer({ length: SAMPLE_RATE, numberOfChannels: 2, sampleRate: SAMPLE_RATE }) }
  ;[mixL, mixR] = mixdown(SAMPLE_RATE, score, sfx, { duration: DURATION })
  return ev.length
}

function wav16(L, R, rate) {
  const n = L.length, buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf)
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 4, true)
  for (let i = 0, o = 44; i < n; i++, o += 4) { v.setInt16(o, Math.max(-1, Math.min(1, L[i])) * 32767, true); v.setInt16(o + 2, Math.max(-1, Math.min(1, R[i])) * 32767, true) }
  return new Uint8Array(buf)
}
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s) }

async function boot() {
  say('loading worlds…')
  const LAB = q.has('lab')
  if (q.has('ride')) { await dir.init(() => {}, ['ember']); const r = await startRide(dir, {}); window.__ride = r; setTimeout(() => (window.__READY = true), 2500); return }
  await dir.init((p, w) => say(`compiling worlds ${Math.round(p * 100)}% ${w}`), LAB ? [shotAt(+(q.get('t') || 0)).world] : null)
  if (LAB) { dir.frame(+(q.get('t') || 0), +(q.get('samples') || 1), 0.02); say(''); window.__READY = true; return }
  if (RENDER) {
    let encoder = null, chunks = [], wavBytes = null
    window.film = {
      shots: SHOTS,
      frame: (i, samples = 1, shutter = 0.5) => { dir.frame(i / FPS, samples, shutter / FPS); return true },
      async startEncode(bitrate = 16e6) {
        chunks = []
        encoder = new VideoEncoder({ output: (c) => { const u = new Uint8Array(c.byteLength); c.copyTo(u); chunks.push(u) }, error: (e) => { window.__ERR = String(e) } })
        encoder.configure({ codec: 'avc1.640033', width: W, height: H, bitrate, framerate: FPS, avc: { format: 'annexb' }, latencyMode: 'quality' })
        return true
      },
      async encodeFrame(i, samples, shutter) {
        dir.frame(i / FPS, samples, shutter / FPS)
        const vf = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / FPS), duration: Math.round(1e6 / FPS) })
        encoder.encode(vf, { keyFrame: i % (FPS * 2) === 0 }); vf.close()
        if (encoder.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 0))
        return true
      },
      async flush() { await encoder.flush(); return true },
      take() { const n = chunks.reduce((a, c) => a + c.length, 0); const u = new Uint8Array(n); let o = 0; for (const c of chunks) { u.set(c, o); o += c.length } chunks = []; return b64(u) },
      async audio() { const n = await buildAudio(); wavBytes = wav16(mixL, mixR, SAMPLE_RATE); return { events: n, bytes: wavBytes.length } },
      audioPart(k, size = 4 << 20) { return b64(wavBytes.subarray(k * size, (k + 1) * size)) },
    }
    window.__READY = true
    say('')
    return
  }
  const n = await buildAudio()
  say(`ready · click to play · space pause · ←/→ seek · F fullscreen · R ride the bike yourself`)
  const ac = new AudioContext({ sampleRate: SAMPLE_RATE })
  const buf = ac.createBuffer(2, mixL.length, SAMPLE_RATE); buf.copyToChannel(mixL, 0); buf.copyToChannel(mixR, 1)
  let src = null, startAt = 0, offset = +(q.get('t') || 0), playing = false
  const play = () => {
    if (playing) return
    src = ac.createBufferSource(); src.buffer = buf; src.connect(ac.destination)
    startAt = ac.currentTime - offset; src.start(0, offset); playing = true
    src.onended = () => { if (playing && ac.currentTime - startAt >= DURATION - 0.1) { playing = false; offset = 0 } }
  }
  const pause = () => { if (!playing) return; offset = ac.currentTime - startAt; src.stop(); playing = false }
  const seek = (t) => { const was = playing; pause(); offset = Math.max(0, Math.min(DURATION - 0.05, t)); if (was) play() }
  canvas.addEventListener('click', () => { ac.resume(); playing ? pause() : play() })
  addEventListener('keydown', (e) => {
    if (e.code === 'Space') { e.preventDefault(); ac.resume(); playing ? pause() : play() }
    if (e.code === 'ArrowRight') seek((playing ? ac.currentTime - startAt : offset) + 2)
    if (e.code === 'ArrowLeft') seek((playing ? ac.currentTime - startAt : offset) - 2)
    if (e.code === 'KeyF') document.documentElement.requestFullscreen?.()
    if (e.code === 'KeyR' && !riding) { pause(); say('RIDE MODE · Esc to return'); startRide(dir, { onExit: () => { riding = null; say('film · R to ride') } }).then((r) => (riding = r)); riding = true }
  })
  const bar = document.getElementById('bar')
  bar?.addEventListener('input', () => seek(+bar.value / 1000 * DURATION))
  let riding = null
  const loop = () => {
    if (riding) { requestAnimationFrame(loop); return }
    const t = playing ? ac.currentTime - startAt : offset
    dir.frame(t, 1, 0)
    if (!playing && t >= DURATION - 0.2) say('THE END · press R to ride the bike yourself')
    if (bar && document.activeElement !== bar) bar.value = String(Math.round(t / DURATION * 1000))
    requestAnimationFrame(loop)
  }
  loop()
  window.__READY = true
}
boot().catch((e) => { window.__ERR = String(e.stack || e); say('error: ' + e.message); console.error(e) })
