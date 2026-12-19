# dshGo 进程代理自动接入（复用 agy-mihomo 按需唤醒入口 127.0.0.1:17890）
DSH_PROXY_URL="http://127.0.0.1:17890"
DSH_NO_PROXY="localhost,127.0.0.1,::1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,.npmmirror.com,registry.npmmirror.com,.aliyun.com,.aliyuncs.com,.tsinghua.edu.cn,.ustc.edu.cn,.163.com"

proxy_on() {
  export HTTP_PROXY="$DSH_PROXY_URL"
  export HTTPS_PROXY="$DSH_PROXY_URL"
  export ALL_PROXY="$DSH_PROXY_URL"
  export http_proxy="$DSH_PROXY_URL"
  export https_proxy="$DSH_PROXY_URL"
  export all_proxy="$DSH_PROXY_URL"
  export NO_PROXY="$DSH_NO_PROXY"
  export no_proxy="$DSH_NO_PROXY"
}

proxy_off() {
  unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
}

proxy_status() {
  echo "ENV http_proxy=${http_proxy:-<unset>}"
  if (echo >/dev/tcp/127.0.0.1/17890) 2>/dev/null; then
    echo "127.0.0.1:17890 (按需唤醒入口): UP"
  else
    echo "127.0.0.1:17890 (按需唤醒入口): DOWN"
  fi
  if (echo >/dev/tcp/127.0.0.1/17891) 2>/dev/null; then
    echo "127.0.0.1:17891 (mihomo 核心): UP"
  else
    echo "127.0.0.1:17891 (mihomo 核心): SLEEPING"
  fi
}

# 仅当 17890 端口就绪时自动开启，避免未启动 dsh 引擎时影响本机网络
if (echo >/dev/tcp/127.0.0.1/17890) 2>/dev/null; then
  proxy_on
fi
