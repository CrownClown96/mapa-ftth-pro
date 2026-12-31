FROM node:24-alpine
WORKDIR /srv/servidor
COPY servidor/package.json servidor/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY servidor/servidor.js servidor/banco.js servidor/criar-admin.js ./
COPY index.html equipe.js sw.js manifest.webmanifest icon.svg icon-192.png icon-512.png /srv/app/
COPY lib /srv/app/lib
RUN mkdir -p /dados/fotos && chown node:node /dados/fotos
ENV NODE_ENV=production PUBLICO=/srv/app FOTOS=/dados/fotos PORTA=3000
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s CMD wget -qO- http://127.0.0.1:3000/api/saude || exit 1
CMD ["node","servidor.js"]
