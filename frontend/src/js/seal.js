"use strict";

// Sello generativo: cada código de Drop produce siempre el mismo dibujo, único para ese código.
// No usa imágenes ni librerías: solo geometría derivada de un hash.

function seeded(text) {
  let hash = 2166136261;

  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  return () => {
    hash += 0x6d2b79f5;

    let t = Math.imul(hash ^ (hash >>> 15), 1 | hash);

    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const f = (value) => Number(value.toFixed(2));

function scallop(lobes, depth) {
  const points = [];

  for (let i = 0; i < 180; i += 1) {
    const angle = (i / 180) * Math.PI * 2;
    const radius = 45 + depth * Math.cos(angle * lobes);

    points.push(`${f(50 + radius * Math.cos(angle))},${f(50 + radius * Math.sin(angle))}`);
  }

  return `M${points.join("L")}Z`;
}

function motif(kind, radius, size) {
  const y = 50 - radius;

  if (kind === 0) return `<ellipse cx="50" cy="${f(y)}" rx="${f(size * 0.45)}" ry="${f(size)}"/>`;
  if (kind === 1) return `<circle cx="50" cy="${f(y)}" r="${f(size * 0.55)}"/>`;
  if (kind === 2) return `<path d="M50 ${f(y - size)}L${f(50 + size * 0.7)} ${f(y + size * 0.6)}H${f(50 - size * 0.7)}Z"/>`;
  if (kind === 3) return `<path d="M50 ${f(y - size)}V${f(y + size)}" stroke="currentColor" stroke-width="${f(size * 0.45)}" stroke-linecap="round"/>`;

  return `<path d="M${f(50 - size)} ${f(y + size * 0.5)}Q50 ${f(y - size * 1.4)} ${f(50 + size)} ${f(y + size * 0.5)}" fill="none" stroke="currentColor" stroke-width="${f(size * 0.4)}" stroke-linecap="round"/>`;
}

function ring(random, fold) {
  const kind = Math.floor(random() * 5);
  const radius = 12 + random() * 16;
  const size = 2.6 + random() * 3.4;
  const offset = random() * (360 / fold);
  let out = "";

  for (let i = 0; i < fold; i += 1) {
    out += `<g transform="rotate(${f(offset + (360 / fold) * i)} 50 50)">${motif(kind, radius, size)}</g>`;
  }

  return out;
}

export function sealSvg(code, className = "") {
  const random = seeded(String(code || "HD"));
  const hue = Math.floor(random() * 360);
  const lobes = 9 + Math.floor(random() * 10);
  const fold = 4 + Math.floor(random() * 6);
  const body = `hsl(${hue} 46% 42%)`;
  const shade = `hsl(${hue} 50% 32%)`;
  const ink = `hsl(${(hue + 40) % 360} 60% 93%)`;
  const dash = `${f(1 + random() * 4)} ${f(2 + random() * 4)}`;

  return `<svg class="seal-art ${className}" viewBox="0 0 100 100" role="img" aria-label="Sello del Drop ${code}">
    <path d="${scallop(lobes, 2.2 + random() * 2)}" fill="${body}"/>
    <circle cx="50" cy="50" r="37" fill="${shade}" opacity=".55"/>
    <circle cx="50" cy="50" r="33" fill="none" stroke="${ink}" stroke-width="1.1" stroke-dasharray="${dash}" opacity=".75"/>
    <g fill="${ink}" color="${ink}">${ring(random, fold)}${ring(random, random() > 0.5 ? fold : fold * 2)}<circle cx="50" cy="50" r="${f(2.5 + random() * 4)}"/></g>
  </svg>`;
}
