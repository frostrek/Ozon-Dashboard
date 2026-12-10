'use client';

import { useEffect } from 'react';

/**
 * Custom themed confirmation & alert dialog replacing browser confirm()/alert().
 */
export default function ConfirmDialog({
  open = false,
  title = '',
  message = '',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary', // 'primary' | 'danger' | 'error'
  busy = false,
  onConfirm,
  onClose,
}) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !busy) {
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  const isAlert = tone === 'error';
  const isDanger = tone === 'danger';

  return (
    <div
      className="confirm-backdrop"
      onClick={() => { if (!busy) onClose?.(); }}
      role="presentation"
    >
      <div
        className="confirm-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="custom-dialog-title"
        onClick={(event) => event.stopPropagation()}
        style={{ maxWidth: 440, textAlign: 'left', padding: '22px 24px' }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 10 }}>
          <span
            aria-hidden="true"
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              flexShrink: 0,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: isAlert || isDanger ? '#FEF2F2' : '#E6F7F5',
              color: isAlert || isDanger ? '#DC2626' : '#10756F',
              fontWeight: 800,
              fontSize: 16,
            }}
          >
            {isAlert || isDanger ? '!' : '?'}
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2
              id="custom-dialog-title"
              style={{ margin: 0, fontSize: 16.5, fontWeight: 700, color: '#0F2E2B', lineHeight: 1.3 }}
            >
              {title || (isAlert ? 'Notice' : 'Please confirm')}
            </h2>
            {message ? (
              <p
                style={{
                  margin: '8px 0 0',
                  fontSize: 13.5,
                  color: '#475569',
                  lineHeight: 1.55,
                  whiteSpace: 'pre-line',
                }}
              >
                {message}
              </p>
            ) : null}
          </div>
        </div>

        <div className="confirm-actions" style={{ marginTop: 18, justifyContent: 'flex-end', gap: 8 }}>
          {!isAlert && (
            <button
              type="button"
              className="dash-outline"
              disabled={busy}
              onClick={() => onClose?.()}
              style={{ padding: '8px 14px', borderRadius: 8, fontSize: 13 }}
            >
              {cancelLabel}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            className={isDanger ? 'confirm-danger' : 'dash-primary'}
            style={
              isDanger
                ? { padding: '8px 16px', borderRadius: 8, fontSize: 13, fontWeight: 700 }
                : {
                    padding: '8px 16px',
                    borderRadius: 8,
                    fontSize: 13,
                    fontWeight: 700,
                    border: 'none',
                    background: isAlert ? '#DC2626' : '#10756F',
                    color: '#FFFFFF',
                    cursor: 'pointer',
                  }
            }
            onClick={() => {
              if (isAlert) onClose?.();
              else onConfirm?.();
            }}
          >
            {busy ? 'Please wait...' : (isAlert ? 'OK' : confirmLabel)}
          </button>
        </div>
      </div>
    </div>
  );
}
