"use strict";

const stores = new Map();

// Limitador en memoria por IP. Suficiente para una sola instancia.
function createRateLimit({ name, windowMs, limit, message }) {
  const store = new Map();

  stores.set(name, store);

  return function rateLimit(request, response, next) {
    const max = typeof limit === "function" ? limit() : limit;
    const ip = getRequestIp(request);
    const now = Date.now();

    let current = store.get(ip);

    if (!current || now > current.resetAt) {
      current = { count: 0, resetAt: now + windowMs };
    }

    current.count += 1;
    store.set(ip, current);

    if (current.count > max) {
      response.setHeader("Retry-After", Math.ceil((current.resetAt - now) / 1000));

      return response.status(429).json({
        ok: false,
        error: "RATE_LIMIT_EXCEEDED",
        message
      });
    }

    next();
  };
}

// Evita que el mapa de IPs crezca sin límite.
setInterval(() => {
  const now = Date.now();

  stores.forEach((store) => {
    store.forEach((entry, ip) => {
      if (now > entry.resetAt) store.delete(ip);
    });
  });
}, 5 * 60 * 1000).unref();

export const createDropRateLimit = createRateLimit({
  name: "create",
  windowMs: 60 * 60 * 1000,
  limit: () => Number(process.env.DROP_CREATE_LIMIT_PER_HOUR || 20),
  message: "Se superó el límite de creación de Drops por hora."
});

// Frena los intentos de adivinar palabras clave.
export const unlockRateLimit = createRateLimit({
  name: "unlock",
  windowMs: 10 * 60 * 1000,
  limit: () => Number(process.env.DROP_UNLOCK_LIMIT_PER_10_MIN || 40),
  message: "Demasiados intentos de desbloqueo. Probá de nuevo en unos minutos."
});

export const readRateLimit = createRateLimit({
  name: "read",
  windowMs: 60 * 1000,
  limit: () => Number(process.env.DROP_READ_LIMIT_PER_MIN || 120),
  message: "Demasiadas consultas. Esperá un momento."
});

export function getRequestIp(request) {
  return request.ip || request.socket?.remoteAddress || "unknown";
}
