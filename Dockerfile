FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG CLIENT_BUILD_SHA=unknown
ENV CLIENT_BUILD_SHA=$CLIENT_BUILD_SHA
ENV VITE_FOX_PROXY_URL=wss://fox.horenso.dev/proxy
RUN npm run build && npx esbuild proxy/src/server.mjs --bundle --platform=node --format=esm --packages=external --outfile=dist/server.mjs

FROM node:26-alpine
ARG CLIENT_BUILD_SHA=unknown
LABEL org.opencontainers.image.source="https://github.com/horenso/fox-client" \
      org.opencontainers.image.revision=$CLIENT_BUILD_SHA
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules/ws ./node_modules/ws
COPY --from=build --chown=node:node /app/client/dist ./client/dist
COPY --from=build --chown=node:node /app/dist/server.mjs ./server.mjs
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:8080/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "server.mjs"]
