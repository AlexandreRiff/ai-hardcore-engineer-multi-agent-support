# syntax=docker/dockerfile:1
FROM node:26.14.0-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# Imagem de testes: código-fonte e dependências de desenvolvimento.
FROM deps AS test
COPY . .
CMD ["npx", "vitest", "run"]

FROM node:26.14.0-slim AS runtime
ENV NODE_ENV=production TZ=America/Sao_Paulo
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY drizzle ./drizzle
COPY data ./data
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
