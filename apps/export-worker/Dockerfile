# Microsoft Playwright base image ships Chromium + Chrome channel + all deps.
# We add ffmpeg for muxing PNG frames + master audio to MP4.
FROM mcr.microsoft.com/playwright:v1.66.1-jammy

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg tini \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install deps first for layer caching
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev

# Build artifacts
COPY dist ./dist

ENV NODE_ENV=production \
    PORT=8080 \
    OUTPUT_DIR=/data/exports \
    CHROME_CHANNEL=chrome

VOLUME ["/data/exports"]
EXPOSE 8080

# tini reaps zombie ffmpeg/chrome processes cleanly
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/index.js"]
