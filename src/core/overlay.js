// 2D overlay drawn per frame on a 1920x1080 canvas: story cards, the typed prompt, the title.
import * as THREE from 'three'
import { CARDS } from '../timeline.js'
import { VENDOR } from './backdrop.js'

export const SERIF = '"Instrument Serif", Georgia, serif'
export const MONO = '"DejaVu Sans Mono", Menlo, "Liberation Mono", monospace'

export async function loadFonts() {
  const src = globalThis.__INLINE_FONT || VENDOR + 'assets/instrument-serif-latin-400-normal.woff2'
  try {
    const f = new FontFace('Instrument Serif', `url(${src})`)
    await f.load(); document.fonts.add(f)
  } catch (e) { console.warn('font', e) }
}

const ease = (x) => x * x * (3 - 2 * x)
const clamp01 = (x) => Math.max(0, Math.min(1, x))

export class Overlay {
  constructor() {
    this.canvas = document.createElement('canvas')
    this.canvas.width = 1920; this.canvas.height = 1080
    this.g = this.canvas.getContext('2d')
    this.texture = new THREE.CanvasTexture(this.canvas)
    this.texture.colorSpace = THREE.NoColorSpace
    this.texture.minFilter = THREE.LinearFilter
    this.texture.generateMipmaps = false
    this.texture.flipY = false
  }
  begin() { this.g.clearRect(0, 0, 1920, 1080) }
  end() { this.texture.needsUpdate = true }
  // Story card: spaced serif capitals with a slow push and soft fade.
  card(text, k, opts = {}) {
    const g = this.g
    const a = opts.alpha ?? 1
    const size = opts.size || 72
    g.save()
    // soft dark band behind the words so they read over busy backdrops
    const y0 = opts.y ?? 540
    const band = g.createLinearGradient(0, y0 - 120, 0, y0 + 120)
    band.addColorStop(0, 'rgba(0,0,0,0)'); band.addColorStop(0.5, `rgba(0,0,0,${0.42 * a})`); band.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = band; g.fillRect(0, y0 - 120, 1920, 240)
    g.translate(960, y0)
    const s = 1 + 0.035 * k
    g.scale(s, s)
    g.font = `${size}px ${SERIF}`
    g.letterSpacing = `${Math.round(size * 0.32)}px`
    g.textAlign = 'center'; g.textBaseline = 'middle'
    g.shadowColor = `rgba(0,0,0,${0.8 * a})`; g.shadowBlur = 14
    g.fillStyle = `rgba(245,240,232,${a})`
    g.fillText(text, size * 0.16, 0)
    g.shadowColor = `rgba(255,230,190,${0.45 * a})`; g.shadowBlur = 30
    g.fillText(text, size * 0.16, 0)
    g.restore()
  }
  cards(t, overPicture = false) {
    for (const c of CARDS) {
      if (t < c.t0 || t > c.t1) continue
      const d = c.t1 - c.t0
      const a = Math.min(clamp01((t - c.t0) / 0.25), clamp01((c.t1 - t) / 0.3))
      this.card(c.text, (t - c.t0) / d, { alpha: ease(a), y: overPicture ? 862 : 540 })
    }
  }
  // The prompt as typed into a terminal. chars = how many characters shown; cursor blinks at 2 Hz.
  prompt(text, chars, t, opts = {}) {
    const g = this.g
    const size = opts.size || 44
    g.save()
    g.font = `${size}px ${MONO}`
    g.textBaseline = 'middle'
    const shown = text.slice(0, Math.max(0, Math.floor(chars)))
    const full = g.measureText(text).width
    const x0 = opts.x ?? 960 - full / 2
    const y = opts.y ?? 540
    const glow = opts.glow ?? 1
    if (opts.prefix !== false) {
      g.fillStyle = `rgba(120,255,170,${0.85 * (opts.alpha ?? 1)})`
      g.fillText('>', x0 - size * 1.1, y)
    }
    g.shadowColor = opts.shadow || 'rgba(160,255,200,0.6)'; g.shadowBlur = 18 * glow
    g.fillStyle = opts.color || `rgba(225,255,235,${opts.alpha ?? 1})`
    g.fillText(shown, x0, y)
    const w = g.measureText(shown).width
    if (opts.cursor !== false && (Math.floor(t * 2.2) % 2 === 0 || opts.solidCursor)) {
      g.fillRect(x0 + w + 4, y - size * 0.55, size * 0.55, size * 1.1)
    }
    g.restore()
    return { x0, w, full }
  }
  // Giant sky prompt (S07 / retype scenes): letters slam in with scale and chromatic split.
  skyPrompt(text, k, opts = {}) {
    const g = this.g
    const size = opts.size || 92
    g.save()
    g.translate(960, opts.y ?? 300)
    const s = (opts.scale ?? 1) * (1.25 - 0.25 * ease(clamp01(k * 3)))
    g.scale(s, s)
    g.font = `${size}px ${MONO}`
    g.textAlign = 'center'; g.textBaseline = 'middle'
    const a = opts.alpha ?? 1
    g.globalCompositeOperation = 'lighter'
    const off = (opts.split ?? 6) * (1 - ease(clamp01(k * 2)))
    g.fillStyle = `rgba(255,60,40,${0.5 * a})`; g.fillText(text, -off, 0)
    g.fillStyle = `rgba(40,120,255,${0.5 * a})`; g.fillText(text, off, 0)
    g.shadowColor = 'rgba(255,240,210,0.9)'; g.shadowBlur = 40
    g.fillStyle = `rgba(255,250,240,${0.9 * a})`; g.fillText(text, 0, 0)
    g.restore()
  }
  // Version counter HUD for the attempts montage.
  hud(text, alpha = 1) {
    const g = this.g
    g.save()
    g.font = `30px ${MONO}`
    g.fillStyle = `rgba(255,255,255,${0.75 * alpha})`
    g.fillText(text, 150, 190)
    g.restore()
  }
  // Main title: metal capitals with fake extrusion and a light sweep.
  title(k, t) {
    const g = this.g
    const a = clamp01(k * 4) * clamp01((1 - k) * 6)
    g.save()
    g.translate(960, 500)
    const s = 1.08 - 0.08 * ease(clamp01(k * 1.5))
    g.scale(s, s)
    g.textAlign = 'center'; g.textBaseline = 'middle'
    g.font = `230px ${SERIF}`
    g.letterSpacing = '38px'
    for (let i = 12; i > 0; i--) { // extrusion
      g.fillStyle = `rgba(${40 + i * 4},${30 + i * 3},${22 + i * 2},${a})`
      g.fillText('PELICAN', 19, i * 1.6)
    }
    const grad = g.createLinearGradient(0, -110, 0, 110)
    grad.addColorStop(0, `rgba(255,248,230,${a})`); grad.addColorStop(0.45, `rgba(214,190,150,${a})`)
    grad.addColorStop(0.55, `rgba(120,96,70,${a})`); grad.addColorStop(1, `rgba(236,214,170,${a})`)
    g.fillStyle = grad
    g.shadowColor = `rgba(255,200,130,${0.5 * a})`; g.shadowBlur = 50
    g.fillText('PELICAN', 19, 0)
    g.shadowBlur = 0
    // light sweep
    const sx = -900 + 2000 * clamp01((k - 0.1) / 0.6)
    const sw = g.createLinearGradient(sx - 160, 0, sx + 160, 0)
    sw.addColorStop(0, 'rgba(255,255,255,0)'); sw.addColorStop(0.5, `rgba(255,255,255,${0.85 * a})`); sw.addColorStop(1, 'rgba(255,255,255,0)')
    g.globalCompositeOperation = 'source-atop'
    g.fillStyle = sw; g.fillRect(-1000, -140, 2000, 280)
    g.globalCompositeOperation = 'source-over'
    g.font = `64px ${SERIF}`
    g.letterSpacing = '30px'
    g.fillStyle = `rgba(236,226,206,${a * clamp01((k - 0.12) * 5)})`
    g.fillText('RIDING A BICYCLE', 15, 190)
    g.restore()
  }
}
