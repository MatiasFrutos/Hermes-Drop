"use strict";

import { api, errorMessage } from "./api.js";
import { getLastKnownPosition, isGeoError, isTransientGeoError, watchPosition } from "./geo.js";
import { focusOn, renderDropMarkers, setSonarRing, setUserLocation } from "./map.js";
import { sealSvg } from "./seal.js";
import { startTracking } from "./tracker.js";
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
const REACTIONS = ["❤️", "😂", "😮", "🙏", "🔥", "🫶"];
const ALERT_INTERVAL_MS = 15000;
const CODE_PATTERN = /^HD-[A-Z0-9]{4,12}$/;

let drops = [];
let filter = "all";
let scanned = false;
let pendingUnlock = null;
let openedCode = null;
let opened = null;
let sonar = null;
let reaction = "";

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

  qs("#trackNearest").addEventListener("click", () => startTracking(null, () => scan()));

  qs("#messageSeal").addEventListener("click", breakSeal);
  qs("#messageNext").addEventListener("click", followTrail);

  qs("#echoReactions").innerHTML = REACTIONS.map((emoji) => `<button type="button" data-reaction="${emoji}">${emoji}</button>`).join("");
  qs("#echoReactions").addEventListener("click", (event) => {
    const button = event.target.closest("[data-reaction]");

    if (!button) return;

    reaction = reaction === button.dataset.reaction ? "" : button.dataset.reaction;
    qsa("#echoReactions [data-reaction]").forEach((item) => item.classList.toggle("is-active", item.dataset.reaction === reaction));
  });
  qs("#echoForm").addEventListener("submit", sendEcho);

  renderSonar();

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

    const [nearby, zone] = await Promise.all([
      api.nearby(position.latitude, position.longitude),
      api.sonar(position).catch(() => null)
    ]);

    sonar = zone;
    scanned = true;
    setDrops(nearby);
    setSonarRing(zone?.hidden ? position : null, zone?.nearestMeters || 0);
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
  renderSonar();
}

/* ---------- Sonar ---------- */
function bearing(from, to) {
  const rad = Math.PI / 180;
  const y = Math.sin((to.longitude - from.longitude) * rad) * Math.cos(to.latitude * rad);
  const x =
    Math.cos(from.latitude * rad) * Math.sin(to.latitude * rad) -
    Math.sin(from.latitude * rad) * Math.cos(to.latitude * rad) * Math.cos((to.longitude - from.longitude) * rad);

  return Math.atan2(y, x);
}

// Puntos: Drops a tu alcance, en su dirección real. Anillo punteado: distancia al más
// cercano de los escondidos (está en algún lugar de ese círculo).
function renderSonar() {
  const me = getLastKnownPosition();
  const blips = me
    ? drops
        .map((drop) => {
          const angle = bearing(me, drop);
          const radius = 7 + Math.min(drop.distanceMeters / 500, 1) * 16;

          return `<circle class="sonar__blip" cx="${(50 + radius * Math.sin(angle)).toFixed(1)}" cy="${(50 - radius * Math.cos(angle)).toFixed(1)}" r="2.6"/>`;
        })
        .join("")
    : "";
  const ring =
    sonar?.hidden && sonar.nearestMeters
      ? `<circle class="sonar__far" cx="50" cy="50" r="${(26 + Math.min(sonar.nearestMeters / sonar.rangeMeters, 1) * 20).toFixed(1)}"/>`
      : "";

  qs("#sonarScope").innerHTML = `<svg viewBox="0 0 100 100"><circle class="sonar__ring" cx="50" cy="50" r="47"/><circle class="sonar__ring" cx="50" cy="50" r="24"/><path class="sonar__ring" d="M50 3v94M3 50h94"/>${ring}${blips}<circle class="sonar__me" cx="50" cy="50" r="2.4"/></svg><i class="sonar__sweep"></i>`;
  qs("#sonar").classList.toggle("is-live", scanned);

  if (!scanned) return;

  qs("#sonarTitle").textContent = drops.length === 1 ? "1 Drop a tu alcance" : `${drops.length} Drops a tu alcance`;

  if (!sonar) qs("#sonarText").textContent = "No se pudo leer la zona.";
  else if (sonar.hidden)
    qs("#sonarText").textContent = `${sonar.hidden === 1 ? "Hay 1 más escondido" : `Hay ${sonar.hidden} más escondidos`} en ${formatDistance(sonar.rangeMeters)}. El más cercano, a ~${formatDistance(sonar.nearestMeters)}.`;
  else qs("#sonarText").textContent = `No hay nada más en ${formatDistance(sonar.rangeMeters)} a la redonda.`;

  qs("#trackNearest").hidden = !sonar?.hidden;
}

function capsuleLeft(drop) {
  const opensAt = drop.opensAt ? new Date(drop.opensAt).getTime() : 0;

  return opensAt > Date.now() ? opensAt - Date.now() : 0;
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

  if (capsuleLeft(drop)) tags.push(`<span class="tag tag--warn">${icon("clock")}Cápsula: abre en ${formatLeft(capsuleLeft(drop))}</span>`);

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
        <div class="item__seal">${sealSvg(drop.publicCode)}</div>
        <div class="item__main">
          <span class="item__title">${escapeHtml(drop.title)}</span>
          <span class="item__sub code-pill">${code}</span>
        </div>
        ${distance}
      </div>
      ${drop.hint ? `<p class="item__hint">“${escapeHtml(drop.hint)}”</p>` : ""}
      ${dropTags(drop)}
      <div class="item__actions">
        <button class="btn btn--primary" type="button" data-unlock="${code}">${icon(drop.hasKeyword ? "key" : "unlock")}<span>${capsuleLeft(drop) ? "Todavía sellada" : reachable ? "Abrir" : "Acercate para abrir"}</span></button>
        ${reachable ? "" : `<button class="btn" type="button" data-track="${code}">${icon("arrow")}Rastrear</button>`}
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
  const target = event.target.closest("[data-unlock], [data-locate], [data-report], [data-track]");

  if (!target) return;

  if (target.dataset.track) {
    trackCode(target.dataset.track);
    return;
  }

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

  if (capsuleLeft(drop)) {
    showToast(`Esta cápsula se abre en ${formatLeft(capsuleLeft(drop))}.`, "warning");
    return;
  }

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
    const unlocked = await api.unlock({
      publicCode: drop.publicCode,
      latitude: position.latitude,
      longitude: position.longitude,
      keyword
    });

    pendingUnlock = null;
    closeDialog(qs("#keywordDialog"));
    showMessage(unlocked);
    afterRead(unlocked);
  } catch (error) {
    const code = error?.payload?.error;

    if (isGeoError(error)) return;

    if (code === "LOCATION_OUT_OF_RANGE") {
      const { distanceMeters, radiusMeters } = error.payload;

      closeDialog(qs("#keywordDialog"));
      showToast(`Estás a ${formatDistance(distanceMeters)}. Acercate a menos de ${radiusMeters} m.`, "warning");
    } else if (code === "NOT_YET_OPEN") {
      closeDialog(qs("#keywordDialog"));
      showToast(`Esta cápsula se abre en ${formatLeft(new Date(error.payload.opensAt).getTime() - Date.now())}.`, "warning");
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

function trackCode(code) {
  const drop = findDrop(code) || { publicCode: code, title: code };

  startTracking({ code, title: drop.title }, () => openByCode(code));
}

// Muestra la carta. Con sealed=true hay que romper el sello para leerla.
function showMessage(message, { sealed = true } = {}) {
  const kind = kindOf(message.kind);
  const fresh = Boolean(message.replyToken);

  opened = message;
  openedCode = fresh && !message.deletedAfterRead ? message.publicCode : null;
  reaction = "";

  qs("#messageSeal").innerHTML = sealSvg(message.publicCode);
  qs("#messageEyebrow").innerHTML = `${icon(kind.icon)}${kind.label}${fresh ? ` · abierto a ${formatDistance(message.distanceMeters)}` : ""}`;
  qs("#messageTitle").textContent = message.title;
  qs("#messageBody").textContent = message.message;
  qs("#messageNote").textContent = !fresh
    ? `Copia guardada en tu pasaporte${message.hadImage ? " (la foto no se guarda)" : ""}.`
    : message.deletedAfterRead
      ? "Este Drop se autodestruyó al leerlo. El texto quedó en tu pasaporte, solo en este dispositivo."
      : message.readsLeft === null
        ? "Este Drop sigue disponible hasta que expire."
        : `Quedan ${message.readsLeft} lectura(s) antes de que se autodestruya.`;

  qs("#messageReport").hidden = !openedCode;
  qs("#messageNext").hidden = !message.nextCode;
  qs("#echoForm").hidden = !fresh;
  qs("#echoDone").hidden = true;
  qs("#echoText").value = "";
  qsa("#echoReactions [data-reaction]").forEach((item) => item.classList.remove("is-active"));

  const image = qs("#messageImage");

  image.hidden = !message.imageDataUrl;

  if (message.imageDataUrl) image.src = message.imageDataUrl;
  else image.removeAttribute("src");

  qs("#letter").classList.toggle("is-sealed", sealed);
  qs("#letter").classList.remove("is-breaking");
  openDialog(qs("#messageDialog"));
}

function breakSeal() {
  const letter = qs("#letter");

  if (!letter.classList.contains("is-sealed")) return;

  letter.classList.add("is-breaking");

  if (navigator.vibrate) navigator.vibrate([20, 30, 70]);

  window.setTimeout(() => letter.classList.remove("is-sealed", "is-breaking"), 420);
}

// Abre una copia guardada en el pasaporte.
export function showStored(entry) {
  showMessage({ ...entry, publicCode: entry.code }, { sealed: false });
}

function followTrail() {
  const code = opened?.nextCode;

  if (!code) return;

  closeDialog(qs("#messageDialog"));
  qs("#codeInput").value = code;
  goto("explore");
  peek(code);
  startTracking({ code, title: "Siguiente parada" }, () => openByCode(code));
}

async function sendEcho(event) {
  event.preventDefault();

  const reply = qs("#echoText").value.trim();

  if (!reaction && !reply) {
    showToast("Elegí una reacción o escribí algo.", "warning");
    return;
  }

  const button = qs("#echoSubmit");

  try {
    setButtonLoading(button, true, "…");
    await api.echo({ replyToken: opened.replyToken, reaction, reply });
    qs("#echoForm").hidden = true;
    qs("#echoDone").hidden = false;
    qs("#echoDone").textContent = `Eco enviado ${reaction}. Quien lo escribió lo va a ver en sus Drops.`;
  } catch (error) {
    showToast(errorMessage(error, "No se pudo enviar el eco."), "danger");
  } finally {
    setButtonLoading(button, false);
  }
}

function afterRead(opened) {
  store.inbox.add({
    id: `${opened.publicCode}-${Date.now()}`,
    code: opened.publicCode,
    title: opened.title,
    kind: opened.kind,
    message: opened.message,
    hadImage: Boolean(opened.imageDataUrl),
    nextCode: opened.nextCode || null,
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
    if (isTransientGeoError(error)) return;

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

    scanned = true;
    sonar = await api.sonar(position).catch(() => sonar);
    setDrops(next);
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
