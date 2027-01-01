"use strict";

import { getLastKnownPosition } from "./geo.js";
import { centerOnUser, cycleMapLayer, invalidateMap, setMeasureMode } from "./map.js";
import { goto, isMobile, locate } from "./session.js";
import * as store from "./store.js";
import { confirmAction, copyText, formatDistance, hydrateIcons, qs, qsa, showToast } from "./ui.js";

const ACCENTS = [
  ["Arcilla", "#c2603f"],
  ["Oliva", "#5e8450"],
  ["Océano", "#3f73ad"],
  ["Ciruela", "#8559a6"]
];
const systemDark = window.matchMedia("(prefers-color-scheme: dark)");

let installPrompt = null;
let bannerDone = null;
let measuring = false;

export function initTools() {
  bindTheme();
  bindAccent();
  bindPosition();
  bindMapTools();
  bindBanner();
  bindInstall();
  bindLog();

  qs("#clearData").addEventListener("click", async () => {
    const confirmed = await confirmAction({
      title: "¿Borrar los datos locales?",
      text: "Se borran tus Drops guardados (no vas a poder eliminarlos del servidor después), los mensajes leídos y las preferencias.",
      confirmLabel: "Borrar todo",
      danger: true
    });

    if (!confirmed) return;

    store.clearAll();
    window.location.reload();
  });
}

/* ---------- Bitácora ---------- */
function bindLog() {
  const paint = () => {
    const walked = Number(store.read("walked", 0));

    qs('[data-log="created"]').textContent = store.mine.all().length;
    qs('[data-log="stamps"]').textContent = store.inbox.all().length;
    qs('[data-log="walked"]').textContent = formatDistance(walked);
  };

  ["hermes:mine", "hermes:inbox", "hermes:view"].forEach((name) => window.addEventListener(name, paint));
  paint();
}

/* ---------- Tema ---------- */
function themeMode() {
  return store.read("theme-mode", "system");
}

export function applyTheme(mode = themeMode()) {
  const dark = mode === "dark" || (mode === "system" && systemDark.matches);

  document.documentElement.dataset.theme = dark ? "dark" : "light";
  qs('meta[name="theme-color"]').content = dark ? "#1f1e1c" : "#faf9f5";

  qsa("[data-theme-mode]").forEach((button) => button.classList.toggle("is-active", button.dataset.themeMode === mode));

  const toggle = qs("#themeToggle");

  toggle.innerHTML = `<i data-i="${dark ? "sun" : "moon"}"></i>`;
  hydrateIcons(toggle);

  window.dispatchEvent(new CustomEvent("hermes:theme"));
}

export function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";

  store.write("theme-mode", next);
  applyTheme(next);
}

function bindTheme() {
  qs("#themeToggle").addEventListener("click", toggleTheme);

  qs("#themeMode").addEventListener("click", (event) => {
    const button = event.target.closest("[data-theme-mode]");

    if (!button) return;

    store.write("theme-mode", button.dataset.themeMode);
    applyTheme(button.dataset.themeMode);
  });

  systemDark.addEventListener("change", () => {
    if (themeMode() === "system") applyTheme("system");
  });

  applyTheme();
}

/* ---------- Acento ---------- */
function bindAccent() {
  const box = qs("#accentSwatches");
  const current = Number(store.read("accent-index", 0));

  box.innerHTML = ACCENTS.map(
    ([name, color], index) =>
      `<button type="button" data-accent="${index}" style="--sw:${color}" title="${name}" aria-label="Acento ${name}" class="${index === current ? "is-active" : ""}"></button>`
  ).join("");

  box.addEventListener("click", (event) => {
    const button = event.target.closest("[data-accent]");

    if (!button) return;

    store.write("accent-index", Number(button.dataset.accent));
    document.documentElement.dataset.accent = button.dataset.accent;
    qsa("[data-accent]", box).forEach((item) => item.classList.toggle("is-active", item === button));
    window.dispatchEvent(new CustomEvent("hermes:theme"));
  });
}

/* ---------- Posición ---------- */
function bindPosition() {
  const paint = (position) => {
    qs('[data-pos="lat"]').textContent = position.latitude.toFixed(5);
    qs('[data-pos="lng"]').textContent = position.longitude.toFixed(5);
    qs('[data-pos="acc"]').textContent = `±${Math.round(position.accuracy)} m`;
  };

  window.addEventListener("hermes:position", (event) => paint(event.detail));

  qs("#refreshPosition").addEventListener("click", () => locate().catch(() => {}));

  qs("#copyPosition").addEventListener("click", () => {
    const position = getLastKnownPosition();

    if (!position) {
      showToast("Primero actualizá tu posición.", "warning");
      return;
    }

    copyText(`${position.latitude.toFixed(6)}, ${position.longitude.toFixed(6)}`, "Coordenadas copiadas.");
  });
}

/* ---------- Banner del mapa (elegir punto / medir) ---------- */
function showBanner(text, onDone) {
  qs("#mapBannerText").textContent = text;
  qs("#mapBanner").hidden = false;
  bannerDone = onDone;
}

function hideBanner() {
  qs("#mapBanner").hidden = true;
  bannerDone = null;
}

function bindBanner() {
  window.addEventListener("hermes:banner", (event) => {
    if (measuring) stopMeasure();

    if (event.detail) showBanner(event.detail.text, event.detail.onDone);
    else hideBanner();
  });

  qs("#mapBannerDone").addEventListener("click", () => {
    const done = bannerDone;

    if (measuring) stopMeasure();
    else if (isMobile()) done?.();
    else hideBanner();
  });
}

/* ---------- Herramientas del mapa ---------- */
function startMeasure() {
  measuring = true;
  qs("#mapMeasure").classList.add("is-on");
  showBanner("Tocá el mapa para marcar puntos", null);

  setMeasureMode(true, ({ meters, points }) => {
    qs("#mapBannerText").textContent = points < 2 ? "Marcá otro punto" : `Distancia: ${formatDistance(meters)} (${points} puntos)`;
  });

  if (isMobile()) goto("map");
}

function stopMeasure() {
  measuring = false;
  qs("#mapMeasure").classList.remove("is-on");
  setMeasureMode(false);
  hideBanner();
}

function bindMapTools() {
  qs("#mapLocate").addEventListener("click", async () => {
    if (centerOnUser()) {
      locate({ center: true, silent: true }).catch(() => {});
      return;
    }

    await locate().catch(() => {});
  });

  qs("#mapLayer").addEventListener("click", () => showToast(`Mapa: ${cycleMapLayer()}`));

  const toggleMeasure = () => (measuring ? stopMeasure() : startMeasure());

  qs("#mapMeasure").addEventListener("click", toggleMeasure);
  qs("#measureStart").addEventListener("click", startMeasure);

  qs("#mapFull").addEventListener("click", async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await qs(".stage").requestFullscreen();
    } catch {
      showToast("Tu navegador no permite pantalla completa.", "warning");
    }
  });

  document.addEventListener("fullscreenchange", invalidateMap);
}

/* ---------- Instalar como app ---------- */
function bindInstall() {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
    qs("#installCard").hidden = false;
  });

  qs("#installButton").addEventListener("click", async () => {
    if (!installPrompt) return;

    installPrompt.prompt();
    await installPrompt.userChoice.catch(() => {});
    installPrompt = null;
    qs("#installCard").hidden = true;
  });

  window.addEventListener("appinstalled", () => {
    qs("#installCard").hidden = true;
    showToast("Hermes Drop instalada.", "success");
  });
}
