# local-aistudio2api

> **特别适配 dshGo（DeepSeek Harness 手机版原生界面）**

在 dshGo 手机 App 中原生控制本地 [AIStudio2API](https://github.com/yansheng1014/AIStudio2API) 服务与 Mihomo 出口节点的插件。

## 界面贡献（`dshGo` v1）

- **输入框胶囊**（`composer.actions`）：`open-switch`（「API 开关」）
- **主控制面板**（`panels` → `aistudio-panel`，位置：`session.tab` / `features` / `chat.panel`）：
  - 实时显示服务运行状态、PID 与内存占用（MB）
  - 一键开启 / 关闭 / 重启服务
  - 一键复制本地 API / 管理后台地址（默认 `http://127.0.0.1:2048`）
  - 显示 `local-agy-mihomo` 在线状态与当前固定出口节点
- **固定节点面板**（`panels` → `aistudio-nodes`，位置：`plugin`）：
  - 读取 `agy-mihomo` 的 `AGY代理` 节点组
  - 一键固定地区节点（写入 `pinned-node.txt` 与 `agy-mihomo/state.json`）或切回 `AGY故障转移`
- **生命周期管理**：
  - 监听 `ctx.on('dispose')`，dshGo 引擎关闭时自动停止 `aistudio2api` 进程，避免手机后台耗电。

## 环境变量与路径

所有路径均基于 `DSH_HOME`（默认 `~/.dsh`）：

- `$DSH_HOME/aistudio2api/ctl.sh`：服务控制脚本（仓库 `scripts/aistudio2api/ctl.sh` 提供）
- `$DSH_HOME/aistudio2api/pinned-node.txt`：固定出口节点记录
- `$DSH_HOME/agy-mihomo/meta.json` / `state.json`：联动 `local-agy-mihomo` 控制 API
- `AISTUDIO2API_URL`：可选，覆盖默认地址 `http://127.0.0.1:2048`
