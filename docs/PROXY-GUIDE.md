# dshGo 进程代理与 AIStudio2API 使用指南

本方案专为 **dshGo（DeepSeek Harness 手机版）** 设计，统一复用 `local-agy-mihomo` 按需唤醒进程代理，开发工具（Git / curl / Python / Go）与 AIStudio2API 均可按需走代理，无需常开手机全局 VPN。

---

## 1. 代理架构与端口说明

| 端口 | 角色 | 说明 |
| --- | --- | --- |
| `http://127.0.0.1:17890` | **统一代理入口（推荐）** | `local-agy-mihomo` 按需唤醒入口。空闲达到设定时长后内核自动休眠省电，有请求时自动拉起。 |
| `http://127.0.0.1:17891` | mihomo 核心端口 | 仅在核心唤醒后在线，不建议直接填写。 |
| `http://127.0.0.1:19090` | mihomo 控制 API | 供 `local-agy-mihomo` 与 `local-aistudio2api` 切换节点、并发测速使用。 |
| `http://127.0.0.1:2048` | AIStudio2API 服务 | OpenAI / Anthropic / Gemini 兼容本地 API 与管理后台。 |

---

## 2. 接入进程代理的推荐配置

1. **Shell 与开发工具**（`~/.dsh/proxy-env.sh`，可 `source` 进 `~/.bashrc` / `~/.profile`）：
   - 终端打开时若 `17890` 就绪，自动导出 `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY`。
   - 国内镜像（`npmmirror`、阿里云、清华/中科大源、局域网）已加入 `NO_PROXY`，保持高速直连。
   - 快捷命令：`proxy_on`（开启）、`proxy_off`（临时关闭）、`proxy_status`（查看状态）。
2. **Git（GitHub 专属代理）**：
   ```bash
   git config --global http.https://github.com.proxy http://127.0.0.1:17890
   git config --global http.https://raw.githubusercontent.com.proxy http://127.0.0.1:17890
   ```
3. **AIStudio2API 手机端低内存配置**（`$DSH_HOME/aistudio2api/.env`）：
   - 推荐启用 `WAA_BACKEND=spidermonkey`、`WARM_WORKER_LIMIT=0`（按需启停 Worker）、`PER_ACCOUNT_CONCURRENCY=1`、`LOG_FILE=false`、`PROXY=http://127.0.0.1:17890`。
   - dshGo 引擎关闭时，`local-aistudio2api` 插件的 `dispose` 钩子会自动停止服务，避免孤儿进程耗电。

---

## 3. 节点优选与防封控要点

- **一键自动优选最优节点**（综合 Google 延迟 + GitHub HTTPS 稳定性 + 自动对齐账户 `locale`/`timezone`）：
  ```bash
  python3 "${DSH_HOME:-$HOME/.dsh}/aistudio2api/best-node.py"
  ```
- **App 内手动固定节点**：点输入框上方 **「API 开关」→「固定节点」**，切换后会同步写入 `pinned-node.txt` 与 `agy-mihomo/state.json`，休眠唤醒不会漂移到受限地区。
- **防封控建议**：
  - 避免选择香港节点（Google AI Studio 可能返回 `403 Region not supported`）。
  - 切换地区节点后保持 `account.json` 的 `locale` / `timezone` 与出口一致（运行 `best-node.py` 会自动对齐）。

---

## 4. 常用维护命令

```bash
# AIStudio2API 启停与状态
"${DSH_HOME:-$HOME/.dsh}/aistudio2api/ctl.sh" start|stop|restart|status

# 一键测速选最优节点
python3 "${DSH_HOME:-$HOME/.dsh}/aistudio2api/best-node.py"

# 查看终端代理状态
proxy_status
```
