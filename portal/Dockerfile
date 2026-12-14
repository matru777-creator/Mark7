# Mark7 Portal. Multi-arch: node:22-alpine publishes linux/amd64 and linux/arm64 (Oracle Ampere A1).
# All dependencies are pure JavaScript (bcryptjs, pg, nodemailer), so no native build step on arm64.
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY src ./src
COPY public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:3000/healthz >/dev/null || exit 1
CMD ["node", "--max-old-space-size=192", "src/server.js"]
