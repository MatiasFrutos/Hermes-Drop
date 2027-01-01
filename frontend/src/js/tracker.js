"use strict";

import { api, errorMessage } from "./api.js";
import { formatGeoError, getCurrentPosition, isTransientGeoError, watchPosition } from "./geo.js";
import { setSonarRing, setUserLocation } from "./map.js";
import { sealSvg } from "./seal.js";
import * as store from "./store.js";
import { closeDialog, formatDistance, icon, openDialog, qs, showToast } from "./ui.js";

// Rastreo frío/caliente: guía hasta un Drop sin mostrar nunca dónde está.
const BANDS = [
  { max: 0, word: "¡Llegaste!", tone: 5 },
  { max: 40, word: "Ardiendo", tone: 4 },
  { max: 150, word: "Caliente", tone: 3 },
  { max: 400, word: "Tibio", tone: 2 },
  { max: 1000, word: "Frío", tone: 1 },
  { max: Infinity, word: "Helado", tone: 0 }
];
const POLL_MS = 4000;

let stop = null;
let timer = null;
let latest = null;
let target = null;
let onArrive = null;
let lastToGo = null;
let lastTone = null;
let lastPosition = null;
let busy = false;

function bandFor(toGo) {
  return BANDS.find((band) => toGo <= band.max);
}

function meters(a, b) {
  const rad = Math.PI / 180;
  const x = (b.longitude - a.longitude) * rad * Math.cos(((a.latitude + b.latitude) / 2) * rad);
  const y = (b.latitude - a.latitude) * rad;

  return Math.sqrt(x * x + y * y) * 6371000;
}

export function initTracker() {
  const dialog = qs("#trackDialog");

  dialog.addEventListener("close", stopTracking);
  qs("#trackOpen").addEventListener("click", () => {
    const arrive = onArrive;

    closeDialog(dialog);
    arrive?.();
  });
}

// target: { code, title } para un Drop concreto, o null para "el más cercano" (sonar).
export function startTracking(nextTarget, arriveCallback) {
  stopTracking();

  target = nextTarget;
  onArrive = arriveCallback;
  latest = null;
  lastToGo = null;
  lastTone = null;

  qs("#trackSeal").innerHTML = target ? sealSvg(target.code) : icon("radar");
  qs("#trackTitle").textContent = target ? target.title || target.code : "El Drop más cercano";
  qs("#trackOpen").hidden = true;
  paint({ word: "Buscando señal…", tone: 0 }, null, "Caminá: el rastreo se actualiza solo.");
  openDialog(qs("#trackDialog"));

  // El seguimiento mantiene el GPS activo y mueve el marcador; la lectura fresca de cada
  // ciclo evita depender de que el navegador avise de todos los cambios.
  stop = watchPosition(handlePosition, (error) => {
    if (isTransientGeoError(error)) return;

    showToast(formatGeoError(error), "danger");
    closeDialog(qs("#trackDialog"));
  });

  timer = window.setInterval(() => {
    getCurrentPosition({ maximumAge: 0, timeout: POLL_MS })
      .then((fresh) => stop && handlePosition(fresh))
      .catch(() => {});
    poll();
  }, POLL_MS);
}

function stopTracking() {
  stop?.();
  stop = null;
  window.clearInterval(timer);
  timer = null;
  target = null;
  onArrive = null;
  setSonarRing(null);
}

function paint(band, toGo, trend) {
  const box = qs("#trackDialog .track");

  box.dataset.tone = band.tone;
  qs("#trackWord").textContent = band.word;
  qs("#trackDistance").textContent = toGo === null ? "—" : toGo <= 0 ? "Estás dentro del radio" : `Faltan ~${formatDistance(toGo)}`;
  qs("#trackTrend").textContent = trend;
  qs("#trackFill").style.width = `${toGo === null ? 4 : Math.max(4, Math.min(100, 100 - (Math.log10(Math.max(toGo, 1)) / Math.log10(2000)) * 100))}%`;
}

function handlePosition(position) {
  const first = !latest;

  setUserLocation(position, { center: false });

  if (lastPosition && position.accuracy < 40) {
    const step = meters(lastPosition, position);

    if (step > 4 && step < 250) store.write("walked", Math.round(Number(store.read("walked", 0)) + step));
  }

  lastPosition = position;
  latest = position;

  if (first) poll();
}

async function poll() {
  const position = latest;

  if (busy || !position || !stop) return;

  busy = true;

  try {
    let toGo;
    let arrived;

    if (target) {
      const peek = await api.peek(target.code, position);

      toGo = Math.max(peek.distanceMeters - peek.radiusMeters, 0);
      arrived = peek.canUnlock;
    } else {
      const sonar = await api.sonar(position);

      arrived = sonar.inReach > 0;
      toGo = arrived ? 0 : sonar.nearestMeters;

      if (toGo === null) {
        paint({ word: "Sin señal", tone: 0 }, null, `No hay Drops públicos en ${formatDistance(sonar.rangeMeters)} a la redonda.`);
        setSonarRing(null);
        return;
      }

      setSonarRing(arrived ? null : position, toGo);
    }

    const band = bandFor(toGo);
    let trend = "Empezá a caminar para orientarte.";

    if (lastToGo !== null) {
      if (toGo < lastToGo - 4) trend = "Te estás acercando";
      else if (toGo > lastToGo + 4) trend = "Te estás alejando";
      else trend = "Sin cambios: probá otra dirección";
    }

    if (arrived) trend = "Ya podés abrirlo.";

    if (lastTone !== null && band.tone > lastTone && navigator.vibrate) {
      navigator.vibrate(arrived ? [80, 60, 80, 60, 160] : Array(band.tone).fill(70).flatMap((ms) => [ms, 60]));
    }

    paint(band, toGo, trend);
    qs("#trackOpen").hidden = !arrived;
    lastToGo = toGo;
    lastTone = band.tone;
  } catch (error) {
    const code = error?.payload?.error;

    if (code === "DROP_NOT_FOUND" || code === "DROP_NOT_AVAILABLE") {
      showToast(errorMessage(error, "Ese Drop ya no está disponible."), "warning");
      closeDialog(qs("#trackDialog"));
    }
  } finally {
    busy = false;
  }
}
