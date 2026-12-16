import type { BusLine, BusStop, LatLng } from '../types/transit';
import network from './saetaNetwork.json';

/**
 * Red real de SAETA (líneas, recorridos y paradas oficiales) descargada del
 * portal público de Redbus Salta con `npm run sync:saeta`.
 */

export const SALTA_CENTER: LatLng = [-24.7891, -65.4098]; // Plaza 9 de Julio

interface RawStop {
  id: string;
  name: string;
  coords: number[];
  pathIndex: number;
}

interface RawLine {
  codLinea: string;
  code: string;
  name: string;
  group: string;
  trail: string[];
  path: number[][];
  stops: RawStop[];
}

const toLatLng = (c: number[]): LatLng => [c[0], c[1]];

function sqDist(a: LatLng, b: LatLng): number {
  const dLat = a[0] - b[0];
  const dLng = (a[1] - b[1]) * Math.cos((a[0] * Math.PI) / 180);
  return dLat * dLat + dLng * dLng;
}

function lineLabel(raw: RawLine): string {
  const rest = raw.name.replace(new RegExp(`^${raw.code}\\b`, 'i'), '').trim();
  if (rest) return rest;
  return raw.group.startsWith('Corredor') ? raw.group : raw.name;
}

function buildLine(raw: RawLine): BusLine {
  const stops: BusStop[] = raw.stops.map((s, idx) => ({
    id: `${raw.codLinea}-${idx}-${s.id}`,
    name: s.name,
    landmark: `Parada ${idx + 1} de ${raw.stops.length} · Línea ${raw.code}`,
    coords: toLatLng(s.coords),
    pathIndex: s.pathIndex,
  }));

  // Parada por defecto: la más cercana al centro (Plaza 9 de Julio)
  let defaultStopIndex = 0;
  let best = Infinity;
  stops.forEach((s, idx) => {
    const d = sqDist(s.coords, SALTA_CENTER);
    if (d < best) {
      best = d;
      defaultStopIndex = idx;
    }
  });

  // Cabecera opuesta: la parada más lejana a la primera
  let farIdx = 0;
  let farDist = -1;
  stops.forEach((s, idx) => {
    const d = sqDist(s.coords, stops[0].coords);
    if (d > farDist) {
      farDist = d;
      farIdx = idx;
    }
  });

  const label = lineLabel(raw);
  const isMetro = raw.group === 'Metropolitano';

  return {
    id: `saeta-${raw.codLinea}`,
    codLinea: raw.codLinea,
    code: raw.code,
    corridorGroup: raw.group,
    corridorName: `${raw.group} · ${raw.name}`.toUpperCase(),
    shortLabel: `${raw.code} · ${label}`,
    direction: `${stops[0].name} ⇄ ${stops[farIdx].name}`,
    color: '#FFC928',
    path: raw.path.map(toLatLng),
    stops,
    defaultStopIndex,
    avgSpeedKmh: isMetro ? 26 : 17,
  };
}

export const SALTA_LINES: BusLine[] = (network.lines as RawLine[]).map(buildLine);

export const NETWORK_SYNCED_AT: string = network.syncedAt;

export const CORRIDOR_GROUPS = [
  'Todas',
  'Corredor 1',
  'Corredor 2',
  'Corredor 3',
  'Corredor 4',
  'Corredor 5',
  'Corredor 6',
  'Corredor 7',
  'Corredor 8',
  'Troncales',
  'Enlaces',
  'Metropolitano',
] as const;
