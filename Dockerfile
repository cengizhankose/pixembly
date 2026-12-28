# The public site: the built game behind site/server.ts. The Wasm module is committed, so no Blood compiler here.
FROM oven/bun:1.4.4-alpine AS build
WORKDIR /app/web
COPY web/package.json web/bun.lock ./
RUN bun install --frozen-lockfile
COPY web/ ./
RUN VITE_PIXEMBLY_SITE=1 bun run build

FROM oven/bun:1.4.4-alpine
WORKDIR /app/site
COPY site/ ./
COPY --from=build /app/web/dist ../web/dist
USER bun
EXPOSE 3000
CMD ["bun", "run", "server.ts"]
