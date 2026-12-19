// Static dev server: node tools/serve.mjs [port]. Serves the project root with COOP/COEP-free plain headers.
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.argv[2] || process.env.PORT || 8710)
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.glsl': 'text/plain', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.bin': 'application/octet-stream',
  '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.svg': 'image/svg+xml', '.css': 'text/css', '.mp4': 'video/mp4',
}
export function serve(p = port) {
  const server = createServer(async (req, res) => {
    try {
      let path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
      if (path.endsWith('/')) path += 'index.html'
      const file = normalize(join(root, path))
      if (!file.startsWith(root)) throw Error('outside')
      const s = await stat(file)
      if (!s.isFile()) throw Error('dir')
      res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' })
      res.end(await readFile(file))
    } catch {
      res.writeHead(404); res.end('not found')
    }
  })
  return new Promise((r) => server.listen(p, '127.0.0.1', () => r(server)))
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = await serve(port)
  console.log('serving', root, 'on http://127.0.0.1:' + s.address().port)
}
