import React, { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { mailService } from '../services/mailService';
import { isMobileUserAgent } from '../utils/mobileSync';
import { isMacPlatform } from '../utils/textClean';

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

  useEffect(() => {
    if (!enabled) return;
    let unlisten: (() => void) | undefined;
    let active = true;

    const syncMaximized = async () => {
      try {
        const win = getCurrentWindow();
        const maximized = await win.isMaximized();
        if (active) setIsMaximized(maximized);
        unlisten = await win.onResized(async () => {
          try {
            const next = await win.isMaximized();
            if (active) setIsMaximized(next);
          } catch {
            // ignore
          }
        });
      } catch {
        // ignore outside Tauri desktop runtime
      }
    };

    void syncMaximized();
    return () => {
      active = false;
      if (unlisten) unlisten();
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

    if (e.detail === 2) {
      void getCurrentWindow()
        .toggleMaximize()
        .catch(() => {});
      return;
    }

    void getCurrentWindow()
      .startDragging()
      .catch(() => {});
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
        data-tauri-drag-region
        onMouseDown={handleDragMouseDown}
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
          data-tauri-drag-region
          className="flex-1 min-w-0 h-full flex items-center justify-center gap-1.5 pointer-events-none"
        >
          <span className="font-headline text-label-md text-light-on-surface-variant/90 tracking-tight">
            素笺
          </span>
          <span className="font-label text-label-sm text-light-on-surface-variant/60">
            {subtitle || 'LinenMail'}
          </span>
        </div>

        <div className="w-[52px] shrink-0" data-tauri-drag-region />
      </div>
    );
  }

  return (
    <div
      data-tauri-drag-region
      onMouseDown={handleDragMouseDown}
      className="shrink-0 w-full h-[34px] bg-light-surface select-none flex items-center justify-between pl-4 pr-0 z-40"
    >
      {/* Left Brand Signature + Drag Region */}
      <div
        data-tauri-drag-region
        className="flex items-center gap-2 min-w-0 h-full pointer-events-none"
      >
        <span className="inline-flex items-center justify-center w-[18px] h-[18px] rounded-[5px] bg-light-primary text-light-on-primary shrink-0">
          <span className="material-symbols-outlined text-[12px] leading-none" aria-hidden="true">
            mail
          </span>
        </span>
        <span className="font-headline text-label-md text-light-on-surface/85 tracking-tight whitespace-nowrap">
          素笺
        </span>
        <span className="font-label text-label-sm text-light-on-surface-variant/65 truncate">
          {subtitle ? `· ${subtitle}` : 'LinenMail'}
        </span>
      </div>

      {/* Center Expandable Drag Handle */}
      <div data-tauri-drag-region className="flex-1 h-full min-w-[24px]" />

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
