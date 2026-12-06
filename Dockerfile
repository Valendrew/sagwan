# One image for both Compose services, `app` and `sync` (R-DEP-01, Q31b).
# Never push it to a registry: obsidian-headless has a closed licence (Q144).

FROM node:24-trixie AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev
# Here rather than below, because the slim image has no compiler if a native part needs one.
# Pinned: Sagwan reads this version's log (Q95) and relies on how it writes notes (Q119).
RUN npm install --global obsidian-headless@0.0.14

FROM node:24-trixie-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates git \
  && rm -rf /var/lib/apt/lists/*
COPY --from=build /usr/local/lib/node_modules/obsidian-headless /usr/local/lib/node_modules/obsidian-headless
RUN ln -s ../lib/node_modules/obsidian-headless/cli.js /usr/local/bin/ob
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# XDG_CONFIG_HOME puts `ob`'s state in /data/sagwan/obsidian-headless (Q98).
ENV NODE_ENV=production \
  SAGWAN_DATA_DIR=/data/sagwan \
  SAGWAN_CONFIG=/config/sagwan.yaml \
  SAGWAN_HOST=0.0.0.0 \
  SAGWAN_PORT=3000 \
  SAGWAN_PUBLIC_PORT=3001 \
  XDG_CONFIG_HOME=/data/sagwan
# User 1000, like the first user of most Linux PCs: the owner of SAGWAN_DATA_DIR.
USER node
CMD ["node", "dist/main.js"]
