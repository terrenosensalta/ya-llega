import { Capacitor } from '@capacitor/core';
import type { BusLine, LatLng } from '../types/transit';

/**
 * Cliente del GPS en tiempo real de SAETA publicado por Redbus Salta
 * (el mismo que usa el "Mapa de buses" de https://salta.miredbus.com.ar).
 *
 * En la APK las peticiones salen por el HTTP nativo de Capacitor
 * (CapacitorHttp), así que no hay problemas de CORS. En desarrollo web se usa
 * el proxy `/redbus` de Vite.
 */

const REDBUS_ORIGIN = 'https://salta.miredbus.com.ar';

export function redbusBaseUrl(): string {
  if (Capacitor.isNativePlatform()) return `${REDBUS_ORIGIN}/rest`;
  if (import.meta.env.DEV) return '/redbus/rest';
  return import.meta.env.VITE_REDBUS_BASE ?? `${REDBUS_ORIGIN}/rest`;
}

export interface RedbusBusPosition {
  interno: string;
  latitud: number;
  longitud: number;
  orientacion: number;
  proximaParada: string | null;
  vehiculoRampa: boolean;
  vehiculoNoVisibles: boolean;
}

interface PositionsResponse {
  error: number;
  posiciones: RedbusBusPosition[] | null;
}

const CACHE_MS = 5_000;
const positionsCache = new Map<string, { at: number; data: RedbusBusPosition[] }>();
const inflight = new Map<string, Promise<RedbusBusPosition[]>>();

export async function fetchBusPositions(codLinea: string): Promise<RedbusBusPosition[]> {
  const cached = positionsCache.get(codLinea);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.data;

  const pending = inflight.get(codLinea);
  if (pending) return pending;

  const request = (async () => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(`${redbusBaseUrl()}/posicionesBuses/${encodeURIComponent(codLinea)}`, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as PositionsResponse;
      const data = (body.posiciones ?? []).filter(
        (p) =>
          !p.vehiculoNoVisibles &&
          Number.isFinite(Number(p.latitud)) &&
          Number.isFinite(Number(p.longitud))
      );
      positionsCache.set(codLinea, { at: Date.now(), data });
      return data;
    } finally {
      window.clearTimeout(timeout);
      inflight.delete(codLinea);
    }
  })();

  inflight.set(codLinea, request);
  return request;
}

// ---------------------------------------------------------------------------
// Geometría: proyectar cada colectivo sobre el recorrido real de la línea
// ---------------------------------------------------------------------------

const KM_PER_DEG_LAT = 111.32;

/** Proyección equirectangular local (km) — precisa a escala de ciudad. */
function toXY(p: LatLng, cosLat: number): [number, number] {
  return [p[1] * KM_PER_DEG_LAT * cosLat, p[0] * KM_PER_DEG_LAT];
}

export interface LineGeometry {
  /** km acumulados desde el inicio del recorrido hasta cada nodo */
  cumKm: number[];
  totalKm: number;
  /** km acumulados de cada parada */
  stopKm: number[];
  /** el recorrido vuelve a su cabecera (circuito) */
  isLoop: boolean;
  cosLat: number;
}

const geometryCache = new Map<string, LineGeometry>();

export function getLineGeometry(line: BusLine): LineGeometry {
  const cached = geometryCache.get(line.id);
  if (cached) return cached;

  const cosLat = Math.cos((line.path[0][0] * Math.PI) / 180);
  const cumKm = [0];
  for (let i = 1; i < line.path.length; i++) {
    const a = toXY(line.path[i - 1], cosLat);
    const b = toXY(line.path[i], cosLat);
    cumKm.push(cumKm[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const totalKm = cumKm[cumKm.length - 1];
  const stopKm = line.stops.map((s) => cumKm[Math.min(s.pathIndex, cumKm.length - 1)]);
  const first = toXY(line.path[0], cosLat);
  const last = toXY(line.path[line.path.length - 1], cosLat);
  const isLoop = Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.4;

  const geo = { cumKm, totalKm, stopKm, isLoop, cosLat };
  geometryCache.set(line.id, geo);
  return geo;
}

interface PathMatch {
  km: number;
  offRouteKm: number;
}

function normalizeName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f\uFFFD]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Ubica el colectivo sobre el recorrido. Como ida y vuelta pueden compartir
 * calles, se usa "próxima parada" informada por SAETA para desempatar.
 */
export function matchToPath(
  line: BusLine,
  geo: LineGeometry,
  pos: LatLng,
  nextStopName: string | null
): PathMatch | null {
  const p = toXY(pos, geo.cosLat);
  const candidates: Array<{ km: number; dist: number }> = [];

  for (let i = 0; i < line.path.length - 1; i++) {
    const a = toXY(line.path[i], geo.cosLat);
    const b = toXY(line.path[i + 1], geo.cosLat);
    const abx = b[0] - a[0];
    const aby = b[1] - a[1];
    const len2 = abx * abx + aby * aby;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby) / len2));
    const dist = Math.hypot(p[0] - (a[0] + abx * t), p[1] - (a[1] + aby * t));
    candidates.push({ km: geo.cumKm[i] + (geo.cumKm[i + 1] - geo.cumKm[i]) * t, dist });
  }

  let best = candidates[0];
  for (const c of candidates) if (c.dist < best.dist) best = c;
  if (!best || best.dist > 0.6) return null; // fuera de recorrido (garage, desvío)

  if (nextStopName) {
    const wanted = normalizeName(nextStopName);
    const nextIdx = line.stops.findIndex((s) => normalizeName(s.name) === wanted);
    if (nextIdx >= 0) {
      const target = geo.stopKm[nextIdx];
      const near = candidates.filter((c) => c.dist <= best.dist + 0.12);
      let chosen = best;
      let bestAhead = Infinity;
      for (const c of near) {
        let ahead = target - c.km;
        if (ahead < 0 && geo.isLoop) ahead += geo.totalKm;
        if (ahead >= -0.05 && ahead < bestAhead) {
          bestAhead = ahead;
          chosen = c;
        }
      }
      return { km: chosen.km, offRouteKm: chosen.dist };
    }
  }

  return { km: best.km, offRouteKm: best.dist };
}

/** Distancia hacia adelante (km) por el recorrido desde `fromKm` hasta `toKm`. */
export function forwardKm(geo: LineGeometry, fromKm: number, toKm: number): number | null {
  const d = toKm - fromKm;
  if (d >= -0.03) return Math.max(0, d);
  return geo.isLoop ? d + geo.totalKm : null;
}

/** Índice fraccional de parada para una posición en km. */
export function kmToStopProgress(geo: LineGeometry, km: number): number {
  const { stopKm } = geo;
  if (km <= stopKm[0]) return 0;
  for (let i = 0; i < stopKm.length - 1; i++) {
    if (km < stopKm[i + 1]) {
      const span = stopKm[i + 1] - stopKm[i];
      return i + (span > 0 ? (km - stopKm[i]) / span : 0);
    }
  }
  return stopKm.length - 1;
}

/** Tramo del recorrido entre dos posiciones (en km), respetando circuitos. */
export function slicePath(line: BusLine, geo: LineGeometry, fromKm: number, toKm: number, start: LatLng): LatLng[] {
  const out: LatLng[] = [start];
  const n = line.path.length;
  const push = (lo: number, hi: number) => {
    for (let i = 0; i < n; i++) {
      if (geo.cumKm[i] > lo && geo.cumKm[i] <= hi) out.push(line.path[i]);
    }
  };
  if (toKm >= fromKm) {
    push(fromKm, toKm);
  } else {
    push(fromKm, geo.totalKm);
    push(-1, toKm);
  }
  return out;
}

/** Cantidad de paradas entre dos posiciones (en km), respetando circuitos. */
export function stopsBetween(geo: LineGeometry, fromKm: number, toKm: number): number {
  let count = 0;
  for (const k of geo.stopKm) {
    if (toKm >= fromKm ? k > fromKm + 0.02 && k <= toKm + 0.02 : k > fromKm + 0.02 || k <= toKm + 0.02) {
      count++;
    }
  }
  return count;
}
