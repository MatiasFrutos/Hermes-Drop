"use strict";

import crypto from "crypto";

import { query } from "../config/db.js";
import { calculateDistanceMeters, isInsideRadius } from "../utils/distance.js";
import { compareKeyword, hashIp, hashKeyword, hashToken } from "../utils/hash.js";

const METERS_PER_DEGREE = 111320;
const SONAR_RANGE_METERS = 2000;
const SONAR_STEP_METERS = 10;
const READS_KEPT_DAYS = 30;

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
  const opensAt = data.opensInMinutes > 0 ? new Date(Date.now() + data.opensInMinutes * 60 * 1000) : null;

  if (data.nextCode) {
    const next = await query(`SELECT 1 FROM drops WHERE public_code = $1 AND expires_at > NOW() LIMIT 1;`, [data.nextCode]);

    if (!next.rows.length) {
      throw httpError("La siguiente parada no existe o ya expiró.", 400, "NEXT_DROP_NOT_FOUND");
    }
  }

  const result = await query(
    `
      INSERT INTO drops (
        public_code, title, message, image_data_url, latitude, longitude,
        radius_meters, keyword_hash, has_keyword, expires_at, creator_ip_hash,
        kind, max_reads, owner_token_hash, hint, opens_at, next_code, unlisted
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
      RETURNING id, public_code, title, latitude, longitude, radius_meters,
        has_keyword, expires_at, created_at, kind, max_reads, opens_at, next_code, unlisted,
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
      hashToken(ownerToken),
      data.hint || null,
      opensAt,
      data.nextCode || null,
      data.unlisted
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
    opensAt: drop.opens_at,
    nextCode: drop.next_code,
    unlisted: drop.unlisted,
    expiresAt: drop.expires_at,
    createdAt: drop.created_at
  };
}

function boundingBox(position, meters) {
  const latDelta = meters / METERS_PER_DEGREE;
  const lngDelta = meters / (METERS_PER_DEGREE * Math.max(Math.cos((position.latitude * Math.PI) / 180), 0.01));

  return [position.latitude - latDelta, position.latitude + latDelta, position.longitude - lngDelta, position.longitude + lngDelta];
}

// Sonar: cuántos Drops públicos hay en la zona y a qué distancia está el borde del más
// cercano. Nunca devuelve posiciones ni códigos, y redondea la distancia.
export async function getSonarService(position) {
  const result = await query(
    `
      SELECT latitude, longitude, radius_meters
      FROM drops
      WHERE is_active = TRUE AND is_reported = FALSE AND unlisted = FALSE
        AND expires_at > NOW()
        AND latitude BETWEEN $1 AND $2
        AND longitude BETWEEN $3 AND $4
      LIMIT 500;
    `,
    boundingBox(position, SONAR_RANGE_METERS)
  );

  let inReach = 0;
  let hidden = 0;
  let nearest = null;

  result.rows.forEach((drop) => {
    const distance = calculateDistanceMeters(position, { latitude: Number(drop.latitude), longitude: Number(drop.longitude) });
    const toEdge = distance - Number(drop.radius_meters);

    if (toEdge <= 0) {
      inReach += 1;
      return;
    }

    if (distance > SONAR_RANGE_METERS) return;

    hidden += 1;
    nearest = nearest === null ? toEdge : Math.min(nearest, toEdge);
  });

  return {
    rangeMeters: SONAR_RANGE_METERS,
    inReach,
    hidden,
    nearestMeters: nearest === null ? null : Math.max(SONAR_STEP_METERS, Math.round(nearest / SONAR_STEP_METERS) * SONAR_STEP_METERS)
  };
}

export async function getNearbyDropsService(position) {
  // Caja delimitadora: la base filtra por zona y no trae imágenes.
  const maxRadius = Number(process.env.DROP_MAX_RADIUS_METERS || 500);

  const result = await query(
    `
      SELECT public_code, title, latitude, longitude, radius_meters, has_keyword,
        kind, max_reads, read_count, expires_at, created_at, hint, opens_at,
        (image_data_url IS NOT NULL) AS has_image
      FROM drops
      WHERE is_active = TRUE
        AND is_reported = FALSE
        AND unlisted = FALSE
        AND expires_at > NOW()
        AND latitude BETWEEN $1 AND $2
        AND longitude BETWEEN $3 AND $4
      ORDER BY created_at DESC
      LIMIT 300;
    `,
    boundingBox(position, maxRadius)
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
        hint: drop.hint || "",
        opensAt: drop.opens_at,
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
        expires_at, is_active, is_reported, hint, opens_at, next_code, owner_token_hash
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
    hint: drop.hint || "",
    opensAt: drop.opens_at,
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

  if (drop.opens_at && new Date(drop.opens_at).getTime() > Date.now()) {
    throw httpError("Esta cápsula todavía no se puede abrir.", 403, "NOT_YET_OPEN", { opensAt: drop.opens_at });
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

  // Acuse de lectura para el autor. El lector recibe un token de un solo uso para dejar un eco.
  const replyToken = crypto.randomBytes(24).toString("hex");

  await query(
    `
      INSERT INTO drop_reads (public_code, owner_token_hash, reply_token_hash, distance_meters)
      VALUES ($1, $2, $3, $4);
    `,
    [drop.public_code, drop.owner_token_hash, hashToken(replyToken), distanceMeters]
  );

  return {
    publicCode: drop.public_code,
    title: drop.title || "Hermes Drop",
    kind: drop.kind,
    message: drop.message,
    imageDataUrl: drop.image_data_url || "",
    distanceMeters,
    radiusMeters: Number(drop.radius_meters),
    readsLeft: maxReads > 0 ? maxReads - readCount : null,
    deletedAfterRead: exhausted,
    nextCode: drop.next_code || null,
    replyToken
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

// Eco: reacción y/o respuesta corta del lector. Una sola vez por lectura.
export async function leaveEchoService({ replyToken, reaction, reply }) {
  const result = await query(
    `
      UPDATE drop_reads
      SET reaction = $2, reply = $3, replied_at = NOW()
      WHERE reply_token_hash = $1 AND replied_at IS NULL
      RETURNING public_code;
    `,
    [hashToken(replyToken), reaction || null, reply || null]
  );

  if (!result.rows[0]) {
    throw httpError("Ya dejaste un eco para esta lectura.", 409, "ECHO_NOT_AVAILABLE");
  }

  return { publicCode: result.rows[0].public_code };
}

// Actividad de los Drops propios: lecturas y ecos. Cada código se valida con su token.
export async function getActivityService(drops) {
  const result = await query(
    `
      SELECT r.public_code, r.distance_meters, r.reaction, r.reply, r.read_at
      FROM drop_reads r
      JOIN unnest($1::text[], $2::text[]) AS mine(code, token_hash)
        ON r.public_code = mine.code AND r.owner_token_hash = mine.token_hash
      ORDER BY r.read_at DESC
      LIMIT 600;
    `,
    [drops.map((drop) => drop.code), drops.map((drop) => hashToken(drop.ownerToken))]
  );

  const activity = {};

  result.rows.forEach((row) => {
    (activity[row.public_code] ||= []).push({
      readAt: row.read_at,
      distanceMeters: Number(row.distance_meters),
      reaction: row.reaction,
      reply: row.reply
    });
  });

  return activity;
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

  await query(`DELETE FROM drop_reads WHERE read_at < NOW() - make_interval(days => $1);`, [READS_KEPT_DAYS]);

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
