import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const name = 'local-aistudio2api'

const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
const CTL = path.join(DSH_HOME, 'aistudio2api', 'ctl.sh')
const PIN_FILE = path.join(DSH_HOME, 'aistudio2api', 'pinned-node.txt')
const META_FILE = path.join(DSH_HOME, 'agy-mihomo', 'meta.json')
const STATE_FILE = path.join(DSH_HOME, 'agy-mihomo', 'state.json')
const API_URL = process.env.AISTUDIO2API_URL || 'http://127.0.0.1:2048'
const GROUP = 'AGY代理'

const mainEmitters = new Set()
const nodeEmitters = new Set()

function readMeta() {
  try {
    return JSON.parse(readFileSync(META_FILE, 'utf8'))
  } catch {
    return null
  }
}

function readPinnedNode() {
  try {
    return readFileSync(PIN_FILE, 'utf8').trim()
  } catch {
    return ''
  }
}

async function fetchMihomoGroup() {
  const meta = readMeta()
  if (!meta?.controller || !meta?.secret) return null
  try {
    const res = await fetch(`${meta.controller.replace(/\/$/, '')}/proxies/${encodeURIComponent(GROUP)}`, {
      headers: { Authorization: `Bearer ${meta.secret}` },
      signal: AbortSignal.timeout(2500),
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}

async function selectMihomoNode(nodeName) {
  const meta = readMeta()
  if (!meta?.controller || !meta?.secret) {
    throw new Error('未找到 agy-mihomo 配置')
  }
  const res = await fetch(`${meta.controller.replace(/\/$/, '')}/proxies/${encodeURIComponent(GROUP)}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${meta.secret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ name: nodeName }),
    signal: AbortSignal.timeout(3000),
  })
  if (!res.ok) {
    throw new Error(`切换失败（HTTP ${res.status}）`)
  }
  writeFileSync(PIN_FILE, `${nodeName}\n`, 'utf8')
  try {
    if (existsSync(STATE_FILE)) {
      const st = JSON.parse(readFileSync(STATE_FILE, 'utf8'))
      st.selected = nodeName
      writeFileSync(STATE_FILE, `${JSON.stringify(st, null, 2)}\n`, 'utf8')
    }
  } catch {}
}

function readServiceSync() {
  try {
    const out = execFileSync(CTL, ['status'], { encoding: 'utf8', timeout: 2500 }).trim()
    return JSON.parse(out)
  } catch {
    return { running: false, pid: '', rssMb: '0', proxyUp: false, apiUp: false }
  }
}

async function buildMainData() {
  const s = readServiceSync()
  const running = Boolean(s.running)
  const proxyUp = Boolean(s.proxyUp)
  const group = proxyUp ? await fetchMihomoGroup() : null
  const pinned = readPinnedNode()
  const activeNode = group?.now || pinned || 'AGY故障转移'
  const nodeLabel = activeNode === 'AGY故障转移'
    ? 'AGY故障转移（自动）'
    : `${activeNode}（已固定）`

  return {
    running,
    statusText: running ? '运行中' : '已关闭',
    memText: running ? `PID ${s.pid} · 内存 ${s.rssMb} MB` : '未占内存与电量',
    apiUrl: API_URL,
    proxyText: proxyUp ? 'agy-mihomo 17891 在线' : 'agy-mihomo 休眠（需唤醒）',
    nodeLabel,
    hint: running
      ? '点上方链接或「复制地址」后，在浏览器打开即可管理账户；不用时点「关闭服务」省电。'
      : '点「开启服务」启动本地 API；建议先点「固定节点」选一个固定地区节点以降低风控。',
  }
}

async function buildNodesData() {
  const group = await fetchMihomoGroup()
  const pinned = readPinnedNode()
  const current = group?.now || pinned || 'AGY故障转移'
  const all = Array.isArray(group?.all) ? group.all : []
  const filtered = all.filter((n) => !/套餐到期|距离下次重置|剩余流量/.test(n))
  const list = filtered.slice(0, 50).map((node) => {
    const isCurrent = node === current
    const isAuto = node === 'AGY故障转移'
    return {
      title: node,
      subtitle: isAuto ? '自动故障转移（可能切换地区）' : (isCurrent ? '当前固定节点' : '点此固定为出口节点'),
      trailing: isCurrent ? '当前' : '',
      icon: isAuto ? 'refresh' : (isCurrent ? 'check' : 'globe'),
      tone: isCurrent ? 'good' : undefined,
      action: { id: 'pick-node', args: { node } },
    }
  })

  return {
    currentNode: current,
    countText: group ? `共 ${filtered.length} 个可选节点（展示前 ${list.length} 个）` : 'agy-mihomo 当前未在线，无法读取节点',
    nodes: list,
  }
}

async function broadcastMain() {
  const data = await buildMainData()
  for (const emit of mainEmitters) {
    try { emit(data) } catch {}
  }
  return data
}

async function broadcastNodes() {
  const data = await buildNodesData()
  for (const emit of nodeEmitters) {
    try { emit(data) } catch {}
  }
  return data
}

export function apply(ctx) {
  ctx.on('dispose', () => {
    try {
      execFileSync(CTL, ['stop'], { encoding: 'utf8', timeout: 3000 })
    } catch {}
  })

  ctx.inject(['dshGo'], (ctx) => {
    ctx.dshGo.on('open-switch', () => ({ open: 'panel:aistudio-panel' }))

    ctx.dshGo.panel('aistudio-panel', {
      view: () => {
        const { running } = readServiceSync()
        return {
          type: 'stack',
          title: 'AIStudio2API 本地服务',
          children: [
            {
              type: 'metric',
              label: '服务状态',
              value: { $: 'data.statusText' },
              tone: running ? 'good' : 'info',
              caption: { $: 'data.memText' },
            },
            {
              type: 'list',
              items: [
                {
                  title: API_URL,
                  subtitle: '点此直接复制 API / 管理后台地址',
                  trailing: '复制',
                  icon: 'copy',
                  action: 'copy-url',
                },
                {
                  title: { $: 'data.nodeLabel' },
                  subtitle: '点此固定 mihomo 出口节点',
                  trailing: '切换',
                  icon: 'globe',
                  action: 'open-nodes',
                },
              ],
            },
            {
              type: 'keyValue',
              items: [
                { label: 'WAA 后端', value: 'SpiderMonkey（Worker=0 按需）' },
                { label: '代理复用', value: { $: 'data.proxyText' } },
              ],
            },
            {
              type: 'actions',
              items: running
                ? [
                    { label: '关闭服务', action: 'stop', icon: 'stop', style: 'primary' },
                    { label: '重启服务', action: 'restart', icon: 'restart', style: 'plain' },
                    { label: '固定节点', action: 'open-nodes', icon: 'globe', style: 'plain' },
                    { label: '刷新', action: 'refresh', icon: 'refresh', style: 'plain' },
                  ]
                : [
                    { label: '开启服务', action: 'start', icon: 'play', style: 'primary' },
                    { label: '复制地址', action: 'copy-url', icon: 'copy', style: 'plain' },
                    { label: '固定节点', action: 'open-nodes', icon: 'globe', style: 'plain' },
                    { label: '刷新', action: 'refresh', icon: 'refresh', style: 'plain' },
                  ],
            },
            {
              type: 'callout',
              tone: 'info',
              text: { $: 'data.hint' },
            },
          ],
        }
      },
      data: (_scope, emit) => {
        mainEmitters.add(emit)
        buildMainData().then((d) => {
          if (mainEmitters.has(emit)) emit(d)
        }).catch(() => {})
        return () => { mainEmitters.delete(emit) }
      },
      actions: {
        start: async () => {
          try {
            execFileSync(CTL, ['start'], { encoding: 'utf8', timeout: 6000 })
            const data = await broadcastMain()
            return [
              { type: 'patch', data },
              { type: 'refresh' },
              { type: 'toast', text: 'AIStudio2API 已开启' },
            ]
          } catch {
            const data = await broadcastMain()
            return [
              { type: 'patch', data },
              { type: 'refresh' },
              { type: 'toast', text: '启动失败，请查看运行日志' },
            ]
          }
        },
        stop: async () => {
          try {
            execFileSync(CTL, ['stop'], { encoding: 'utf8', timeout: 6000 })
            const data = await broadcastMain()
            return [
              { type: 'patch', data },
              { type: 'refresh' },
              { type: 'toast', text: 'AIStudio2API 已关闭' },
            ]
          } catch {
            const data = await broadcastMain()
            return [
              { type: 'patch', data },
              { type: 'refresh' },
              { type: 'toast', text: '关闭失败' },
            ]
          }
        },
        restart: async () => {
          try {
            execFileSync(CTL, ['restart'], { encoding: 'utf8', timeout: 8000 })
            const data = await broadcastMain()
            return [
              { type: 'patch', data },
              { type: 'refresh' },
              { type: 'toast', text: 'AIStudio2API 已重启' },
            ]
          } catch {
            const data = await broadcastMain()
            return [
              { type: 'patch', data },
              { type: 'refresh' },
              { type: 'toast', text: '重启失败' },
            ]
          }
        },
        'copy-url': () => [
          { type: 'copy', text: API_URL },
          { type: 'toast', text: `已复制 ${API_URL}` },
        ],
        'open-nodes': () => ({ open: 'panel:aistudio-nodes' }),
        refresh: async () => {
          const data = await broadcastMain()
          return [
            { type: 'patch', data },
            { type: 'refresh' },
            { type: 'toast', text: '状态已刷新' },
          ]
        },
      },
    })

    ctx.dshGo.panel('aistudio-nodes', {
      view: () => ({
        type: 'stack',
        title: '固定 mihomo 出口节点',
        children: [
          {
            type: 'metric',
            label: '当前节点',
            value: { $: 'data.currentNode' },
            caption: { $: 'data.countText' },
          },
          {
            type: 'actions',
            items: [
              { label: '恢复自动故障转移', action: 'reset-auto', icon: 'refresh', style: 'plain' },
              { label: '刷新节点', action: 'refresh-nodes', icon: 'globe', style: 'plain' },
            ],
          },
          {
            type: 'list',
            items: { $: 'data.nodes' },
          },
        ],
      }),
      data: (_scope, emit) => {
        nodeEmitters.add(emit)
        buildNodesData().then((d) => {
          if (nodeEmitters.has(emit)) emit(d)
        }).catch(() => {})
        return () => { nodeEmitters.delete(emit) }
      },
      actions: {
        'pick-node': async (_scope, event) => {
          const node = event?.value?.node
          if (!node || typeof node !== 'string') {
            return { toast: '无效节点' }
          }
          try {
            await selectMihomoNode(node)
            const [nodesData] = await Promise.all([broadcastNodes(), broadcastMain()])
            return [
              { type: 'patch', data: nodesData },
              { type: 'toast', text: `已固定：${node.slice(0, 24)}` },
            ]
          } catch (err) {
            return { toast: err?.message ? String(err.message).slice(0, 36) : '切换节点失败' }
          }
        },
        'reset-auto': async () => {
          try {
            await selectMihomoNode('AGY故障转移')
            const [nodesData] = await Promise.all([broadcastNodes(), broadcastMain()])
            return [
              { type: 'patch', data: nodesData },
              { type: 'toast', text: '已恢复自动故障转移' },
            ]
          } catch {
            return { toast: '恢复失败，请确认代理在线' }
          }
        },
        'refresh-nodes': async () => {
          const nodesData = await broadcastNodes()
          return [
            { type: 'patch', data: nodesData },
            { type: 'toast', text: '节点列表已刷新' },
          ]
        },
      },
    })
  })
}
