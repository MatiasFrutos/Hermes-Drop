"use strict";

import { escapeHtml, formatDistance, icon, kindOf } from "./ui.js";

const DEFAULT_CENTER = [-34.603722, -58.381592];

const TILES = {
  light: "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
  dark: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
  satellite: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
};

const LAYER_LABELS = { auto: "Automático", light: "Claro", dark: "Oscuro", satellite: "Satélite" };
const LAYER_ORDER = ["auto", "light", "dark", "satellite"];

let map = null;
let tileLayer = null;
let dropLayer = null;
let mineLayer = null;
let userMarker = null;
let accuracyCircle = null;
let layerMode = "auto";

let pickMarker = null;
let pickCircle = null;
let pickedLocation = null;
let onPick = null;

let measureLayer = null;
let measurePoints = [];
let onMeasure = null;

function accent() {
  return getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#c2603f";
}

function tileUrl() {
  if (layerMode !== "auto") return TILES[layerMode];

  return document.documentElement.dataset.theme === "dark" ? TILES.dark : TILES.light;
}

function divIcon(html, size = 34) {
  return L.divIcon({ className: "", html, iconSize: [size, size], iconAnchor: [size / 2, size / 2], popupAnchor: [0, -size / 2] });
}

export function initMap() {
  const element = document.getElementById("map");

  if (!element || map || !window.L) return map;

  map = L.map(element, { zoomControl: false, attributionControl: true, preferCanvas: true }).setView(DEFAULT_CENTER, 12);

  L.control.zoom({ position: "bottomright" }).addTo(map);

  tileLayer = L.tileLayer(tileUrl(), {
    subdomains: "abcd",
    maxZoom: 20,
    attribution: "&copy; OpenStreetMap &copy; CARTO"
  }).addTo(map);

  mineLayer = L.layerGroup().addTo(map);
  dropLayer = L.layerGroup().addTo(map);
  measureLayer = L.layerGroup().addTo(map);

  map.on("click", handleMapClick);

  window.addEventListener("hermes:theme", () => {
    tileLayer.setUrl(tileUrl());
    refreshColors();
  });

  return map;
}

function refreshColors() {
  const color = accent();

  accuracyCircle?.setStyle({ color, fillColor: color });
  dropLayer?.eachLayer((layer) => layer.setStyle?.({ color, fillColor: color }));
}

function handleMapClick(event) {
  const { lat, lng } = event.latlng;

  if (onMeasure) {
    addMeasurePoint(lat, lng);
    return;
  }

  if (onPick) {
    placePick(lat, lng);
  }
}

export function invalidateMap() {
  if (map) window.requestAnimationFrame(() => map.invalidateSize());
}

/* ---------- Usuario ---------- */
export function setUserLocation({ latitude, longitude, accuracy }, { center = true } = {}) {
  if (!map) return;

  const latLng = [latitude, longitude];
  const first = !userMarker;

  if (first) {
    userMarker = L.marker(latLng, { icon: divIcon('<div class="mk-me"></div>', 22), zIndexOffset: 500 }).addTo(map);
    userMarker.bindPopup("Estás acá");
    accuracyCircle = L.circle(latLng, { radius: 10, weight: 1, opacity: 0.5, fillOpacity: 0.1, color: accent(), interactive: false }).addTo(map);
  } else {
    userMarker.setLatLng(latLng);
    accuracyCircle.setLatLng(latLng);
  }

  accuracyCircle.setRadius(Math.min(Number(accuracy) || 10, 150));

  if (center || first) map.setView(latLng, Math.max(map.getZoom(), 16));
}

export function centerOnUser() {
  if (!map || !userMarker) return false;

  map.flyTo(userMarker.getLatLng(), 17, { duration: 0.6 });

  return true;
}

export function focusOn(latitude, longitude, zoom = 17) {
  map?.flyTo([latitude, longitude], zoom, { duration: 0.6 });
}

/* ---------- Drops ---------- */
export function renderDropMarkers(drops = []) {
  if (!map) return;

  dropLayer.clearLayers();

  const color = accent();

  drops.forEach((drop) => {
    const kind = kindOf(drop.kind);
    const latLng = [drop.latitude, drop.longitude];

    L.circle(latLng, { radius: drop.radiusMeters, weight: 1, opacity: 0.6, fillOpacity: 0.08, color, interactive: false }).addTo(dropLayer);

    L.marker(latLng, { icon: divIcon(`<div class="mk">${icon(kind.icon)}</div>`) })
      .bindPopup(
        `<div class="map-pop">
          <strong>${escapeHtml(drop.title)}</strong>
          ${drop.hint ? `<em>“${escapeHtml(drop.hint)}”</em>` : ""}
          <span>${kind.label} · a ${formatDistance(drop.distanceMeters)} · radio ${drop.radiusMeters} m</span>
          <button class="btn btn--primary btn--sm" type="button" data-open-drop="${escapeHtml(drop.publicCode)}">${icon(drop.hasKeyword ? "lock" : "unlock")}Abrir</button>
        </div>`
      )
      .addTo(dropLayer);
  });
}

// Drops creados en este dispositivo (contorno, sin relleno).
export function renderMineMarkers(drops = []) {
  if (!map) return;

  mineLayer.clearLayers();

  drops
    .filter((drop) => Number.isFinite(drop.latitude) && Number.isFinite(drop.longitude) && drop.expiresAt > Date.now())
    .forEach((drop) => {
      L.marker([drop.latitude, drop.longitude], { icon: divIcon(`<div class="mk mk--mine">${icon(kindOf(drop.kind).icon)}</div>`, 28) })
        .bindPopup(`<div class="map-pop"><strong>${escapeHtml(drop.title || "Drop sin título")}</strong><span>Tuyo · ${escapeHtml(drop.code)}</span></div>`)
        .addTo(mineLayer);
    });
}

// Anillo del sonar: el Drop oculto más cercano está en algún punto de este círculo.
let sonarRing = null;

export function setSonarRing(position, metersAway = 0) {
  sonarRing?.remove();
  sonarRing = null;

  if (!map || !position || !metersAway) return;

  sonarRing = L.circle([position.latitude, position.longitude], {
    radius: metersAway,
    weight: 1.5,
    dashArray: "3 9",
    opacity: 0.8,
    fill: false,
    color: accent(),
    interactive: false
  }).addTo(map);
}

/* ---------- Capas ---------- */
export function cycleMapLayer() {
  layerMode = LAYER_ORDER[(LAYER_ORDER.indexOf(layerMode) + 1) % LAYER_ORDER.length];
  tileLayer?.setUrl(tileUrl());

  return LAYER_LABELS[layerMode];
}

/* ---------- Elegir punto para un Drop ---------- */
export function setMapPickMode(enabled, callback) {
  onPick = enabled ? callback : null;
  map?.getContainer().classList.toggle("is-picking", Boolean(enabled));

  if (!enabled) clearPickedLocation();
}

export function getPickedLocation() {
  return pickedLocation;
}

export function clearPickedLocation() {
  pickedLocation = null;
  pickMarker?.remove();
  pickCircle?.remove();
  pickMarker = null;
  pickCircle = null;
}

export function setPickedRadius(radius) {
  pickCircle?.setRadius(Number(radius) || 50);
}

export function placePick(latitude, longitude) {
  if (!map) return;

  const radius = Number(document.querySelector('input[name="radiusMeters"]:checked')?.value || 50);
  const latLng = [latitude, longitude];

  pickedLocation = { latitude, longitude, accuracy: 0 };

  if (!pickMarker) {
    pickMarker = L.marker(latLng, { icon: divIcon(`<div class="mk mk--pick">${icon("pin")}</div>`), draggable: true, zIndexOffset: 800 }).addTo(map);
    pickCircle = L.circle(latLng, { radius, weight: 1.5, dashArray: "6 6", opacity: 0.9, fillOpacity: 0.1, color: accent(), interactive: false }).addTo(map);

    pickMarker.on("drag", () => pickCircle.setLatLng(pickMarker.getLatLng()));
    pickMarker.on("dragend", () => {
      const next = pickMarker.getLatLng();

      pickedLocation = { latitude: next.lat, longitude: next.lng, accuracy: 0 };
      onPick?.(pickedLocation);
    });
  } else {
    pickMarker.setLatLng(latLng);
    pickCircle.setLatLng(latLng);
    pickCircle.setRadius(radius);
  }

  onPick?.(pickedLocation);
}

/* ---------- Medir distancia ---------- */
export function setMeasureMode(enabled, callback) {
  onMeasure = enabled ? callback : null;
  measurePoints = [];
  measureLayer?.clearLayers();
  map?.getContainer().classList.toggle("is-picking", Boolean(enabled));
}

function addMeasurePoint(lat, lng) {
  measurePoints.push(L.latLng(lat, lng));
  measureLayer.clearLayers();

  const color = accent();

  L.polyline(measurePoints, { color, weight: 3, dashArray: "2 8", lineCap: "round" }).addTo(measureLayer);
  measurePoints.forEach((point) => L.circleMarker(point, { radius: 5, color, weight: 2, fillColor: "#fff", fillOpacity: 1 }).addTo(measureLayer));

  let total = 0;

  for (let i = 1; i < measurePoints.length; i += 1) {
    total += measurePoints[i - 1].distanceTo(measurePoints[i]);
  }

  onMeasure?.({ meters: total, points: measurePoints.length });
}
