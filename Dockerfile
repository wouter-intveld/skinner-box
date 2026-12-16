# Build stage: download game data, generate world.json and build the static app.
FROM oven/bun:1.4.5-alpine AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
# The data layer copies only the generator and its inputs, so app changes reuse it.
# Downloads (classic-db, pfQuest, forever-db, wago.tools) refresh only when this layer rebuilds, for example with --no-cache.
COPY scripts/build-data.ts ./scripts/
COPY scripts/sources ./scripts/sources
COPY scripts/world ./scripts/world
COPY src/lib/world.ts src/lib/shape.ts src/lib/csv.ts ./src/lib/
COPY data ./data
RUN bun run data
COPY . .
RUN bun run build

FROM nginx:1.30-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
