"use strict";

import { readFile } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

import { query } from "./db.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.resolve(__dirname, "..", "..", "database", "schema.sql");

// Aplica database/schema.sql al arrancar. El archivo es idempotente.
export async function runMigrations() {
  const sql = await readFile(schemaPath, "utf8");

  await query(sql);
}
