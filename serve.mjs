import http from 'node:http'
import { readFile, access } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'

const root = fileURLToPath(new URL('./dist/', import.meta.url)),
  port = 42761
const origin = 'http://127.0.0.1:' + port
const types = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
  wasm: 'application/wasm',
}
await access(root + 'index.html')
function show() {
  console.log('坦克竞技场已就绪  ' + origin + '  ·  关闭本窗口或按 Ctrl+C 停止')
  if (process.argv.includes('--open') && process.platform === 'darwin')
    spawn('open', [origin], { stdio: 'ignore' }).unref()
}
const server = http.createServer(async (req, res) => {
  if (req.headers.host !== '127.0.0.1:' + port || !['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(403)
    res.end()
    return
  }
  const file = req.url.split('?')[0].slice(1) || 'index.html'
  if (!/^(?:index\.html|mark\.svg|assets\/[\w.-]+\.(?:js|css|wasm|svg))$/.test(file)) {
    res.writeHead(404)
    res.end()
    return
  }
  try {
    const body = await readFile(root + file)
    res.writeHead(200, {
      'Content-Type': types[file.split('.').pop()],
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache',
      'X-Arena': 'tank-ai-arena',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self'; worker-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    })
    res.end(body)
  } catch {
    res.writeHead(404)
    res.end()
  }
})
server.on('error', async (e) => {
  if (e.code === 'EADDRINUSE') {
    try {
      const other = await fetch(origin, { redirect: 'error', signal: AbortSignal.timeout(1500) })
      if (other.headers.get('X-Arena') === 'tank-ai-arena') {
        if ((await other.text()) !== (await readFile(root + 'index.html', 'utf8'))) {
          console.error('端口 42761 正在运行其他版本，请先停止旧服务。')
          process.exitCode = 1
          return
        }
        show()
        return
      }
    } catch {}
  }
  console.error('无法启动本地竞技场。请检查端口 ' + port + '。', e.message)
  process.exitCode = 1
})
server.listen(port, '127.0.0.1', show)
