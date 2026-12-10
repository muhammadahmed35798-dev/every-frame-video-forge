FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates python3 python3-pip && pip3 install --break-system-packages --no-cache-dir yt-dlp && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json worker.mjs video-links.mjs download-source.mjs ./
ENV NODE_ENV=production
CMD ["node", "worker.mjs"]
