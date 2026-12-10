# ==============================================================================
# ReachInbox Backend API & BullMQ Worker Production Image
# ==============================================================================
FROM node:22-alpine AS builder

WORKDIR /app

# Install OpenSSL for Prisma engines on Alpine
RUN apk add --no-cache openssl

COPY package*.json ./
RUN npm ci --no-audit --no-fund

COPY tsconfig.json ./
COPY prisma ./prisma
COPY src ./src

# Dummy URLs only for prisma generate during build (overridden at runtime)
ENV DATABASE_URL="postgresql://postgres:postgres@localhost:5432/reachinbox?schema=public"
ENV DIRECT_URL="postgresql://postgres:postgres@localhost:5432/reachinbox?schema=public"

RUN npx prisma generate
RUN npm run build

FROM node:22-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production

RUN apk add --no-cache openssl

COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
RUN npm install -g prisma@^6.6.0 --no-audit --no-fund

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma

USER node

EXPOSE 4000

CMD ["sh", "-c", "prisma migrate deploy && node dist/server.js"]
