# Hermes Drop

<p align="center">
  <img src="frontend/public/hermes-icon.png" alt="Hermes Drop" width="112" height="112" />
</p>

<p align="center"><strong>Mensajes que solo se abren cuando estás en el lugar correcto.</strong><br />Sin cuentas, sin registro.</p>

## Qué hace

- **Crear un Drop:** texto, tipo (nota, pista, regalo, recuerdo, aviso), foto opcional, radio de lectura, duración, cantidad de lecturas y palabra clave opcional.
- **Dónde:** tu posición GPS o un punto elegido en el mapa.
- **Sonar:** muestra los Drops a tu alcance y cuántos hay escondidos en 2 km, sin revelar dónde.
- **Rastreo frío/caliente:** te guía hasta un Drop diciendo solo si te acercás o te alejás.
- **Cápsula del tiempo:** un Drop que no se puede abrir hasta cierta hora.
- **Rastros:** un Drop puede llevar al siguiente y armar una búsqueda del tesoro.
- **Secretos:** Drops que no aparecen en búsquedas ni en el sonar; solo con el código.
- **Pista pública:** una frase visible antes de abrirlo.
- **Sellos:** cada código genera un sello único. Para leer hay que romperlo.
- **Ecos:** quien lee puede dejar una reacción y unas palabras; el autor ve cada lectura.
- **Pasaporte:** los sellos de todo lo que abriste, con una copia del texto, solo en tu dispositivo.
- **Compartir:** cada Drop tiene un código (`HD-XXXXXX`) y un enlace (`/?d=HD-XXXXXX`).
- **Herramientas:** tema claro/oscuro, color de acento, medir distancias, capas del mapa, bitácora, paleta de comandos (`Ctrl+K`).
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
| `GET` | `/api/drops/sonar?lat&lng` | Cantidad de Drops en 2 km y distancia al más cercano (sin posiciones). |
| `POST` | `/api/drops/echo` | Reacción o respuesta del lector (`replyToken`). |
| `POST` | `/api/drops/activity` | Lecturas y ecos de Drops propios (`code` + `ownerToken`). |
| `POST` | `/api/drops/status` | Estado de una lista de códigos. |
| `POST` | `/api/drops/report` | Reportar un Drop. |
| `DELETE` | `/api/drops/:code` | Borrar un Drop propio (`ownerToken`). |
| `GET` | `/api/drops/stats` | Cantidad de Drops activos. |
| `GET` | `/api/health` | Chequeo de vida. |

## Variables de entorno

Ver `.env.example`. Las importantes: `DATABASE_URL`, `IP_HASH_SECRET`, `PORT` y `NODE_ENV=production`.

## Licencia

MIT. Leaflet se distribuye bajo su propia licencia (`frontend/vendor/leaflet/LICENSE`).
