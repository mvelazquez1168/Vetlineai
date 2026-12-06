# Imagen de DESARROLLO — corre ts-node-dev con hot reload contra el código
# montado como volumen desde docker-compose. No es la imagen de producción
# (esa se agrega cuando el proyecto llegue a esa fase: build multi-stage +
# `npm run build` + `node dist/index.js`).
FROM node:20-alpine

# EL CLIENTE DE POSTGRES, para que `restauracion-limpia` pueda hacer de
# verdad el pg_dump + pg_restore que prueba. Sin esto el verificador
# avisa que no lo corrió y la regla queda a medias — y la mitad que
# falta es justo la que encontró el defecto: el CHECK que no sobrevive a
# una restauración. Solo en la imagen de desarrollo.
RUN apk add --no-cache postgresql17-client

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .

EXPOSE 4000

CMD ["npm", "run", "dev"]
