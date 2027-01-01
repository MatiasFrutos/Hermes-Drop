"use strict";

import { api, errorMessage } from "./api.js";
import { isGeoError } from "./geo.js";
import { clearPickedLocation, getPickedLocation, setMapPickMode, setPickedRadius } from "./map.js";
import { goto, isMobile, locate } from "./session.js";
import { sealSvg } from "./seal.js";
import * as store from "./store.js";
import { KINDS, copyText, dropLink, escapeHtml, icon, openDialog, qs, qsa, setButtonLoading, shareDrop, showToast } from "./ui.js";

const RADII = [10, 25, 50, 100, 250, 500];
const DURATIONS = [
  [15, "15 min"],
  [60, "1 h"],
  [360, "6 h"],
  [1440, "24 h"],
  [10080, "7 días"]
];
const READS = [
  [1, "Una vez"],
  [5, "5 veces"],
  [20, "20 veces"],
  [0, "Sin límite"]
];
const OPENS = [
  [0, "Ahora"],
  [60, "En 1 h"],
  [1440, "Mañana"],
  [4320, "En 3 días"]
];
const TEMPLATES = [
  ["Pista", "pista", "Mirá hacia arriba. La respuesta está más cerca de lo que pensás."],
  ["Sorpresa", "regalo", "Llegaste justo a tiempo. Este lugar guarda algo para vos."],
  ["Recuerdo", "recuerdo", "Acá me acordé de vos. Dejé este mensaje para cuando vuelvas."],
  ["Dato", "aviso", "Tip del lugar: el mejor momento para venir es al atardecer."]
];
const EMOJIS = ["📍", "🧭", "🔐", "🎁", "👀", "🔥", "✨", "❤️"];

const MAX_IMAGE_SIDE = 1280;
const MAX_IMAGE_CHARS = 1_400_000;

let imageDataUrl = "";
let draftTimer = null;
let lastCreated = null;

function chip(name, value, label, checked, iconName) {
  return `<label class="chip"><input type="radio" name="${name}" value="${value}"${checked ? " checked" : ""} /><span>${iconName ? icon(iconName) : ""}${escapeHtml(label)}</span></label>`;
}

export function initCreate() {
  const form = qs("#createForm");
  const message = qs("#dropMessage");

  qs("#kindChips").innerHTML = Object.entries(KINDS)
    .map(([key, kind]) => chip("kind", key, kind.label, key === "nota", kind.icon))
    .join("");
  qs("#radiusChips").innerHTML = RADII.map((meters) => chip("radiusMeters", meters, `${meters} m`, meters === 50)).join("");
  qs("#durationChips").innerHTML = DURATIONS.map(([minutes, label]) => chip("durationMinutes", minutes, label, minutes === 1440)).join("");
  qs("#readsChips").innerHTML = READS.map(([count, label]) => chip("maxReads", count, label, count === 1)).join("");

  qs("#opensChips").innerHTML = OPENS.map(([minutes, label]) => chip("opensInMinutes", minutes, label, minutes === 0)).join("");

  qs("#quickRow").innerHTML =
    TEMPLATES.map(([label], index) => `<button type="button" data-template="${index}">${label}</button>`).join("") +
    "<i></i>" +
    EMOJIS.map((emoji) => `<button type="button" data-emoji="${emoji}" aria-label="Insertar ${emoji}">${emoji}</button>`).join("");

  qs("#quickRow").addEventListener("click", (event) => {
    const button = event.target.closest("button");

    if (!button) return;

    if (button.dataset.emoji) insertAtCursor(message, button.dataset.emoji);
    else applyTemplate(Number(button.dataset.template));
  });

  message.addEventListener("input", () => {
    updateCounter();
    scheduleDraft();
  });
  qs("#dropTitle").addEventListener("input", scheduleDraft);

  form.addEventListener("submit", handleSubmit);
  form.addEventListener("reset", () => {
    window.setTimeout(() => {
      clearImage();
      setLocMode("gps");
      store.remove("draft");
      updateCounter();
    }, 0);
  });

  form.addEventListener("change", (event) => {
    if (event.target.name === "radiusMeters") setPickedRadius(event.target.value);
  });

  bindImage();
  bindLocMode();
  bindCreatedDialog();
  restoreDraft();
  updateCounter();
}

/* ---------- Texto ---------- */
function insertAtCursor(field, text) {
  const start = field.selectionStart ?? field.value.length;
  const end = field.selectionEnd ?? field.value.length;

  field.setRangeText(text, start, end, "end");
  field.focus();
  field.dispatchEvent(new Event("input"));
}

function applyTemplate(index) {
  const [label, kind, text] = TEMPLATES[index];
  const message = qs("#dropMessage");

  message.value = text;
  message.dispatchEvent(new Event("input"));

  if (!qs("#dropTitle").value) qs("#dropTitle").value = label;

  const kindInput = qs(`input[name="kind"][value="${kind}"]`);

  if (kindInput) kindInput.checked = true;

  message.focus();
}

function updateCounter() {
  const message = qs("#dropMessage");
  const counter = qs("#messageCounter");

  counter.textContent = `${message.value.length} / ${message.maxLength}`;
  counter.classList.toggle("is-near", message.value.length > message.maxLength * 0.9);
}

/* ---------- Borrador ---------- */
function scheduleDraft() {
  window.clearTimeout(draftTimer);
  draftTimer = window.setTimeout(() => {
    store.write("draft", { title: qs("#dropTitle").value, message: qs("#dropMessage").value });
  }, 400);
}

function restoreDraft() {
  const draft = store.read("draft");

  if (!draft || (!draft.title && !draft.message)) return;

  qs("#dropTitle").value = draft.title || "";
  qs("#dropMessage").value = draft.message || "";
}

/* ---------- Imagen (se comprime en el navegador) ---------- */
function bindImage() {
  const input = qs("#dropImage");
  const zone = qs("#fileZone");

  input.addEventListener("change", () => loadImage(input.files?.[0]));
  qs("#removeImage").addEventListener("click", clearImage);

  ["dragenter", "dragover"].forEach((type) =>
    zone.addEventListener(type, (event) => {
      event.preventDefault();
      zone.classList.add("is-over");
    })
  );
  ["dragleave", "drop"].forEach((type) =>
    zone.addEventListener(type, (event) => {
      event.preventDefault();
      zone.classList.remove("is-over");
    })
  );
  zone.addEventListener("drop", (event) => loadImage(event.dataTransfer?.files?.[0]));
}

async function loadImage(file) {
  if (!file) return;

  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
    showToast("La imagen debe ser JPG, PNG o WEBP.", "warning");
    return;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");

    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();

    let quality = 0.84;
    let dataUrl = canvas.toDataURL("image/jpeg", quality);

    while (dataUrl.length > MAX_IMAGE_CHARS && quality > 0.4) {
      quality -= 0.12;
      dataUrl = canvas.toDataURL("image/jpeg", quality);
    }

    if (dataUrl.length > MAX_IMAGE_CHARS) {
      showToast("La imagen es demasiado pesada.", "warning");
      return;
    }

    imageDataUrl = dataUrl;
    qs("#imagePreviewImg").src = dataUrl;
    qs("#imagePreviewInfo").textContent = `${canvas.width}×${canvas.height} · ${Math.round((dataUrl.length * 0.75) / 1024)} KB`;
    qs("#imagePreview").hidden = false;
    qs("#fileZone").hidden = true;
  } catch {
    showToast("No se pudo leer la imagen.", "danger");
  }
}

function clearImage() {
  imageDataUrl = "";
  qs("#dropImage").value = "";
  qs("#imagePreviewImg").removeAttribute("src");
  qs("#imagePreview").hidden = true;
  qs("#fileZone").hidden = false;
}

/* ---------- Ubicación: GPS o punto del mapa ---------- */
function bindLocMode() {
  qs("#locMode").addEventListener("click", (event) => {
    const button = event.target.closest("[data-loc]");

    if (button) setLocMode(button.dataset.loc);
  });
}

function setLocMode(mode) {
  qsa("#locMode [data-loc]").forEach((button) => button.classList.toggle("is-active", button.dataset.loc === mode));

  const info = qs("#locInfo");

  if (mode !== "map") {
    setMapPickMode(false);
    clearPickedLocation();
    info.textContent = "Se usa tu posición GPS al guardar.";
    window.dispatchEvent(new CustomEvent("hermes:banner", { detail: null }));
    return;
  }

  info.textContent = "Tocá el mapa para ubicar el Drop. Podés arrastrar el pin.";

  setMapPickMode(true, ({ latitude, longitude }) => {
    info.textContent = `Punto elegido: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
  });

  window.dispatchEvent(
    new CustomEvent("hermes:banner", {
      detail: { text: "Tocá el mapa para ubicar el Drop", onDone: () => goto("create") }
    })
  );

  if (isMobile()) goto("map");
}

/* ---------- Guardar ---------- */
async function handleSubmit(event) {
  event.preventDefault();

  const form = event.currentTarget;
  const button = qs("#createSubmit");
  const data = new FormData(form);
  const message = String(data.get("message") || "").trim();

  if (!message) {
    showToast("Escribí un mensaje.", "warning");
    qs("#dropMessage").focus();
    return;
  }

  const wantsMap = qs('#locMode [data-loc="map"]').classList.contains("is-active");
  const picked = getPickedLocation();

  if (wantsMap && !picked) {
    showToast("Tocá el mapa para elegir dónde dejar el Drop.", "warning");
    if (isMobile()) goto("map");
    return;
  }

  try {
    setButtonLoading(button, true, picked ? "Guardando…" : "Tomando ubicación…");

    const position = picked || (await locate());

    setButtonLoading(button, true, "Guardando…");

    const payload = {
      title: String(data.get("title") || "").trim(),
      message,
      kind: data.get("kind") || "nota",
      latitude: position.latitude,
      longitude: position.longitude,
      radiusMeters: Number(data.get("radiusMeters") || 50),
      durationMinutes: Number(data.get("durationMinutes") || 1440),
      maxReads: Number(data.get("maxReads") ?? 1),
      keyword: String(data.get("keyword") || "").trim(),
      hint: String(data.get("hint") || "").trim(),
      opensInMinutes: Number(data.get("opensInMinutes") || 0),
      nextCode: String(data.get("nextCode") || "").trim().toUpperCase(),
      unlisted: data.get("unlisted") === "on",
      imageDataUrl
    };

    if (payload.opensInMinutes >= payload.durationMinutes) {
      showToast("La cápsula tiene que abrirse antes de que el Drop expire. Subí la duración.", "warning");
      return;
    }

    const drop = await api.createDrop(payload);

    store.mine.add({
      code: drop.publicCode,
      ownerToken: drop.ownerToken,
      title: payload.title,
      kind: drop.kind,
      hasKeyword: drop.hasKeyword,
      maxReads: drop.maxReads,
      radiusMeters: drop.radiusMeters,
      latitude: drop.latitude,
      longitude: drop.longitude,
      unlisted: drop.unlisted,
      nextCode: drop.nextCode,
      opensAt: drop.opensAt ? new Date(drop.opensAt).getTime() : null,
      createdAt: new Date(drop.createdAt).getTime(),
      expiresAt: new Date(drop.expiresAt).getTime()
    });

    lastCreated = { code: drop.publicCode, title: payload.title };

    form.reset();
    showCreated();
  } catch (error) {
    if (!isGeoError(error)) showToast(errorMessage(error, "No se pudo crear el Drop."), "danger");
  } finally {
    setButtonLoading(button, false);
  }
}

function showCreated() {
  qs("#createdCode").textContent = lastCreated.code;
  qs("#createdSeal").innerHTML = sealSvg(lastCreated.code);
  qs("#moreOptions").open = false;
  openDialog(qs("#createdDialog"));

  if (navigator.vibrate) navigator.vibrate(40);
}

function bindCreatedDialog() {
  qs("#createdCode").addEventListener("click", () => copyText(lastCreated.code, "Código copiado."));
  qs("#createdCopy").addEventListener("click", () => copyText(dropLink(lastCreated.code), "Enlace copiado."));
  qs("#createdShare").addEventListener("click", () => shareDrop(lastCreated.code, lastCreated.title));
}
