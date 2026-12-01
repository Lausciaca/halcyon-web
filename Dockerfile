# syntax=docker/dockerfile:1
# Dos imágenes desde este archivo (las arma GitHub Actions):
#   --target web : la web estática servida por nginx
#   --target api : el servicio del formulario (server/index.mjs, Node 22 con SQLite incorporado)

# ---------- Web estática ----------
FROM nginx:stable-alpine AS web
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html clientes.html main.js styles.css robots.txt sitemap.xml favicon.ico favicon.svg apple-touch-icon.png /usr/share/nginx/html/
COPY assets /usr/share/nginx/html/assets
COPY fonts  /usr/share/nginx/html/fonts
COPY img    /usr/share/nginx/html/img
# Versiona styles.css y main.js con un hash de su contenido (?v=…), para que Cloudflare
# y los navegadores no sirvan una copia vieja después de un cambio.
RUN cd /usr/share/nginx/html \
 && v=$(cat styles.css main.js | md5sum | cut -c1-10) \
 && sed -i -E "s#/(styles\.css|main\.js)\"#/\1?v=$v\"#g" index.html clientes.html \
 && grep -q "styles.css?v=$v" index.html

# ---------- API del formulario ----------
FROM node:22-alpine AS api
WORKDIR /app
COPY server/index.mjs ./
RUN mkdir -p /data && chown node:node /data
USER node
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DB_PATH=/data/halcyon.sqlite
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
    CMD wget -qO- http://127.0.0.1:3000/api/salud >/dev/null || exit 1
CMD ["node", "index.mjs"]
