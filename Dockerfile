FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node src ./src
COPY --chown=node:node web ./web
COPY --chown=node:node content ./content
COPY --chown=node:node scripts/check-content.js scripts/check-tls.js scripts/check-ai.js ./scripts/
RUN mkdir -p /app/data && chown node:node /app/data
USER node
RUN node scripts/check-content.js
EXPOSE 3000
CMD ["node", "src/server.js"]
