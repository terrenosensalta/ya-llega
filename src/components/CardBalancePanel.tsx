import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Check, Copy, CreditCard, ExternalLink, MapPin, Plus, Trash2 } from 'lucide-react';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';

const REDBUS_BASE = 'https://salta.miredbus.com.ar';
const REDBUS_CARDS_URL = `${REDBUS_BASE}/#/tarjetas`;
const REDBUS_SALES_POINTS_URL = `${REDBUS_BASE}/#/puntos-de-venta`;
const CARDS_STORAGE_KEY = 'saeta-facil-tarjetas-v1';
const MAX_CARDS = 5;
const MIN_DIGITS = 7;
const MAX_DIGITS = 11;

interface SavedCard {
  id: string;
  alias: string;
  digits: string;
}

function loadCards(): SavedCard[] {
  try {
    const raw = window.localStorage.getItem(CARDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (c): c is SavedCard =>
          typeof c?.id === 'string' &&
          typeof c?.alias === 'string' &&
          typeof c?.digits === 'string'
      )
      .slice(0, MAX_CARDS);
  } catch {
    return [];
  }
}

/** Formato de la tarjeta Red Bus: 2-8-1 dígitos (ej. 12-34567890-1). */
function formatCardNumber(digits: string): string {
  if (digits.length !== MAX_DIGITS) return digits;
  return `${digits.slice(0, 2)}-${digits.slice(2, 10)}-${digits.slice(10)}`;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * En Android (app nativa) abre la web dentro de la app, en una pestaña del
 * navegador integrado con la barra de Ya Llega. En la web común abre una
 * pestaña nueva del navegador.
 */
async function openRedBus(url: string) {
  if (Capacitor.isNativePlatform()) {
    await Browser.open({ url, presentationStyle: 'popover', toolbarColor: '#ffc928' });
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function CardBalancePanel() {
  const [cards, setCards] = useState<SavedCard[]>(loadCards);
  const [aliasDraft, setAliasDraft] = useState('');
  const [numberDraft, setNumberDraft] = useState('');
  const [formError, setFormError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    window.localStorage.setItem(CARDS_STORAGE_KEY, JSON.stringify(cards));
  }, [cards]);

  const draftDigits = numberDraft.replace(/\D/g, '');

  const handleAdd = (event: FormEvent) => {
    event.preventDefault();
    if (draftDigits.length < MIN_DIGITS || draftDigits.length > MAX_DIGITS) {
      setFormError(
        `El número debe tener entre ${MIN_DIGITS} y ${MAX_DIGITS} dígitos. Está impreso en el frente de la tarjeta.`
      );
      return;
    }
    if (cards.some((c) => c.digits === draftDigits)) {
      setFormError('Esa tarjeta ya está guardada.');
      return;
    }
    if (cards.length >= MAX_CARDS) {
      setFormError(`Podés guardar hasta ${MAX_CARDS} tarjetas.`);
      return;
    }
    setCards((prev) => [
      ...prev,
      {
        id: `${Date.now()}`,
        alias: aliasDraft.trim() || `Tarjeta ${prev.length + 1}`,
        digits: draftDigits,
      },
    ]);
    setAliasDraft('');
    setNumberDraft('');
    setFormError('');
  };

  const handleCheckBalance = async (card: SavedCard) => {
    const ok = await copyText(card.digits);
    if (ok) {
      setCopiedId(card.id);
      window.setTimeout(() => setCopiedId((id) => (id === card.id ? null : id)), 2500);
    }
    await openRedBus(REDBUS_CARDS_URL);
  };

  const handleRemove = (card: SavedCard) => {
    if (window.confirm(`¿Quitar "${card.alias}" de la lista?`)) {
      setCards((prev) => prev.filter((c) => c.id !== card.id));
    }
  };

  return (
    <main className="screen-scroll">
      <div>
        <h1 className="screen-heading">Saldo de tu tarjeta SAETA</h1>
        <p className="screen-subheading">
          Consultá el saldo en la web oficial de Red Bus Salta.
        </p>
      </div>

      <section className="card-panel" aria-label="Mis tarjetas">
        <div style={{ fontWeight: 800, fontSize: '1rem' }}>
          💳 Mis tarjetas ({cards.length} de {MAX_CARDS})
        </div>

        {cards.length === 0 && (
          <p className="balance-empty">
            Todavía no guardaste ninguna tarjeta. Agregala abajo para tener el número
            siempre a mano.
          </p>
        )}

        {cards.map((card) => (
          <div key={card.id} className="balance-card">
            <div className="balance-card-icon">
              <CreditCard size={22} strokeWidth={2.4} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="balance-card-alias">{card.alias}</div>
              <div className="balance-card-number">{formatCardNumber(card.digits)}</div>
            </div>
            <button
              type="button"
              className="icon-circle-btn"
              aria-label={`Quitar ${card.alias}`}
              onClick={() => handleRemove(card)}
            >
              <Trash2 size={18} />
            </button>
            <button
              type="button"
              className="primary-btn balance-check-btn"
              onClick={() => handleCheckBalance(card)}
            >
              {copiedId === card.id ? (
                <>
                  <Check size={18} /> Número copiado · abriendo web…
                </>
              ) : (
                <>
                  <ExternalLink size={18} /> Ver saldo
                </>
              )}
            </button>
            <button
              type="button"
              className="balance-copy-link"
              onClick={async () => {
                if (await copyText(card.digits)) {
                  setCopiedId(card.id);
                  window.setTimeout(() => setCopiedId(null), 2500);
                }
              }}
            >
              <Copy size={14} /> Copiar número
            </button>
          </div>
        ))}
      </section>

      <section className="card-panel" aria-label="Agregar tarjeta">
        <div style={{ fontWeight: 800, fontSize: '1rem' }}>Agregar tarjeta</div>
        <form onSubmit={handleAdd} style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
          <label className="balance-label">
            Número de tarjeta (frente de la tarjeta)
            <input
              className="text-input"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Ej. 12-34567890-1"
              value={numberDraft}
              maxLength={16}
              onChange={(e) => {
                setNumberDraft(e.target.value);
                setFormError('');
              }}
            />
          </label>
          <label className="balance-label">
            Nombre para reconocerla (opcional)
            <input
              className="text-input"
              placeholder="Ej. Mía, Mamá, Escolar"
              value={aliasDraft}
              maxLength={24}
              onChange={(e) => setAliasDraft(e.target.value)}
            />
          </label>
          {formError && (
            <div role="alert" className="balance-error">
              {formError}
            </div>
          )}
          <button type="submit" className="primary-btn" disabled={cards.length >= MAX_CARDS}>
            <Plus size={18} style={{ verticalAlign: '-3px' }} /> Guardar tarjeta
          </button>
        </form>
        <p className="balance-note">
          Las tarjetas se guardan solo en este celular. No se envían a ningún servidor.
        </p>
      </section>

      <section className="card-panel" aria-label="Cómo consultar el saldo">
        <div style={{ fontWeight: 800, fontSize: '1rem' }}>¿Cómo veo el saldo?</div>
        <ol className="balance-steps">
          <li>
            Tocá <strong>Ver saldo</strong>: copiamos el número y abrimos la web de Red Bus
            Salta.
          </li>
          <li>
            Iniciá sesión (o registrate gratis la primera vez) y vinculá la tarjeta pegando el
            número.
          </li>
          <li>
            En <strong>Mis tarjetas</strong> vas a ver el saldo y los últimos viajes y cargas.
          </li>
        </ol>
        <p className="balance-note">
          También ves el saldo en la pantalla de la validadora cada vez que pagás el
          colectivo. Lo que cargás online se acredita al pasar la tarjeta por una
          validadora.
        </p>
        <button
          type="button"
          className="primary-btn"
          onClick={() => openRedBus(REDBUS_CARDS_URL)}
        >
          <ExternalLink size={18} style={{ verticalAlign: '-3px' }} /> Abrir Red Bus Salta
        </button>
        <button
          type="button"
          className="secondary-btn"
          onClick={() => openRedBus(REDBUS_SALES_POINTS_URL)}
        >
          <MapPin size={18} style={{ verticalAlign: '-3px' }} /> Puntos de carga cercanos
        </button>
      </section>
    </main>
  );
}
