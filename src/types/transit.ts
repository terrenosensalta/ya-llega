export type LatLng = [number, number];

export interface BusStop {
  id: string;
  name: string;
  landmark: string;
  coords: LatLng;
  /** Índice del nodo de la polilínea (line.path) donde está la parada */
  pathIndex: number;
}

export interface BusLine {
  id: string;
  /** Código interno de línea en Redbus/SAETA (ej. "100" para la 1B) */
  codLinea: string;
  /** Recorrido real completo de la línea */
  path: LatLng[];
  code: string; // e.g. "1A", "3A", "5A", "TNS"
  corridorGroup: string; // e.g. "Corredor 1", "Corredor 2", "Troncales"
  corridorName: string; // e.g. "CORREDOR 1A · CENTRO"
  shortLabel: string; // e.g. "1A · Belgrano"
  direction: string;
  color: string;
  stops: BusStop[];
  /** Default favorite stop index for quick demo */
  defaultStopIndex: number;
  /** Average speed in km/h for ETA estimation */
  avgSpeedKmh: number;
}

export type BusStatus = 'on_time' | 'arriving' | 'delayed';

export interface LiveBusState {
  lineId: string;
  unitNumber: string;
  coords: LatLng;
  /** Fractional index along line.stops (0 .. stops.length - 1) */
  routeProgress: number;
  /** Index of the last stop passed */
  lastPassedStopIndex: number;
  /** Stops remaining until the user's selected stop */
  stopsAway: number;
  /** Estimated minutes until arrival at user's selected stop */
  etaMinutes: number;
  /** Estimated arrival clock time (Date) */
  arrivalTime: Date;
  /** Recommended time to leave home based on walkingMinutes */
  leaveHomeTime: Date;
  status: BusStatus;
  delayMinutes: number;
  speedKmh: number;
  updatedAt: number;
  /** 'live' = GPS real de SAETA; 'simulated' = estimación sin GPS */
  source: 'live' | 'simulated';
  /** Mensaje para el usuario cuando no hay GPS disponible */
  notice?: string;
  /** Tramo de recorrido real desde el colectivo hasta la parada del usuario */
  approachPath?: LatLng[];
  /** Otros colectivos de la misma línea en circulación */
  otherBuses?: Array<{ unitNumber: string; coords: LatLng; heading: number }>;
  /** Cantidad de colectivos de la línea con GPS activo */
  busesOnline?: number;
}

export interface TransitAlert {
  id: string;
  lineCode: string;
  title: string;
  body: string;
  timestamp: Date;
  type: 'info' | 'arriving' | 'leave_now';
  read: boolean;
}

export type DataSourceMode = 'redbus_live' | 'simulation' | 'custom_api';

export interface TransitProviderConfig {
  mode: DataSourceMode;
  customApiUrl: string;
  apiKey?: string;
}

export interface TransitDataProvider {
  readonly name: string;
  /** Cada cuánto conviene volver a consultar (ms) */
  readonly pollIntervalMs: number;
  getLines(): BusLine[];
  getLiveBusState(
    lineId: string,
    targetStopIndex: number,
    walkingMinutes: number,
    now?: Date
  ): Promise<LiveBusState>;
}
