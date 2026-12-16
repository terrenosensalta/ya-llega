import { useEffect, useRef } from 'react';
import { MapPin, X } from 'lucide-react';
import type { BusLine } from '../types/transit';

interface StopPickerDialogProps {
  open: boolean;
  line: BusLine;
  selectedStopIndex: number;
  onSelectStop: (index: number) => void;
  onClose: () => void;
}

/**
 * Selector de parada usando <dialog> nativo con showModal(),
 * closedby="any" y fallback de click-afuera para Safari.
 */
export function StopPickerDialog({
  open,
  line,
  selectedStopIndex,
  onSelectStop,
  onClose,
}: StopPickerDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Fallback for browsers without native closedby="any" (Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);

    if ('closedBy' in HTMLDialogElement.prototype) {
      return () => dialog.removeEventListener('close', handleClose);
    }

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      className="saeta-dialog"
      aria-labelledby="stop-picker-title"
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="dialog-header">
        <div>
          <h1 id="stop-picker-title" className="dialog-title">
            Elegí tu parada · {line.code}
          </h1>
          <div style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
            {line.direction}
          </div>
        </div>
        <button
          type="button"
          className="icon-circle-btn"
          aria-label="Cerrar selector de parada"
          onClick={() => dialogRef.current?.close()}
        >
          <X size={20} />
        </button>
      </div>

      <div className="dialog-body">
        {line.stops.map((stop, idx) => {
          const isSelected = idx === selectedStopIndex;
          return (
            <button
              key={stop.id}
              type="button"
              className={`stop-pick-item ${isSelected ? 'selected' : ''}`}
              autoFocus={isSelected}
              onClick={() => {
                onSelectStop(idx);
                dialogRef.current?.close();
              }}
            >
              <span className="stop-index-pill">{idx + 1}</span>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 800, fontSize: '0.96rem' }}>
                  {stop.name}
                </div>
                <div
                  style={{
                    fontSize: '0.82rem',
                    color: 'var(--ink-secondary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                    marginTop: '0.1rem',
                  }}
                >
                  <MapPin size={13} />
                  {stop.landmark}
                </div>
              </div>
              {isSelected && (
                <span
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 800,
                    background: 'var(--ink)',
                    color: 'var(--yellow)',
                    padding: '0.25rem 0.55rem',
                    borderRadius: '999px',
                  }}
                >
                  Tu parada
                </span>
              )}
            </button>
          );
        })}
      </div>
    </dialog>
  );
}
