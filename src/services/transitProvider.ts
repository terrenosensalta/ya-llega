import { SALTA_LINES } from '../data/saltaRoutes';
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
  readonly name = 'Simulación en vivo (Salta)';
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

    // Estado realista (la línea 5A ocasionalmente muestra +2 min de demora leve)
    let status: BusStatus = 'on_time';
    let delayMinutes = 0;
    if (etaMinutes <= 1) {
      status = 'arriving';
    } else if (line.code === '5A' && Math.floor(elapsedSec / 30) % 2 === 1) {
      status = 'delayed';
      delayMinutes = 2;
    }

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
    };
  }
}

/**
 * Adaptador listo para conectar una API oficial de SAETA o un proxy GTFS-RT.
 * Si el endpoint falla o no está configurado, cae automáticamente al simulador
 * para que la app nunca quede inutilizable.
 */
export class CustomApiTransitProvider implements TransitDataProvider {
  readonly name = 'API Oficial / GTFS-RT';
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
  return new SimulatedSaetaProvider();
}
