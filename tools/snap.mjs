// Headless screenshot of a lab page on this Mac's GPU (light QA only: small sizes, few frames).
// node tools/snap.mjs <path-under-root?query> <out.png|out.jpg> [width=1280] [height=720] [js-to-eval-before-shot]
// The page must set window.__READY = true when it has drawn (or window.__ERR = 'message' on failure).
// One capture at a time across all agents: a lock file in /tmp serialises them.
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync, openSync, closeSync, unlinkSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { serve } from './serve.mjs'

const [path, out, W = '1280', H = '720', pre = ''] = process.argv.slice(2)
if (!path || !out) throw Error('usage: node tools/snap.mjs <path> <out> [w] [h] [js]')
const wait = (t) => new Promise((r) => setTimeout(r, t))
const lock = join(tmpdir(), 'pelican-snap.lock')
for (let i = 0; ; i++) {
  try { closeSync(openSync(lock, 'wx')); writeFileSync(lock, String(process.pid)); break } catch {
    try { const pid = Number(readFileSync(lock, 'utf8')); process.kill(pid, 0); if (Date.now() - statSync(lock).mtimeMs > 240000) throw 0 } catch { try { unlinkSync(lock) } catch {} }
    await wait(500)
  }
}
const server = await serve(0)
const port = server.address().port
const profile = mkdtempSync(join(tmpdir(), 'pel-snap-'))
const chromeBin = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const chrome = spawn(chromeBin, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-background-networking',
  '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required',
  '--user-data-dir=' + profile, '--remote-debugging-port=0', '--window-size=' + W + ',' + H, 'about:blank'], { stdio: 'ignore' })
let ws
const done = async (code) => {
  try { ws?.close() } catch {}
  chrome.kill(); server.close(); await wait(300)
  try { rmSync(profile, { recursive: true, force: true }) } catch {}
  try { unlinkSync(lock) } catch {}
  process.exit(code)
}
const timer = setTimeout(() => { console.error('snap timeout'); done(2) }, 180000)
try {
  const active = join(profile, 'DevToolsActivePort')
  for (let n = 0; !existsSync(active) && n < 200; n++) await wait(60)
  const dport = Number(readFileSync(active, 'utf8').split('\n')[0])
  const tabs = await (await fetch('http://127.0.0.1:' + dport + '/json/list')).json()
  ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl)
  let id = 0; const pending = new Map(); const logs = []
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) }
    if (m.method === 'Runtime.consoleAPICalled') logs.push(m.params.type + ': ' + m.params.args.map((a) => a.value ?? a.description).join(' '))
    if (m.method === 'Runtime.exceptionThrown') logs.push('EXC: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text))
  }
  await new Promise((r) => (ws.onopen = r))
  const call = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, (m) => (m.error ? rej(Error(JSON.stringify(m.error))) : res(m.result))); ws.send(JSON.stringify({ id: i, method, params })) })
  const run = async (expression) => { const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value }
  await call('Runtime.enable')
  await call('Emulation.setDeviceMetricsOverride', { width: +W, height: +H, deviceScaleFactor: 1, mobile: false })
  await call('Page.navigate', { url: 'http://127.0.0.1:' + port + '/' + path.replace(/^\//, '') })
  for (let i = 0; i < 1500; i++) {
    const s = await run('window.__ERR ? "ERR:" + window.__ERR : !!window.__READY').catch(() => false)
    if (s === true) break
    if (typeof s === 'string') throw Error(s)
    await wait(100)
  }
  if (pre) console.log('eval:', JSON.stringify(await run(pre)))
  const fmt = out.endsWith('.png') ? 'png' : 'jpeg'
  const shot = await call('Page.captureScreenshot', { format: fmt, quality: 88 })
  writeFileSync(out, Buffer.from(shot.data, 'base64'))
  console.log('wrote', out)
  if (logs.length) console.log(logs.slice(-30).join('\n'))
  clearTimeout(timer); await done(0)
} catch (e) {
  console.error(String(e)); clearTimeout(timer); await done(1)
}
