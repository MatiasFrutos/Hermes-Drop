"use strict";

import crypto from "crypto";

import { query } from "../config/db.js";
import { calculateDistanceMeters, isInsideRadius } from "../utils/distance.js";
import { compareKeyword, hashIp, hashKeyword, hashToken } from "../utils/hash.js";

const METERS_PER_DEGREE = 111320;

function httpError(message, statusCode, code, extra = {}) {
  const error = new Error(message);

  error.statusCode = statusCode;
  error.code = code;
  Object.assign(error, extra);

  return error;
}

function readsLeft(drop) {
  const max = Number(drop.max_reads);

  return max > 0 ? Math.max(max - Number(drop.read_count), 0) : null;
}

export async function createDropService(data, requestIp) {
  const publicCode = await generateUniquePublicCode();
  const keywordHash = await hashKeyword(data.keyword);
  const ownerToken = crypto.randomBytes(24).toString("hex");
  const expiresAt = new Date(Date.now() + data.durationMinutes * 60 * 1000);

  const result = await query(
    `
      INSERT INTO drops (
        public_code, title, message, image_data_url, latitude, longitude,
        radius_meters, keyword_hash, has_keyword, expires_at, creator_ip_hash,
        kind, max_reads, owner_token_hash
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
      RETURNING id, public_code, title, latitude, longitude, radius_meters,
        has_keyword, expires_at, created_at, kind, max_reads,
        (image_data_url IS NOT NULL) AS has_image;
    `,
    [
      publicCode,
      data.title || null,
      data.message,
      data.imageDataUrl || null,
      data.latitude,
      data.longitude,
      data.radiusMeters,
      keywordHash,
      Boolean(keywordHash),
      expiresAt,
      hashIp(requestIp),
      data.kind,
      data.maxReads,
      hashToken(ownerToken)
    ]
  );

  const drop = result.rows[0];

  return {
    id: drop.id,
    publicCode: drop.public_code,
    ownerToken,
    title: drop.title,
    kind: drop.kind,
    maxReads: Number(drop.max_reads),
    latitude: Number(drop.latitude),
    longitude: Number(drop.longitude),
    radiusMeters: Number(drop.radius_meters),
    hasKeyword: drop.has_keyword,
    hasImage: drop.has_image,
    expiresAt: drop.expires_at,
    createdAt: drop.created_at
  };
}

export async function getNearbyDropsService(position) {
  // Caja delimitadora: la base filtra por zona y no trae imágenes.
  const maxRadius = Number(process.env.DROP_MAX_RADIUS_METERS || 500);
  const latDelta = maxRadius / METERS_PER_DEGREE;
  const lngDelta = maxRadius / (METERS_PER_DEGREE * Math.max(Math.cos((position.latitude * Math.PI) / 180), 0.01));

  const result = await query(
    `
      SELECT public_code, title, latitude, longitude, radius_meters, has_keyword,
        kind, max_reads, read_count, expires_at, created_at,
        (image_data_url IS NOT NULL) AS has_image
      FROM drops
      WHERE is_active = TRUE
        AND is_reported = FALSE
        AND expires_at > NOW()
        AND latitude BETWEEN $1 AND $2
        AND longitude BETWEEN $3 AND $4
      ORDER BY created_at DESC
      LIMIT 300;
    `,
    [
      position.latitude - latDelta,
      position.latitude + latDelta,
      position.longitude - lngDelta,
      position.longitude + lngDelta
    ]
  );

  return result.rows
    .map((drop) => {
      const distanceMeters = calculateDistanceMeters(position, {
        latitude: Number(drop.latitude),
        longitude: Number(drop.longitude)
      });

      return {
        publicCode: drop.public_code,
        title: drop.title || "Drop Hermes",
        kind: drop.kind,
        latitude: Number(drop.latitude),
        longitude: Number(drop.longitude),
        radiusMeters: Number(drop.radius_meters),
        hasKeyword: drop.has_keyword,
        hasImage: drop.has_image,
        readsLeft: readsLeft(drop),
        distanceMeters,
        canUnlock: isInsideRadius(distanceMeters, Number(drop.radius_meters)),
        expiresAt: drop.expires_at,
        createdAt: drop.created_at
      };
    })
    .filter((drop) => drop.canUnlock)
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
}

async function findAvailableDrop(publicCode) {
  const result = await query(
    `
      SELECT id, public_code, title, message, image_data_url, latitude, longitude,
        radius_meters, keyword_hash, has_keyword, kind, max_reads, read_count,
        expires_at, is_active, is_reported
      FROM drops
      WHERE public_code = $1
      LIMIT 1;
    `,
    [publicCode]
  );

  const drop = result.rows[0];

  if (!drop) {
    throw httpError("Drop no encontrado.", 404, "DROP_NOT_FOUND");
  }

  if (!drop.is_active || drop.is_reported || new Date(drop.expires_at).getTime() <= Date.now()) {
    throw httpError("Drop no disponible.", 410, "DROP_NOT_AVAILABLE");
  }

  return drop;
}

// Datos públicos de un Drop a partir de su código (para enlaces compartidos).
export async function peekDropService(publicCode, position) {
  const drop = await findAvailableDrop(publicCode);

  const peek = {
    publicCode: drop.public_code,
    title: drop.title || "Drop Hermes",
    kind: drop.kind,
    radiusMeters: Number(drop.radius_meters),
    hasKeyword: drop.has_keyword,
    hasImage: Boolean(drop.image_data_url),
    readsLeft: readsLeft(drop),
    expiresAt: drop.expires_at,
    distanceMeters: null,
    canUnlock: null
  };

  if (position) {
    peek.distanceMeters = calculateDistanceMeters(position, {
      latitude: Number(drop.latitude),
      longitude: Number(drop.longitude)
    });
    peek.canUnlock = isInsideRadius(peek.distanceMeters, peek.radiusMeters);
  }

  return peek;
}

export async function unlockDropService(data) {
  const drop = await findAvailableDrop(data.publicCode);

  const distanceMeters = calculateDistanceMeters(
    { latitude: data.latitude, longitude: data.longitude },
    { latitude: Number(drop.latitude), longitude: Number(drop.longitude) }
  );

  if (!isInsideRadius(distanceMeters, Number(drop.radius_meters))) {
    throw httpError("Ubicación fuera de rango.", 403, "LOCATION_OUT_OF_RANGE", {
      distanceMeters,
      radiusMeters: Number(drop.radius_meters)
    });
  }

  if (drop.has_keyword) {
    const keywordMatches = await compareKeyword(data.keyword, drop.keyword_hash);

    if (!keywordMatches) {
      throw httpError("Palabra clave incorrecta.", 403, "INVALID_KEYWORD");
    }
  }

  // Cuenta la lectura de forma atómica y borra el Drop si llegó al máximo.
  const counted = await query(
    `
      UPDATE drops
      SET read_count = read_count + 1, updated_at = NOW()
      WHERE id = $1 AND (max_reads = 0 OR read_count < max_reads)
      RETURNING read_count, max_reads;
    `,
    [drop.id]
  );

  if (!counted.rows[0]) {
    throw httpError("Drop no disponible.", 410, "DROP_NOT_AVAILABLE");
  }

  const readCount = Number(counted.rows[0].read_count);
  const maxReads = Number(counted.rows[0].max_reads);
  const exhausted = maxReads > 0 && readCount >= maxReads;

  if (exhausted) {
    await query(`DELETE FROM drops WHERE id = $1;`, [drop.id]);
  }

  return {
    publicCode: drop.public_code,
    title: drop.title || "Hermes Drop",
    kind: drop.kind,
    message: drop.message,
    imageDataUrl: drop.image_data_url || "",
    distanceMeters,
    radiusMeters: Number(drop.radius_meters),
    readsLeft: maxReads > 0 ? maxReads - readCount : null,
    deletedAfterRead: exhausted
  };
}

export async function reportDropService(publicCode) {
  const result = await query(
    `
      UPDATE drops
      SET
        report_count = report_count + 1,
        is_reported = CASE WHEN report_count + 1 >= 3 THEN TRUE ELSE is_reported END,
        updated_at = NOW()
      WHERE public_code = $1
      RETURNING public_code, report_count, is_reported;
    `,
    [publicCode]
  );

  if (!result.rows[0]) {
    throw httpError("Drop no encontrado.", 404, "DROP_NOT_FOUND");
  }

  return {
    publicCode: result.rows[0].public_code,
    reportCount: Number(result.rows[0].report_count),
    isReported: result.rows[0].is_reported
  };
}

// Estado de una lista de códigos (para "Mis Drops").
export async function getDropsStatusService(codes) {
  const result = await query(
    `
      SELECT public_code, read_count, max_reads, expires_at, is_reported
      FROM drops
      WHERE public_code = ANY($1::text[]);
    `,
    [codes]
  );

  const found = new Map(result.rows.map((row) => [row.public_code, row]));

  return codes.map((code) => {
    const row = found.get(code);

    if (!row) {
      return { publicCode: code, exists: false };
    }

    return {
      publicCode: code,
      exists: true,
      readCount: Number(row.read_count),
      maxReads: Number(row.max_reads),
      isReported: row.is_reported,
      expiresAt: row.expires_at
    };
  });
}

// Borrado por el autor, usando el token que recibió al crear el Drop.
export async function deleteOwnDropService(publicCode, ownerToken) {
  const result = await query(
    `
      DELETE FROM drops
      WHERE public_code = $1 AND owner_token_hash = $2
      RETURNING public_code;
    `,
    [publicCode, hashToken(ownerToken)]
  );

  if (!result.rows[0]) {
    throw httpError("No se pudo borrar: el Drop no existe o no es tuyo.", 404, "DROP_NOT_FOUND");
  }

  return { publicCode };
}

export async function getStatsService() {
  const result = await query(
    `
      SELECT
        COUNT(*) FILTER (WHERE is_active AND NOT is_reported AND expires_at > NOW()) AS active,
        COALESCE(SUM(read_count), 0) AS reads
      FROM drops;
    `
  );

  return {
    activeDrops: Number(result.rows[0].active),
    totalReads: Number(result.rows[0].reads)
  };
}

export async function deleteExpiredDropsService() {
  const result = await query(
    `
      DELETE FROM drops
      WHERE expires_at <= NOW()
      RETURNING public_code;
    `
  );

  return {
    deletedCount: result.rowCount,
    drops: result.rows.map((row) => row.public_code)
  };
}

async function generateUniquePublicCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const bytes = crypto.randomBytes(6);
    const publicCode = `HD-${Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("")}`;

    const result = await query(`SELECT 1 FROM drops WHERE public_code = $1 LIMIT 1;`, [publicCode]);

    if (!result.rows.length) {
      return publicCode;
    }
  }

  throw httpError("No se pudo generar un código único.", 500, "PUBLIC_CODE_GENERATION_FAILED");
}
