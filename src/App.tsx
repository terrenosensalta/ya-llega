import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  BellRing,
  Bus,
  Clock,
  Home,
  MapPin,
  Navigation,
  Plus,
  Radio,
  Search,
  SlidersHorizontal,
  Star,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { CORRIDOR_GROUPS, NETWORK_SYNCED_AT, SALTA_LINES } from './data/saltaRoutes';
import { createTransitProvider } from './services/transitProvider';
import { LiveSaltaMap } from './components/LiveSaltaMap';
import { StopPickerDialog } from './components/StopPickerDialog';
import { formatClock, speakArrivalSummary, stopSpeaking } from './utils/speech';
import type {
  LiveBusState,
  TransitAlert,
  TransitProviderConfig,
} from './types/transit';

type TabId = 'home' | 'map' | 'alerts' | 'lines';

const WALKING_OPTIONS = [2, 3, 5, 8];
const MAX_DAILY_LINES = 3;
const STORAGE_KEY = 'saeta-facil-prefs-v1';

interface StoredPrefs {
  dailyLineIds: string[];
  selectedLineId: string;
  stopByLine: Record<string, number>;
  walkingMinutes: number;
  largeTextMode: boolean;
  voiceAlertsEnabled: boolean;
}

function loadPrefs(): StoredPrefs {
  const defaultStops = Object.fromEntries(
    SALTA_LINES.map((l) => [l.id, l.defaultStopIndex])
  );
  const fallback: StoredPrefs = {
    dailyLineIds: ['saeta-101', 'saeta-500'],
    selectedLineId: 'saeta-101',
    stopByLine: defaultStops,
    walkingMinutes: 3,
    largeTextMode: false,
    voiceAlertsEnabled: true,
  };

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredPrefs>;
    const validIds = new Set(SALTA_LINES.map((l) => l.id));

    const keptIds = Array.isArray(parsed.dailyLineIds)
      ? parsed.dailyLineIds.filter((id) => validIds.has(id)).slice(0, MAX_DAILY_LINES)
      : [];
    const dailyLineIds = keptIds.length > 0 ? keptIds : fallback.dailyLineIds;

    const safeDaily = dailyLineIds.length > 0 ? dailyLineIds : [SALTA_LINES[0].id];
    const selectedLineId =
      parsed.selectedLineId && validIds.has(parsed.selectedLineId)
        ? parsed.selectedLineId
        : safeDaily[0];

    return {
      dailyLineIds: safeDaily,
      selectedLineId,
      stopByLine: { ...defaultStops, ...(parsed.stopByLine ?? {}) },
      walkingMinutes:
        typeof parsed.walkingMinutes === 'number' ? parsed.walkingMinutes : 3,
      largeTextMode: Boolean(parsed.largeTextMode),
      voiceAlertsEnabled:
        typeof parsed.voiceAlertsEnabled === 'boolean'
          ? parsed.voiceAlertsEnabled
          : true,
    };
  } catch {
    return fallback;
  }
}

export default function App() {
  const initial = useMemo(() => loadPrefs(), []);

  const [activeTab, setActiveTab] = useState<TabId>('home');
  const [dailyLineIds, setDailyLineIds] = useState<string[]>(initial.dailyLineIds);
  const [selectedLineId, setSelectedLineId] = useState<string>(initial.selectedLineId);
  const [stopByLine, setStopByLine] = useState<Record<string, number>>(initial.stopByLine);
  const [walkingMinutes, setWalkingMinutes] = useState<number>(initial.walkingMinutes);
  const [alertArmed, setAlertArmed] = useState<boolean>(true);
  const [largeTextMode, setLargeTextMode] = useState<boolean>(initial.largeTextMode);
  const [voiceAlertsEnabled, setVoiceAlertsEnabled] = useState<boolean>(
    initial.voiceAlertsEnabled
  );
  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
  const [stopDialogOpen, setStopDialogOpen] = useState<boolean>(false);
  const [recenterNonce, setRecenterNonce] = useState<number>(0);

  // Filter & feedback state in Lines tab
  const [lineSearch, setLineSearch] = useState<string>('');
  const [corridorFilter, setCorridorFilter] = useState<string>('Todas');
  const [dailyNotice, setDailyNotice] = useState<string>('');

  // Fuente de datos: GPS en vivo de SAETA (Redbus) por defecto
  const [providerConfig, setProviderConfig] = useState<TransitProviderConfig>({
    mode: 'redbus_live',
    customApiUrl: '',
  });
  const [apiUrlDraft, setApiUrlDraft] = useState<string>('');
  const [apiSavedMessage, setApiSavedMessage] = useState<string>('');

  // Persist user preferences in localStorage
  useEffect(() => {
    try {
      const payload: StoredPrefs = {
        dailyLineIds,
        selectedLineId,
        stopByLine,
        walkingMinutes,
        largeTextMode,
        voiceAlertsEnabled,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [
    dailyLineIds,
    selectedLineId,
    stopByLine,
    walkingMinutes,
    largeTextMode,
    voiceAlertsEnabled,
  ]);

  const provider = useMemo(
    () => createTransitProvider(providerConfig),
    [providerConfig]
  );

  const dailyLines = useMemo(
    () =>
      dailyLineIds
        .map((id) => SALTA_LINES.find((l) => l.id === id))
        .filter((l): l is (typeof SALTA_LINES)[number] => Boolean(l)),
    [dailyLineIds]
  );

  const currentLine = useMemo(
    () => SALTA_LINES.find((l) => l.id === selectedLineId) ?? dailyLines[0] ?? SALTA_LINES[0],
    [selectedLineId, dailyLines]
  );

  const targetStopIndex =
    stopByLine[currentLine.id] ?? currentLine.defaultStopIndex;
  const targetStop = currentLine.stops[targetStopIndex] ?? currentLine.stops[0];

  const [busState, setBusState] = useState<LiveBusState | null>(null);
  const [secondsSinceUpdate, setSecondsSinceUpdate] = useState<number>(0);

  const [alerts, setAlerts] = useState<TransitAlert[]>([
    {
      id: 'welcome-alert',
      lineCode: currentLine.code,
      title: `Aviso activado para el ${currentLine.code}`,
      body: `Te avisaremos cuando falten 2 minutos para llegar a ${targetStop.name}.`,
      timestamp: new Date(),
      type: 'info',
      read: false,
    },
  ]);

  const lastAlertEtaRef = useRef<number | null>(null);

  // Consulta periódica al proveedor (GPS en vivo cada 10 s)
  useEffect(() => {
    let cancelled = false;

    const refresh = async () => {
      try {
        const next = await provider.getLiveBusState(
          currentLine.id,
          targetStopIndex,
          walkingMinutes,
          new Date()
        );
        if (!cancelled) {
          setBusState(next);
          setSecondsSinceUpdate(0);
        }
      } catch {
        // Mantiene el último estado conocido; reintenta en el próximo ciclo
      }
    };

    refresh();
    const pollId = window.setInterval(refresh, provider.pollIntervalMs);
    const tickId = window.setInterval(() => {
      setSecondsSinceUpdate((s) => s + 1);
    }, 1000);

    return () => {
      cancelled = true;
      window.clearInterval(pollId);
      window.clearInterval(tickId);
    };
  }, [provider, currentLine.id, targetStopIndex, walkingMinutes]);

  // Trigger an automatic arrival alert when bus reaches 2 minutes away
  useEffect(() => {
    if (!busState || !alertArmed || busState.source !== 'live') return;

    if (busState.etaMinutes <= 2 && lastAlertEtaRef.current !== busState.etaMinutes) {
      lastAlertEtaRef.current = busState.etaMinutes;
      const msg =
        busState.etaMinutes <= 1
          ? `¡El colectivo ${currentLine.code} está llegando ahora a ${targetStop.name}!`
          : `El colectivo ${currentLine.code} está a ${busState.etaMinutes} minutos. Ya podés salir hacia ${targetStop.name}.`;

      setAlerts((prev) => [
        {
          id: `eta-${Date.now()}`,
          lineCode: currentLine.code,
          title:
            busState.etaMinutes <= 1
              ? `¡El ${currentLine.code} está llegando!`
              : `El ${currentLine.code} está a ${busState.etaMinutes} min`,
          body: msg,
          timestamp: new Date(),
          type: busState.etaMinutes <= 1 ? 'arriving' : 'leave_now',
          read: false,
        },
        ...prev.slice(0, 9),
      ]);

      if (voiceAlertsEnabled) {
        setIsSpeaking(true);
        speakArrivalSummary(msg, () => setIsSpeaking(false));
      }
    } else if (busState.etaMinutes > 3) {
      lastAlertEtaRef.current = null;
    }
  }, [busState, alertArmed, currentLine.code, targetStop.name, voiceAlertsEnabled]);

  const handleToggleDailyLine = (lineId: string) => {
    setDailyNotice('');
    const isAlreadyDaily = dailyLineIds.includes(lineId);

    if (isAlreadyDaily) {
      if (dailyLineIds.length <= 1) {
        setDailyNotice('Tenés que dejar al menos 1 línea de uso diario.');
        return;
      }
      const next = dailyLineIds.filter((id) => id !== lineId);
      setDailyLineIds(next);
      if (selectedLineId === lineId) {
        setSelectedLineId(next[0]);
      }
      return;
    }

    if (dailyLineIds.length >= MAX_DAILY_LINES) {
      setDailyNotice(
        'Podés preprogramar hasta 3 líneas diarias. Quitá una arriba para agregar otra.'
      );
      return;
    }

    setDailyLineIds([...dailyLineIds, lineId]);
  };

  const handleReadAloud = useCallback(() => {
    if (!busState) return;
    if (isSpeaking) {
      stopSpeaking();
      setIsSpeaking(false);
      return;
    }

    const stopsText =
      busState.stopsAway === 1
        ? 'Falta 1 parada'
        : `Faltan ${busState.stopsAway} paradas`;
    const leaveText =
      busState.etaMinutes <= walkingMinutes
        ? 'Te conviene salir ahora mismo.'
        : `Te conviene salir de casa a las ${formatClock(busState.leaveHomeTime)}.`;

    const estimatePrefix =
      busState.source === 'live' ? '' : 'Ahora no hay GPS de este colectivo, el tiempo es estimado. ';
    const summary = `${estimatePrefix}El colectivo ${currentLine.code} llega en ${busState.etaMinutes} ${
      busState.etaMinutes === 1 ? 'minuto' : 'minutos'
    } a tu parada de ${targetStop.name}. ${stopsText}. ${leaveText}`;

    setIsSpeaking(true);
    speakArrivalSummary(summary, () => setIsSpeaking(false));
  }, [busState, currentLine.code, targetStop.name, walkingMinutes, isSpeaking]);

  const handleToggleAlert = () => {
    const next = !alertArmed;
    setAlertArmed(next);
    if (next && busState) {
      setAlerts((prev) => [
        {
          id: `arm-${Date.now()}`,
          lineCode: currentLine.code,
          title: `Aviso activado · Línea ${currentLine.code}`,
          body: `Te avisaremos cuando el ${currentLine.code} esté a 2 min de ${targetStop.name}.`,
          timestamp: new Date(),
          type: 'info',
          read: false,
        },
        ...prev.slice(0, 9),
      ]);
    }
  };

  const unreadCount = alerts.filter((a) => !a.read).length;

  const trackPercent = useMemo(() => {
    if (!busState) return 75;
    const ratio = 1 - Math.min(busState.stopsAway, 12) / 12;
    return Math.round(14 + ratio * 72);
  }, [busState]);

  const isLive = busState?.source === 'live';
  // En modo GPS sin colectivos disponibles no inventamos un tiempo de llegada
  const noGps = !isLive && providerConfig.mode !== 'simulation';

  const statusLabel = !isLive
    ? noGps
      ? 'Sin GPS'
      : 'Demostración'
    : busState?.status === 'arriving'
      ? 'Llegando ahora'
      : busState?.status === 'delayed'
        ? `Demorado +${busState.delayMinutes} min`
        : 'GPS en vivo';

  const statusDotClass = !isLive
    ? 'delayed'
    : busState?.status === 'arriving'
      ? 'arriving'
      : busState?.status === 'delayed'
        ? 'delayed'
        : '';

  const filteredLines = useMemo(() => {
    const q = lineSearch.trim().toLowerCase();
    return SALTA_LINES.filter((line) => {
      const matchesGroup =
        corridorFilter === 'Todas' || line.corridorGroup === corridorFilter;
      if (!matchesGroup) return false;
      if (!q) return true;
      return (
        line.code.toLowerCase().includes(q) ||
        line.corridorName.toLowerCase().includes(q) ||
        line.direction.toLowerCase().includes(q) ||
        line.stops.some(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            s.landmark.toLowerCase().includes(q)
        )
      );
    });
  }, [lineSearch, corridorFilter]);

  const handleSaveApiConfig = () => {
    const trimmed = apiUrlDraft.trim();
    if (trimmed) {
      setProviderConfig({ mode: 'custom_api', customApiUrl: trimmed });
      setApiSavedMessage(
        'Endpoint guardado. Si falla, se mostrará un tiempo estimado.'
      );
    } else {
      setProviderConfig({ mode: 'redbus_live', customApiUrl: '' });
      setApiSavedMessage('GPS en vivo de SAETA activado.');
    }
  };

  return (
    <div className="viewport-stage">
      <div className={`app-shell ${largeTextMode ? 'large-text-mode' : ''}`}>
        {/* ================= HOME TAB ================= */}
        {activeTab === 'home' && busState && (
          <main className="screen-scroll">
            {/* Top Bar: ONLY the 1–3 Preprogrammed Daily Lines + Speak + Bell */}
            <header className="top-bar">
              <div
                className="favorites-strip"
                role="tablist"
                aria-label="Tus líneas de uso diario"
              >
                {dailyLines.map((line) => {
                  const isActive = line.id === currentLine.id;
                  return (
                    <button
                      key={line.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      className={`fav-pill ${isActive ? 'active' : ''}`}
                      onClick={() => setSelectedLineId(line.id)}
                    >
                      <span className="fav-badge">{line.code}</span>
                      <span>{line.shortLabel.split('·')[1]?.trim() ?? line.code}</span>
                    </button>
                  );
                })}

                {dailyLines.length < MAX_DAILY_LINES && (
                  <button
                    type="button"
                    className="fav-add-pill"
                    onClick={() => setActiveTab('lines')}
                    aria-label="Agregar otra línea diaria"
                  >
                    <Plus size={15} />
                    <span>Agregar</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                className={`icon-circle-btn ${isSpeaking ? 'speaking' : ''}`}
                aria-label={isSpeaking ? 'Detener lectura en voz alta' : 'Escuchar cuánto falta'}
                title="Escuchar en voz alta"
                onClick={handleReadAloud}
              >
                {isSpeaking ? <VolumeX size={19} /> : <Volume2 size={19} />}
              </button>

              <button
                type="button"
                className="icon-circle-btn"
                aria-label="Ver avisos"
                onClick={() => {
                  setAlerts((prev) => prev.map((a) => ({ ...a, read: true })));
                  setActiveTab('alerts');
                }}
              >
                <Bell size={19} />
                {unreadCount > 0 && <span className="notif-dot" />}
              </button>
            </header>

            {!isLive && busState.notice && (
              <div className="no-gps-banner" role="status">
                <Radio size={16} />
                <span>{busState.notice}</span>
              </div>
            )}

            {/* Hero Yellow ETA Card */}
            <section
              className="hero-eta-card"
              aria-live="polite"
              aria-label="Tiempo estimado de llegada"
            >
              <div className="hero-card-top">
                <span className="corridor-label">
                  {currentLine.corridorName}
                  {isLive ? ` · COCHE ${busState.unitNumber}` : ''}
                </span>
                <span className="status-pill-dark">
                  <span className={`status-dot ${statusDotClass}`} />
                  {statusLabel}
                </span>
              </div>

              <div className="eta-headline">
                <span className="eta-big-number">
                  {noGps ? 'Sin GPS' : `${isLive ? '' : '~'}${busState.etaMinutes} min`}
                </span>
                <span className="eta-unit-word">
                  {noGps ? 'por ahora' : isLive ? 'para llegar' : 'estimado'}
                </span>
              </div>

              <p className="eta-subtitle">
                {noGps
                  ? `Tu parada: ${targetStop.name}. Actualizamos solos cada 10 seg.`
                  : `Llega ${formatClock(busState.arrivalTime)} en ${targetStop.name}`}
              </p>

              {/* Visual Stop Timeline Track */}
              {!noGps && (
              <div className="stop-track-wrap" aria-hidden="true">
                <div className="stop-track-line">
                  <div className="stop-track-rail" />
                  <div
                    className="stop-track-fill"
                    style={{ width: `calc(${trackPercent}% - 0.5rem)` }}
                  />
                  <span className="track-dot" />
                  <span className={`track-dot ${trackPercent < 34 ? 'upcoming' : ''}`} />
                  <span className={`track-dot ${trackPercent < 62 ? 'upcoming' : ''}`} />
                  <span className="track-home-pin">
                    <Home size={14} strokeWidth={2.5} />
                  </span>

                  <span
                    className="track-bus-pill"
                    style={{ left: `${trackPercent}%` }}
                  >
                    <Bus size={16} strokeWidth={2.4} />
                  </span>
                </div>

                <div className="stop-track-labels">
                  <span>
                    {busState.stopsAway <= 1
                      ? 'A 1 parada'
                      : `A ${busState.stopsAway} paradas`}
                  </span>
                  <span>Tu parada</span>
                </div>
              </div>
              )}
            </section>

            {/* Dark "Leave home by" Banner */}
            <section className="leave-banner" aria-label="Hora recomendada para salir">
              <div className="leave-icon-badge">
                <Clock size={21} strokeWidth={2.4} />
              </div>
              <div>
                <p className="leave-title">
                  {noGps
                    ? 'Esperá el próximo dato de GPS'
                    : busState.etaMinutes <= walkingMinutes
                    ? 'Salí de casa ahora'
                    : `Salí de casa a las ${formatClock(busState.leaveHomeTime)}`}
                </p>
                <p className="leave-subtitle">
                  {walkingMinutes} min caminando a tu parada
                  {isLive && busState.busesOnline
                    ? ` · ${busState.busesOnline} coches con GPS`
                    : ''}
                </p>
              </div>
            </section>

            {/* Mini Live Map Preview */}
            <section className="mini-map-card" aria-label="Vista previa del mapa en vivo">
              <LiveSaltaMap
                line={currentLine}
                busState={busState}
                targetStopIndex={targetStopIndex}
                interactive={false}
              />
              <button
                type="button"
                className="open-live-map-btn"
                onClick={() => setActiveTab('map')}
              >
                <ArrowRight size={16} strokeWidth={2.6} />
                Abrir mapa en vivo
              </button>
            </section>

            {/* Two Big Action Buttons */}
            <div className="quick-actions-grid">
              <button
                type="button"
                className={`action-card-btn ${alertArmed ? 'armed' : ''}`}
                onClick={handleToggleAlert}
              >
                {alertArmed ? <BellRing size={18} /> : <Bell size={18} />}
                <span>{alertArmed ? 'Aviso activado' : 'Avisarme antes'}</span>
              </button>

              <button
                type="button"
                className="action-card-btn"
                onClick={() => setStopDialogOpen(true)}
              >
                <MapPin size={18} />
                <span>Cambiar parada</span>
              </button>
            </div>

            {/* Transparent Data Source Footnote */}
            <div className="source-footnote">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <Radio size={14} />
                {provider.name}
              </span>
              <button
                type="button"
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--ink)',
                  fontWeight: 800,
                  fontSize: '0.78rem',
                  textDecoration: 'underline',
                  cursor: 'pointer',
                  padding: '0.15rem 0.25rem',
                }}
                onClick={() => setActiveTab('lines')}
              >
                {dailyLines.length}/3 diarias · Editar
              </button>
            </div>
          </main>
        )}

        {/* ================= LIVE MAP TAB ================= */}
        {activeTab === 'map' && busState && (
          <main className="live-map-screen">
            <div className="live-map-top-overlay">
              <button
                type="button"
                className="icon-circle-btn"
                aria-label="Volver al inicio"
                onClick={() => setActiveTab('home')}
              >
                <ArrowLeft size={20} />
              </button>

              <div className="map-route-pill">
                <Bus size={16} strokeWidth={2.5} />
                <span>
                  Línea {currentLine.code}
                  {isLive ? ` · Coche ${busState.unitNumber}` : ' · sin GPS'}
                </span>
              </div>

              <button
                type="button"
                className={`icon-circle-btn ${isSpeaking ? 'speaking' : ''}`}
                aria-label="Escuchar cuánto falta"
                onClick={handleReadAloud}
              >
                {isSpeaking ? <VolumeX size={19} /> : <Volume2 size={19} />}
              </button>
            </div>

            <div className="updated-badge" aria-live="off">
              {isLive
                ? `GPS SAETA · actualizado hace ${secondsSinceUpdate} seg`
                : busState.notice ?? 'Sin GPS: tiempo estimado'}
            </div>

            <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
              <LiveSaltaMap
                line={currentLine}
                busState={busState}
                targetStopIndex={targetStopIndex}
                interactive={true}
                recenterNonce={recenterNonce}
              />

              <button
                type="button"
                className="recenter-fab"
                aria-label="Centrar mapa en el colectivo y tu parada"
                onClick={() => setRecenterNonce((n) => n + 1)}
              >
                <Navigation size={19} />
              </button>
            </div>

            <section className="map-bottom-sheet" aria-live="polite">
              <div className="sheet-top-row">
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.4rem' }}>
                  <span className="sheet-eta-num">
                    {noGps ? 'Sin GPS' : `${isLive ? '' : '~'}${busState.etaMinutes} min`}
                  </span>
                  <span style={{ fontWeight: 700, color: 'var(--ink-secondary)' }}>
                    para llegar
                  </span>
                </div>

                <span
                  className={`status-pill-soft ${
                    busState.status === 'delayed' ? 'delayed' : ''
                  }`}
                >
                  <span className={`status-dot ${statusDotClass}`} />
                  {statusLabel}
                </span>
              </div>

              {noGps ? (
                <div style={{ fontSize: '0.9rem', color: 'var(--ink-secondary)', fontWeight: 600 }}>
                  {busState.notice} · {targetStop.name}
                </div>
              ) : (
              <>
              <div style={{ fontSize: '0.9rem', color: 'var(--ink-secondary)', fontWeight: 600 }}>
                Llega {formatClock(busState.arrivalTime)} ·{' '}
                {busState.stopsAway <= 1
                  ? 'A 1 parada'
                  : `A ${busState.stopsAway} paradas`}{' '}
                · {targetStop.name}
              </div>

              {/* Yello-style floating notification card */}
              <div className="floating-alert-card">
                <div className="floating-alert-icon">
                  <Bus size={20} strokeWidth={2.4} />
                </div>
                <div style={{ flex: 1 }}>
                  <div className="floating-alert-header">
                    <span>YA LLEGA!</span>
                    <span>ahora</span>
                  </div>
                  <p className="floating-alert-title">
                    El {currentLine.code} está a {busState.etaMinutes} min
                  </p>
                  <p className="floating-alert-body">
                    {busState.etaMinutes <= walkingMinutes
                      ? `Salí ahora hacia ${targetStop.name}.`
                      : `Salí a las ${formatClock(busState.leaveHomeTime)} para llegar cómodo a la parada.`}
                  </p>
                </div>
              </div>
              </>
              )}
            </section>
          </main>
        )}

        {/* ================= ALERTS TAB ================= */}
        {activeTab === 'alerts' && (
          <main className="screen-scroll">
            <div>
              <h1 className="screen-heading">Avisos y Accesibilidad</h1>
              <p className="screen-subheading">
                Pensado para leer fácil y escuchar cuándo salir.
              </p>
            </div>

            <section className="card-panel">
              <div className="setting-row">
                <div>
                  <div style={{ fontWeight: 800 }}>Texto extra grande</div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
                    Agranda botones, horarios y nombres de calles.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={largeTextMode}
                  aria-label="Activar texto extra grande"
                  className={`toggle-btn ${largeTextMode ? 'on' : ''}`}
                  onClick={() => setLargeTextMode((v) => !v)}
                >
                  <span className="toggle-knob" />
                </button>
              </div>

              <div className="setting-row">
                <div>
                  <div style={{ fontWeight: 800 }}>Leer avisos en voz alta</div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
                    Te habla cuando el colectivo está a 2 minutos.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={voiceAlertsEnabled}
                  aria-label="Activar avisos en voz alta"
                  className={`toggle-btn ${voiceAlertsEnabled ? 'on' : ''}`}
                  onClick={() => setVoiceAlertsEnabled((v) => !v)}
                >
                  <span className="toggle-knob" />
                </button>
              </div>

              <button
                type="button"
                className="primary-btn"
                onClick={handleReadAloud}
              >
                🔊 Escuchar ahora cuánto falta para el {currentLine.code}
              </button>
            </section>

            <section className="card-panel">
              <div style={{ fontWeight: 800, fontSize: '1rem' }}>
                Últimos avisos
              </div>
              {alerts.map((item) => (
                <div key={item.id} className="floating-alert-card">
                  <div className="floating-alert-icon">
                    <Bus size={19} strokeWidth={2.4} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div className="floating-alert-header">
                      <span>LÍNEA {item.lineCode}</span>
                      <span>{formatClock(item.timestamp)}</span>
                    </div>
                    <p className="floating-alert-title">{item.title}</p>
                    <p className="floating-alert-body">{item.body}</p>
                  </div>
                </div>
              ))}
            </section>
          </main>
        )}

        {/* ================= LINES & DAILY PRESETS TAB ================= */}
        {activeTab === 'lines' && (
          <main className="screen-scroll">
            <div>
              <h1 className="screen-heading">Líneas de SAETA ({SALTA_LINES.length})</h1>
              <p className="screen-subheading">
                Preprogramá de 1 a 3 líneas diarias para que aparezcan en el inicio.
              </p>
            </div>

            {/* Preprogrammed 1–3 Daily Lines Summary */}
            <section className="daily-summary-card" aria-label="Líneas de uso diario">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <span style={{ fontWeight: 800, fontSize: '0.96rem' }}>
                  ⭐ Mis líneas diarias ({dailyLines.length} de {MAX_DAILY_LINES})
                </span>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--ink-secondary)' }}>
                  Se guardan automáticamente
                </span>
              </div>

              <div className="daily-chips-row">
                {dailyLines.map((line) => (
                  <span key={line.id} className="daily-slot-chip">
                    <span className="fav-badge" style={{ minWidth: '1.55rem', height: '1.55rem' }}>
                      {line.code}
                    </span>
                    <span>{line.shortLabel.split('·')[1]?.trim() ?? line.code}</span>
                    <button
                      type="button"
                      className="daily-slot-remove"
                      disabled={dailyLines.length <= 1}
                      aria-label={`Quitar línea ${line.code} de diarias`}
                      onClick={() => handleToggleDailyLine(line.id)}
                    >
                      <X size={13} />
                    </button>
                  </span>
                ))}
              </div>

              {dailyNotice && (
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--amber-text)' }}>
                  {dailyNotice}
                </div>
              )}
            </section>

            {/* Walking time selector */}
            <section className="card-panel">
              <div style={{ fontWeight: 800 }}>Tiempo caminando a tu parada</div>
              <div className="walk-pills">
                {WALKING_OPTIONS.map((min) => (
                  <button
                    key={min}
                    type="button"
                    className={`walk-pill ${walkingMinutes === min ? 'selected' : ''}`}
                    onClick={() => setWalkingMinutes(min)}
                  >
                    {min} min
                  </button>
                ))}
              </div>
            </section>

            {/* Search & Corridor Filter */}
            <div style={{ position: 'relative' }}>
              <Search
                size={18}
                style={{
                  position: 'absolute',
                  left: '0.85rem',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--ink-muted)',
                  pointerEvents: 'none',
                }}
              />
              <input
                type="search"
                className="text-input"
                style={{ paddingLeft: '2.5rem' }}
                placeholder="Buscar línea o barrio (ej. 7B, Huaico, Hospital)..."
                aria-label="Buscar línea de colectivo o barrio"
                value={lineSearch}
                onChange={(e) => setLineSearch(e.target.value)}
              />
            </div>

            <div className="corridor-filter-strip" role="group" aria-label="Filtrar por corredor">
              {CORRIDOR_GROUPS.map((group) => (
                <button
                  key={group}
                  type="button"
                  className={`filter-chip ${corridorFilter === group ? 'active' : ''}`}
                  onClick={() => setCorridorFilter(group)}
                >
                  {group}
                </button>
              ))}
            </div>

            {/* Full SAETA Catalog */}
            <section style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              {filteredLines.map((line) => {
                const isSelected = line.id === currentLine.id;
                const isDaily = dailyLineIds.includes(line.id);
                const stopIdx = stopByLine[line.id] ?? line.defaultStopIndex;
                const stop = line.stops[stopIdx] ?? line.stops[0];
                return (
                  <div
                    key={line.id}
                    className={`line-option-card ${isSelected ? 'selected' : ''}`}
                  >
                    <button
                      type="button"
                      className="line-option-main"
                      onClick={() => {
                        setSelectedLineId(line.id);
                        setActiveTab('home');
                      }}
                    >
                      <span className="line-code-box">{line.code}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: '0.96rem' }}>
                          {line.corridorName}
                        </div>
                        <div
                          style={{
                            fontSize: '0.8rem',
                            color: 'var(--ink-secondary)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {line.direction}
                        </div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                          Parada: {stop.name}
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      className={`daily-pin-btn ${isDaily ? 'pinned' : ''}`}
                      aria-pressed={isDaily}
                      aria-label={
                        isDaily
                          ? `Quitar ${line.code} de líneas diarias`
                          : `Fijar ${line.code} como línea diaria`
                      }
                      onClick={() => handleToggleDailyLine(line.id)}
                    >
                      <Star size={14} fill={isDaily ? 'currentColor' : 'none'} />
                      <span>{isDaily ? 'Diaria' : 'Fijar'}</span>
                    </button>
                  </div>
                );
              })}

              {filteredLines.length === 0 && (
                <div className="card-panel" style={{ textAlign: 'center', color: 'var(--ink-secondary)' }}>
                  No encontramos líneas para "{lineSearch}". Probá con el número (ej. 2C, 6A) o una calle.
                </div>
              )}
            </section>

            {/* Pluggable Official API / GTFS-RT Connection */}
            <section className="card-panel">
              <div>
                <div style={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <Radio size={17} />
                  Fuente de datos ({provider.name})
                </div>
                <p
                  style={{
                    margin: '0.3rem 0 0',
                    fontSize: '0.84rem',
                    color: 'var(--ink-secondary)',
                  }}
                >
                  Las posiciones de los colectivos vienen del GPS de SAETA publicado
                  en el mapa de buses de Redbus Salta (salta.miredbus.com.ar) y se
                  actualizan cada 10 segundos. Recorridos y paradas oficiales
                  actualizados al {new Date(NETWORK_SYNCED_AT).toLocaleDateString('es-AR')}.
                  Si no hay colectivos con GPS, se muestra un tiempo estimado.
                </p>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`filter-chip ${providerConfig.mode === 'redbus_live' ? 'active' : ''}`}
                  aria-pressed={providerConfig.mode === 'redbus_live'}
                  onClick={() => {
                    setProviderConfig({ mode: 'redbus_live', customApiUrl: '' });
                    setApiSavedMessage('GPS en vivo de SAETA activado.');
                  }}
                >
                  GPS en vivo
                </button>
                <button
                  type="button"
                  className={`filter-chip ${providerConfig.mode === 'simulation' ? 'active' : ''}`}
                  aria-pressed={providerConfig.mode === 'simulation'}
                  onClick={() => {
                    setProviderConfig({ mode: 'simulation', customApiUrl: '' });
                    setApiSavedMessage('Modo demostración (sin GPS) activado.');
                  }}
                >
                  Demostración
                </button>
              </div>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 700 }}>
                  Otra API propia (opcional, avanzado)
                </span>
                <input
                  type="url"
                  className="text-input"
                  placeholder="https://api.ejemplo.gob.ar/saeta/live"
                  value={apiUrlDraft}
                  onChange={(e) => setApiUrlDraft(e.target.value)}
                />
              </label>

              <button
                type="button"
                className="primary-btn"
                onClick={handleSaveApiConfig}
              >
                Guardar fuente de datos
              </button>

              {apiSavedMessage && (
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--green-text)' }}>
                  {apiSavedMessage}
                </div>
              )}
            </section>
          </main>
        )}

        {/* ================= BOTTOM TAB NAVIGATION ================= */}
        <nav className="bottom-nav" aria-label="Navegación principal">
          <button
            type="button"
            className={`tab-btn ${activeTab === 'home' ? 'active' : ''}`}
            onClick={() => setActiveTab('home')}
          >
            <Home size={22} strokeWidth={activeTab === 'home' ? 2.6 : 2} />
            <span>Inicio</span>
          </button>

          <button
            type="button"
            className={`tab-btn ${activeTab === 'map' ? 'active' : ''}`}
            onClick={() => setActiveTab('map')}
          >
            <MapPin size={22} strokeWidth={activeTab === 'map' ? 2.6 : 2} />
            <span>Mapa en vivo</span>
          </button>

          <button
            type="button"
            className={`tab-btn ${activeTab === 'alerts' ? 'active' : ''}`}
            onClick={() => {
              setAlerts((prev) => prev.map((a) => ({ ...a, read: true })));
              setActiveTab('alerts');
            }}
          >
            <span className="tab-icon-wrap">
              <Bell size={22} strokeWidth={activeTab === 'alerts' ? 2.6 : 2} />
              {unreadCount > 0 && (
                <span
                  className="notif-dot"
                  style={{ top: '-2px', right: '-4px' }}
                />
              )}
            </span>
            <span>Avisos</span>
          </button>

          <button
            type="button"
            className={`tab-btn ${activeTab === 'lines' ? 'active' : ''}`}
            onClick={() => setActiveTab('lines')}
          >
            <SlidersHorizontal
              size={22}
              strokeWidth={activeTab === 'lines' ? 2.6 : 2}
            />
            <span>Líneas</span>
          </button>
        </nav>

        {/* Native <dialog> Stop Picker */}
        <StopPickerDialog
          open={stopDialogOpen}
          line={currentLine}
          selectedStopIndex={targetStopIndex}
          onSelectStop={(idx) =>
            setStopByLine((prev) => ({ ...prev, [currentLine.id]: idx }))
          }
          onClose={() => setStopDialogOpen(false)}
        />
      </div>
    </div>
  );
}
