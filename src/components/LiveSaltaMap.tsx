import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { BusLine, LiveBusState } from '../types/transit';

interface LiveSaltaMapProps {
  line: BusLine;
  busState: LiveBusState;
  targetStopIndex: number;
  interactive?: boolean;
  recenterNonce?: number;
}

const BUS_SVG = `
  <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
    <path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/>
    <path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/>
    <circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/>
  </svg>
`;

const HOME_SVG = `
  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/>
    <path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
  </svg>
`;

export function LiveSaltaMap({
  line,
  busState,
  targetStopIndex,
  interactive = true,
  recenterNonce = 0,
}: LiveSaltaMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const busMarkerRef = useRef<L.Marker | null>(null);
  const lastFitKeyRef = useRef<string>('');

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: busState.coords,
      zoom: interactive ? 15 : 14,
      zoomControl: false,
      attributionControl: interactive,
      dragging: interactive,
      scrollWheelZoom: interactive,
      doubleClickZoom: interactive,
      touchZoom: interactive,
      boxZoom: false,
      keyboard: interactive,
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);

    routeLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      routeLayerRef.current = null;
      busMarkerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interactive]);

  // Draw route polylines, stop dots, and "Tu parada" marker
  useEffect(() => {
    const map = mapRef.current;
    const layer = routeLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    const targetStop = line.stops[targetStopIndex] ?? line.stops[0];

    // Recorrido completo real de la línea
    L.polyline(line.path, {
      color: '#2563EB',
      weight: 4,
      opacity: 0.35,
    }).addTo(layer);

    // Sin GPS disponible: no dibujamos un colectivo inventado
    const hideBus = busState.source !== 'live' && Boolean(busState.notice);

    // Tramo que le falta recorrer al colectivo hasta "Tu parada"
    let approachingCoords: [number, number][] = busState.approachPath ?? [];
    if (approachingCoords.length < 2) {
      approachingCoords = [busState.coords];
      const startIdx = Math.min(busState.lastPassedStopIndex + 1, targetStopIndex);
      for (let i = startIdx; i <= targetStopIndex; i++) {
        approachingCoords.push(line.stops[i].coords);
      }
    }
    if (!hideBus && approachingCoords.length >= 2) {
      L.polyline(approachingCoords, {
        color: '#2563EB',
        weight: 6,
        opacity: 0.95,
        lineCap: 'round',
        lineJoin: 'round',
        dashArray: busState.source === 'live' ? undefined : '2 10',
      }).addTo(layer);
    }

    // Otros colectivos de la línea con GPS
    (busState.otherBuses ?? []).forEach((other) => {
      L.marker(other.coords, {
        icon: L.divIcon({
          className: '',
          html: `<div class="saeta-other-bus" aria-label="Coche ${other.unitNumber}">${other.unitNumber}</div>`,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        }),
        zIndexOffset: 100,
      })
        .bindTooltip(`Coche ${other.unitNumber}`, { direction: 'top' })
        .addTo(layer);
    });

    // Regular stop dots
    line.stops.forEach((stop, idx) => {
      if (idx === targetStopIndex) return;
      L.circleMarker(stop.coords, {
        radius: 3.5,
        color: '#2563EB',
        weight: 2,
        fillColor: '#FFFFFF',
        fillOpacity: 1,
      })
        .bindTooltip(stop.name, { direction: 'top' })
        .addTo(layer);
    });

    // "Tu parada" marker
    const homeIcon = L.divIcon({
      className: '',
      html: `
        <div class="saeta-home-marker-wrap">
          <div class="saeta-home-pin">${HOME_SVG}</div>
          <div class="saeta-home-label">Tu parada</div>
        </div>
      `,
      iconSize: [120, 32],
      iconAnchor: [16, 16],
    });

    L.marker(targetStop.coords, { icon: homeIcon, zIndexOffset: 200 }).addTo(layer);

    // Update or create smoothly moving yellow bus marker
    const busIcon = L.divIcon({
      className: '',
      html: `<div class="saeta-bus-marker" aria-label="Colectivo ${line.code}">${BUS_SVG}</div>`,
      iconSize: [40, 40],
      iconAnchor: [20, 20],
    });

    if (hideBus) {
      busMarkerRef.current?.remove();
      busMarkerRef.current = null;
    } else if (!busMarkerRef.current) {
      busMarkerRef.current = L.marker(busState.coords, {
        icon: busIcon,
        zIndexOffset: 500,
      }).addTo(map);
    } else {
      busMarkerRef.current.setLatLng(busState.coords);
      busMarkerRef.current.setIcon(busIcon);
    }

    // Fit bounds nicely when line, target stop, or recenter button changes
    const fitKey = `${line.id}-${targetStopIndex}-${recenterNonce}`;
    if (lastFitKeyRef.current !== fitKey) {
      lastFitKeyRef.current = fitKey;
      const bounds = L.latLngBounds([
        hideBus ? targetStop.coords : busState.coords,
        targetStop.coords,
        ...(busState.approachPath ?? []),
      ]);
      map.fitBounds(bounds, {
        paddingTopLeft: interactive ? [70, 110] : [28, 24],
        paddingBottomRight: interactive ? [70, 56] : [48, 62],
        maxZoom: interactive ? 16 : 14,
        animate: true,
      });
    }
  }, [line, busState, targetStopIndex, interactive, recenterNonce]);

  return (
    <div
      ref={containerRef}
      style={{ width: '100%', height: '100%' }}
      aria-label={`Mapa en vivo del colectivo ${line.code} en Salta`}
    />
  );
}
