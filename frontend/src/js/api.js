"use strict";

// Misma URL que sirve el frontend: funciona igual en localhost y en el VPS.
const API_BASE_URL = "/api";

async function request(path, options = {}) {
  let response;

  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      headers: { "Content-Type": "application/json" },
      ...options
    });
  } catch {
    const error = new Error("NETWORK_ERROR");

    error.payload = { error: "NETWORK_ERROR", message: "Sin conexión con el servidor." };
    throw error;
  }

  const payload = await response.json().catch(() => ({ ok: false, error: "INVALID_JSON_RESPONSE" }));

  if (!response.ok || payload.ok === false) {
    const error = new Error(payload.error || "REQUEST_ERROR");

    error.payload = payload;
    error.status = response.status;
    throw error;
  }

  return payload.data;
}

const post = (path, body) => request(path, { method: "POST", body: JSON.stringify(body) });

export const api = {
  createDrop: (data) => post("/drops", data),
  nearby: (latitude, longitude) => request(`/drops/nearby?lat=${latitude}&lng=${longitude}`),
  unlock: (data) => post("/drops/unlock", data),
  report: (publicCode) => post("/drops/report", { publicCode }),
  status: (codes) => post("/drops/status", { codes }),
  stats: () => request("/drops/stats"),
  sonar: (position) => request(`/drops/sonar?lat=${position.latitude}&lng=${position.longitude}`),
  echo: (data) => post("/drops/echo", data),
  activity: (drops) => post("/drops/activity", { drops }),
  peek: (code, position) =>
    request(`/drops/peek/${encodeURIComponent(code)}${position ? `?lat=${position.latitude}&lng=${position.longitude}` : ""}`),
  deleteOwn: (code, ownerToken) =>
    request(`/drops/${encodeURIComponent(code)}`, { method: "DELETE", body: JSON.stringify({ ownerToken }) })
};

export function errorMessage(error, fallback = "Algo salió mal. Probá de nuevo.") {
  return error?.payload?.message || error?.payload?.messages?.[0] || fallback;
}
