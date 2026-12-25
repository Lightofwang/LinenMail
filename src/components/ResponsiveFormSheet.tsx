import React, { useEffect } from 'react';

interface ResponsiveFormSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  titleId?: string;
  subtitle?: string;
  badge?: React.ReactNode;
  maxWidthClass?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Responsive form surface:
 * - On mobile / Android APP (< md): renders as a native full-screen secondary page
 *   with a safe-area sticky top back bar, independently scrollable form body,
 *   and a safe-area sticky bottom action bar (no cramped floating modal).
 * - On desktop (>= md): renders as a classic centered modal card with backdrop blur
 *   and constrained viewport height.
 */
export const ResponsiveFormSheet: React.FC<ResponsiveFormSheetProps> = ({
  open,
  onClose,
  title,
  titleId,
  subtitle,
  badge,
  maxWidthClass = 'md:max-w-3xl',
  footer,
  children,
}) => {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col md:flex-row md:items-center md:justify-center bg-light-surface-container-lowest md:bg-light-on-surface/28 md:backdrop-blur-[2px] md:p-gutter-lg overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-label={!titleId ? title : undefined}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${maxWidthClass} h-[100dvh] md:h-auto md:max-h-[90dvh] bg-light-surface-container-lowest md:rounded-2xl md:border md:border-light-outline-variant/45 md:shadow-[0_20px_56px_-12px_rgba(35,25,20,0.18)] flex flex-col overflow-hidden`}
      >
        {/* Mobile Native Subpage Sticky Top Bar (< md) */}
        <header className="flex md:hidden shrink-0 items-center gap-2 px-2 pt-[calc(0.5rem+env(safe-area-inset-top,0px))] pb-2.5 border-b border-light-surface-container-high bg-light-surface-container-lowest">
          <button
            type="button"
            onClick={onClose}
            aria-label="返回上一页"
            className="inline-flex items-center gap-1 min-h-[44px] px-2.5 rounded-full text-light-on-surface active:bg-light-surface-container-low font-label text-label-lg shrink-0 whitespace-nowrap cursor-pointer"
          >
            <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
              arrow_back
            </span>
            <span>返回</span>
          </button>
          <div className="min-w-0 flex-1 pr-2">
            <h2
              id={titleId}
              className="font-headline text-title-lg text-light-on-surface truncate"
            >
              {title}
            </h2>
          </div>
        </header>

        {/* Desktop Modal Header (>= md) */}
        <div className="hidden md:flex shrink-0 items-start justify-between gap-gutter-md px-6 pt-5 pb-4 border-b border-light-outline-variant/25">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2
                id={titleId ? `${titleId}-desktop` : undefined}
                className="font-headline text-title-lg text-light-on-surface font-semibold"
              >
                {title}
              </h2>
              {badge}
            </div>
            {subtitle && (
              <p className="font-body text-body-sm text-light-on-surface-variant text-pretty">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            aria-label="关闭弹窗"
            onClick={onClose}
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors duration-state-change shrink-0 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {/* Independently Scrollable Form Content */}
        <div className="flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain linen-scroll px-4 py-4 md:px-6 md:py-5 flex flex-col gap-4 md:gap-4">
          {(subtitle || badge) && (
            <div className="flex md:hidden flex-col gap-1.5 min-w-0">
              {badge && <div className="flex items-center flex-wrap">{badge}</div>}
              {subtitle && (
                <p className="font-body text-body-sm text-light-on-surface-variant text-pretty break-words">
                  {subtitle}
                </p>
              )}
            </div>
          )}
          {children}
        </div>

        {/* Sticky Bottom Action Bar (mobile safe-area padded, desktop clean hairline divider footer) */}
        {footer && (
          <div className="shrink-0 min-w-0 overflow-hidden border-t border-light-surface-container-high md:border-light-outline-variant/35 bg-light-surface-container-lowest px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] md:px-6 md:py-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
