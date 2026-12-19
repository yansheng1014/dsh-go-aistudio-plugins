#!/usr/bin/env bash
set -euo pipefail

# dsh-go-aistudio-plugins 卸载脚本（保留用户数据、订阅配置与认证目录）

DSH_HOME="${DSH_HOME:-$HOME/.dsh}"
PROFILE="${DSH_PROFILE:-web}"
PLUGINS_DIR="$DSH_HOME/dsh-go/plugins"

remove_plugin() {
  local name="$1"
  local dst="$PLUGINS_DIR/$name"

  if command -v dsh >/dev/null 2>&1; then
    echo "[-] 从 dsh profile ($PROFILE) 移除: $name"
    dsh plugin --profile "$PROFILE" remove "$name" || true
  fi
  if [ -d "$dst" ]; then
    rm -rf "$dst"
    echo "[-] 已删除插件目录: $dst"
  fi
}

TARGETS=("local-aistudio2api" "local-agy-mihomo")
if [ "$#" -gt 0 ]; then
  TARGETS=("$@")
fi

for name in "${TARGETS[@]}"; do
  remove_plugin "$name"
done

echo "✓ 卸载完成（$DSH_HOME/aistudio2api 与 $DSH_HOME/agy-mihomo 中的用户数据已保留）。"
