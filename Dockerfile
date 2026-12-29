# Imagem única do deploy: a API também entrega o build do frontend. Fica tudo na
# mesma origem, então o cookie do refresh token funciona sem CORS.

# ---- Frontend: gera os arquivos estáticos ----
FROM node:24-alpine AS frontend
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
# O Render também passa as variáveis do serviço como build args.
ARG DEMO_MODE=false
RUN VITE_DEMO_MODE=$DEMO_MODE npm run build

# ---- Backend: compila e fica só com as dependências de produção ----
FROM node:24-alpine AS backend
WORKDIR /app
# O postinstall gera o Prisma Client, então o schema já precisa estar aqui. O tsconfig
# também: sem ele, o Prisma gera imports ".ts", que quebram depois de compilar.
COPY backend/package.json backend/package-lock.json backend/prisma.config.ts backend/tsconfig.json ./
COPY backend/prisma ./prisma
RUN npm ci
COPY backend/ ./
RUN npm run build && npm prune --omit=dev

# ---- Imagem final ----
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV FRONTEND_DIR=public
ENV CHECKPOINT_DISABLE=1
COPY --from=backend /app/package.json /app/prisma.config.ts ./
COPY --from=backend /app/node_modules ./node_modules
COPY --from=backend /app/prisma ./prisma
COPY --from=backend /app/dist ./dist
COPY --from=frontend /app/dist ./public
USER node
EXPOSE 3000
# Aplica as migrations pendentes e sobe a API. O exec faz o Node receber o SIGTERM
# direto, para terminar os jobs em andamento antes de desligar.
CMD ["sh", "-c", "node dist/migrate && exec node dist/main"]
