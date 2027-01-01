"use strict";

import { initCreate } from "./create.js";
import { alertsOn, initExplore, peek, scan, setAlerts } from "./explore.js";
import { initMap, invalidateMap } from "./map.js";
import { initMine } from "./mine.js";
import { goto, locate } from "./session.js";
import { initTools, toggleTheme } from "./tools.js";
import { initTracker } from "./tracker.js";
import { bindDialogs, closeDialog, escapeHtml, hydrateIcons, icon, openDialog, qs, qsa } from "./ui.js";

const COMMANDS = [
  { icon: "plus", label: "Nuevo Drop", run: () => focusCreate() },
  { icon: "radar", label: "Buscar Drops cercanos", run: () => runScan() },
  { icon: "key", label: "Abrir con un código", run: () => focusCode() },
  { icon: "inbox", label: "Ver mis Drops", run: () => goto("mine") },
  { icon: "map", label: "Ver el mapa", run: () => goto("map") },
  { icon: "crosshair", label: "Actualizar mi ubicación", run: () => locate().catch(() => {}) },
  { icon: "bell", label: "Activar o desactivar alertas de cercanía", run: () => setAlerts(!alertsOn()) },
  { icon: "arrow", label: "Rastrear el Drop más cercano", run: () => trackNearest() },
  { icon: "ruler", label: "Medir distancia en el mapa", run: () => qs("#measureStart").click() },
  { icon: "moon", label: "Cambiar tema claro/oscuro", run: () => toggleTheme() },
  { icon: "sliders", label: "Herramientas y ajustes", run: () => goto("tools") }
];

let paletteItems = COMMANDS;
let paletteIndex = 0;

function focusCreate() {
  goto("create");
  qs("#dropMessage").focus();
}

function runScan() {
  goto("explore");
  scan();
}

function trackNearest() {
  goto("explore");
  qs("#trackNearest").hidden = false;
  qs("#trackNearest").click();
}

function focusCode() {
  goto("explore");
  qs("#codeInput").focus();
}

function initApp() {
  hydrateIcons();
  bindDialogs();

  if (!initMap()) qs("#mapFallback").hidden = false;

  initTools();
  initTracker();
  initCreate();
  initExplore();
  initMine();

  qsa("[data-goto]").forEach((button) => button.addEventListener("click", () => goto(button.dataset.goto)));

  bindPalette();
  bindShortcuts();
  handleDeepLink();

  window.addEventListener("resize", invalidateMap);
  invalidateMap();

  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
}

// Enlace compartido: /?d=HD-XXXXXX abre ese Drop en Explorar.
function handleDeepLink() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("d") || params.get("drop");
  const view = params.get("v");

  if (code) {
    goto("explore");
    peek(code);
    window.history.replaceState(null, "", window.location.pathname);
    return;
  }

  goto(["create", "explore", "mine", "tools"].includes(view) ? view : "create");
}

/* ---------- Paleta de comandos ---------- */
function renderPalette() {
  qs("#paletteList").innerHTML = paletteItems.length
    ? paletteItems
        .map(
          (command, index) =>
            `<li role="option" data-index="${index}" class="${index === paletteIndex ? "is-active" : ""}">${icon(command.icon)}${escapeHtml(command.label)}</li>`
        )
        .join("")
    : '<li class="is-empty">Sin resultados</li>';
}

function openPalette() {
  const input = qs("#paletteInput");

  input.value = "";
  paletteItems = COMMANDS;
  paletteIndex = 0;
  renderPalette();
  openDialog(qs("#paletteDialog"));
  input.focus();
}

function runPalette(index) {
  const command = paletteItems[index];

  if (!command) return;

  closeDialog(qs("#paletteDialog"));
  command.run();
}

function bindPalette() {
  const input = qs("#paletteInput");

  qs("#paletteButton").addEventListener("click", openPalette);

  input.addEventListener("input", () => {
    const query = input.value.trim().toLowerCase();

    paletteItems = COMMANDS.filter((command) => command.label.toLowerCase().includes(query));
    paletteIndex = 0;
    renderPalette();
  });

  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();

      const step = event.key === "ArrowDown" ? 1 : -1;

      paletteIndex = (paletteIndex + step + paletteItems.length) % Math.max(paletteItems.length, 1);
      renderPalette();
      qs("#paletteList .is-active")?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter") {
      event.preventDefault();
      runPalette(paletteIndex);
    }
  });

  qs("#paletteList").addEventListener("click", (event) => {
    const item = event.target.closest("[data-index]");

    if (item) runPalette(Number(item.dataset.index));
  });
}

function bindShortcuts() {
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      openPalette();
      return;
    }

    const typing = event.target.closest?.("input, textarea, select, [contenteditable]");

    if (typing || event.ctrlKey || event.metaKey || event.altKey || qs("dialog[open]")) return;

    const key = event.key.toLowerCase();

    if (key === "n") {
      event.preventDefault();
      focusCreate();
    } else if (key === "b") {
      event.preventDefault();
      runScan();
    } else if (key === "t") {
      toggleTheme();
    }
  });
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initApp);
else initApp();
