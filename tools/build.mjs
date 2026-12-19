// Build one self-contained HTML: dist/pelican-riding-a-bicycle.html (three + film code + the silverscreen
// shaders/textures used by our worlds + font + score, all inlined).
import { build } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SHOTS } from '../src/timeline.js'
import { NOVA } from '../src/core/worlds.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const V = join(root, 'vendor/silverscreen')
const worlds = [...new Set(SHOTS.map((s) => s.world).filter(Boolean))]
const text = {}, bin = {}, img = {}
for (const w of worlds) text['films/' + w + '.glsl'] = readFileSync(join(V, 'films', w + '.glsl'), 'utf8')
if (worlds.some((w) => NOVA.includes(w))) for (const f of ['src/material.glsl', 'src/aerosol.glsl']) text[f] = readFileSync(join(V, f), 'utf8')
const all = Object.values(text).join('\n')
if (all.includes('airVolume')) bin['assets/mist.bin'] = readFileSync(join(V, 'assets/mist.bin')).toString('base64')
for (const k of ['geology', 'deciduous', 'evergreen']) if (all.includes(k)) img['assets/' + k + '.png'] = 'data:image/png;base64,' + readFileSync(join(V, 'assets', k + '.png')).toString('base64')
const font = 'data:font/woff2;base64,' + readFileSync(join(V, 'assets/instrument-serif-latin-400-normal.woff2')).toString('base64')
const score = 'data:audio/mpeg;base64,' + readFileSync(join(root, 'audio/score.mp3')).toString('base64')

const { outputFiles } = await build({ entryPoints: [join(root, 'src/main.js')], bundle: true, minify: true, write: false, format: 'esm', target: 'es2022', legalComments: 'inline' })
const js = outputFiles[0].text.replaceAll('</script', '<\\/script')
const boot = `globalThis.__INLINE=${JSON.stringify(text)};globalThis.__INLINE_IMG=${JSON.stringify(img)};globalThis.__INLINE_FONT=${JSON.stringify(font)};globalThis.__INLINE_SCORE=${JSON.stringify(score)};` +
  `globalThis.__INLINE_BIN=Object.fromEntries(Object.entries(${JSON.stringify(bin)}).map(([k,v])=>{const s=atob(v),u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return[k,u.buffer]}));`
let html = readFileSync(join(root, 'index.html'), 'utf8')
html = html.replace(/<script type="importmap">.*?<\/script>\n/s, '')
html = html.replace('<script type="module" src="/src/main.js"></script>', () => `<script>${boot}</script>\n<script type="module">${js}</script>`)
mkdirSync(join(root, 'dist'), { recursive: true })
const out = join(root, 'dist/pelican-riding-a-bicycle.html')
writeFileSync(out, html)
console.log(out, (html.length / 1e6).toFixed(1) + ' MB', 'worlds:', worlds.join(' '))
