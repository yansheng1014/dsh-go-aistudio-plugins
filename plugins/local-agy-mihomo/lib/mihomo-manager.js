import { execFile, spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
const BASE_DIR = path.join(DSH_HOME, 'agy-mihomo')
const BIN_PATH = path.join(BASE_DIR, 'bin', 'mihomo')
const CONFIG_PATH = path.join(BASE_DIR, 'config.yaml')
const SOURCE_PATH = path.join(BASE_DIR, 'source.yaml')
const META_PATH = path.join(BASE_DIR, 'meta.json')
const STATE_PATH = path.join(BASE_DIR, 'state.json')

const SELECT_GROUP = 'AGY代理'
const FALLBACK_GROUP = 'AGY故障转移'
const TEST_URL = 'http://www.gstatic.com/generate_204'
const INFO_NODE_RE = /套餐到期|距离下次重置|剩余流量|订阅更新|官网|过期|重置|流量|到期|公告/

function readJsonSafe(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch {
    return fallback
  }
}

function writeJsonSafe(filePath, data) {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), { mode: 0o600 })
  } catch {
    // ignore persistence errors
  }
}

export function classifyRegion(name) {
  if (/新加坡/.test(name)) return 'sg'
  if (/日本/.test(name)) return 'jp'
  if (/美国/.test(name)) return 'us'
  if (/香港/.test(name)) return 'hk'
  return 'other'
}

export function shortenNodeName(name, max = 14) {
  if (!name) return '—'
  const clean = name.replace(/\|.*$/, '').replace(/-晚高峰分流.*$/, '').replace(/-海外中转.*$/, '').trim()
  const base = clean || name
  return base.length > max ? `${base.slice(0, max - 1)}…` : base
}

function regionRank(name) {
  if (/新加坡/.test(name)) return 1
  if (/日本/.test(name)) return 2
  if (/美国/.test(name)) return 3
  if (/台湾/.test(name)) return 4
  if (/韩国|加拿大|英国|德国|法国/.test(name)) return 5
  if (/香港/.test(name)) return 9
  return 6
}

function extractNameFromBlock(blockText) {
  const mSingle = blockText.match(/(?:^|[{,\s])name:\s*'([^']+)'/m)
  if (mSingle) return mSingle[1].trim()
  const mDouble = blockText.match(/(?:^|[{,\s])name:\s*"([^"]+)"/m)
  if (mDouble) return mDouble[1].trim()
  const mPlain = blockText.match(/(?:^|[{,\s])name:\s*([^,\r\n}]+)/m)
  if (mPlain) return mPlain[1].trim()
  return ''
}

function buildMihomoConfigFromYaml(rawText, secret) {
  const lines = rawText.split(/\r?\n/)
  const pIdx = lines.findIndex((l) => /^proxies:\s*$/.test(l))
  if (pIdx < 0) {
    throw new Error('订阅内容中未找到 proxies 节点段落，请确认是 Clash / Mihomo 格式')
  }
  let endIdx = lines.length
  for (let i = pIdx + 1; i < lines.length; i++) {
    if (/^[a-zA-Z0-9_-]+:\s*/.test(lines[i])) {
      endIdx = i
      break
    }
  }
  const sectionLines = lines.slice(pIdx + 1, endIdx)
  // Group lines into individual proxy blocks (supports both inline and multi-line YAML)
  const blocks = []
  let current = []
  let itemIndent = null
  for (const line of sectionLines) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    const mItem = line.match(/^(\s*)-\s+/)
    if (mItem && (itemIndent === null || mItem[1].length <= itemIndent)) {
      if (current.length) blocks.push(current)
      itemIndent = mItem[1].length
      current = [line]
    } else if (current.length) {
      current.push(line)
    }
  }
  if (current.length) blocks.push(current)

  const allNames = []
  const realNodes = []
  const proxyYamlLines = []
  for (const blk of blocks) {
    const joined = blk.join('\n')
    const nodeName = extractNameFromBlock(joined)
    if (!nodeName) continue
    allNames.push(nodeName)
    proxyYamlLines.push(...blk)
    if (!INFO_NODE_RE.test(nodeName)) {
      realNodes.push(nodeName)
    }
  }

  if (realNodes.length === 0) {
    throw new Error('未解析出可用代理节点，请检查订阅内容')
  }

  const failoverNodes = [...realNodes].sort((a, b) => regionRank(a) - regionRank(b))
  const q = (s) => JSON.stringify(s)

  const configText = [
    'mixed-port: 17891',
    'allow-lan: false',
    'bind-address: 127.0.0.1',
    'mode: rule',
    'log-level: warning',
    'ipv6: false',
    'external-controller: 127.0.0.1:19090',
    `secret: ${q(secret)}`,
    'unified-delay: true',
    'tcp-concurrent: true',
    'keep-alive-idle: 600',
    'keep-alive-interval: 30',
    'find-process-mode: off',
    'dns:',
    '  enable: true',
    '  ipv6: false',
    '  enhanced-mode: redir-host',
    '  default-nameserver:',
    '    - 223.5.5.5',
    '    - 119.29.29.29',
    '  nameserver:',
    '    - https://223.5.5.5/dns-query',
    '    - https://doh.pub/dns-query',
    '  proxy-server-nameserver:',
    '    - https://223.5.5.5/dns-query',
    '    - https://doh.pub/dns-query',
    '    - 223.5.5.5',
    'proxies:',
    ...proxyYamlLines,
    'proxy-groups:',
    `  - name: ${q(SELECT_GROUP)}`,
    '    type: select',
    '    proxies:',
    `      - ${q(FALLBACK_GROUP)}`,
    ...failoverNodes.map((n) => `      - ${q(n)}`),
    `  - name: ${q(FALLBACK_GROUP)}`,
    '    type: fallback',
    `    url: ${q(TEST_URL)}`,
    '    interval: 180',
    '    timeout: 5000',
    '    lazy: true',
    '    proxies:',
    ...failoverNodes.map((n) => `      - ${q(n)}`),
    'rules:',
    '  - IP-CIDR,127.0.0.0/8,DIRECT,no-resolve',
    '  - IP-CIDR,10.0.0.0/8,DIRECT,no-resolve',
    '  - IP-CIDR,172.16.0.0/12,DIRECT,no-resolve',
    '  - IP-CIDR,192.168.0.0/16,DIRECT,no-resolve',
    `  - MATCH,${SELECT_GROUP}`,
    '',
  ].join('\n')

  return {
    configText,
    totalNodes: allNames.length,
    realNodes: failoverNodes,
  }
}

function validateConfigWithMihomo(filePath) {
  return new Promise((resolve, reject) => {
    execFile(BIN_PATH, ['-t', '-d', BASE_DIR, '-f', filePath], { timeout: 10_000 }, (err) => {
      if (err) {
        reject(new Error('新配置校验未通过，已保留原配置'))
      } else {
        resolve()
      }
    })
  })
}

function curlFetch(url, proxyUrl = null) {
  const args = [
    '-fsSL',
    '--max-time', '20',
    '-A', 'clash-verge/v2.0.0',
  ]
  if (proxyUrl) {
    args.push('-x', proxyUrl)
  } else {
    args.push('--noproxy', '*')
  }
  args.push(url)
  return new Promise((resolve, reject) => {
    execFile('curl', args, { maxBuffer: 10 * 1024 * 1024, timeout: 25_000 }, (err, stdout) => {
      if (err) {
        reject(new Error('拉取订阅失败'))
      } else {
        resolve(stdout)
      }
    })
  })
}

function parseStaticNodes() {
  try {
    const text = fs.readFileSync(CONFIG_PATH, 'utf8')
    const lines = text.split(/\r?\n/)
    const idx = lines.findIndex((l) => l.includes(`name: "${FALLBACK_GROUP}"`))
    if (idx < 0) return []
    const nodes = []
    let inProxies = false
    for (let i = idx + 1; i < lines.length; i++) {
      const line = lines[i]
      if (/^rules:/.test(line) || /^\s*-\s+name:/.test(line)) break
      if (/^\s+proxies:\s*$/.test(line)) {
        inProxies = true
        continue
      }
      if (inProxies) {
        const m = line.match(/^\s+-\s+(.+)$/)
        if (!m) break
        let raw = m[1].trim()
        if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
          try { raw = JSON.parse(raw) } catch { raw = raw.slice(1, -1) }
        }
        if (raw) nodes.push(raw)
      }
    }
    return nodes
  } catch {
    return []
  }
}

function waitPortOpen(port, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const sock = net.createConnection({ host: '127.0.0.1', port })
      sock.once('connect', () => {
        sock.destroy()
        resolve()
      })
      sock.once('error', () => {
        sock.destroy()
        if (Date.now() >= deadline) {
          reject(new Error('代理内核启动超时'))
        } else {
          setTimeout(attempt, 60)
        }
      })
    }
    attempt()
  })
}

export class MihomoManager {
  constructor() {
    this.meta = readJsonSafe(META_PATH, {
      secret: '',
      controller: 'http://127.0.0.1:19090',
      mihomoPort: 17891,
      entryPort: 17890,
    })
    this.state = {
      selected: FALLBACK_GROUP,
      idleMinutes: 0,
      autoWarmup: true,
      subscriptionUrl: '',
      lastSubUpdateAt: 0,
      ...readJsonSafe(STATE_PATH, {}),
    }
    this.proc = null
    this.startingPromise = null
    this.server = null
    this.serverListening = false
    this.activeConnections = 0
    this.lastActivityAt = 0
    this.lastError = ''
    this.lastTestAt = 0
    this.warmupState = 'idle'
    this.warmupDetail = ''
    this.staticNodes = parseStaticNodes()
    this.liveProxies = {}
    this.currentFailoverNow = ''
    this.currentSelectNow = this.state.selected || FALLBACK_GROUP
    this.delays = {}
    this.listeners = new Set()
    this.idleTimer = null
    this.disposed = false
  }

  subscribe(fn) {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  emitChange() {
    for (const fn of this.listeners) {
      try { fn() } catch { /* ignore */ }
    }
  }

  isRunning() {
    return Boolean(this.proc && this.proc.exitCode === null && !this.proc.killed)
  }

  touchActivity() {
    this.lastActivityAt = Date.now()
  }

  startProxyServer() {
    if (this.server || this.disposed) return
    const entryPort = this.meta.entryPort || 17890
    const server = net.createServer((client) => {
      this.handleClientConnection(client)
    })
    server.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE') {
        this.serverListening = true
      } else {
        this.lastError = `代理端口异常：${err?.message || '未知错误'}`
      }
      this.emitChange()
    })
    server.listen(entryPort, '127.0.0.1', () => {
      this.serverListening = true
      this.emitChange()
    })
    server.unref()
    this.server = server

    this.idleTimer = setInterval(() => {
      this.checkIdleSleep()
    }, 30_000)
    this.idleTimer.unref()
  }

  async handleClientConnection(client) {
    client.pause()
    this.activeConnections += 1
    this.touchActivity()
    let closed = false
    const onDone = () => {
      if (closed) return
      closed = true
      this.activeConnections = Math.max(0, this.activeConnections - 1)
      this.touchActivity()
    }
    client.once('close', onDone)
    client.once('error', onDone)

    try {
      await this.ensureRunning()
      const upstream = net.createConnection({
        host: '127.0.0.1',
        port: this.meta.mihomoPort || 17891,
      })
      let lastTouch = Date.now()
      const throttledTouch = () => {
        const now = Date.now()
        if (now - lastTouch > 1000) {
          lastTouch = now
          this.touchActivity()
        }
      }
      upstream.once('connect', () => {
        client.pipe(upstream)
        upstream.pipe(client)
        client.on('data', throttledTouch)
        upstream.on('data', throttledTouch)
        client.resume()
      })
      upstream.on('error', () => {
        client.destroy()
      })
      client.on('error', () => {
        upstream.destroy()
      })
      client.once('close', () => {
        if (!upstream.destroyed) upstream.destroy()
      })
      upstream.once('close', () => {
        if (!client.destroyed) client.destroy()
      })
    } catch {
      client.destroy()
    }
  }

  setIdleMinutes(minutes) {
    const val = Number(minutes)
    this.state.idleMinutes = Number.isFinite(val) && val > 0 ? Math.max(5, Math.round(val)) : 0
    writeJsonSafe(STATE_PATH, this.state)
    this.touchActivity()
    this.emitChange()
  }

  setAutoWarmup(enabled) {
    this.state.autoWarmup = Boolean(enabled)
    writeJsonSafe(STATE_PATH, this.state)
    this.emitChange()
  }

  setWarmupStatus(state, detail = '') {
    this.warmupState = state
    this.warmupDetail = detail
    this.emitChange()
  }

  checkIdleSleep() {
    const idleMinutes = Number(this.state.idleMinutes) || 0
    if (idleMinutes <= 0) return
    if (!this.isRunning() || this.activeConnections > 0) return
    const idleMs = Math.max(3, idleMinutes) * 60_000
    if (this.lastActivityAt > 0 && Date.now() - this.lastActivityAt >= idleMs) {
      this.stopMihomo()
    }
  }

  controllerRequest(method, reqPath, body = null, timeoutMs = 8000) {
    const url = new URL(this.meta.controller || 'http://127.0.0.1:19090')
    const payload = body == null ? null : Buffer.from(JSON.stringify(body), 'utf8')
    return new Promise((resolve, reject) => {
      const headers = {}
      if (this.meta.secret) headers.Authorization = `Bearer ${this.meta.secret}`
      if (payload) {
        headers['Content-Type'] = 'application/json'
        headers['Content-Length'] = String(payload.length)
      }
      const req = http.request({
        host: url.hostname,
        port: Number(url.port) || 19090,
        path: reqPath,
        method,
        headers,
        timeout: timeoutMs,
      }, (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8')
          let json = null
          try { json = raw ? JSON.parse(raw) : null } catch { json = null }
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            resolve(json)
          } else {
            reject(new Error(json?.message || `内核接口返回 ${res.statusCode}`))
          }
        })
      })
      req.on('timeout', () => {
        req.destroy(new Error('内核接口请求超时'))
      })
      req.on('error', reject)
      if (payload) req.write(payload)
      req.end()
    })
  }

  async ensureRunning() {
    if (this.disposed) throw new Error('插件已停用')
    if (this.isRunning()) {
      this.touchActivity()
      return
    }
    if (this.startingPromise) return this.startingPromise

    this.startingPromise = (async () => {
      if (!fs.existsSync(BIN_PATH)) {
        this.lastError = '未找到 mihomo 可执行文件'
        this.emitChange()
        throw new Error(this.lastError)
      }
      if (!fs.existsSync(CONFIG_PATH)) {
        this.lastError = '未找到代理配置文件'
        this.emitChange()
        throw new Error(this.lastError)
      }

      this.meta = readJsonSafe(META_PATH, this.meta)
      this.lastError = ''
      const child = spawn(BIN_PATH, ['-d', BASE_DIR, '-f', CONFIG_PATH], {
        stdio: ['ignore', 'ignore', 'pipe'],
        env: { PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin', HOME: os.homedir() },
      })
      this.proc = child
      this.touchActivity()
      this.emitChange()

      let stderrTail = ''
      child.stderr?.on('data', (buf) => {
        stderrTail = (stderrTail + buf.toString('utf8')).slice(-400)
      })
      child.once('exit', (code, sig) => {
        if (this.proc === child) {
          this.proc = null
          if (code && code !== 0 && !sig) {
            this.lastError = stderrTail.trim() ? '代理内核异常退出' : `代理内核退出（${code}）`
          }
          this.emitChange()
        }
      })

      await waitPortOpen(this.meta.mihomoPort || 17891, 8000)

      const desired = this.state.selected || FALLBACK_GROUP
      if (desired && desired !== FALLBACK_GROUP) {
        try {
          await this.controllerRequest('PUT', `/proxies/${encodeURIComponent(SELECT_GROUP)}`, { name: desired })
        } catch {
          // fallback to auto failover if node no longer exists
        }
      }
      await this.refreshProxies().catch(() => {})
      this.emitChange()
    })()

    try {
      await this.startingPromise
    } finally {
      this.startingPromise = null
    }
  }

  stopMihomo() {
    const child = this.proc
    if (!child) return
    this.proc = null
    try {
      child.kill('SIGTERM')
      const killTimer = setTimeout(() => {
        try {
          if (child.exitCode === null) child.kill('SIGKILL')
        } catch { /* ignore */ }
      }, 2000)
      killTimer.unref()
    } catch { /* ignore */ }
    this.emitChange()
  }

  async refreshProxies() {
    if (!this.isRunning()) return
    const res = await this.controllerRequest('GET', '/proxies', null, 5000)
    const proxies = res?.proxies || {}
    this.liveProxies = proxies
    const sel = proxies[SELECT_GROUP]
    const fb = proxies[FALLBACK_GROUP]
    if (sel?.now) this.currentSelectNow = sel.now
    if (fb?.now) this.currentFailoverNow = fb.now
    for (const [name, info] of Object.entries(proxies)) {
      const hist = info?.history
      if (Array.isArray(hist) && hist.length > 0) {
        const latest = hist[hist.length - 1]
        if (typeof latest?.delay === 'number') {
          this.delays[name] = latest.delay
        }
      }
    }
    this.emitChange()
  }

  async selectNode(targetName) {
    await this.ensureRunning()
    await this.controllerRequest('PUT', `/proxies/${encodeURIComponent(SELECT_GROUP)}`, { name: targetName }, 5000)
    this.state.selected = targetName
    this.currentSelectNow = targetName
    writeJsonSafe(STATE_PATH, this.state)
    await this.refreshProxies().catch(() => {})
    this.touchActivity()
    this.emitChange()
  }

  async testAllDelays() {
    await this.ensureRunning()
    const q = new URLSearchParams({ url: TEST_URL, timeout: '5000' })
    const res = await this.controllerRequest(
      'GET',
      `/group/${encodeURIComponent(FALLBACK_GROUP)}/delay?${q.toString()}`,
      null,
      20_000,
    )
    const allNames = this.liveProxies[FALLBACK_GROUP]?.all?.length
      ? this.liveProxies[FALLBACK_GROUP].all
      : this.staticNodes
    for (const name of allNames) {
      this.delays[name] = 0
    }
    if (res && typeof res === 'object') {
      for (const [name, delay] of Object.entries(res)) {
        if (typeof delay === 'number') this.delays[name] = delay
      }
    }
    this.lastTestAt = Date.now()
    await this.refreshProxies().catch(() => {})
    this.touchActivity()
    this.emitChange()
    return Object.keys(res || {}).length
  }

  async applyRawConfig(rawText) {
    const secret = this.meta.secret || crypto.randomBytes(16).toString('hex')
    const built = buildMihomoConfigFromYaml(rawText, secret)
    const tmpPath = path.join(BASE_DIR, `config.tmp.${Date.now()}.yaml`)
    try {
      fs.writeFileSync(tmpPath, built.configText, { mode: 0o600 })
      await validateConfigWithMihomo(tmpPath)
      fs.renameSync(tmpPath, CONFIG_PATH)
      fs.writeFileSync(SOURCE_PATH, rawText, { mode: 0o600 })
    } catch (err) {
      try { fs.unlinkSync(tmpPath) } catch { /* ignore */ }
      throw err
    }

    this.meta.secret = secret
    this.meta.totalNodes = built.totalNodes
    this.meta.realNodes = built.realNodes.length
    writeJsonSafe(META_PATH, this.meta)

    this.staticNodes = built.realNodes
    this.delays = {}
    this.state.lastSubUpdateAt = Date.now()
    if (this.state.selected !== FALLBACK_GROUP && !built.realNodes.includes(this.state.selected)) {
      this.state.selected = FALLBACK_GROUP
      this.currentSelectNow = FALLBACK_GROUP
    }
    writeJsonSafe(STATE_PATH, this.state)

    if (this.isRunning()) {
      await this.controllerRequest('PUT', '/configs?force=true', { path: CONFIG_PATH }, 10_000)
      if (this.state.selected && this.state.selected !== FALLBACK_GROUP) {
        await this.controllerRequest(
          'PUT',
          `/proxies/${encodeURIComponent(SELECT_GROUP)}`,
          { name: this.state.selected },
          5000,
        ).catch(() => {})
      }
      await this.refreshProxies().catch(() => {})
    }
    this.emitChange()
    return built.realNodes.length
  }

  async updateFromUrl(maybeUrl) {
    const trimmed = typeof maybeUrl === 'string' ? maybeUrl.trim() : ''
    const url = trimmed || (this.state.subscriptionUrl || '').trim()
    if (!url) {
      throw new Error('请先填写订阅链接')
    }
    let parsed
    try {
      parsed = new URL(url)
    } catch {
      throw new Error('订阅链接格式不正确')
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('仅支持 http 或 https 订阅链接')
    }

    // Save URL first so user doesn't have to re-enter on retry
    if (trimmed) {
      this.state.subscriptionUrl = trimmed
      writeJsonSafe(STATE_PATH, this.state)
    }

    let rawText = ''
    let viaProxy = false
    try {
      rawText = await curlFetch(url, null)
    } catch {
      // Fallback: wake local mihomo and fetch subscription through proxy
      await this.ensureRunning()
      viaProxy = true
      rawText = await curlFetch(url, `http://127.0.0.1:${this.meta.entryPort || 17890}`)
    }

    const count = await this.applyRawConfig(rawText)
    return { count, viaProxy }
  }

  getEffectiveNode() {
    if (this.currentSelectNow === FALLBACK_GROUP) {
      return this.currentFailoverNow || this.staticNodes[0] || FALLBACK_GROUP
    }
    return this.currentSelectNow || this.staticNodes[0] || FALLBACK_GROUP
  }

  getSnapshot() {
    const running = this.isRunning()
    const starting = Boolean(this.startingPromise)
    const isFailover = (this.currentSelectNow || this.state.selected) === FALLBACK_GROUP
    const effectiveNode = this.getEffectiveNode()
    const currentDelay = this.delays[effectiveNode]
    const idleMinutes = Number(this.state.idleMinutes) || 0
    const idleLeftMin = idleMinutes > 0 && running && this.lastActivityAt
      ? Math.max(0, Math.ceil((idleMinutes * 60_000 - (Date.now() - this.lastActivityAt)) / 60_000))
      : null

    const nodeNames = this.liveProxies[FALLBACK_GROUP]?.all?.length
      ? this.liveProxies[FALLBACK_GROUP].all
      : this.staticNodes

    const nodes = nodeNames.map((name) => {
      const info = this.liveProxies[name]
      const delay = this.delays[name]
      return {
        name,
        type: info?.type || '',
        delay: typeof delay === 'number' ? delay : null,
        region: classifyRegion(name),
        active: name === effectiveNode,
      }
    })

    return {
      running,
      starting,
      serverListening: this.serverListening,
      entryPort: this.meta.entryPort || 17890,
      activeConnections: this.activeConnections,
      idleMinutes,
      idleLeftMin,
      isFailover,
      selected: this.currentSelectNow || this.state.selected || FALLBACK_GROUP,
      effectiveNode,
      currentDelay: typeof currentDelay === 'number' ? currentDelay : null,
      lastTestAt: this.lastTestAt,
      lastError: this.lastError,
      hasSubscriptionUrl: Boolean(this.state.subscriptionUrl),
      lastSubUpdateAt: this.state.lastSubUpdateAt || 0,
      autoWarmup: this.state.autoWarmup !== false,
      warmupState: this.warmupState,
      warmupDetail: this.warmupDetail,
      nodes,
    }
  }

  dispose() {
    this.disposed = true
    if (this.idleTimer) {
      clearInterval(this.idleTimer)
      this.idleTimer = null
    }
    this.stopMihomo()
    if (this.server) {
      try { this.server.close() } catch { /* ignore */ }
      this.server = null
    }
    this.listeners.clear()
  }
}

let sharedManager = null

export function getSharedManager() {
  if (!sharedManager || sharedManager.disposed) {
    sharedManager = new MihomoManager()
  }
  return sharedManager
}

export { FALLBACK_GROUP, SELECT_GROUP, TEST_URL }
