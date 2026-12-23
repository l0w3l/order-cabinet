# Стенд «Кабинет покупателя»: REST API + Swagger + CRM + собранный фронтенд.
#
# Сборка (фронтенд должен быть уже собран командой `npm run build`):
#   docker build -t order-cabinet:local .
# Запуск:
#   docker run -d --name order-cabinet --restart unless-stopped \
#     -p 127.0.0.1:3210:3000 -v order-cabinet-data:/app/data \
#     -e ADMIN_USER=admin -e ADMIN_PASSWORD=demo-crm-853933 \
#     order-cabinet:local
FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production

# Только production-зависимости сервера (fastify, swagger, typebox, tsx)
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Код сервера вместе с админкой (server/admin) и seed-данными
COPY server ./server
COPY src/data/order.json ./src/data/order.json
COPY dist ./dist

RUN mkdir -p /app/data && chown -R node:node /app/data
USER node

ENV PORT=3000 \
    HOST=0.0.0.0 \
    DATA_DIR=/app/data
EXPOSE 3000

CMD ["node", "--import", "tsx", "server/index.ts"]
