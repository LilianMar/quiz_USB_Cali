# ============================================================
# Plataforma Docente — USB Cali
# ============================================================
#
# DEBIAN SLIM Y NO ALPINE, a proposito. `better-sqlite3` instala con
# `prebuild-install || node-gyp rebuild`, y sus binarios precompilados son
# para glibc. En Alpine (musl) no encuentra ninguno y cae a compilar, lo que
# obliga a meter python3, make y g++ en la imagen. Debian slim con el binario
# ya hecho sale mas pequeno y mucho mas predecible.
#
# Dos etapas: la primera instala dependencias, la segunda solo las copia. Asi
# el gestor de paquetes y sus cachés no llegan a produccion.

# ---------------- Etapa 1: dependencias ----------------
FROM node:20-bookworm-slim AS deps

WORKDIR /app

# Herramientas de compilacion por si algun modulo nativo no tiene binario para
# esta arquitectura. En x64 y arm64 no se usan, pero sin ellas el fallo seria
# un error de compilacion en mitad del build en cualquier otra.
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 make g++ ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./

# `npm ci` respeta el lockfile exacto. `--omit=dev` deja fuera supertest y
# demas: en produccion no se ejecutan pruebas.
RUN npm ci --omit=dev

# ---------------- Etapa 2: ejecucion ----------------
FROM node:20-bookworm-slim AS runtime

# tini como PID 1: reaprovecha las senales y entierra los procesos zombis.
# El servidor ya cierra ordenadamente con SIGTERM (ver src/server.js), pero
# sin un init decente esa senal puede no llegarle nunca.
RUN apt-get update && apt-get install -y --no-install-recommends tini \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    PORT=3000 \
    DB_PATH=/data/app.db \
    UPLOAD_DIR=/data/uploads

WORKDIR /app

# `--chown` y `--chmod` no son cosmetica: el proyecto se desarrolla en un disco
# exFAT que da permisos 700 a todo, y COPY los conserva. Sin esto los archivos
# llegan como root:root sin lectura para otros, y el usuario `node` no puede
# leer ni src/server.js. Se fija aqui para que la imagen no dependa de los
# permisos que tuviera la maquina donde se construyo.
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node --chmod=644 package.json ./
COPY --chown=node:node --chmod=755 src/ ./src/
COPY --chown=node:node --chmod=755 public/ ./public/
COPY --chown=node:node --chmod=755 scripts/ ./scripts/
COPY --chown=node:node --chmod=644 seeds/ ./seeds/
COPY --chown=node:node --chmod=644 README.md ./

# Un .env VACIO.
#
# Seis guiones de package.json usan `node --env-file=.env`, que falla si el
# archivo no existe. En Docker la configuracion llega por variables de entorno,
# no por archivo, asi que aqui se crea vacio: los guiones arrancan y las
# variables reales pasan intactas.
#
# La alternativa limpia seria `--env-file-if-exists`, pero eso exige Node 20.12
# y el entorno de desarrollo esta en 20.9. Cuando actualices, se puede quitar.
RUN touch .env && chown node:node .env

# /data es el unico directorio que se escribe: la base y los procedimientos.
# Va como volumen, y su dueno es el usuario sin privilegios.
RUN mkdir -p /data/uploads /app/backups \
    && chown -R node:node /data /app/backups

# La imagen de Node trae el usuario `node`. Ejecutar como root un servidor que
# recibe archivos de fuera es regalar la maquina entera si algo falla.
USER node

EXPOSE 3000

# El healthcheck usa /healthz, que no toca la base ni escribe en el log.
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "-s", "--"]

# Las migraciones corren solas al arrancar (src/server.js): no hay forma de
# servir peticiones con un esquema desactualizado.
CMD ["node", "src/server.js"]
