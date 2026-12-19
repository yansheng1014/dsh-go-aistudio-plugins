# dsh-go-aistudio-plugins

> **特别适配声明 / Target Platform**
> 本仓库中的插件均为 **dshGo（DeepSeek Harness 手机版）原生界面插件**，基于 `dshGo` v1 原生协议与 `ctx.dshGo` 桥接接口开发，**特别适配 dshGo 手机端环境**（Android proot Ubuntu + 本机 `web` profile）。
> 本仓库不是 Harness Web / Desktop 的浏览器端 Cordis UI 插件；若需桌面网页端扩展，请使用标准 `dsh.client` 插件体系。

将 [AIStudio2API](https://github.com/yansheng1014/AIStudio2API) 本地服务控制与按需唤醒 **Mihomo** 进程代理完整接入 dshGo 手机 App 原生界面，实现「手机免常开 VPN、按需启停省电、一键固定出口节点、防封控地区对齐」。

---

## 包含插件

| 插件目录 | 插件名 | 版本 | dshGo 入口 | 核心功能 |
| --- | --- | --- | --- | --- |
| [`plugins/local-aistudio2api`](./plugins/local-aistudio2api) | `local-aistudio2api` | `0.2.0` | 输入框胶囊「API 开关」· 面板 `aistudio-panel` / `aistudio-nodes` | AIStudio2API 一键启停/重启、PID 与内存监控、一键复制地址、固定 Mihomo 出口节点、引擎退出自动停服 |
| [`plugins/local-agy-mihomo`](./plugins/local-agy-mihomo) | `local-agy-mihomo` | `1.0.0` | 输入框状态条 · 弹层面板 `agy-proxy-panel` | Mihomo 内核按需唤醒（`127.0.0.1:17890`）、空闲自动休眠、订阅 URL 拉取 / 系统文件导入配置、地区筛选与并发测速、自动故障转移 |

---

## 仓库目录结构

```text
dsh-go-aistudio-plugins/
├── plugins/
│   ├── local-aistudio2api/      # AIStudio2API dshGo 原生控制插件
│   │   ├── package.json         # dsh.bundle.patch + dshGo v1 清单
│   │   ├── cordis.patch.yml     # Cordis profile 注入声明
│   │   ├── README.md
│   │   └── lib/index.js
│   └── local-agy-mihomo/        # AGY Mihomo 按需代理 dshGo 原生插件
│       ├── package.json         # dsh.bundle.patch + dshGo v1 清单（含 files 能力）
│       ├── cordis.patch.yml
│       ├── README.md
│       └── lib/
│           ├── index.js
│           └── mihomo-manager.js
├── scripts/
│   ├── aistudio2api/
│   │   ├── ctl.sh               # AIStudio2API 启停与状态 JSON 查询脚本
│   │   ├── best-node.py         # Google + GitHub 双通最优节点自动优选与时区语言对齐
│   │   └── .env.example         # dshGo 手机端低内存配置模板
│   └── proxy/
│       └── proxy-env.sh         # 终端按需代理脚本（proxy_on / proxy_off / proxy_status）
├── docs/
│   └── PROXY-GUIDE.md           # 进程代理架构、端口说明与防封控操作指南
├── install.sh                   # 一键安装脚本
├── uninstall.sh                 # 一键卸载脚本
└── LICENSE                      # MIT
```

---

## 运行环境要求

- **App**：dshGo 手机 App（带本机引擎与 `dshGo` 原生桥接）
- **引擎版本**：`dsh >=0.2.1-rc.2 <0.3.0-0 || >=0.3.0-alpha.1 <0.4.0-0`（已实测 `0.3.0-rc.2`）
- **可选依赖**：
  - `local-aistudio2api` 需要 `$DSH_HOME/aistudio2api/aistudio2api` 可执行文件（来自 [AIStudio2API](https://github.com/yansheng1014/AIStudio2API)）
  - `local-agy-mihomo` 需要 `$DSH_HOME/agy-mihomo/bin/mihomo` 内核二进制文件与 Clash/Mihomo 订阅或 YAML 配置

---

## 快速安装

### 方式一：下载 `.tgz` 本地导入（免 npm / 免命令行，Android dshGo 推荐）

1. 前往 [GitHub Releases](https://github.com/yansheng1014/dsh-go-aistudio-plugins/releases) 下载 `local-aistudio2api-0.2.0.tgz` 和/或 `local-agy-mihomo-1.0.0.tgz`（无需解压）。
2. 在 dshGo App 打开 **设置 › 插件 › 已安装**，点击顶部的 **从本地导入**，选择 `.tgz` 包确认安装并启用。
3. 重启本机引擎即可生效。
   > 注：如使用 `local-aistudio2api`，仍需在终端运行一次 `scripts/aistudio2api/ctl.sh` 部署（或使用下方一键脚本自动部署配套脚本）。

### 方式二：一键脚本安装（含配套脚本，推荐）

在 dshGo 手机内置 Ubuntu 终端执行：

```bash
git clone https://github.com/yansheng1014/dsh-go-aistudio-plugins.git
cd dsh-go-aistudio-plugins

# 安装全部插件（AIStudio 适配插件 + Mihomo 代理插件）与配套脚本
./install.sh

# 或按需单独安装：
# ./install.sh --aistudio
# ./install.sh --proxy
```

安装完成后，在 dshGo App 的 **「引擎」页重启引擎** 即可生效。

### 手动安装（标准 dshGo 插件流程）

```bash
DSH_HOME="${DSH_HOME:-$HOME/.dsh}"
mkdir -p "$DSH_HOME/dsh-go/plugins"

cp -r plugins/local-aistudio2api "$DSH_HOME/dsh-go/plugins/"
cp -r plugins/local-agy-mihomo   "$DSH_HOME/dsh-go/plugins/"

dsh plugin --profile web add "$DSH_HOME/dsh-go/plugins/local-aistudio2api"
dsh plugin --profile web add "$DSH_HOME/dsh-go/plugins/local-agy-mihomo"
```

---

## 插件规范自查

可使用 dshGo 自带的插件检查器验证清单、宿主加载与各视图预算：

```bash
CHECKER="${DSH_HOME:-$HOME/.dsh}/skills/dsh-go-plugin/kit/bin/check.mjs"
node "$CHECKER" plugins/local-aistudio2api --load
node "$CHECKER" plugins/local-agy-mihomo --load
```

---

## 卸载

```bash
./uninstall.sh
# 卸载仅移除插件注册与插件目录，不会删除 $DSH_HOME/aistudio2api 与 $DSH_HOME/agy-mihomo 中的个人数据与订阅配置
```

---

## 相关文档

- [AIStudio2API 插件说明](./plugins/local-aistudio2api/README.md)
- [AGY Mihomo 代理插件说明](./plugins/local-agy-mihomo/README.md)
- [dshGo 进程代理与防封控指南](./docs/PROXY-GUIDE.md)

## License

[MIT](./LICENSE)
