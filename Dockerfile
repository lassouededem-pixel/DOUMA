FROM node:22-alpine
ENV NODE_ENV=production \
    PAYMENTS_LOG=/app/data/payments.log \
    ORDERS_LOG=/app/data/orders.log
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY config.js stripe.js pages.js server.js ./
COPY public ./public
RUN mkdir -p /app/data && chown node:node /app/data
USER node
EXPOSE 3000
CMD ["node", "server.js"]
