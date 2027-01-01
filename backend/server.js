"use strict";

import dotenv from "dotenv";

import app from "./app.js";
import { pool, testDatabaseConnection } from "./config/db.js";
import { runMigrations } from "./config/migrate.js";
import { deleteExpiredDropsService } from "./services/drops.service.js";

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";
const CLEANUP_EVERY_MS = 10 * 60 * 1000;

async function bootstrap() {
  try {
    const dbStatus = await testDatabaseConnection();

    console.log("[Hermes Drop] Base de datos conectada:", dbStatus.now);

    await runMigrations();

    console.log("[Hermes Drop] Esquema de base de datos al día.");

    const server = app.listen(PORT, HOST, () => {
      console.log("====================================================");
      console.log("Hermes Drop operativo");
      console.log(`Frontend: http://localhost:${PORT}`);
      console.log(`API:      http://localhost:${PORT}/api`);
      console.log("====================================================");
    });

    // Limpieza periódica de Drops expirados.
    const cleanupTimer = setInterval(async () => {
      try {
        const result = await deleteExpiredDropsService();

        if (result.deletedCount) {
          console.log(`[Hermes Drop] Limpieza: ${result.deletedCount} Drop(s) expirados eliminados.`);
        }
      } catch (error) {
        console.error("[Hermes Drop] Falló la limpieza:", error.message);
      }
    }, CLEANUP_EVERY_MS);

    cleanupTimer.unref();

    const shutdown = (signal) => {
      console.log(`[Hermes Drop] ${signal} recibido, cerrando...`);
      clearInterval(cleanupTimer);
      server.close(async () => {
        await pool.end().catch(() => {});
        process.exit(0);
      });
      setTimeout(() => process.exit(1), 8000).unref();
    };

    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));
  } catch (error) {
    console.error("[Hermes Drop] No se pudo iniciar el servidor.");
    console.error(error.message);
    process.exit(1);
  }
}

bootstrap();
