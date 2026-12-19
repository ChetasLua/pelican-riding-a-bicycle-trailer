// Headless film encoder (runs on the GPU box; works on the Mac for tiny tests).
// node tools/render.mjs <out-prefix> [first=0] [last=4320] [samples=6] [width=1920]
// Writes <out>.h264 (Annex-B) and, if AUDIO=1, <out>.wav (full mix). Mux separately with ffmpeg.
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, existsSync, rmSync, openSync, writeSync, closeSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { serve } from './serve.mjs'

const [out, first = '0', last = '4320', samples = '6', width = '1920'] = process.argv.slice(2)
if (!out) throw Error('usage: node tools/render.mjs <out-prefix> [first] [last] [samples] [width]')
const F0 = +first, F1 = +last, NS = +samples
const wait = (t) => new Promise((r) => setTimeout(r, t))
const server = await serve(0)
const port = server.address().port
const profile = mkdtempSync(join(tmpdir(), 'pel-render-'))
const linux = process.platform === 'linux'
const chromeBin = process.env.CHROME || (linux ? '/usr/bin/google-chrome' : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
const flags = ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-background-networking',
  '--ignore-gpu-blocklist', '--enable-gpu', '--disable-gpu-watchdog', '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
  '--autoplay-policy=no-user-gesture-required', '--user-data-dir=' + profile, '--remote-debugging-port=0', '--window-size=1920,1080',
  ...(linux ? ['--use-gl=angle', '--use-angle=gl-egl', '--no-sandbox', '--disable-dev-shm-usage'] : ['--use-angle=metal']), 'about:blank']
const chrome = spawn(chromeBin, flags, { stdio: ['ignore', 'ignore', 'pipe'] })
let ws
const stop = async (code) => { try { ws?.close() } catch {} ; chrome.kill(); server.close(); await wait(300); try { rmSync(profile, { recursive: true, force: true }) } catch {} ; process.exit(code) }
try {
  const active = join(profile, 'DevToolsActivePort')
  for (let n = 0; !existsSync(active) && n < 300; n++) await wait(100)
  const dport = Number(readFileSync(active, 'utf8').split('\n')[0])
  const tabs = await (await fetch('http://127.0.0.1:' + dport + '/json/list')).json()
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl)
  let id = 0; const pending = new Map()
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); clearTimeout(p.timer); pending.delete(m.id); p.cb(m) }
    if (m.method === 'Runtime.exceptionThrown') console.error('EXC', m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text)
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || process.env.VERBOSE)) console.error(m.params.type, m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 400))
  }
  await new Promise((r) => (ws.onopen = r))
  const call = (method, params = {}) => new Promise((res, rej) => { const i = ++id; const timer = setTimeout(() => { pending.delete(i); rej(Error(method + ' timeout')) }, 600000); pending.set(i, { timer, cb: (m) => (m.error ? rej(Error(JSON.stringify(m.error))) : res(m.result)) }); ws.send(JSON.stringify({ id: i, method, params })) })
  const run = async (expression) => { const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value }
  await call('Runtime.enable')
  await call('Page.navigate', { url: `http://127.0.0.1:${port}/index.html?render&w=${width}` })
  for (let i = 0; ; i++) {
    const s = await run('window.__ERR ? "ERR:" + window.__ERR : !!window.__READY').catch(() => false)
    if (s === true) break
    if (typeof s === 'string') throw Error(s)
    if (i > 3000) throw Error('page never became ready')
    await wait(100)
  }
  console.log('renderer:', await run(`(()=>{const gl=document.getElementById('film').getContext('webgl2');const e=gl.getExtension('WEBGL_debug_renderer_info');return e?gl.getParameter(e.UNMASKED_RENDERER_WEBGL):'?'})()`))
  if (process.env.AUDIO) {
    const info = await run('film.audio()')
    const fd = openSync(out + '.wav', 'w')
    for (let k = 0; k * (4 << 20) < info.bytes; k++) writeSync(fd, Buffer.from(await run(`film.audioPart(${k})`), 'base64'))
    closeSync(fd)
    console.log('audio', info)
  }
  if (F1 > F0) {
    await run('film.startEncode(' + (process.env.BITRATE || 18e6) + ')')
    const fd = openSync(out + '.h264', 'w')
    const t0 = Date.now()
    const BATCH = 6
    for (let f = F0; f < F1; f += BATCH) {
      const end = Math.min(F1, f + BATCH)
      await run(`(async()=>{for(let i=${f};i<${end};i++) await film.encodeFrame(i, ${NS}, 0.5); return true})()`)
      const b = await run('film.take()')
      if (b) writeSync(fd, Buffer.from(b, 'base64'))
      if ((end - F0) % 48 < BATCH) {
        const el = (Date.now() - t0) / 1000, done = end - F0, rate = done / el
        console.log(`frame ${end}/${F1}  ${rate.toFixed(2)} fps  eta ${((F1 - end) / rate / 60).toFixed(1)} min`)
      }
    }
    await run('film.flush()')
    const b = await run('film.take()'); if (b) writeSync(fd, Buffer.from(b, 'base64'))
    closeSync(fd)
    writeFileSync(out + '.done', String(Date.now()))
    console.log('done', out, ((Date.now() - t0) / 1000).toFixed(1) + ' s')
  }
  await stop(0)
} catch (e) { console.error(String(e.stack || e)); await stop(1) }
