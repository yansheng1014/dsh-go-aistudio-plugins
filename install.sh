#!/usr/bin/env bash
set -euo pipefail

# dsh-go-aistudio-plugins 一键安装脚本（特别适配 dshGo 手机版原生界面）
# 用法:
#   ./install.sh              # 安装全部插件（local-aistudio2api + local-agy-mihomo）与配套脚本
#   ./install.sh --aistudio   # 仅安装 local-aistudio2api 与配套脚本
#   ./install.sh --proxy      # 仅安装 local-agy-mihomo 与代理脚本

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DSH_HOME="${DSH_HOME:-$HOME/.dsh}"
PROFILE="${DSH_PROFILE:-web}"
PLUGINS_DIR="$DSH_HOME/dsh-go/plugins"

INSTALL_AISTUDIO=true
INSTALL_PROXY=true

for arg in "$@"; do
  case "$arg" in
    --all)
      INSTALL_AISTUDIO=true
      INSTALL_PROXY=true
      ;;
    --aistudio)
      INSTALL_AISTUDIO=true
      INSTALL_PROXY=false
      ;;
    --proxy)
      INSTALL_AISTUDIO=false
      INSTALL_PROXY=true
      ;;
    -h|--help)
      echo "用法: $0 [--all | --aistudio | --proxy]"
      exit 0
      ;;
    *)
      echo "未知参数: $arg" >&2
      exit 2
      ;;
  esac
done

mkdir -p "$PLUGINS_DIR"

install_plugin() {
  local name="$1"
  local src="$REPO_DIR/plugins/$name"
  local dst="$PLUGINS_DIR/$name"

  echo "[+] 安装 dshGo 原生插件: $name -> $dst"
  rm -rf "$dst"
  cp -r "$src" "$dst"

  if command -v dsh >/dev/null 2>&1; then
    echo "[+] 注册到 dsh profile ($PROFILE): $name"
    dsh plugin --profile "$PROFILE" add "$dst" || true
  else
    echo "[!] 未检测到 dsh 命令，请稍后手动执行: dsh plugin --profile $PROFILE add \"$dst\""
  fi
}

if [ "$INSTALL_PROXY" = true ]; then
  install_plugin "local-agy-mihomo"
  cp "$REPO_DIR/scripts/proxy/proxy-env.sh" "$DSH_HOME/proxy-env.sh"
  chmod +x "$DSH_HOME/proxy-env.sh"
  echo "[+] 已部署终端代理脚本: $DSH_HOME/proxy-env.sh"
fi

if [ "$INSTALL_AISTUDIO" = true ]; then
  install_plugin "local-aistudio2api"
  mkdir -p "$DSH_HOME/aistudio2api/runtime" "$DSH_HOME/aistudio2api/auth"
  cp "$REPO_DIR/scripts/aistudio2api/ctl.sh" "$DSH_HOME/aistudio2api/ctl.sh"
  cp "$REPO_DIR/scripts/aistudio2api/best-node.py" "$DSH_HOME/aistudio2api/best-node.py"
  chmod +x "$DSH_HOME/aistudio2api/ctl.sh" "$DSH_HOME/aistudio2api/best-node.py"
  if [ ! -f "$DSH_HOME/aistudio2api/.env" ]; then
    cp "$REPO_DIR/scripts/aistudio2api/.env.example" "$DSH_HOME/aistudio2api/.env"
    echo "[+] 已生成默认配置: $DSH_HOME/aistudio2api/.env（请按需修改 PROXY_API_KEY）"
  else
    echo "[i] 保留已有配置: $DSH_HOME/aistudio2api/.env"
  fi
fi

echo ""
echo "✓ 安装完成！请在 dshGo App 的「引擎」页重启引擎以加载最新插件代码。"
