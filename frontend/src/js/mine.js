"use strict";

import { api, errorMessage } from "./api.js";
import { focusOn, renderMineMarkers } from "./map.js";
import { currentView, goto, isMobile } from "./session.js";
import * as store from "./store.js";
import {
  confirmAction,
  copyText,
  downloadJson,
  emptyState,
  escapeHtml,
  formatDate,
  formatLeft,
  icon,
  kindOf,
  qs,
  qsa,
  shareDrop,
  showToast
} from "./ui.js";

const STATUS_EVERY_MS = 30000;

let tab = "created";
let statuses = new Map();
let statusTimer = null;

export function initMine() {
  qs("#mineTabs").addEventListener("click", (event) => {
    const button = event.target.closest("[data-mine-tab]");

    if (!button) return;

    tab = button.dataset.mineTab;
    qsa("#mineTabs [data-mine-tab]").forEach((item) => item.classList.toggle("is-active", item === button));
    render();
  });

  qs("#mineList").addEventListener("click", handleClick);
  qs("#exportData").addEventListener("click", exportData);
  qs("#importData").addEventListener("click", () => qs("#importFile").click());
  qs("#importFile").addEventListener("change", importData);

  window.addEventListener("hermes:mine", () => {
    render();
    refreshStatus();
  });
  window.addEventListener("hermes:inbox", render);

  window.addEventListener("hermes:view", (event) => {
    window.clearInterval(statusTimer);

    if (event.detail.view !== "mine") return;

    refreshStatus();
    statusTimer = window.setInterval(refreshStatus, STATUS_EVERY_MS);
  });

  // Cuenta regresiva en vivo sin volver a dibujar la lista.
  window.setInterval(tick, 1000);

  render();
}

/* ---------- Estado en el servidor ---------- */
async function refreshStatus() {
  const codes = store.mine.all().map((drop) => drop.code);

  if (!codes.length || document.hidden) return;

  try {
    const result = await api.status(codes);

    statuses = new Map(result.map((item) => [item.publicCode, item]));

    if (currentView() === "mine" && tab === "created") render();
  } catch {
    /* sin red: se muestra el estado local */
  }
}

function describe(drop) {
  const status = statuses.get(drop.code);
  const expired = drop.expiresAt <= Date.now();

  if (expired) return { state: "off", tag: `<span class="tag tag--off">${icon("clock")}Expirado</span>` };

  if (!status) return { state: "live", tag: `<span class="tag tag--ok">${icon("check")}Activo</span>` };

  if (!status.exists) {
    return { state: "off", tag: `<span class="tag tag--off">${icon("eye")}Leído y autodestruido</span>` };
  }

  const reads = status.maxReads > 0 ? `${status.readCount}/${status.maxReads} lecturas` : `${status.readCount} lectura(s)`;
  const reported = status.isReported ? `<span class="tag tag--warn">${icon("flag")}Oculto por reportes</span>` : "";

  return { state: "live", tag: `<span class="tag tag--ok">${icon("check")}Activo</span><span class="tag">${icon("eye")}${reads}</span>${reported}` };
}

/* ---------- Render ---------- */
function renderCreated(drop, index) {
  const code = escapeHtml(drop.code);
  const kind = kindOf(drop.kind);
  const { state, tag } = describe(drop);
  const live = state === "live";

  return `
    <article class="item${live ? "" : " is-dim"}" data-code="${code}" data-start="${drop.createdAt}" data-end="${drop.expiresAt}" style="animation-delay:${Math.min(index, 8) * 30}ms">
      <div class="item__top">
        <div class="item__icon">${icon(kind.icon)}</div>
        <div class="item__main">
          <span class="item__title">${escapeHtml(drop.title || "Drop sin título")}</span>
          <span class="item__sub"><span class="code-pill">${code}</span> · <span data-left>${formatLeft(drop.expiresAt - Date.now())}</span></span>
        </div>
      </div>
      <div class="tags">${tag}${drop.hasKeyword ? `<span class="tag">${icon("lock")}Con clave</span>` : ""}</div>
      ${live ? '<div class="bar"><span data-bar></span></div>' : ""}
      <div class="item__actions">
        ${live ? `<button class="btn btn--primary btn--sm" type="button" data-share="${code}">${icon("share")}Compartir</button>` : ""}
        <button class="btn btn--sm" type="button" data-copy="${code}" title="Copiar código" aria-label="Copiar código">${icon("copy")}</button>
        ${Number.isFinite(drop.latitude) ? `<button class="btn btn--sm" type="button" data-locate="${code}" title="Ver en el mapa" aria-label="Ver en el mapa">${icon("map")}</button>` : ""}
        <button class="btn btn--ghost btn--sm" type="button" data-delete="${code}" title="Borrar" aria-label="Borrar">${icon("trash")}</button>
      </div>
    </article>`;
}

function renderRead(entry, index) {
  const kind = kindOf(entry.kind);

  return `
    <article class="item" data-id="${escapeHtml(entry.id)}" style="animation-delay:${Math.min(index, 8) * 30}ms">
      <div class="item__top">
        <div class="item__icon">${icon(kind.icon)}</div>
        <div class="item__main">
          <span class="item__title">${escapeHtml(entry.title)}</span>
          <span class="item__sub">${kind.label} · leído el ${formatDate(entry.readAt)}${entry.hadImage ? " · tenía foto" : ""}</span>
        </div>
      </div>
      <p class="item__text" data-expand>${escapeHtml(entry.message)}</p>
      <div class="item__actions">
        <button class="btn btn--sm" type="button" data-copy-text="${escapeHtml(entry.id)}">${icon("copy")}Copiar</button>
        <button class="btn btn--ghost btn--sm" type="button" data-forget="${escapeHtml(entry.id)}" title="Quitar" aria-label="Quitar">${icon("trash")}</button>
      </div>
    </article>`;
}

function render() {
  const created = store.mine.all();
  const read = store.inbox.all();
  const list = qs("#mineList");

  qs("#createdCount").textContent = created.length;
  qs("#readCount").textContent = read.length;

  renderMineMarkers(created);

  if (tab === "created") {
    list.innerHTML = created.length
      ? created.map(renderCreated).join("")
      : emptyState("inbox", "Todavía no dejaste ninguno", "Los Drops que crees aparecen acá con su estado y cuenta regresiva.");
  } else {
    list.innerHTML = read.length
      ? read.map(renderRead).join("")
      : emptyState("eye", "Nada leído todavía", "Cuando abras un Drop, queda una copia del texto acá.");
  }

  tick();
}

function tick() {
  if (currentView() !== "mine" || tab !== "created") return;

  const now = Date.now();

  qsa("#mineList .item[data-end]").forEach((item) => {
    const start = Number(item.dataset.start);
    const end = Number(item.dataset.end);
    const left = qs("[data-left]", item);
    const bar = qs("[data-bar]", item);

    if (left) left.textContent = formatLeft(end - now);
    if (bar) bar.style.width = `${Math.max(0, Math.min(100, ((end - now) / (end - start)) * 100))}%`;
  });
}

/* ---------- Acciones ---------- */
async function handleClick(event) {
  const expandable = event.target.closest("[data-expand]");

  if (expandable) {
    expandable.classList.toggle("is-open");
    return;
  }

  const button = event.target.closest("button");

  if (!button) return;

  const data = button.dataset;
  const drop = store.mine.all().find((item) => item.code === (data.share || data.copy || data.locate || data.delete));

  if (data.share) shareDrop(data.share, drop?.title);
  else if (data.copy) copyText(data.copy, "Código copiado.");
  else if (data.locate && drop) {
    focusOn(drop.latitude, drop.longitude);
    if (isMobile()) goto("map");
  } else if (data.delete && drop) deleteDrop(drop);
  else if (data.copyText) copyText(store.inbox.all().find((item) => item.id === data.copyText)?.message || "", "Texto copiado.");
  else if (data.forget) store.inbox.remove(data.forget);
}

async function deleteDrop(drop) {
  const status = statuses.get(drop.code);
  const onServer = drop.expiresAt > Date.now() && status?.exists !== false && drop.ownerToken;

  const confirmed = await confirmAction({
    title: onServer ? "¿Borrar este Drop?" : "¿Quitar de la lista?",
    text: onServer ? "Se elimina del servidor y nadie más va a poder leerlo." : "Este Drop ya no está activo. Solo se quita de tu lista.",
    confirmLabel: onServer ? "Borrar Drop" : "Quitar",
    danger: true
  });

  if (!confirmed) return;

  if (onServer) {
    try {
      await api.deleteOwn(drop.code, drop.ownerToken);
    } catch (error) {
      if (error?.payload?.error !== "DROP_NOT_FOUND") {
        showToast(errorMessage(error, "No se pudo borrar el Drop."), "danger");
        return;
      }
    }
  }

  store.mine.remove(drop.code);
  showToast(onServer ? "Drop borrado." : "Quitado de la lista.", "success");
}

/* ---------- Exportar / importar ---------- */
function exportData() {
  downloadJson(`hermes-drop-${new Date().toISOString().slice(0, 10)}.json`, {
    app: "hermes-drop",
    version: 2,
    exportedAt: new Date().toISOString(),
    drops: store.mine.all(),
    inbox: store.inbox.all()
  });
}

async function importData(event) {
  const file = event.target.files?.[0];

  event.target.value = "";

  if (!file) return;

  try {
    const data = JSON.parse(await file.text());
    const incoming = (Array.isArray(data) ? data : data.drops || []).filter(
      (drop) => drop && /^HD-[A-Z0-9]{4,12}$/.test(drop.code) && Number.isFinite(drop.expiresAt)
    );

    if (!incoming.length) {
      showToast("El archivo no tiene Drops válidos.", "warning");
      return;
    }

    const merged = new Map(store.mine.all().map((drop) => [drop.code, drop]));

    incoming.forEach((drop) => merged.set(drop.code, { ...merged.get(drop.code), ...drop }));
    store.mine.replace([...merged.values()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)));
    showToast(`${incoming.length} Drop(s) importados.`, "success");
  } catch {
    showToast("No se pudo leer el archivo.", "danger");
  }
}
