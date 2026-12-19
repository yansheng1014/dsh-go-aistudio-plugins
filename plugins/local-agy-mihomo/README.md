# local-agy-mihomo

> **特别适配 dshGo（DeepSeek Harness 手机版原生界面）**

面向 dshGo 手机端的按需唤醒 **Mihomo（Clash Meta）** 进程代理插件，免除手机常驻全局 VPN，在低电量与高可用之间取得平衡。

## 界面贡献（`dshGo` v1）

- **输入框状态条**（`composer.strip`）：`agy-proxy-strip`，实时显示当前节点与延迟（或休眠待命状态），点击直接拉起控制面板
- **控制面板**（`panels` → `agy-proxy-panel`，`presentation: sheet`，位置：`chat.panel` / `session.tab` / `features`）：
  - 按需唤醒 / 手动休眠内核
  - 自动休眠策略切换（常驻 / 60 分钟 / 15 分钟）
  - 地区筛选（全部 / 新加坡 / 日本 / 美国 / 香港 / 其他）与全节点并发测速
  - 一键切换单节点或恢复自动故障转移（`AGY故障转移`）
  - 订阅链接拉取更新与系统文件选择器导入 Clash/Mihomo YAML（声明 `capabilities: ["files"]`）

## 端口与数据目录

所有数据均保存在 `$DSH_HOME/agy-mihomo/`（默认 `~/.dsh/agy-mihomo/`）：

| 项目 | 路径 / 端口 | 说明 |
| --- | --- | --- |
| 按需唤醒入口 | `127.0.0.1:17890` | 推荐供终端、Git、AIStudio2API 等统一接入 |
| Mihomo 内核端口 | `127.0.0.1:17891` | 内核唤醒后监听 |
| 控制 API | `127.0.0.1:19090` | 节点切换与测速接口 |
| Mihomo 二进制 | `$DSH_HOME/agy-mihomo/bin/mihomo` | 需自行放置对应架构（如 arm64）内核 |
