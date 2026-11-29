# API de SOS Conductores
FROM node:24-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY scripts ./scripts
COPY assets ./assets

EXPOSE 4000
USER node

# Las variables (MONGODB_URI, JWT_SECRET, R2_*, SMTP_*, etc.) se pasan desde el servidor.
CMD ["node", "src/index.js"]
