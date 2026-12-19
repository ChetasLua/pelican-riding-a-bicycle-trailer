#!/bin/bash
# One-time box setup (~2-3 min): chrome, ffmpeg, node 22, file drop + cloudflared tunnel. Caches downloads in /workspace/pelcache.
set -e
export DEBIAN_FRONTEND=noninteractive
C=/workspace/pelcache; mkdir -p $C /root/pel/drop
[ -f $C/chrome.deb ] || curl -sSLo $C/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
[ -f $C/node.tgz ] || curl -sSLo $C/node.tgz https://nodejs.org/dist/v22.12.0/node-v22.12.0-linux-x64.tar.gz
if ! command -v google-chrome >/dev/null; then apt-get update -qq >/dev/null; apt-get install -y -qq $C/chrome.deb ffmpeg fonts-dejavu-core >/dev/null; fi
if ! command -v node >/dev/null; then cd /root && tar xzf $C/node.tgz && ln -sf /root/node-v22.12.0-linux-x64/bin/node /usr/local/bin/node; fi
CF=/workspace/cloudflared; [ -x $CF ] || { curl -sSLo $CF https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64; chmod +x $CF; }
printf '#!/bin/bash\nexec /usr/bin/google-chrome --no-sandbox "$@"\n' > /root/pel/chrome.sh && chmod +x /root/pel/chrome.sh
echo setup-done
