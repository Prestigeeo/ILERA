FROM node:22-alpine AS base

FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
ARG NEXT_PUBLIC_API_BASE_URL=http://localhost:8000
ARG NEXT_PUBLIC_USE_MOCKS=false
ARG NEXT_PUBLIC_APPROVAL_METHOD=otp
ARG NEXT_PUBLIC_DEMO_MODE=true
RUN npm run build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
RUN addgroup --system --gid 1001 ilera && adduser --system --uid 1001 ilera
COPY --from=builder /app/public ./public
COPY --from=builder --chown=ilera:ilera /app/.next/standalone ./
COPY --from=builder --chown=ilera:ilera /app/.next/static ./.next/static
USER ilera
EXPOSE 3000
ENV PORT=3000 HOSTNAME="0.0.0.0"
CMD ["node", "server.js"]
