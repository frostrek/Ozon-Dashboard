'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

const STORAGE_KEY = 'ozon_notif_last_seen_v1';

function formatRelativeTime(iso) {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function formatExactTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }) + ' IST';
}

export default function NotificationBell() {
  const router = useRouter();
  const rootRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('ALL');
  const [notifications, setNotifications] = useState([]);
  const [live, setLive] = useState(false);
  const [lastSeenMs, setLastSeenMs] = useState(0);

  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(STORAGE_KEY) || 0);
      if (Number.isFinite(saved) && saved > 0) {
        setLastSeenMs(saved);
      } else {
        const fallback = Date.now() - 24 * 60 * 60 * 1000;
        localStorage.setItem(STORAGE_KEY, String(fallback));
        setLastSeenMs(fallback);
      }
    } catch {
      setLastSeenMs(Date.now() - 24 * 60 * 60 * 1000);
    }
  }, []);

  useEffect(() => {
    let es = null;
    let fallbackTimer = null;
    let stopped = false;

    const applyPayload = (payload) => {
      if (stopped || !payload) return;
      if (Array.isArray(payload.notifications)) {
        setNotifications(payload.notifications);
      }
      if (typeof payload.lastSeenMs === 'number' && payload.lastSeenMs > 0) {
        setLastSeenMs((prev) => {
          const next = Math.max(prev, payload.lastSeenMs);
          try { localStorage.setItem(STORAGE_KEY, String(next)); } catch {}
          return next;
        });
      }
    };

    const fetchFallback = async () => {
      try {
        const res = await fetch('/api/notifications?limit=35', { cache: 'no-store' });
        if (res.ok) applyPayload(await res.json());
      } catch {}
    };

    const connect = () => {
      if (stopped || typeof EventSource === 'undefined') {
        fetchFallback();
        return;
      }
      es = new EventSource('/api/notifications/stream');
      es.onopen = () => setLive(true);
      es.addEventListener('init', (event) => {
        setLive(true);
        try { applyPayload(JSON.parse(event.data)); } catch {}
      });
      es.addEventListener('update', (event) => {
        setLive(true);
        try { applyPayload(JSON.parse(event.data)); } catch {}
      });
      es.onerror = () => {
        setLive(false);
      };
    };

    connect();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') fetchFallback();
    };
    document.addEventListener('visibilitychange', onVisibility);
    fallbackTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && !live) {
        fetchFallback();
      }
    }, 15000);

    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (fallbackTimer) clearInterval(fallbackTimer);
      if (es) es.close();
    };
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const unreadCount = useMemo(() => {
    if (!lastSeenMs) return 0;
    return notifications.filter((item) => new Date(item.changedAt).getTime() > lastSeenMs).length;
  }, [notifications, lastSeenMs]);

  const visibleItems = useMemo(() => {
    if (filter === 'ALL') return notifications;
    return notifications.filter((item) => item.type === filter);
  }, [notifications, filter]);

  const persistSeenAt = (tsMs) => {
    setLastSeenMs(tsMs);
    try {
      localStorage.setItem(STORAGE_KEY, String(tsMs));
    } catch {}
    fetch('/api/notifications/read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seenAt: tsMs }),
    }).catch(() => {});
  };

  const markAllRead = () => {
    const newestMs = notifications.reduce(
      (max, item) => Math.max(max, new Date(item.changedAt).getTime() || 0),
      Date.now(),
    );
    persistSeenAt(newestMs);
  };

  const handleItemClick = (item) => {
    const itemMs = new Date(item.changedAt).getTime() || Date.now();
    if (itemMs > lastSeenMs) {
      persistSeenAt(itemMs);
    }
    setOpen(false);
    router.push(`/orders?q=${encodeURIComponent(item.postingNumber)}`);
  };

  return (
    <div className="notif-wrap" ref={rootRef}>
      <button
        type="button"
        className={`notif-bell-btn${open ? ' is-open' : ''}`}
        onClick={() => setOpen((prev) => !prev)}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        aria-expanded={open}
        title="Order notifications (real-time)"
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unreadCount > 0 && (
          <span className="notif-badge">{unreadCount > 99 ? '99+' : unreadCount}</span>
        )}
      </button>

      {open && (
        <div className="notif-popover" role="dialog" aria-label="Order notifications">
          <div className="notif-head">
            <div className="notif-head-title">
              <strong>Notifications</strong>
              <span className={`notif-live-pill${live ? ' is-live' : ''}`}>
                <span className="notif-live-dot" />
                {live ? 'Live' : 'Syncing'}
              </span>
            </div>
            {unreadCount > 0 && (
              <button type="button" className="notif-mark-read" onClick={markAllRead}>
                Mark all read
              </button>
            )}
          </div>

          <div className="notif-tabs">
            <button
              type="button"
              className={filter === 'ALL' ? 'is-on' : ''}
              onClick={() => setFilter('ALL')}
            >
              All ({notifications.length})
            </button>
            <button
              type="button"
              className={filter === 'NEW_ORDER' ? 'is-on' : ''}
              onClick={() => setFilter('NEW_ORDER')}
            >
              New Orders
            </button>
            <button
              type="button"
              className={filter === 'AWAITING_SHIPPING' ? 'is-on' : ''}
              onClick={() => setFilter('AWAITING_SHIPPING')}
            >
              Awaiting Shipping
            </button>
          </div>

          <div className="notif-list">
            {visibleItems.length === 0 ? (
              <div className="notif-empty">No matching order notifications yet.</div>
            ) : (
              visibleItems.map((item) => {
                const isUnread = new Date(item.changedAt).getTime() > lastSeenMs;
                const isNew = item.type === 'NEW_ORDER';
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`notif-item${isUnread ? ' is-unread' : ''}`}
                    onClick={() => handleItemClick(item)}
                  >
                    <span className={`notif-type-dot ${isNew ? 'is-new' : 'is-ship'}`} />
                    <div className="notif-item-body">
                      <div className="notif-item-top">
                        <span className="notif-item-title">{item.title}</span>
                        <span className="notif-item-time" title={formatExactTime(item.changedAt)}>
                          {formatRelativeTime(item.changedAt)}
                        </span>
                      </div>
                      <div className="notif-item-meta">
                        <span className="notif-posting">{item.postingNumber}</span>
                        <span className="notif-account">{item.accountName}</span>
                      </div>
                      <p className="notif-item-product">
                        {item.productName}
                        {item.itemCount > 1 ? ` (+${item.itemCount - 1} more)` : ''}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
