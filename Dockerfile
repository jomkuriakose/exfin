# Builds the app and its server, then keeps only the result. See "Host it yourself" in the README.
FROM node:24-alpine AS build
WORKDIR /exfin
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build && npm run build:server

FROM node:24-alpine
WORKDIR /exfin
COPY --from=build /exfin/dist ./dist
COPY --from=build /exfin/build/server.mjs ./server.mjs
COPY migrations ./migrations
RUN mkdir /data && chown node:node /data
USER node
ENV DATA=/data PORT=8080 NODE_ENV=production
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD ["node", "-e", "fetch('http://localhost:8080/api/me').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server.mjs"]
