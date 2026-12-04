import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { FilterToastItem } from '../types/mail';
import { FilterToastCard } from './FilterToastCard';

export const ToastOverlayApp: React.FC = () => {
  const [toasts, setToasts] = useState<FilterToastItem[]>([]);
  const stackRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    void invoke<FilterToastItem[]>('get_pending_toasts')
      .then((items) => {
        if (active && Array.isArray(items)) {
          setToasts(items);
        }
      })
      .catch(() => {});

    let unlisten: (() => void) | null = null;
    void listen<FilterToastItem[]>('linenmail://toast-queue', (ev) => {
      if (active && Array.isArray(ev.payload)) {
        setToasts(ev.payload);
      }
    }).then((fn) => {
      if (active) {
        unlisten = fn;
      } else {
        fn();
      }
    });

    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, []);

  const syncWindowHeight = useCallback(() => {
    const el = stackRef.current;
    if (!el || toasts.length === 0) {
      void invoke('resize_toast_window', { height: 0 }).catch(() => {});
      return;
    }
    const measured = Math.ceil(el.getBoundingClientRect().height) + 16;
    void invoke('resize_toast_window', { height: measured }).catch(() => {});
  }, [toasts.length]);

  useLayoutEffect(() => {
    syncWindowHeight();
    const el = stackRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      syncWindowHeight();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [syncWindowHeight, toasts]);

  const handleDismiss = useCallback((item: FilterToastItem) => {
    setToasts((prev) => prev.filter((t) => t.id !== item.id));
    void invoke('dismiss_toast', { toastId: item.id }).catch(() => {});
  }, []);

  const handleOpen = useCallback((item: FilterToastItem) => {
    setToasts((prev) => prev.filter((t) => t.id !== item.id));
    void invoke('open_email_from_toast', {
      emailId: item.emailId,
      toastId: item.id,
      isPreview: Boolean(item.isPreview),
    }).catch(() => {});
  }, []);

  const handleMarkRead = useCallback((item: FilterToastItem) => {
    setToasts((prev) => prev.filter((t) => t.id !== item.id));
    void invoke('mark_read_from_toast', {
      emailId: item.emailId,
      toastId: item.id,
    }).catch(() => {});
  }, []);

  if (toasts.length === 0) {
    return null;
  }

  return (
    <div className="w-full min-h-full bg-transparent flex flex-col justify-end p-2 select-none">
      <div ref={stackRef} className="w-full flex flex-col gap-2.5">
        {toasts.map((item) => (
          <div key={item.id} className="linen-toast-enter">
            <FilterToastCard
              item={item}
              onOpen={handleOpen}
              onMarkRead={handleMarkRead}
              onDismiss={handleDismiss}
              autoDismiss
              interactive
            />
          </div>
        ))}
      </div>
    </div>
  );
};
