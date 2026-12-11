# Imagen de producción alternativa a Render nativo.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY migraciones ./migraciones
COPY scripts ./scripts
USER node
EXPOSE 3000
# Aplica migraciones pendientes, siembra lo que falte (idempotente) e inicia la API.
CMD ["sh", "-c", "node scripts/migrar.js && node scripts/sembrar.js && node src/servidor.js"]
