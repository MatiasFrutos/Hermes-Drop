"use strict";

import { formatGeoError, getCurrentPosition, getLastKnownPosition } from "./geo.js";
import { invalidateMap, setUserLocation } from "./map.js";
import { qs, qsa, showToast } from "./ui.js";

const VIEWS = ["create", "explore", "map", "mine", "tools"];
const mobileQuery = window.matchMedia("(max-width: 860px)");

const FRESH_MS = 6000;

let current = "create";

export function isMobile() {
  return mobileQuery.matches;
}

export function currentView() {
  return current;
}

// Cambia de vista. En escritorio el mapa siempre está visible, así que "map" no reemplaza el panel.
export function goto(view) {
  if (!VIEWS.includes(view)) return;

  if (view === "map" && !isMobile()) {
    invalidateMap();
    return;
  }

  current = view;
  qs("#app").dataset.view = view;

  qsa(".view").forEach((section) => {
    section.hidden = section.dataset.view !== view;
  });

  qsa("[data-goto]").forEach((button) => {
    const active = button.dataset.goto === view;

    button.classList.toggle("is-active", active);
    button.setAttribute("aria-current", active ? "page" : "false");
  });

  if (view === "map") invalidateMap();
  else qs(".views").scrollTop = 0;

  window.dispatchEvent(new CustomEvent("hermes:view", { detail: { view } }));
}

export function setLocationStatus(text, state = "") {
  const chip = qs("#locationChip");

  qs("#locationText").textContent = text;
  chip.classList.toggle("is-ok", state === "ok");
  chip.classList.toggle("is-error", state === "error");
}

// Pide la ubicación, actualiza el chip y el mapa. Lanza el error de geolocalización.
export async function locate({ center = true, silent = false } = {}) {
  const recent = getLastKnownPosition();

  // Si el rastreo o las alertas acaban de leer el GPS, se reutiliza esa lectura.
  if (recent && Date.now() - recent.receivedAt < FRESH_MS) {
    setUserLocation(recent, { center });
    setLocationStatus(`±${Math.round(recent.accuracy)} m`, "ok");

    return recent;
  }

  setLocationStatus("Ubicando…");

  try {
    const position = await getCurrentPosition();

    setUserLocation(position, { center });
    setLocationStatus(`±${Math.round(position.accuracy)} m`, "ok");

    return position;
  } catch (error) {
    setLocationStatus("Sin ubicación", "error");

    if (!silent) showToast(formatGeoError(error), "danger");

    throw error;
  }
}

mobileQuery.addEventListener("change", () => {
  if (!isMobile() && current === "map") goto("explore");

  invalidateMap();
});
