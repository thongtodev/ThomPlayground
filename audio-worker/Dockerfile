FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends bzip2 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY model ./model
COPY *.mjs ./
# Spleeter 2-stem vocal separation models (MIT), verified by SHA-256.
RUN node fetch-models.mjs
USER node
CMD ["node","index.mjs"]
