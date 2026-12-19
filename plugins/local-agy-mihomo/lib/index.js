import { FALLBACK_GROUP, getSharedManager, shortenNodeName, TEST_URL } from './mihomo-manager.js'

export const name = 'local-agy-mihomo'

const REGION_OPTIONS = [
  { label: '全部', value: 'all' },
  { label: '新加坡', value: 'sg' },
  { label: '日本', value: 'jp' },
  { label: '美国', value: 'us' },
  { label: '香港', value: 'hk' },
  { label: '其他', value: 'other' },
]

const IDLE_OPTIONS = [
  { label: '常驻', value: '0' },
  { label: '60分钟', value: '60' },
  { label: '15分钟', value: '15' },
]

function delayTone(delay) {
  if (typeof delay !== 'number') return 'info'
  if (delay <= 0) return 'bad'
  if (delay < 260) return 'good'
  if (delay < 600) return 'warn'
  return 'bad'
}

function formatDelay(delay) {
  if (typeof delay !== 'number') return '未测'
  if (delay <= 0) return '超时'
  return `${delay}ms`
}

function formatUpdateTime(ts) {
  if (!ts) return '未在线更新'
  const d = new Date(ts)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${mm}-${dd} ${hh}:${mi}`
}

function buildStripPayload(snap) {
  if (snap.starting) {
    return { text: '代理启动中…', icon: 'globe', tone: 'info' }
  }
  if (!snap.running) {
    return { text: '代理休眠 · 按需唤醒', icon: 'globe' }
  }
  const short = shortenNodeName(snap.effectiveNode, 8)
  if (typeof snap.currentDelay === 'number' && snap.currentDelay > 0) {
    return {
      text: `${short} · ${snap.currentDelay}ms`,
      icon: 'globe',
      tone: delayTone(snap.currentDelay),
    }
  }
  return {
    text: `${snap.isFailover ? '转移' : '代理'} · ${short}`,
    icon: 'globe',
    tone: 'good',
  }
}

function buildPanelData(snap, regionFilter = 'all') {
  const running = snap.running
  const stateLabel = snap.starting ? '启动中' : running ? '运行中' : '休眠待命'
  const stateTone = snap.starting ? 'info' : running ? 'good' : 'info'
  const stateCaption = snap.lastError
    ? snap.lastError.slice(0, 20)
    : running
      ? (snap.activeConnections > 0
          ? `活跃连接 ${snap.activeConnections}`
          : (snap.idleMinutes > 0 ? `${snap.idleLeftMin} 分钟后自动休眠` : '常驻保活 · 零后台心跳'))
      : '收到 AGY 请求自动唤醒'

  const currentShort = shortenNodeName(snap.effectiveNode, 10)
  const delayCaption = running
    ? `${snap.isFailover ? '故障转移' : '手动节点'} · ${formatDelay(snap.currentDelay)}`
    : `${snap.isFailover ? '故障转移' : '已记住手动节点'}`

  const filtered = regionFilter === 'all'
    ? snap.nodes
    : snap.nodes.filter((n) => n.region === regionFilter)

  const sorted = [...filtered].sort((a, b) => {
    if (a.active !== b.active) return a.active ? -1 : 1
    const da = typeof a.delay === 'number' ? (a.delay > 0 ? a.delay : 99999) : 50000
    const db = typeof b.delay === 'number' ? (b.delay > 0 ? b.delay : 99999) : 50000
    return da - db
  })

  const visible = sorted.slice(0, 42)
  const nodeItems = visible.map((n) => {
    const item = {
      title: n.name.length > 32 ? `${n.name.slice(0, 31)}…` : n.name,
      subtitle: n.active
        ? (snap.isFailover ? '当前生效 · 故障转移' : '当前生效 · 手动指定')
        : (n.type ? `${n.type} · 点击切换` : '点击切换节点'),
      trailing: formatDelay(n.delay),
      icon: n.active ? 'check' : 'globe',
      action: { id: 'selectNode', args: { name: n.name } },
    }
    if (n.active) {
      item.tone = 'good'
    } else if (typeof n.delay === 'number') {
      item.tone = delayTone(n.delay)
    }
    return item
  })

  const listHeader = regionFilter === 'all'
    ? `点击切换节点 · 显示 ${visible.length}/${snap.nodes.length} 个`
    : `筛选结果 · 共 ${filtered.length} 个节点`

  const modeSummary = snap.isFailover
    ? `自动故障转移（当前：${shortenNodeName(snap.effectiveNode, 12)}）`
    : `手动指定（${shortenNodeName(snap.effectiveNode, 14)}）`

  const subPlaceholder = snap.hasSubscriptionUrl
    ? '已保存订阅链接，留空直接点下方更新'
    : '粘贴机场 Clash / Mihomo 订阅链接'

  const subStatus = snap.hasSubscriptionUrl
    ? `已配置（上次：${formatUpdateTime(snap.lastSubUpdateAt)}）`
    : `本地导入（${formatUpdateTime(snap.lastSubUpdateAt)}）`

  const warmupLabel = snap.warmupState === 'ready'
    ? (snap.warmupDetail || '已完成预热')
    : snap.warmupState === 'warming'
      ? '正在预热 AGY…'
      : snap.warmupState === 'failed'
        ? (snap.warmupDetail || '预热失败')
        : (snap.autoWarmup ? '启动时自动预热' : '未开启自动预热')

  return {
    stateLabel,
    stateTone,
    stateCaption,
    currentShort,
    delayTone: running ? delayTone(snap.currentDelay) : 'info',
    delayCaption,
    powerLabel: running ? '休眠' : '唤醒',
    regionFilter,
    idleMode: String(snap.idleMinutes === 15 || snap.idleMinutes === 60 ? snap.idleMinutes : 0),
    autoWarmup: snap.autoWarmup !== false,
    subUrlInput: '',
    subPlaceholder,
    listHeader,
    nodeItems,
    infoRows: [
      ['代理入口', `127.0.0.1:${snap.entryPort}（按需唤醒）`],
      ['调度策略', modeSummary],
      ['AGY 预热', warmupLabel],
      ['测速链接', TEST_URL],
      ['订阅状态', subStatus],
      ['休眠策略', snap.idleMinutes > 0 ? `空闲 ${snap.idleMinutes} 分钟自动休眠` : '常驻不休眠（lazy 零心跳）'],
    ],
  }
}

function buildPanelView(caps) {
  const supportsFiles = Boolean(caps?.features?.includes('files'))
  const subChildren = [
    {
      type: 'toggle',
      label: '启动自动预热 AGY',
      bind: 'data.autoWarmup',
      onChange: 'toggleAutoWarmup',
    },
    {
      type: 'actions',
      items: [
        { label: '立即预热 AGY', action: 'warmupNow', icon: 'bolt' },
      ],
    },
    {
      type: 'segmented',
      label: '自动休眠档位',
      bind: 'data.idleMode',
      options: IDLE_OPTIONS,
      onChange: 'setIdleMode',
    },
    {
      type: 'form',
      submit: 'updateSubForm',
      submitLabel: '保存并更新订阅',
      children: [
        {
          type: 'textField',
          label: '订阅链接',
          bind: 'data.subUrlInput',
          placeholder: { $: 'data.subPlaceholder' },
        },
      ],
    },
  ]
  if (supportsFiles) {
    subChildren.push({
      type: 'actions',
      items: [
        { label: '导入本地配置文件', action: 'pickConfigFile', icon: 'file' },
      ],
    })
  } else {
    subChildren.push({
      type: 'text',
      text: '支持直连拉取，直连失败时自动经代理拉取',
      tone: 'muted',
      style: { size: 'caption' },
    })
  }

  return {
    v: 2,
    type: 'stack',
    accent: 'app',
    style: { gap: 'M' },
    children: [
      {
        type: 'stack',
        style: { card: 'tinted', padding: 'M', gap: 'S' },
        children: [
          {
            type: 'row',
            style: { columns: 'equal', gap: 'S' },
            children: [
              {
                type: 'metric',
                label: '内核状态',
                value: { $: 'data.stateLabel' },
                tone: { $: 'data.stateTone' },
                caption: { $: 'data.stateCaption' },
              },
              {
                type: 'metric',
                label: '当前线路',
                value: { $: 'data.currentShort' },
                tone: { $: 'data.delayTone' },
                caption: { $: 'data.delayCaption' },
              },
            ],
          },
          {
            type: 'actions',
            items: [
              { label: '测速', action: 'testAll', icon: 'bolt' },
              { label: '自动转移', action: 'useFailover', icon: 'refresh' },
              { label: '更新订阅', action: 'quickUpdateSub', icon: 'download' },
              { label: { $: 'data.powerLabel' }, action: 'togglePower', icon: 'power' },
            ],
          },
        ],
      },
      {
        type: 'collapsible',
        label: '订阅与休眠设置',
        expanded: false,
        children: subChildren,
      },
      {
        type: 'chips',
        label: '地区筛选',
        bind: 'data.regionFilter',
        options: REGION_OPTIONS,
        onChange: 'filterRegion',
      },
      {
        type: 'stack',
        style: { card: 'surface', padding: 'S', gap: 'S' },
        children: [
          {
            type: 'text',
            text: { $: 'data.listHeader' },
            tone: 'muted',
            style: { size: 'caption', weight: 'medium' },
          },
          {
            type: 'list',
            items: { $: 'data.nodeItems' },
          },
        ],
      },
      {
        type: 'stack',
        style: { card: 'outlined', padding: 'S', gap: 'S' },
        children: [
          {
            type: 'keyValue',
            items: { $: 'data.infoRows' },
          },
        ],
      },
    ],
  }
}

export function apply(ctx) {
  const manager = getSharedManager()
  manager.startProxyServer()

  let llmService = null
  let warmupInflight = null
  let bootWarmupTimer = null
  let disposed = false

  const runAgyWarmup = async () => {
    if (warmupInflight) return warmupInflight
    warmupInflight = (async () => {
      manager.setWarmupStatus('warming', '正在启动代理并预热 AGY…')
      await manager.ensureRunning()
      if (!llmService || typeof llmService.prepareCall !== 'function') {
        manager.setWarmupStatus('failed', 'LLM 服务未就绪')
        throw new Error('LLM 服务未就绪')
      }
      let lastErr = null
      for (let attempt = 0; attempt < 5; attempt++) {
        if (disposed) return
        const ac = new AbortController()
        const timer = setTimeout(() => ac.abort(), 25_000)
        timer.unref()
        try {
          await llmService.prepareCall(
            { provider: 'antigravity-acp', model: 'gemini-4-neon' },
            ac.signal,
          )
          clearTimeout(timer)
          const d = new Date()
          const hh = String(d.getHours()).padStart(2, '0')
          const mi = String(d.getMinutes()).padStart(2, '0')
          manager.setWarmupStatus('ready', `已就绪（${hh}:${mi}）`)
          return
        } catch (err) {
          clearTimeout(timer)
          lastErr = err
          const msg = String(err?.message || '')
          if (attempt < 4 && /no adapter|not found|not registered|未注册/i.test(msg)) {
            await new Promise((r) => setTimeout(r, 1500))
            continue
          }
          break
        }
      }
      manager.setWarmupStatus('failed', '预热未完成，发消息时会自动重试')
      throw lastErr || new Error('预热 AGY 失败')
    })().finally(() => {
      warmupInflight = null
    })
    return warmupInflight
  }

  ctx.inject(['llm'], (llmCtx) => {
    llmService = llmCtx.llm
    if (manager.getSnapshot().autoWarmup) {
      bootWarmupTimer = setTimeout(() => {
        if (!disposed && manager.getSnapshot().autoWarmup) {
          runAgyWarmup().catch(() => {})
        }
      }, 2500)
      bootWarmupTimer.unref()
    }
    return () => {
      llmService = null
    }
  })

  ctx.on('dispose', () => {
    disposed = true
    if (bootWarmupTimer) {
      clearTimeout(bootWarmupTimer)
      bootWarmupTimer = null
    }
    manager.dispose()
  })

  ctx.inject(['dshGo'], (ctx) => {
    let currentFilter = 'all'

    ctx.dshGo.strip('agy-proxy-strip', (_scope, emit) => {
      const push = () => emit(buildStripPayload(manager.getSnapshot()))
      push()
      const unsub = manager.subscribe(push)
      const timer = setInterval(push, 30_000)
      timer.unref()
      return () => {
        unsub()
        clearInterval(timer)
      }
    })

    ctx.dshGo.panel('agy-proxy-panel', {
      view: (_scope, caps) => buildPanelView(caps),
      data: (_scope, emit) => {
        const push = () => emit(buildPanelData(manager.getSnapshot(), currentFilter))
        push()
        if (manager.isRunning()) {
          manager.refreshProxies().catch(() => {})
        }
        const unsub = manager.subscribe(push)
        const timer = setInterval(() => {
          if (manager.isRunning()) {
            manager.refreshProxies().catch(() => {})
          } else {
            push()
          }
        }, 20_000)
        timer.unref()
        return () => {
          unsub()
          clearInterval(timer)
        }
      },
      actions: {
        filterRegion: (_scope, event) => {
          const val = typeof event?.value === 'string'
            ? event.value
            : (event?.value?.value ?? event?.value?.data?.regionFilter)
          if (val) currentFilter = val
          return { patch: buildPanelData(manager.getSnapshot(), currentFilter) }
        },
        setIdleMode: (_scope, event) => {
          const raw = typeof event?.value === 'string'
            ? event.value
            : (event?.value?.value ?? event?.value?.data?.idleMode)
          const mins = Number(raw)
          if (Number.isFinite(mins)) {
            manager.setIdleMinutes(mins)
            return {
              toast: mins > 0 ? `已设为 ${mins} 分钟无流量自动休眠` : '已设为常驻不休眠（零后台心跳）',
              patch: buildPanelData(manager.getSnapshot(), currentFilter),
            }
          }
          return { patch: buildPanelData(manager.getSnapshot(), currentFilter) }
        },
        toggleAutoWarmup: (_scope, event) => {
          const raw = typeof event?.value === 'boolean'
            ? event.value
            : (event?.value?.value ?? event?.value?.data?.autoWarmup)
          const enabled = Boolean(raw)
          manager.setAutoWarmup(enabled)
          return {
            toast: enabled ? '已开启启动自动预热 AGY' : '已关闭启动自动预热',
            patch: buildPanelData(manager.getSnapshot(), currentFilter),
          }
        },
        warmupNow: () => ({
          pending: { label: '正在预热 AGY', timeoutMs: 30_000 },
          result: async () => {
            try {
              await runAgyWarmup()
              return {
                toast: 'AGY 预热完成，可直接继续历史对话',
                patch: buildPanelData(manager.getSnapshot(), currentFilter),
              }
            } catch {
              return {
                toast: '预热未完成，请检查网络或 AGY 登录状态',
                patch: buildPanelData(manager.getSnapshot(), currentFilter),
              }
            }
          },
        }),
        quickUpdateSub: () => {
          const snap = manager.getSnapshot()
          if (!snap.hasSubscriptionUrl) {
            return { toast: '请展开「订阅更新与导入」填入链接或选文件' }
          }
          return {
            pending: { label: '正在更新订阅', timeoutMs: 35_000 },
            result: async () => {
              try {
                const { count, viaProxy } = await manager.updateFromUrl('')
                return {
                  toast: `订阅已更新：${count} 个节点（${viaProxy ? '经代理' : '直连'}）`,
                  patch: buildPanelData(manager.getSnapshot(), currentFilter),
                }
              } catch (err) {
                return {
                  toast: err?.message || '更新订阅失败',
                  patch: buildPanelData(manager.getSnapshot(), currentFilter),
                }
              }
            },
          }
        },
        updateSubForm: (_scope, event) => {
          const inputUrl = event?.value?.data?.subUrlInput
            ?? event?.value?.subUrlInput
            ?? ''
          return {
            pending: { label: '正在拉取并校验订阅', timeoutMs: 35_000 },
            result: async () => {
              try {
                const { count, viaProxy } = await manager.updateFromUrl(inputUrl)
                return {
                  toast: `已更新 ${count} 个节点（${viaProxy ? '经代理' : '直连'}）`,
                  patch: buildPanelData(manager.getSnapshot(), currentFilter),
                }
              } catch (err) {
                return {
                  toast: err?.message || '更新订阅失败',
                  patch: buildPanelData(manager.getSnapshot(), currentFilter),
                }
              }
            },
          }
        },
        pickConfigFile: () => ({
          type: 'pickFile',
          action: 'onConfigPicked',
          maxFiles: 1,
        }),
        onConfigPicked: async (_scope, event) => {
          const val = event?.value
          if (!val || val.status === 'cancelled') {
            return { toast: '已取消导入' }
          }
          if (val.status !== 'selected' || !Array.isArray(val.files) || val.files.length === 0) {
            return { toast: '未能读取所选文件' }
          }
          try {
            const file = val.files[0]
            const bytes = await ctx.dshGo.readPickedFile(file.handle)
            const text = Buffer.from(bytes).toString('utf8')
            const count = await manager.applyRawConfig(text)
            return {
              toast: `已导入 ${count} 个节点并生效`,
              patch: buildPanelData(manager.getSnapshot(), currentFilter),
            }
          } catch (err) {
            return {
              toast: err?.message || '导入配置失败，已保留原配置',
              patch: buildPanelData(manager.getSnapshot(), currentFilter),
            }
          }
        },
        testAll: () => ({
          pending: { label: '正在并发测速', timeoutMs: 25_000 },
          result: async () => {
            try {
              const count = await manager.testAllDelays()
              return {
                toast: count > 0 ? `测速完成，${count} 个节点可用` : '测速完成，暂无响应节点',
                patch: buildPanelData(manager.getSnapshot(), currentFilter),
              }
            } catch {
              return {
                toast: '测速失败，请检查手机网络',
                patch: buildPanelData(manager.getSnapshot(), currentFilter),
              }
            }
          },
        }),
        useFailover: () => ({
          pending: { label: '切换故障转移', timeoutMs: 12_000 },
          result: async () => {
            try {
              await manager.selectNode(FALLBACK_GROUP)
              return {
                toast: '已切回自动故障转移',
                patch: buildPanelData(manager.getSnapshot(), currentFilter),
              }
            } catch {
              return {
                toast: '切换失败，请稍后重试',
                patch: buildPanelData(manager.getSnapshot(), currentFilter),
              }
            }
          },
        }),
        selectNode: (_scope, event) => {
          const target = event?.value?.name
          if (!target) return { toast: '未指定节点' }
          return {
            pending: { label: '正在切换节点', timeoutMs: 12_000 },
            result: async () => {
              try {
                await manager.selectNode(target)
                return {
                  toast: `已切换：${shortenNodeName(target, 14)}`,
                  patch: buildPanelData(manager.getSnapshot(), currentFilter),
                }
              } catch {
                return {
                  toast: '切换节点失败，请稍后重试',
                  patch: buildPanelData(manager.getSnapshot(), currentFilter),
                }
              }
            },
          }
        },
        togglePower: () => {
          if (manager.isRunning()) {
            manager.stopMihomo()
            return {
              toast: '已休眠，下次使用 AGY 自动唤醒',
              patch: buildPanelData(manager.getSnapshot(), currentFilter),
            }
          }
          return {
            pending: { label: '正在唤醒内核', timeoutMs: 12_000 },
            result: async () => {
              try {
                await manager.ensureRunning()
                return {
                  toast: '代理内核已就绪',
                  patch: buildPanelData(manager.getSnapshot(), currentFilter),
                }
              } catch {
                return {
                  toast: '唤醒失败，请检查代理配置',
                  patch: buildPanelData(manager.getSnapshot(), currentFilter),
                }
              }
            },
          }
        },
      },
    })
  })
}
