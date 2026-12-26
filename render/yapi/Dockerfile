# Kapalı kutu: başsız Chromium + yazılımsal 3D sürücüsü (Mesa llvmpipe). Çalışırken ağ, anahtar ve yazılabilir disk verilmez.
FROM node:22-trixie-slim
RUN for i in 1 2 3 4; do apt-get update -qq && apt-get install -y -qq --no-install-recommends chromium mesa-vulkan-drivers >/dev/null && break; sleep 5; done; command -v chromium && rm -rf /var/lib/apt/lists/*
