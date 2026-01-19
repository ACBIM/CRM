FROM node:20-alpine AS base
WORKDIR /app
RUN apk add --no-cache openssl

FROM base AS deps
RUN corepack enable && corepack prepare pnpm@8.11.0 --activate
COPY package.json pnpm-lock.yaml* ./
RUN pnpm install --frozen-lockfile || pnpm install
COPY . .

FROM deps AS build
RUN pnpm prisma:generate
RUN pnpm build

FROM node:20-alpine AS runtime
WORKDIR /app
RUN apk add --no-cache openssl chromium nss freetype harfbuzz ttf-freefont fontconfig
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/assets ./assets
COPY package.json ./package.json
RUN corepack enable && corepack prepare pnpm@8.11.0 --activate && pnpm install --frozen-lockfile || pnpm install
RUN pnpm prisma:generate
ENV NODE_ENV=production
CMD ["node", "dist/main.js"]
