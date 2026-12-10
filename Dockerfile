FROM node:24-slim

# 日本語フォント（Noto Sans CJK）とSSL証明書をインストール（Linux上での文字化け防止）
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    fonts-noto-cjk \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# 依存パッケージを先にインストール（キャッシュ活用）
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# アプリケーション本体をコピー
COPY src ./src

# SQLite永続化用ディレクトリを作成（クラウドのボリュームを /app/data にマウント推奨）
RUN mkdir -p /app/data

ENV NODE_ENV=production
ENV DATABASE_PATH=/app/data/amida.db
ENV AUTO_REGISTER_COMMANDS=true
ENV ENABLE_ANIMATION_GIF=true

CMD ["node", "--no-warnings=ExperimentalWarning", "src/index.js"]
