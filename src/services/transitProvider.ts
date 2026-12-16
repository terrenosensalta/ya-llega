import { SALTA_LINES } from '../data/saltaRoutes';
import {
  fetchBusPositions,
  forwardKm,
  getLineGeometry,
  kmToStopProgress,
  matchToPath,
  slicePath,
  stopsBetween,
} from './redbusLive';
import type {
  BusLine,
  BusStatus,
  LatLng,
  LiveBusState,
  TransitDataProvider,
  TransitProviderConfig,
} from '../types/transit';

/**
 * Distancia Haversine en kilómetros entre dos coordenadas.
 */
function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLng = ((b[1] - a[1]) * Math.PI) / 180;
  const lat1 = (a[0] * Math.PI) / 180;
  const lat2 = (b[0] * Math.PI) / 180;

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function interpolateLatLng(a: LatLng, b: LatLng, t: number): LatLng {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/**
 * Proveedor de simulación realista en tiempo real para Salta.
 * Mueve suavemente cada unidad a lo largo de los recorridos reales de SAETA
 * para que la experiencia sea idéntica a un GPS en vivo.
 */
export class SimulatedSaetaProvider implements TransitDataProvider {
  readonly name = 'Simulación (sin GPS)';
  readonly pollIntervalMs = 2000;
  private readonly lineSeedOffsets = new Map<string, number>();
  private readonly lineUnitNumbers = new Map<string, string>();
  private readonly startedAt = Date.now();

  constructor() {
    SALTA_LINES.forEach((line, idx) => {
      // Arranca cada colectivo a ~1.5..3.0 paradas antes de la parada por defecto
      const offset = 1.6 + ((idx * 7) % 14) / 10;
      const initialProgress = Math.max(0.25, line.defaultStopIndex - offset);
      this.lineSeedOffsets.set(line.id, initialProgress);
      this.lineUnitNumbers.set(line.id, String(40 + idx * 17));
    });
  }

  getLines(): BusLine[] {
    return SALTA_LINES;
  }

  async getLiveBusState(
    lineId: string,
    targetStopIndex: number,
    walkingMinutes: number,
    now: Date = new Date()
  ): Promise<LiveBusState> {
    const line = SALTA_LINES.find((l) => l.id === lineId) ?? SALTA_LINES[0];
    const maxIndex = line.stops.length - 1;
    const clampedTarget = Math.max(0, Math.min(targetStopIndex, maxIndex));

    // Avanza ~1 parada cada 75 segundos (realista para tránsito urbano en Salta)
    const elapsedSec = (now.getTime() - this.startedAt) / 1000;
    const stopsPerSec = 1 / 75;
    const seed = this.lineSeedOffsets.get(line.id) ?? 0.8;

    // Ciclo continuo: cuando supera la última parada, entra la siguiente unidad desde el inicio
    let routeProgress = (seed + elapsedSec * stopsPerSec) % maxIndex;

    // Si el colectivo ya pasó la parada del usuario, mostramos la próxima unidad que viene atrás
    if (routeProgress > clampedTarget + 0.08) {
      routeProgress = Math.max(0, clampedTarget - 3.2 + ((elapsedSec * stopsPerSec) % 3.2));
    }

    const segIndex = Math.min(Math.floor(routeProgress), maxIndex - 1);
    const segFrac = routeProgress - segIndex;
    const coords = interpolateLatLng(
      line.stops[segIndex].coords,
      line.stops[segIndex + 1].coords,
      segFrac
    );

    // Calcular distancia real restante a lo largo de la polilínea hasta targetStopIndex
    let remainingKm = 0;
    if (clampedTarget > routeProgress) {
      let curCoords = coords;
      for (let i = segIndex + 1; i <= clampedTarget; i++) {
        remainingKm += haversineKm(curCoords, line.stops[i].coords);
        curCoords = line.stops[i].coords;
      }
    }

    const stopsDelta = Math.max(0, clampedTarget - routeProgress);
    const stopsAway = Math.ceil(stopsDelta);

    // Combinamos distancia real + tiempo de paradas (35s por parada)
    const travelMin = (remainingKm / line.avgSpeedKmh) * 60 + stopsDelta * 0.65;
    const etaMinutes = Math.max(1, Math.round(travelMin));

    const status: BusStatus = etaMinutes <= 1 ? 'arriving' : 'on_time';
    const delayMinutes = 0;

    const arrivalTime = new Date(now.getTime() + etaMinutes * 60_000);
    const leaveDeltaMin = Math.max(0, etaMinutes - walkingMinutes);
    const leaveHomeTime = new Date(now.getTime() + leaveDeltaMin * 60_000);

    // Velocidad urbana realista con suave variación
    const speedKmh = Math.round(
      line.avgSpeedKmh + Math.sin(elapsedSec / 6) * 4
    );

    return {
      lineId: line.id,
      unitNumber: this.lineUnitNumbers.get(line.id) ?? '42',
      coords,
      routeProgress,
      lastPassedStopIndex: segIndex,
      stopsAway,
      etaMinutes,
      arrivalTime,
      leaveHomeTime,
      status,
      delayMinutes,
      speedKmh,
      updatedAt: now.getTime(),
      source: 'simulated',
    };
  }
}

/**
 * GPS real de los colectivos de SAETA (Redbus Salta). Busca el próximo
 * colectivo que viene hacia la parada del usuario por el recorrido oficial.
 * Si no hay datos (sin conexión o sin unidades en servicio) devuelve una
 * estimación marcada como `simulated`, con un aviso claro para el usuario.
 */
export class RedbusLiveProvider implements TransitDataProvider {
  readonly name = 'GPS en vivo SAETA (Redbus)';
  readonly pollIntervalMs = 10_000;
  private readonly fallback = new SimulatedSaetaProvider();

  getLines(): BusLine[] {
    return SALTA_LINES;
  }

  async getLiveBusState(
    lineId: string,
    targetStopIndex: number,
    walkingMinutes: number,
    now: Date = new Date()
  ): Promise<LiveBusState> {
    const line = SALTA_LINES.find((l) => l.id === lineId) ?? SALTA_LINES[0];
    const target = Math.max(0, Math.min(targetStopIndex, line.stops.length - 1));

    let positions;
    try {
      positions = await fetchBusPositions(line.codLinea);
    } catch {
      return this.estimate(lineId, target, walkingMinutes, now,
        'Sin conexión con el GPS de SAETA. Mostramos un tiempo estimado.');
    }

    const geo = getLineGeometry(line);
    const targetKm = geo.stopKm[target];

    type Candidate = {
      unitNumber: string;
      coords: LatLng;
      heading: number;
      km: number;
      aheadKm: number;
    };
    const matched: Candidate[] = [];
    const others: Array<{ unitNumber: string; coords: LatLng; heading: number }> = [];

    for (const p of positions) {
      const coords: LatLng = [Number(p.latitud), Number(p.longitud)];
      const heading = Number(p.orientacion) || 0;
      const m = matchToPath(line, geo, coords, p.proximaParada);
      const ahead = m ? forwardKm(geo, m.km, targetKm) : null;
      if (m && ahead !== null) {
        matched.push({ unitNumber: String(p.interno), coords, heading, km: m.km, aheadKm: ahead });
      } else {
        others.push({ unitNumber: String(p.interno), coords, heading });
      }
    }

    if (matched.length === 0) {
      const msg =
        positions.length === 0
          ? `No hay colectivos de la línea ${line.code} con GPS en servicio ahora.`
          : `Ningún colectivo de la línea ${line.code} viene hacia tu parada en este momento.`;
      return this.estimate(lineId, target, walkingMinutes, now, msg);
    }

    matched.sort((a, b) => a.aheadKm - b.aheadKm);
    const bus = matched[0];
    for (const c of matched.slice(1)) others.push({ unitNumber: c.unitNumber, coords: c.coords, heading: c.heading });

    const stopsAway = stopsBetween(geo, bus.km, targetKm);
    // Tiempo de viaje: velocidad comercial promedio + ~20 s por parada intermedia
    const travelMin = (bus.aheadKm / line.avgSpeedKmh) * 60 + Math.max(0, stopsAway - 1) * 0.15;
    const etaMinutes = bus.aheadKm < 0.08 ? 0 : Math.max(1, Math.round(travelMin));
    const arrivalTime = new Date(now.getTime() + etaMinutes * 60_000);
    const leaveHomeTime = new Date(now.getTime() + Math.max(0, etaMinutes - walkingMinutes) * 60_000);
    const routeProgress = kmToStopProgress(geo, bus.km);

    return {
      lineId: line.id,
      unitNumber: bus.unitNumber,
      coords: bus.coords,
      routeProgress,
      lastPassedStopIndex: Math.floor(routeProgress),
      stopsAway,
      etaMinutes,
      arrivalTime,
      leaveHomeTime,
      status: etaMinutes <= 1 ? 'arriving' : 'on_time',
      delayMinutes: 0,
      speedKmh: line.avgSpeedKmh,
      updatedAt: Date.now(),
      source: 'live',
      approachPath: slicePath(line, geo, bus.km, targetKm, bus.coords),
      otherBuses: others,
      busesOnline: positions.length,
    };
  }

  private async estimate(
    lineId: string,
    target: number,
    walkingMinutes: number,
    now: Date,
    notice: string
  ): Promise<LiveBusState> {
    const sim = await this.fallback.getLiveBusState(lineId, target, walkingMinutes, now);
    return { ...sim, source: 'simulated', notice, busesOnline: 0 };
  }
}

/**
 * Adaptador listo para conectar una API oficial de SAETA o un proxy GTFS-RT.
 * Si el endpoint falla o no está configurado, cae automáticamente al simulador
 * para que la app nunca quede inutilizable.
 */
export class CustomApiTransitProvider implements TransitDataProvider {
  readonly name = 'API personalizada';
  readonly pollIntervalMs = 5000;
  private readonly fallback = new SimulatedSaetaProvider();
  private readonly config: TransitProviderConfig;

  constructor(config: TransitProviderConfig) {
    this.config = config;
  }

  getLines(): BusLine[] {
    return SALTA_LINES;
  }

  async getLiveBusState(
    lineId: string,
    targetStopIndex: number,
    walkingMinutes: number,
    now: Date = new Date()
  ): Promise<LiveBusState> {
    if (!this.config.customApiUrl.trim()) {
      return this.fallback.getLiveBusState(lineId, targetStopIndex, walkingMinutes, now);
    }

    try {
      const url = new URL(this.config.customApiUrl);
      url.searchParams.set('lineId', lineId);
      url.searchParams.set('stopIndex', String(targetStopIndex));

      const res = await fetch(url.toString(), {
        headers: this.config.apiKey
          ? { Authorization: `Bearer ${this.config.apiKey}` }
          : undefined,
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json();
      const etaMinutes = Math.max(1, Number(data.etaMinutes ?? 5));
      const arrivalTime = new Date(now.getTime() + etaMinutes * 60_000);
      const leaveHomeTime = new Date(
        now.getTime() + Math.max(0, etaMinutes - walkingMinutes) * 60_000
      );

      return {
        lineId,
        unitNumber: String(data.unitNumber ?? 'SAETA'),
        coords: [Number(data.lat), Number(data.lng)],
        routeProgress: Number(data.routeProgress ?? 0),
        lastPassedStopIndex: Number(data.lastPassedStopIndex ?? 0),
        stopsAway: Number(data.stopsAway ?? 1),
        etaMinutes,
        arrivalTime,
        leaveHomeTime,
        status: data.status ?? 'on_time',
        delayMinutes: Number(data.delayMinutes ?? 0),
        speedKmh: Number(data.speedKmh ?? 20),
        updatedAt: Date.now(),
        source: 'live',
      };
    } catch {
      return this.fallback.getLiveBusState(lineId, targetStopIndex, walkingMinutes, now);
    }
  }
}

export function createTransitProvider(
  config: TransitProviderConfig
): TransitDataProvider {
  if (config.mode === 'custom_api' && config.customApiUrl.trim().length > 0) {
    return new CustomApiTransitProvider(config);
  }
  if (config.mode === 'simulation') {
    return new SimulatedSaetaProvider();
  }
  return new RedbusLiveProvider();
}
