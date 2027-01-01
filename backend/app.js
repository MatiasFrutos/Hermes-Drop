"use strict";

import express from "express";
import compression from "compression";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import path from "path";
import { fileURLToPath } from "url";

import dropsRoutes from "./routes/drops.routes.js";
import { errorHandler, notFoundHandler } from "./middlewares/errorHandler.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const rootDir = path.resolve(__dirname, "..");
const frontendDir = path.join(rootDir, "frontend");
const isProduction = process.env.NODE_ENV === "production";

const app = express();

// Detrás de Nginx/Caddy: usar la IP real del visitante.
app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false
  })
);

app.use(compression());

app.use(
  cors({
    origin: true,
    credentials: false
  })
);

app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ extended: true }));

if (process.env.NODE_ENV !== "test") {
  app.use(morgan(isProduction ? "tiny" : "dev"));
}

app.use(
  express.static(frontendDir, {
    etag: true,
    maxAge: isProduction ? "1h" : 0,
    setHeaders(response, filePath) {
      // HTML, service worker y código propio se revalidan siempre (ETag): un despliegue
      // nuevo llega al instante. Imágenes y librerías sí se cachean.
      if (/\.(html|js|css|webmanifest)$/.test(filePath) && !filePath.includes(`${path.sep}vendor${path.sep}`)) {
        response.setHeader("Cache-Control", "no-cache");
      }
    }
  })
);

app.get("/api", (request, response) => {
  response.json({
    ok: true,
    message: "Hermes Drop API operativa.",
    data: {
      service: "Hermes Drop",
      mode: isProduction ? "production" : "development",
      auth: "none",
      version: "0.2.0"
    }
  });
});

app.get("/api/health", (request, response) => {
  response.json({ ok: true, uptime: Math.round(process.uptime()) });
});

app.use("/api/drops", dropsRoutes);
app.use("/api", notFoundHandler);

app.get("*", (request, response) => {
  response.setHeader("Cache-Control", "no-cache");
  response.sendFile(path.join(frontendDir, "index.html"));
});

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
