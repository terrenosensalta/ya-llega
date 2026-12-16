#!/usr/bin/env node
/**
 * Descarga la red real de SAETA desde el portal público de Redbus Salta
 * (https://salta.miredbus.com.ar) y genera src/data/saetaNetwork.json con
 * líneas, recorrido (polilínea) y paradas oficiales.
 *
 * Uso: node scripts/sync-saeta.mjs
 */
import { writeFile } from 'node:fs/promises';

const BASE = 'https://salta.miredbus.com.ar/rest';
const OUT = new URL('../src/data/saetaNetwork.json', import.meta.url);
const SKIP_GROUPS = new Set(['TRENES ARGENTINOS']);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (n) => Math.round(n * 1e5) / 1e5;

async function getJson(path) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`${BASE}${path}`, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (attempt === 3) throw err;
      await sleep(1000 * attempt);
    }
  }
}

function collectLines(group, trail, out) {
  for (const line of group.lineas ?? []) {
    out.push({ codLinea: line.codLinea, descripcion: line.descripcion.trim(), trail: [...trail] });
  }
  for (const sub of group.subGrupos ?? []) {
    collectLines(sub, [...trail, sub.codGrupo.trim()], out);
  }
}

const SMALL_WORDS = new Set(['y', 'e', 'de', 'del', 'la', 'las', 'los', 'el', 'a', 'en', 'por']);

function titleCase(s) {
  const fixed = s.replace(/([A-Za-z])\uFFFD([A-Za-z])/g, '$1ñ$2').replace(/\uFFFD/g, '').replace(/\s+/g, ' ');
  return fixed
    .toLowerCase()
    .split(/(\s+)/)
    .map((word, i) =>
      i > 0 && SMALL_WORDS.has(word)
        ? word
        : word.replace(/(^|[.(-])([a-záéíóúñ])/g, (_, p, c) => p + c.toUpperCase())
    )
    .join('')
    .trim();
}

function stopName(raw, idx) {
  const name = String(raw ?? '').trim();
  if (!name || /^[*\-.]+$/.test(name)) return `Parada ${idx + 1}`;
  return titleCase(name);
}

function deriveCode(descripcion, trail) {
  const first = descripcion.split(/\s+/)[0];
  if (/^\d[A-Z]?$/i.test(first)) return first.toUpperCase();
  const troncal = descripcion.match(/^(C\d(?:-C\d)?)\s/);
  if (troncal) {
    if (/transversal/i.test(descripcion)) return 'TRV';
    return `T${troncal[1].replace('C', '').replace('-C', '')}`;
  }
  const corridor = trail[1]?.match(/^C(\d)/);
  if (corridor) return `M${corridor[1]}`;
  return descripcion.slice(0, 3).toUpperCase();
}

function corridorGroupOf(trail) {
  const [root, sub] = trail;
  if (root === 'URBANO') {
    if (/^Corredor \d/.test(sub)) return sub;
    return 'Enlaces';
  }
  if (root === 'TRONCALES') return 'Troncales';
  return 'Metropolitano';
}

async function main() {
  const grupos = await getJson('/gruposLineas');
  const raw = [];
  for (const g of grupos.grupos.subGrupos ?? []) {
    if (SKIP_GROUPS.has(g.codGrupo.trim())) continue;
    collectLines(g, [g.codGrupo.trim()], raw);
  }

  const lines = [];
  for (const item of raw) {
    const ruta = await getJson(`/rutaLinea/${item.codLinea}`);
    await sleep(150);
    const nodos = ruta?.nodos ?? [];
    if (nodos.length < 2) {
      console.warn(`  sin recorrido: ${item.codLinea} ${item.descripcion}`);
      continue;
    }

    const path = [];
    const stops = [];
    for (const n of nodos) {
      const coords = [round(Number(n.latitud)), round(Number(n.longitud))];
      const prev = path[path.length - 1];
      if (!prev || prev[0] !== coords[0] || prev[1] !== coords[1]) path.push(coords);
      if (n.parada) {
        stops.push({
          id: String(n.codigoParada || `${item.codLinea}-${stops.length + 1}`),
          name: stopName(n.descripcionParada, stops.length),
          coords,
          pathIndex: path.length - 1,
        });
      }
    }
    if (stops.length < 2) {
      console.warn(`  sin paradas: ${item.codLinea} ${item.descripcion}`);
      continue;
    }

    const code = deriveCode(item.descripcion, item.trail);
    lines.push({
      codLinea: item.codLinea,
      code,
      name: titleCase(item.descripcion),
      group: corridorGroupOf(item.trail),
      trail: item.trail,
      path,
      stops,
    });
    console.log(`  ${item.codLinea} ${code.padEnd(4)} ${item.descripcion} · ${stops.length} paradas`);
  }

  const payload = {
    source: 'https://salta.miredbus.com.ar',
    syncedAt: new Date().toISOString(),
    lines,
  };
  await writeFile(OUT, JSON.stringify(payload));
  console.log(`\n${lines.length} líneas guardadas en ${OUT.pathname}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
