"use strict";

import { icon, hydrateIcons } from "./icons.js";

export const qs = (selector, parent = document) => parent.querySelector(selector);
export const qsa = (selector, parent = document) => Array.from(parent.querySelectorAll(selector));

export const KINDS = {
  nota: { label: "Nota", icon: "note" },
  pista: { label: "Pista", icon: "compass" },
  regalo: { label: "Regalo", icon: "gift" },
  recuerdo: { label: "Recuerdo", icon: "heart" },
  aviso: { label: "Aviso", icon: "megaphone" }
};

export function kindOf(kind) {
  return KINDS[kind] || KINDS.nota;
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

/* ---------- Toasts ---------- */
let toastTimer = null;

export function showToast(message, type = "default") {
  const toast = qs("#toast");

  if (!toast) return;

  const icons = { success: "check", warning: "alert", danger: "alert", default: "sparkle" };

  window.clearTimeout(toastTimer);
  toast.innerHTML = `${icon(icons[type] || icons.default)}<span>${escapeHtml(message)}</span>`;
  toast.className = `toast is-visible is-${type}`;

  toastTimer = window.setTimeout(() => {
    toast.className = "toast";
  }, 3800);
}

/* ---------- Botones ---------- */
export function setButtonLoading(button, isLoading, text = "Procesando…") {
  if (!button) return;

  if (isLoading) {
    button.dataset.html ??= button.innerHTML;
    button.innerHTML = `${icon("loader", "spin")}<span>${escapeHtml(text)}</span>`;
    button.disabled = true;
    return;
  }

  if (button.dataset.html) {
    button.innerHTML = button.dataset.html;
    delete button.dataset.html;
  }

  button.disabled = false;
}

/* ---------- Diálogos ---------- */
export function openDialog(dialog) {
  if (!dialog || dialog.open) return;

  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
}

export function closeDialog(dialog) {
  if (!dialog || !dialog.open) return;

  if (typeof dialog.close === "function") dialog.close();
  else dialog.removeAttribute("open");
}

// Cierra al tocar el fondo o un botón [data-close].
export function bindDialogs() {
  qsa("dialog").forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog || event.target.closest("[data-close]")) closeDialog(dialog);
    });
  });
}

export function confirmAction({ title, text, confirmLabel = "Confirmar", danger = false }) {
  const dialog = qs("#confirmDialog");

  qs("#confirmTitle").textContent = title;
  qs("#confirmText").textContent = text;

  const ok = qs("#confirmOk");

  ok.textContent = confirmLabel;
  ok.className = `btn ${danger ? "btn--danger" : "btn--primary"}`;

  return new Promise((resolve) => {
    const finish = () => {
      dialog.removeEventListener("close", finish);
      resolve(dialog.returnValue === "ok");
    };

    dialog.returnValue = "";
    dialog.addEventListener("close", finish);
    ok.onclick = () => dialog.close("ok");
    openDialog(dialog);
  });
}

/* ---------- Formato ---------- */
export function formatDistance(meters) {
  const value = Number(meters) || 0;

  return value >= 1000 ? `${(value / 1000).toFixed(value >= 10000 ? 0 : 1).replace(".0", "")} km` : `${Math.round(value)} m`;
}

export function formatLeft(ms) {
  if (ms <= 0) return "Expirado";

  const minutes = Math.floor(ms / 60000);

  if (minutes < 1) return "menos de 1 min";
  if (minutes < 60) return `${minutes} min`;

  const hours = Math.floor(minutes / 60);

  if (hours < 24) return `${hours} h ${minutes % 60} min`;

  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}

export function formatDate(value) {
  return new Date(value).toLocaleString("es", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export async function copyText(text, okMessage = "Copiado.") {
  try {
    await navigator.clipboard.writeText(text);
    showToast(okMessage, "success");
  } catch {
    showToast("No se pudo copiar.", "warning");
  }
}

export function dropLink(code) {
  return `${window.location.origin}/?d=${encodeURIComponent(code)}`;
}

export async function shareDrop(code, title = "") {
  const text = `Te dejé un Drop${title ? ` (“${title}”)` : ""} en Hermes Drop. Solo se abre en el lugar correcto.`;
  const url = dropLink(code);

  try {
    if (navigator.share) await navigator.share({ title: "Hermes Drop", text, url });
    else await copyText(`${text} ${url}`, "Enlace copiado para compartir.");
  } catch {
    /* compartir cancelado */
  }
}

export function emptyState(iconName, title, text) {
  return `<div class="empty">${icon(iconName)}<strong>${escapeHtml(title)}</strong><span>${escapeHtml(text)}</span></div>`;
}

export function downloadJson(filename, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");

  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export { icon, hydrateIcons };
