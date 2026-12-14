import React, { useEffect, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { mailService } from '../services/mailService';
import { isMobileUserAgent } from '../utils/mobileSync';
import { isMacPlatform } from '../utils/textClean';
import appIconImg from '../assets/images/linenmail_app_icon_1796396538004.jpg';

/**
 * True only when running inside the Tauri desktop shell (Windows / macOS / Linux).
 * Returns false on Web browser preview and on Android / iOS mobile builds.
 */
export function isDesktopFramelessEnv(): boolean {
  return mailService.isDesktop() && !isMobileUserAgent();
}

interface DesktopTitleBarProps {
  subtitle?: string;
}

export const DesktopTitleBar: React.FC<DesktopTitleBarProps> = ({ subtitle }) => {
  const enabled = isDesktopFramelessEnv();
  const isMac = isMacPlatform();
  const [isMaximized, setIsMaximized] = useState(false);
  const isMaximizedRef = useRef(false);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let unlistenResize: (() => void) | undefined;
    let unlistenFocus: (() => void) | undefined;
    let active = true;

    const refreshMaximized = async () => {
      try {
        const maximized = await getCurrentWindow().isMaximized();
        if (active) {
          isMaximizedRef.current = maximized;
          setIsMaximized(maximized);
        }
      } catch {
        // ignore outside Tauri desktop runtime
      }
    };

    const setupListeners = async () => {
      try {
        const win = getCurrentWindow();
        await refreshMaximized();

        const stopResize = await win.onResized(() => {
          void refreshMaximized();
        });
        if (!active) {
          stopResize();
          return;
        }
        unlistenResize = stopResize;

        const stopFocus = await win.onFocusChanged(({ payload: focused }) => {
          if (focused) {
            void refreshMaximized();
          }
        });
        if (!active) {
          stopFocus();
          return;
        }
        unlistenFocus = stopFocus;
      } catch {
        // ignore outside Tauri desktop runtime
      }
    };

    void setupListeners();
    return () => {
      active = false;
      if (unlistenResize) unlistenResize();
      if (unlistenFocus) unlistenFocus();
      dragCleanupRef.current?.();
    };
  }, [enabled]);

  if (!enabled) {
    return null;
  }

  const handleDragMouseDown = (e: React.MouseEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, textarea, [data-no-drag="true"]')) {
      return;
    }

    e.preventDefault();
    dragCleanupRef.current?.();

    if (e.detail === 2) {
      void getCurrentWindow()
        .toggleMaximize()
        .catch(() => {});
      return;
    }

    try {
      window.getSelection()?.removeAllRanges();
    } catch {
      // ignore
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const cursorXRatio =
      rect.width > 0
        ? Math.min(0.85, Math.max(0.15, (e.clientX - rect.left) / rect.width))
        : 0.5;
    const startX = e.screenX;
    const startY = e.screenY;
    const wasMaximized = isMaximizedRef.current;

    let retryTriggered = false;
    const cleanup = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', cleanup);
      window.removeEventListener('blur', cleanup);
      if (dragCleanupRef.current === cleanup) {
        dragCleanupRef.current = null;
      }
    };

    const onMouseMove = (ev: MouseEvent) => {
      if (retryTriggered) {
        cleanup();
        return;
      }
      if ((ev.buttons & 1) === 0) {
        cleanup();
        return;
      }
      const dist = Math.hypot(ev.screenX - startX, ev.screenY - startY);
      const threshold = wasMaximized ? 6 : 4;
      if (dist >= threshold) {
        retryTriggered = true;
        cleanup();
        void mailService
          .startWindowDrag({
            unmaximizeIfNeeded: true,
            cursorXRatio,
          })
          .catch(() => {});
      }
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', cleanup);
    window.addEventListener('blur', cleanup);

    if (!wasMaximized) {
      void mailService
        .startWindowDrag({
          unmaximizeIfNeeded: false,
          cursorXRatio,
        })
        .catch(() => {});
    }
  };

  const handleMinimize = () => {
    void getCurrentWindow()
      .minimize()
      .catch(() => {});
  };

  const handleToggleMaximize = () => {
    void getCurrentWindow()
      .toggleMaximize()
      .catch(() => {});
  };

  const handleClose = () => {
    void getCurrentWindow()
      .close()
      .catch(() => {});
  };

  if (isMac) {
    return (
      <div
        onMouseDown={handleDragMouseDown}
        onContextMenu={(e) => e.preventDefault()}
        className="shrink-0 w-full h-[34px] bg-light-surface select-none flex items-center justify-between px-3.5 z-40"
      >
        <div className="flex items-center gap-2 shrink-0 group/mac" data-no-drag="true">
          <button
            type="button"
            onClick={handleClose}
            aria-label="关闭窗口"
            title="关闭"
            className="w-3 h-3 rounded-full bg-[#E06C60] hover:bg-[#D45547] flex items-center justify-center text-[#5A1811] transition-colors cursor-pointer"
          >
            <svg
              viewBox="0 0 8 8"
              className="w-2 h-2 opacity-0 group-hover/mac:opacity-100 transition-opacity"
              aria-hidden="true"
            >
              <path
                d="M1.5 1.5L6.5 6.5M6.5 1.5L1.5 6.5"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeLinecap="round"
              />
            </svg>
          </button>
          <button
            type="button"
            onClick={handleMinimize}
            aria-label="最小化窗口"
            title="最小化"
            className="w-3 h-3 rounded-full bg-[#E8B356] hover:bg-[#DDA03B] flex items-center justify-center text-[#5C3C08] transition-colors cursor-pointer"
          >
            <svg
              viewBox="0 0 8 8"
              className="w-2 h-2 opacity-0 group-hover/mac:opacity-100 transition-opacity"
              aria-hidden="true"
            >
              <path
                d="M1.5 4H6.5"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeLinecap="round"
              />
            </svg>
          </button>
          <button
            type="button"
            onClick={handleToggleMaximize}
            aria-label={isMaximized ? '还原窗口' : '最大化窗口'}
            title={isMaximized ? '还原' : '最大化'}
            className="w-3 h-3 rounded-full bg-[#6BB07B] hover:bg-[#569F67] flex items-center justify-center text-[#174623] transition-colors cursor-pointer"
          >
            <svg
              viewBox="0 0 8 8"
              className="w-2 h-2 opacity-0 group-hover/mac:opacity-100 transition-opacity"
              aria-hidden="true"
            >
              <path
                d="M4 1.5V6.5M1.5 4H6.5"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <div
          className="flex-1 min-w-0 h-full flex items-center justify-center gap-1.5 pointer-events-none"
        >
          <span className="font-headline text-label-md text-light-on-surface-variant/90 tracking-tight">
            素笺
          </span>
          <span className="font-label text-label-sm text-light-on-surface-variant/60">
            {subtitle || 'LinenMail'}
          </span>
        </div>

        <div className="w-[52px] shrink-0" />
      </div>
    );
  }

  return (
    <div
      onMouseDown={handleDragMouseDown}
      onContextMenu={(e) => e.preventDefault()}
      className="shrink-0 w-full h-[34px] bg-light-surface select-none flex items-center justify-between pl-4 pr-0 z-40"
    >
      {/* Left Brand Signature + Drag Region */}
      <div
        className="flex items-center gap-2 min-w-0 h-full pointer-events-none"
      >
        <img
          src={appIconImg}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="w-[18px] h-[18px] rounded-[5px] object-cover shrink-0 shadow-[0_1px_2px_rgba(35,25,20,0.18)]"
        />
        <span className="font-headline text-label-md text-light-on-surface/85 tracking-tight whitespace-nowrap">
          素笺
        </span>
        <span className="font-label text-label-sm text-light-on-surface-variant/65 truncate">
          {subtitle ? `· ${subtitle}` : 'LinenMail'}
        </span>
      </div>

      {/* Center Expandable Drag Handle */}
      <div className="flex-1 h-full min-w-[24px]" />

      {/* Right Native-Feel Warm Window Controls (Flush to Top-Right Corner) */}
      <div className="flex items-center h-full shrink-0" data-no-drag="true">
        <button
          type="button"
          onClick={handleMinimize}
          aria-label="最小化"
          title="最小化"
          className="inline-flex items-center justify-center w-11 h-full text-light-on-surface-variant hover:bg-light-surface-container-high/85 hover:text-light-on-surface transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-light-primary cursor-pointer"
        >
          <svg viewBox="0 0 12 12" className="w-3 h-3" aria-hidden="true">
            <path
              d="M2 6H10"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          </svg>
        </button>

        <button
          type="button"
          onClick={handleToggleMaximize}
          aria-label={isMaximized ? '向下还原' : '最大化'}
          title={isMaximized ? '向下还原' : '最大化'}
          className="inline-flex items-center justify-center w-11 h-full text-light-on-surface-variant hover:bg-light-surface-container-high/85 hover:text-light-on-surface transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-light-primary cursor-pointer"
        >
          {isMaximized ? (
            <svg viewBox="0 0 12 12" className="w-3 h-3" fill="none" aria-hidden="true">
              <rect
                x="2"
                y="3.5"
                width="6.5"
                height="6.5"
                rx="1"
                stroke="currentColor"
                strokeWidth="1.15"
              />
              <path
                d="M4 3.5V2.8C4 2.36 4.36 2 4.8 2H9.2C9.64 2 10 2.36 10 2.8V7.2C10 7.64 9.64 8 9.2 8H8.5"
                stroke="currentColor"
                strokeWidth="1.15"
                strokeLinecap="round"
              />
            </svg>
          ) : (
            <svg viewBox="0 0 12 12" className="w-3 h-3" fill="none" aria-hidden="true">
              <rect
                x="2.2"
                y="2.2"
                width="7.6"
                height="7.6"
                rx="1.2"
                stroke="currentColor"
                strokeWidth="1.15"
              />
            </svg>
          )}
        </button>

        <button
          type="button"
          onClick={handleClose}
          aria-label="关闭窗口"
          title="关闭窗口"
          className="inline-flex items-center justify-center w-11 h-full text-light-on-surface-variant hover:bg-[#C42B1C] hover:text-white transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-light-error cursor-pointer"
        >
          <svg viewBox="0 0 12 12" className="w-3 h-3" aria-hidden="true">
            <path
              d="M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5"
              stroke="currentColor"
              strokeWidth="1.25"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>
    </div>
  );
};
