"use strict";

let lastKnownPosition = null;

const OPTIONS = { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 };

const MESSAGES = {
  GEOLOCATION_NOT_SUPPORTED: "Tu navegador no soporta geolocalización.",
  GEOLOCATION_INSECURE: "La ubicación solo funciona con HTTPS (o en localhost).",
  GEOLOCATION_PERMISSION_DENIED: "Necesitamos permiso de ubicación. Activalo en el navegador.",
  GEOLOCATION_POSITION_UNAVAILABLE: "No pudimos determinar tu ubicación. Probá al aire libre.",
  GEOLOCATION_TIMEOUT: "La ubicación tardó demasiado. Probá de nuevo."
};

function toCoords(position) {
  const coords = {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracy: position.coords.accuracy,
    heading: position.coords.heading,
    timestamp: position.timestamp,
    receivedAt: Date.now()
  };

  lastKnownPosition = coords;
  window.dispatchEvent(new CustomEvent("hermes:position", { detail: coords }));

  return coords;
}

function toError(error) {
  if (error.code === 1) return new Error("GEOLOCATION_PERMISSION_DENIED");
  if (error.code === 2) return new Error("GEOLOCATION_POSITION_UNAVAILABLE");

  return new Error("GEOLOCATION_TIMEOUT");
}

function preflight() {
  if (!("geolocation" in navigator)) return new Error("GEOLOCATION_NOT_SUPPORTED");
  if (!window.isSecureContext) return new Error("GEOLOCATION_INSECURE");

  return null;
}

export function getLastKnownPosition() {
  return lastKnownPosition;
}

export function getCurrentPosition(overrides = {}) {
  return new Promise((resolve, reject) => {
    const blocked = preflight();

    if (blocked) {
      reject(blocked);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => resolve(toCoords(position)),
      (error) => reject(toError(error)),
      { ...OPTIONS, ...overrides }
    );
  });
}

// Seguimiento continuo. Devuelve una función para detenerlo.
export function watchPosition(onPosition, onError) {
  const blocked = preflight();

  if (blocked) {
    onError?.(blocked);
    return () => {};
  }

  const id = navigator.geolocation.watchPosition(
    (position) => onPosition(toCoords(position)),
    (error) => onError?.(toError(error)),
    OPTIONS
  );

  return () => navigator.geolocation.clearWatch(id);
}

// Errores pasajeros (sin señal un momento): no justifican cortar un seguimiento.
export function isTransientGeoError(error) {
  return error?.message === "GEOLOCATION_TIMEOUT" || error?.message === "GEOLOCATION_POSITION_UNAVAILABLE";
}

export function isGeoError(error) {
  return Boolean(error?.message?.startsWith("GEOLOCATION"));
}

export function formatGeoError(error) {
  return MESSAGES[error?.message] || "No se pudo obtener tu ubicación.";
}
