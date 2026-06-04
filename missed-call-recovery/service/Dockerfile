FROM node:26-alpine

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev || npm install --omit=dev
COPY missed-call-recovery/service ./missed-call-recovery/service

ENV PORT=8787
EXPOSE 8787

CMD ["node", "missed-call-recovery/service/server.js"]
