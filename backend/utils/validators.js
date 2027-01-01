"use strict";

const MAX_MESSAGE_LENGTH = 1000;
const MAX_TITLE_LENGTH = 80;
const MAX_KEYWORD_LENGTH = 80;
const MAX_IMAGE_DATA_URL_LENGTH = 2_200_000;

export const DROP_KINDS = ["nota", "pista", "regalo", "recuerdo", "aviso"];
const ALLOWED_MAX_READS = [0, 1, 5, 20];
const ALLOWED_REACTIONS = ["❤️", "😂", "😮", "🙏", "🔥", "🫶"];
const MAX_HINT_LENGTH = 140;
const MAX_REPLY_LENGTH = 200;
const TOKEN_PATTERN = /^[a-f0-9]{48}$/;
const PUBLIC_CODE_PATTERN = /^HD-[A-Z0-9]{4,12}$/;

export function validateCreateDropPayload(payload) {
  const errors = [];

  const title = cleanString(payload.title);
  const message = cleanString(payload.message);
  const latitude = Number(payload.latitude);
  const longitude = Number(payload.longitude);
  const radiusMeters = Number(payload.radiusMeters || 50);
  const durationMinutes = Number(payload.durationMinutes || 1440);
  const keyword = cleanString(payload.keyword);
  const imageDataUrl = cleanString(payload.imageDataUrl);
  const kind = cleanString(payload.kind) || "nota";
  const maxReads = payload.maxReads === undefined || payload.maxReads === "" ? 1 : Number(payload.maxReads);

  const hint = cleanString(payload.hint);
  const nextCode = cleanCode(payload.nextCode);
  const opensInMinutes = Number(payload.opensInMinutes || 0);
  const unlisted = payload.unlisted === true || payload.unlisted === "true";

  const maxRadiusMeters = Number(process.env.DROP_MAX_RADIUS_METERS || 500);
  const maxDurationMinutes = Number(process.env.DROP_MAX_DURATION_MINUTES || 10080);

  if (title.length > MAX_TITLE_LENGTH) {
    errors.push("El título no puede superar los 80 caracteres.");
  }

  if (!message) {
    errors.push("El mensaje es obligatorio.");
  }

  if (message.length > MAX_MESSAGE_LENGTH) {
    errors.push("El mensaje no puede superar los 1000 caracteres.");
  }

  if (!isValidLatitude(latitude)) {
    errors.push("Latitud inválida.");
  }

  if (!isValidLongitude(longitude)) {
    errors.push("Longitud inválida.");
  }

  if (!Number.isInteger(radiusMeters) || radiusMeters < 10 || radiusMeters > maxRadiusMeters) {
    errors.push(`El rango debe estar entre 10 y ${maxRadiusMeters} metros.`);
  }

  if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > maxDurationMinutes) {
    errors.push(`La duración debe estar entre 1 y ${maxDurationMinutes} minutos.`);
  }

  if (hint.length > MAX_HINT_LENGTH) {
    errors.push("La pista pública no puede superar los 140 caracteres.");
  }

  if (nextCode && !isValidPublicCode(nextCode)) {
    errors.push("El código de la siguiente parada es inválido.");
  }

  if (!Number.isInteger(opensInMinutes) || opensInMinutes < 0) {
    errors.push("El momento de apertura es inválido.");
  } else if (opensInMinutes >= durationMinutes) {
    errors.push("La cápsula tiene que abrirse antes de que el Drop expire.");
  }

  if (!DROP_KINDS.includes(kind)) {
    errors.push("Tipo de Drop inválido.");
  }

  if (!ALLOWED_MAX_READS.includes(maxReads)) {
    errors.push("Cantidad de lecturas inválida.");
  }

  if (keyword.length > MAX_KEYWORD_LENGTH) {
    errors.push("La palabra clave no puede superar los 80 caracteres.");
  }

  if (imageDataUrl && !isValidImageDataUrl(imageDataUrl)) {
    errors.push("La imagen debe ser JPG, PNG o WEBP en formato válido.");
  }

  if (imageDataUrl.length > MAX_IMAGE_DATA_URL_LENGTH) {
    errors.push("La imagen es demasiado pesada.");
  }

  return {
    isValid: errors.length === 0,
    errors,
    data: {
      title,
      message,
      latitude,
      longitude,
      radiusMeters,
      durationMinutes,
      keyword,
      imageDataUrl,
      kind,
      maxReads,
      hint,
      nextCode,
      opensInMinutes,
      unlisted
    }
  };
}

export function validateNearbyPayload(query) {
  const latitude = Number(query.lat);
  const longitude = Number(query.lng);

  const errors = [];

  if (!isValidLatitude(latitude)) {
    errors.push("Latitud inválida.");
  }

  if (!isValidLongitude(longitude)) {
    errors.push("Longitud inválida.");
  }

  return {
    isValid: errors.length === 0,
    errors,
    data: {
      latitude,
      longitude
    }
  };
}

export function validateUnlockPayload(payload) {
  const publicCode = cleanCode(payload.publicCode);
  const keyword = cleanString(payload.keyword);
  const latitude = Number(payload.latitude);
  const longitude = Number(payload.longitude);

  const errors = [];

  if (!publicCode) {
    errors.push("El código público es obligatorio.");
  }

  if (!isValidLatitude(latitude)) {
    errors.push("Latitud inválida.");
  }

  if (!isValidLongitude(longitude)) {
    errors.push("Longitud inválida.");
  }

  return {
    isValid: errors.length === 0,
    errors,
    data: {
      publicCode,
      keyword,
      latitude,
      longitude
    }
  };
}

export function validateReportPayload(payload) {
  const publicCode = cleanCode(payload.publicCode);

  const errors = [];

  if (!publicCode) {
    errors.push("El código público es obligatorio.");
  }

  return {
    isValid: errors.length === 0,
    errors,
    data: {
      publicCode
    }
  };
}

export function validateStatusPayload(payload) {
  const raw = Array.isArray(payload.codes) ? payload.codes : [];
  const codes = [...new Set(raw.map(cleanCode).filter(isValidPublicCode))].slice(0, 60);

  return {
    isValid: codes.length > 0,
    errors: codes.length ? [] : ["Enviá al menos un código válido."],
    data: { codes }
  };
}

export function validateEchoPayload(payload) {
  const replyToken = cleanString(payload.replyToken);
  const reaction = cleanString(payload.reaction);
  const reply = cleanString(payload.reply);
  const errors = [];

  if (!TOKEN_PATTERN.test(replyToken)) errors.push("Token de lectura inválido.");
  if (reaction && !ALLOWED_REACTIONS.includes(reaction)) errors.push("Reacción inválida.");
  if (reply.length > MAX_REPLY_LENGTH) errors.push("El eco no puede superar los 200 caracteres.");
  if (!reaction && !reply) errors.push("Elegí una reacción o escribí algo.");

  return { isValid: errors.length === 0, errors, data: { replyToken, reaction, reply } };
}

export function validateActivityPayload(payload) {
  const raw = Array.isArray(payload.drops) ? payload.drops : [];
  const drops = raw
    .map((drop) => ({ code: cleanCode(drop?.code), ownerToken: cleanString(drop?.ownerToken) }))
    .filter((drop) => isValidPublicCode(drop.code) && TOKEN_PATTERN.test(drop.ownerToken))
    .slice(0, 60);

  return { isValid: true, errors: [], data: { drops } };
}

export function validateOwnerDeletePayload(params, payload) {
  const publicCode = cleanCode(params.code);
  const ownerToken = cleanString(payload.ownerToken);
  const errors = [];

  if (!isValidPublicCode(publicCode)) {
    errors.push("Código inválido.");
  }

  if (!/^[a-f0-9]{48}$/.test(ownerToken)) {
    errors.push("Token de autor inválido.");
  }

  return { isValid: errors.length === 0, errors, data: { publicCode, ownerToken } };
}

export function validatePeekPayload(params, query) {
  const publicCode = cleanCode(params.code);
  const latitude = Number(query.lat);
  const longitude = Number(query.lng);
  const hasPosition = query.lat !== undefined && isValidLatitude(latitude) && isValidLongitude(longitude);

  return {
    isValid: isValidPublicCode(publicCode),
    errors: isValidPublicCode(publicCode) ? [] : ["Código inválido."],
    data: { publicCode, position: hasPosition ? { latitude, longitude } : null }
  };
}

export function isValidPublicCode(value) {
  return PUBLIC_CODE_PATTERN.test(value);
}

export function cleanCode(value) {
  return cleanString(value).toUpperCase();
}

export function isValidLatitude(value) {
  return Number.isFinite(value) && value >= -90 && value <= 90;
}

export function isValidLongitude(value) {
  return Number.isFinite(value) && value >= -180 && value <= 180;
}

export function cleanString(value) {
  return String(value || "").trim();
}

function isValidImageDataUrl(value) {
  return /^data:image\/(png|jpeg|jpg|webp);base64,[a-zA-Z0-9+/=]+$/.test(value);
}