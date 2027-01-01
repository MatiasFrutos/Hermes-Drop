"use strict";

import { api, errorMessage } from "./api.js";
import { isGeoError, watchPosition } from "./geo.js";
import { focusOn, renderDropMarkers, setUserLocation } from "./map.js";
import { goto, isMobile, locate, setLocationStatus } from "./session.js";
import * as store from "./store.js";
import {
  closeDialog,
  confirmAction,
  copyText,
  emptyState,
  escapeHtml,
  formatDistance,
  formatLeft,
  icon,
  kindOf,
  openDialog,
  qs,
  qsa,
  setButtonLoading,
  showToast
} from "./ui.js";

const FILTERS = [
  ["all", "Todos"],
  ["open", "Sin clave"],
  ["locked", "Con clave"],
  ["image", "Con foto"]
];
const ALERT_INTERVAL_MS = 15000;
const CODE_PATTERN = /^HD-[A-Z0-9]{4,12}$/;

let drops = [];
let filter = "all";
let scanned = false;
let pendingUnlock = null;
let openedCode = null;

let stopWatch = null;
let lastAlertCheck = 0;
let knownCodes = new Set();

export function initExplore() {
  qs("#scanButton").addEventListener("click", () => scan());
  qs("#locationChip").addEventListener("click", () => locate().catch(() => {}));

  qs("#filterChips").innerHTML = FILTERS.map(
    ([value, label]) =>
      `<label class="chip"><input type="radio" name="nearbyFilter" value="${value}"${value === "all" ? " checked" : ""} /><span>${label}</span></label>`
  ).join("");

  qs("#filterChips").addEventListener("change", (event) => {
    filter = event.target.value;
    renderList();
  });

  qs("#nearbyList").addEventListener("click", handleListClick);
  qs("#peekCard").addEventListener("click", handleListClick);

  // Botón "Abrir" dentro de los popups del mapa.
  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-open-drop]");

    if (button) openByCode(button.dataset.openDrop);
  });

  qs("#codeForm").addEventListener("submit", (event) => {
    event.preventDefault();
    peek(qs("#codeInput").value);
  });

  qs("#keywordForm").addEventListener("submit", (event) => {
    event.preventDefault();

    if (pendingUnlock) unlock(pendingUnlock, qs("#keywordInput").value);
  });

  qs("#messageCopy").addEventListener("click", () => copyText(qs("#messageBody").textContent, "Texto copiado."));
  qs("#messageReport").addEventListener("click", reportOpened);

  qsa("[data-alerts-toggle]").forEach((toggle) => toggle.addEventListener("change", () => setAlerts(toggle.checked)));

  renderList();
  loadStats();

  if (store.read("alerts", false)) setAlerts(true, { silent: true });
}

/* ---------- Estadísticas ---------- */
async function loadStats() {
  try {
    const stats = await api.stats();

    qs("#statsLine").textContent =
      stats.activeDrops === 1 ? "Hay 1 Drop activo en el mundo ahora mismo." : `Hay ${stats.activeDrops} Drops activos en el mundo ahora mismo.`;
  } catch {
    /* la línea por defecto alcanza */
  }
}

/* ---------- Escaneo ---------- */
export async function scan({ quiet = false } = {}) {
  const button = qs("#scanButton");
  const list = qs("#nearbyList");

  try {
    setButtonLoading(button, true, "Buscando…");

    if (!quiet && !drops.length) list.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div>';

    const position = await locate({ center: !quiet });

    setDrops(await api.nearby(position.latitude, position.longitude));
    scanned = true;
    renderList();
    loadStats();

    if (!quiet) {
      showToast(drops.length ? `${drops.length} Drop(s) a tu alcance.` : "No hay Drops a tu alcance acá.", drops.length ? "success" : "default");
    }
  } catch (error) {
    renderList();

    if (!isGeoError(error)) showToast(errorMessage(error, "No se pudieron buscar Drops."), "danger");
  } finally {
    setButtonLoading(button, false);
  }
}

function setDrops(next) {
  drops = next;
  drops.forEach((drop) => knownCodes.add(drop.publicCode));
  renderDropMarkers(drops);

  const badge = qs("#nearbyBadge");

  badge.hidden = !drops.length;
  badge.textContent = drops.length;
}

function visibleDrops() {
  if (filter === "open") return drops.filter((drop) => !drop.hasKeyword);
  if (filter === "locked") return drops.filter((drop) => drop.hasKeyword);
  if (filter === "image") return drops.filter((drop) => drop.hasImage);

  return drops;
}

function dropTags(drop) {
  const tags = [`<span class="tag">${icon(kindOf(drop.kind).icon)}${kindOf(drop.kind).label}</span>`];

  tags.push(drop.hasKeyword ? `<span class="tag tag--warn">${icon("lock")}Con clave</span>` : `<span class="tag tag--ok">${icon("unlock")}Abierto</span>`);

  if (drop.hasImage) tags.push(`<span class="tag">${icon("image")}Foto</span>`);

  tags.push(
    drop.readsLeft === null
      ? `<span class="tag">${icon("infinity")}Sin límite</span>`
      : `<span class="tag">${icon("eye")}${drop.readsLeft === 1 ? "Última lectura" : `${drop.readsLeft} lecturas`}</span>`
  );

  if (drop.expiresAt) tags.push(`<span class="tag">${icon("clock")}${formatLeft(new Date(drop.expiresAt).getTime() - Date.now())}</span>`);

  return `<div class="tags">${tags.join("")}</div>`;
}

function renderItem(drop, index = 0) {
  const code = escapeHtml(drop.publicCode);
  const reachable = drop.canUnlock !== false;
  const distance =
    drop.distanceMeters === null || drop.distanceMeters === undefined
      ? ""
      : `<div class="item__side">${formatDistance(drop.distanceMeters)}<small>radio ${drop.radiusMeters} m</small></div>`;

  return `
    <article class="item" data-code="${code}" style="animation-delay:${Math.min(index, 8) * 35}ms">
      <div class="item__top">
        <div class="item__icon">${icon(kindOf(drop.kind).icon)}</div>
        <div class="item__main">
          <span class="item__title">${escapeHtml(drop.title)}</span>
          <span class="item__sub code-pill">${code}</span>
        </div>
        ${distance}
      </div>
      ${dropTags(drop)}
      <div class="item__actions">
        <button class="btn btn--primary" type="button" data-unlock="${code}">${icon(drop.hasKeyword ? "key" : "unlock")}<span>${reachable ? "Abrir" : "Acercate para abrir"}</span></button>
        ${drop.latitude !== undefined ? `<button class="btn" type="button" data-locate="${code}" title="Ver en el mapa" aria-label="Ver en el mapa">${icon("map")}</button>` : ""}
        <button class="btn btn--ghost" type="button" data-report="${code}" title="Reportar" aria-label="Reportar">${icon("flag")}</button>
      </div>
    </article>`;
}

function renderList() {
  const list = qs("#nearbyList");
  const shown = visibleDrops();

  qs("#nearbyHead").hidden = !drops.length;
  qs("#nearbyCount").textContent = drops.length ? `· ${shown.length}` : "";

  if (shown.length) {
    list.innerHTML = shown.map(renderItem).join("");
    return;
  }

  if (drops.length) list.innerHTML = emptyState("search", "Ninguno coincide", "Probá con otro filtro.");
  else if (scanned) list.innerHTML = emptyState("radar", "Nada por acá", "No hay Drops a tu alcance. Movete un poco o dejá el primero.");
  else list.innerHTML = emptyState("radar", "Todavía no buscaste", "Tocá el botón para ver qué mensajes podés abrir desde acá.");
}

function handleListClick(event) {
  const target = event.target.closest("[data-unlock], [data-locate], [data-report]");

  if (!target) return;

  if (target.dataset.unlock) openByCode(target.dataset.unlock, target);
  else if (target.dataset.report) report(target.dataset.report);
  else if (target.dataset.locate) {
    const drop = drops.find((item) => item.publicCode === target.dataset.locate);

    if (drop) {
      focusOn(drop.latitude, drop.longitude);
      if (isMobile()) goto("map");
    }
  }
}

/* ---------- Desbloqueo ---------- */
function findDrop(code) {
  return drops.find((item) => item.publicCode === code) || (peeked?.publicCode === code ? peeked : null);
}

function openByCode(code, button = null) {
  const drop = findDrop(code) || { publicCode: code, title: "Drop", hasKeyword: false };

  if (drop.hasKeyword) {
    pendingUnlock = drop;
    qs("#keywordTitle").textContent = drop.title || "Palabra clave";
    qs("#keywordInput").value = "";
    openDialog(qs("#keywordDialog"));
    window.setTimeout(() => qs("#keywordInput").focus(), 60);
    return;
  }

  unlock(drop, "", button);
}

async function unlock(drop, keyword = "", button = null) {
  const trigger = button || qs("#keywordSubmit");

  try {
    setButtonLoading(trigger, true, "Verificando…");

    const position = await locate({ center: false });
    const opened = await api.unlock({
      publicCode: drop.publicCode,
      latitude: position.latitude,
      longitude: position.longitude,
      keyword
    });

    pendingUnlock = null;
    closeDialog(qs("#keywordDialog"));
    showMessage(opened);
    afterRead(opened);
  } catch (error) {
    const code = error?.payload?.error;

    if (isGeoError(error)) return;

    if (code === "LOCATION_OUT_OF_RANGE") {
      const { distanceMeters, radiusMeters } = error.payload;

      closeDialog(qs("#keywordDialog"));
      showToast(`Estás a ${formatDistance(distanceMeters)}. Acercate a menos de ${radiusMeters} m.`, "warning");
    } else if (code === "INVALID_KEYWORD") {
      if (!qs("#keywordDialog").open) {
        pendingUnlock = { ...drop, hasKeyword: true };
        openDialog(qs("#keywordDialog"));
      }

      showToast("Palabra clave incorrecta.", "danger");
      qs("#keywordInput").select();
    } else {
      closeDialog(qs("#keywordDialog"));
      showToast(errorMessage(error, "No se pudo abrir el Drop."), "danger");

      if (code === "DROP_NOT_FOUND" || code === "DROP_NOT_AVAILABLE") removeDrop(drop.publicCode);
    }
  } finally {
    setButtonLoading(trigger, false);
  }
}

function showMessage(opened) {
  const kind = kindOf(opened.kind);

  openedCode = opened.deletedAfterRead ? null : opened.publicCode;

  qs("#messageEyebrow").innerHTML = `${icon(kind.icon)}${kind.label} · desbloqueado a ${formatDistance(opened.distanceMeters)}`;
  qs("#messageTitle").textContent = opened.title;
  qs("#messageBody").textContent = opened.message;
  qs("#messageNote").textContent = opened.deletedAfterRead
    ? "Este Drop se autodestruyó al leerlo. Quedó una copia en “Mis Drops → Leídos”, solo en tu dispositivo."
    : opened.readsLeft === null
      ? "Este Drop sigue disponible hasta que expire."
      : `Quedan ${opened.readsLeft} lectura(s) antes de que se autodestruya.`;
  qs("#messageReport").hidden = opened.deletedAfterRead;

  const image = qs("#messageImage");

  image.hidden = !opened.imageDataUrl;

  if (opened.imageDataUrl) image.src = opened.imageDataUrl;
  else image.removeAttribute("src");

  openDialog(qs("#messageDialog"));

  if (navigator.vibrate) navigator.vibrate([30, 40, 60]);
}

function afterRead(opened) {
  store.inbox.add({
    id: `${opened.publicCode}-${Date.now()}`,
    code: opened.publicCode,
    title: opened.title,
    kind: opened.kind,
    message: opened.message,
    hadImage: Boolean(opened.imageDataUrl),
    readAt: Date.now()
  });

  if (opened.deletedAfterRead) {
    removeDrop(opened.publicCode);
  } else {
    const drop = drops.find((item) => item.publicCode === opened.publicCode);

    if (drop) drop.readsLeft = opened.readsLeft;

    renderList();
  }

  if (peeked?.publicCode === opened.publicCode) clearPeek();
}

function removeDrop(code) {
  const node = qs(`#nearbyList .item[data-code="${CSS.escape(code)}"]`);

  node?.classList.add("is-gone");

  window.setTimeout(
    () => {
      setDrops(drops.filter((item) => item.publicCode !== code));
      renderList();
    },
    node ? 240 : 0
  );
}

/* ---------- Reportes ---------- */
async function report(code) {
  const confirmed = await confirmAction({
    title: "¿Reportar este Drop?",
    text: "Usalo si el contenido es ofensivo o peligroso. Con varios reportes deja de mostrarse.",
    confirmLabel: "Reportar",
    danger: true
  });

  if (!confirmed) return;

  try {
    const result = await api.report(code);

    showToast("Gracias. Reporte enviado.", "success");

    if (result.isReported) removeDrop(code);
  } catch (error) {
    showToast(errorMessage(error, "No se pudo reportar."), "danger");
  }
}

function reportOpened() {
  if (!openedCode) return;

  closeDialog(qs("#messageDialog"));
  report(openedCode);
}

/* ---------- Buscar por código / enlace compartido ---------- */
let peeked = null;

function clearPeek() {
  peeked = null;
  qs("#peekCard").innerHTML = "";
}

export async function peek(rawCode) {
  const code = String(rawCode || "").trim().toUpperCase();
  const button = qs("#codeSubmit");

  qs("#codeInput").value = code;

  if (!CODE_PATTERN.test(code)) {
    showToast("El código tiene la forma HD-XXXXXX.", "warning");
    return;
  }

  try {
    setButtonLoading(button, true, "…");

    const position = await locate({ center: false, silent: true }).catch(() => null);

    peeked = await api.peek(code, position);

    if (peeked.canUnlock === null) {
      qs("#peekCard").innerHTML =
        renderItem(peeked) + `<p class="hint">Activá la ubicación para saber a qué distancia estás.</p>`;
    } else {
      qs("#peekCard").innerHTML = renderItem(peeked);
    }

    if (peeked.canUnlock === false) {
      showToast(`Estás a ${formatDistance(peeked.distanceMeters)}. Hay que estar a menos de ${peeked.radiusMeters} m.`, "default");
    }
  } catch (error) {
    clearPeek();
    showToast(errorMessage(error, "No encontramos ese Drop."), "danger");
  } finally {
    setButtonLoading(button, false);
  }
}

/* ---------- Alertas de cercanía ---------- */
export function alertsOn() {
  return Boolean(stopWatch);
}

export function setAlerts(enabled, { silent = false } = {}) {
  if (enabled === alertsOn()) {
    syncAlertToggles();
    return;
  }

  if (!enabled) {
    stopWatch();
    stopWatch = null;
    store.write("alerts", false);
    syncAlertToggles();
    if (!silent) showToast("Alertas de cercanía desactivadas.");
    return;
  }

  lastAlertCheck = 0;

  stopWatch = watchPosition(handleAlertPosition, (error) => {
    if (error.message === "GEOLOCATION_TIMEOUT") return;

    setAlerts(false, { silent: true });
    setLocationStatus("Sin ubicación", "error");
    if (!silent) showToast("No se pudo seguir tu ubicación para las alertas.", "danger");
  });

  store.write("alerts", true);
  syncAlertToggles();

  if (!silent) {
    showToast("Alertas activas: te avisamos al entrar al radio de un Drop.", "success");

    if ("Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => {});
  }
}

function syncAlertToggles() {
  qsa("[data-alerts-toggle]").forEach((toggle) => {
    toggle.checked = alertsOn();
  });
}

async function handleAlertPosition(position) {
  setUserLocation(position, { center: false });
  setLocationStatus(`±${Math.round(position.accuracy)} m`, "ok");

  const now = Date.now();

  if (now - lastAlertCheck < ALERT_INTERVAL_MS) return;

  lastAlertCheck = now;

  try {
    const next = await api.nearby(position.latitude, position.longitude);
    const fresh = next.filter((drop) => !knownCodes.has(drop.publicCode));

    setDrops(next);
    scanned = true;
    renderList();

    if (!fresh.length) return;

    const text = fresh.length === 1 ? `“${fresh[0].title}” está a tu alcance.` : `${fresh.length} Drops nuevos a tu alcance.`;

    if (navigator.vibrate) navigator.vibrate([120, 60, 120]);

    showToast(text, "success");

    if (document.hidden && "Notification" in window && Notification.permission === "granted") {
      new Notification("Hermes Drop", { body: text, icon: "/public/icons/icon-192.png", tag: "hermes-nearby" });
    }
  } catch {
    /* sin red: se reintenta en la próxima posición */
  }
}
