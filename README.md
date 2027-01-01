# Hermes Drop

<p align="center">
  <img src="frontend/public/hermes-icon.png" alt="Hermes Drop" width="112" height="112" />
</p>

<p align="center"><strong>Mensajes que solo se abren cuando estás en el lugar correcto.</strong><br />Sin cuentas, sin registro.</p>

## Qué hace

- **Crear un Drop:** texto, tipo (nota, pista, regalo, recuerdo, aviso), foto opcional, radio de lectura, duración, cantidad de lecturas y palabra clave opcional.
- **Dónde:** tu posición GPS o un punto elegido en el mapa.
- **Explorar:** busca los Drops que podés abrir desde donde estás; filtros y alertas de cercanía.
- **Compartir:** cada Drop tiene un código (`HD-XXXXXX`) y un enlace (`/?d=HD-XXXXXX`). Quien lo recibe ve a qué distancia está.
- **Mis Drops:** estado en vivo (lecturas, tiempo restante), borrar del servidor, copia local de lo que leíste, exportar/importar.
- **Herramientas:** tema claro/oscuro, color de acento, medir distancias en el mapa, capas, paleta de comandos (`Ctrl+K`).
- **App instalable (PWA)** con vista móvil propia.

## Tecnología

Node.js + Express, PostgreSQL y un frontend sin build (HTML, CSS y módulos JS). Leaflet va incluido en `frontend/vendor`, sin CDN. Las teselas del mapa vienen de CARTO / OpenStreetMap.

## Correr en tu máquina

Requisitos: Node 18+ y PostgreSQL 13+.

```bash
cp .env.example .env      # completar DATABASE_URL
npm install
npm run dev
```

Abrí `http://localhost:3000`. Las tablas se crean solas al arrancar (`database/schema.sql`).

## Subir a un VPS (Ubuntu/Debian)

El navegador solo entrega la ubicación por **HTTPS**, así que hace falta un dominio con certificado.

```bash
# 1. Base de datos (una sola vez)
sudo -u postgres psql -c "CREATE USER hermes WITH PASSWORD 'CAMBIAR_PASSWORD';" -c "CREATE DATABASE hermes_drop OWNER hermes;"

# 2. Código y configuración
git clone https://github.com/MatiasFrutos/Hermes-Drop.git
cd Hermes-Drop
cp .env.example .env && nano .env     # DATABASE_URL e IP_HASH_SECRET
npm ci --omit=dev

# 3. Arrancar y dejarlo corriendo
sudo npm install -g pm2
pm2 start ecosystem.config.cjs --env production
pm2 save && pm2 startup

# 4. Nginx + HTTPS
sudo cp deploy/nginx.conf /etc/nginx/sites-available/hermes-drop   # editar el dominio
sudo ln -s /etc/nginx/sites-available/hermes-drop /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d tu-dominio.com
```

Para actualizar después: `git pull && npm ci --omit=dev && pm2 reload hermes-drop`.

## API

| Método | Ruta | Uso |
| --- | --- | --- |
| `POST` | `/api/drops` | Crear un Drop. Devuelve `publicCode` y `ownerToken`. |
| `GET` | `/api/drops/nearby?lat&lng` | Drops que se pueden abrir desde esa posición. |
| `GET` | `/api/drops/peek/:code?lat&lng` | Datos públicos de un Drop y distancia. |
| `POST` | `/api/drops/unlock` | Abrir un Drop (`publicCode`, `latitude`, `longitude`, `keyword`). |
| `POST` | `/api/drops/status` | Estado de una lista de códigos. |
| `POST` | `/api/drops/report` | Reportar un Drop. |
| `DELETE` | `/api/drops/:code` | Borrar un Drop propio (`ownerToken`). |
| `GET` | `/api/drops/stats` | Cantidad de Drops activos. |
| `GET` | `/api/health` | Chequeo de vida. |

## Variables de entorno

Ver `.env.example`. Las importantes: `DATABASE_URL`, `IP_HASH_SECRET`, `PORT` y `NODE_ENV=production`.

## Licencia

MIT. Leaflet se distribuye bajo su propia licencia (`frontend/vendor/leaflet/LICENSE`).
