"use strict";

// Persistencia local (este dispositivo). Todo es tolerante a modo privado.
const PREFIX = "hermes:";

export function read(key, fallback = null) {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);

    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function write(key, value) {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* sin espacio o modo privado */
  }
}

export function remove(key) {
  try {
    window.localStorage.removeItem(PREFIX + key);
  } catch {
    /* noop */
  }
}

function list(key) {
  const value = read(key, []);

  return Array.isArray(value) ? value : [];
}

function changed(name) {
  window.dispatchEvent(new CustomEvent(`hermes:${name}`));
}

/* ---- Drops creados en este dispositivo ---- */
export const mine = {
  all: () => list("my-drops").filter((drop) => drop && drop.code),
  add(drop) {
    write("my-drops", [drop, ...mine.all().filter((item) => item.code !== drop.code)].slice(0, 60));
    changed("mine");
  },
  remove(code) {
    write("my-drops", mine.all().filter((item) => item.code !== code));
    changed("mine");
  },
  replace(drops) {
    write("my-drops", drops.slice(0, 60));
    changed("mine");
  }
};

/* ---- Mensajes leídos (los Drops se autodestruyen, la copia queda acá) ---- */
export const inbox = {
  all: () => list("inbox"),
  add(entry) {
    write("inbox", [entry, ...inbox.all()].slice(0, 40));
    changed("inbox");
  },
  remove(id) {
    write("inbox", inbox.all().filter((item) => item.id !== id));
    changed("inbox");
  },
  clear() {
    remove("inbox");
    changed("inbox");
  }
};

export function clearAll() {
  try {
    Object.keys(window.localStorage)
      .filter((key) => key.startsWith(PREFIX))
      .forEach((key) => window.localStorage.removeItem(key));
  } catch {
    /* noop */
  }
}
