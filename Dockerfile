FROM node:20-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:20-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:20-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV NODE_OPTIONS=--max-old-space-size=4096
ENV XIAOBA_SESSION_LOG_RETENTION_DAYS=30
ENV XIAOBA_DATA_RETENTION_DAYS=14
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY dashboard ./dashboard
COPY prompts ./prompts
COPY roles ./roles
COPY skills ./skills
COPY scripts ./scripts
RUN mkdir -p data logs memory output \
    && chown -R node:node /app
USER node
EXPOSE 3800 3900
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3800/status').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js", "dashboard", "--host", "0.0.0.0"]
