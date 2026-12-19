#!/bin/bash
# One-time box setup (~3 min): chrome, ffmpeg, node 22, cloudflared tunnel to the file drop.
set -e
export DEBIAN_FRONTEND=noninteractive
if ! command -v google-chrome >/dev/null; then
  cd /root && curl -sSLo chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
  apt-get update -qq >/dev/null && apt-get install -y -qq ./chrome.deb ffmpeg fonts-dejavu-core >/dev/null
fi
if ! command -v node >/dev/null || ! node -v | grep -q v22; then
  cd /root && curl -sSLo node.tar.xz https://nodejs.org/dist/v22.12.0/node-v22.12.0-linux-x64.tar.xz && tar xf node.tar.xz && ln -sf /root/node-v22.12.0-linux-x64/bin/node /usr/local/bin/node
fi
CF=/workspace/cloudflared; [ -x $CF ] || { curl -sSLo $CF https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64; chmod +x $CF; }
mkdir -p /root/pel/drop
echo setup-done
