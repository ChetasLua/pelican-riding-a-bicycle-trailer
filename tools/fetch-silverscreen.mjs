// Fetch the silverscreen landscapes at the pinned commit into vendor/silverscreen (not stored in this repo).
import { execFileSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const COMMIT = '276bd9c2fb7b8c3c2cb52f57c4482f10ab22a9e6'
const dest = join(dirname(fileURLToPath(import.meta.url)), '..', 'vendor', 'silverscreen')
if (existsSync(join(dest, 'films'))) { console.log('already present:', dest); process.exit(0) }
rmSync(dest, { recursive: true, force: true })
execFileSync('git', ['clone', '--quiet', 'https://github.com/gokayfem/silverscreen.git', dest], { stdio: 'inherit' })
execFileSync('git', ['-C', dest, 'checkout', '--quiet', COMMIT], { stdio: 'inherit' })
rmSync(join(dest, '.git'), { recursive: true, force: true })
console.log('silverscreen', COMMIT.slice(0, 7), '->', dest)
