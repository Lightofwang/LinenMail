import React, { useEffect, useRef, useState } from 'react';
import { FilterToastItem } from '../types/mail';
import {
  resolveNotifyColor,
  resolveNotifyStyle,
} from '../utils/filterNotificationStyles';

interface FilterToastCardProps {
  item: FilterToastItem;
  onOpen?: (item: FilterToastItem) => void;
  onMarkRead?: (item: FilterToastItem) => void;
  onDismiss?: (item: FilterToastItem) => void;
  autoDismiss?: boolean;
  interactive?: boolean;
}

const WaxSealEmblem: React.FC<{
  initials: string;
  fillHex: string;
  strokeHex: string;
  textClass: string;
  size?: number;
}> = ({ initials, fillHex, strokeHex, textClass, size = 42 }) => (
  <div
    className="relative inline-flex items-center justify-center shrink-0 select-none"
    style={{ width: size, height: size }}
    aria-hidden="true"
  >
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      className="drop-shadow-[0_2px_4px_rgba(35,25,20,0.18)]"
    >
      <path
        d="M24 2.5 C27.2 2.5 29.1 4.8 32 5.4 C35 6 38.2 5.2 40.2 7.5 C42.2 9.8 41.3 12.9 42.3 15.8 C43.2 18.7 45.5 20.8 45.5 24 C45.5 27.2 43.2 29.3 42.3 32.2 C41.3 35.1 42.2 38.2 40.2 40.5 C38.2 42.8 35 42 32 42.6 C29.1 43.2 27.2 45.5 24 45.5 C20.8 45.5 18.9 43.2 16 42.6 C13 42 9.8 42.8 7.8 40.5 C5.8 38.2 6.7 35.1 5.7 32.2 C4.8 29.3 2.5 27.2 2.5 24 C2.5 20.8 4.8 18.7 5.7 15.8 C6.7 12.9 5.8 9.8 7.8 7.5 C9.8 5.2 13 6 16 5.4 C18.9 4.8 20.8 2.5 24 2.5 Z"
        fill={fillHex}
        stroke={strokeHex}
        strokeWidth="1.2"
      />
      <circle
        cx="24"
        cy="24"
        r="15.5"
        fill="none"
        stroke="rgba(255,255,255,0.28)"
        strokeWidth="1"
        strokeDasharray="2 2"
      />
    </svg>
    <span
      className={`absolute font-headline text-[15px] font-semibold leading-none ${textClass}`}
    >
      {initials.slice(0, 1) || '笺'}
    </span>
  </div>
);

export const FilterToastCard: React.FC<FilterToastCardProps> = ({
  item,
  onOpen,
  onMarkRead,
  onDismiss,
  autoDismiss = true,
  interactive = true,
}) => {
  const color = resolveNotifyColor(item.notifyColor);
  const stylePreset = resolveNotifyStyle(item.notifyStyle);
  const durationMs = stylePreset.autoCloseMs;

  const [hovered, setHovered] = useState(false);
  const [progress, setProgress] = useState(100);
  const remainingRef = useRef<number>(durationMs);
  const lastTickRef = useRef<number>(Date.now());
  const dismissedRef = useRef<boolean>(false);

  useEffect(() => {
    remainingRef.current = durationMs;
    lastTickRef.current = Date.now();
    dismissedRef.current = false;
    setProgress(100);
  }, [item.id, durationMs]);

  useEffect(() => {
    if (!autoDismiss || !onDismiss) return;
    if (hovered) return;
    lastTickRef.current = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      const delta = now - lastTickRef.current;
      lastTickRef.current = now;
      remainingRef.current = Math.max(0, remainingRef.current - delta);
      setProgress((remainingRef.current / durationMs) * 100);
      if (remainingRef.current <= 0 && !dismissedRef.current) {
        dismissedRef.current = true;
        window.clearInterval(timer);
        onDismiss(item);
      }
    }, 60);
    return () => window.clearInterval(timer);
  }, [autoDismiss, hovered, durationMs, item, onDismiss]);

  const isFilterRuleToast = Boolean(item.ruleId);
  const headerLabel = isFilterRuleToast
    ? item.ruleName?.trim() || '自动过滤规则'
    : '新邮件';
  const safeInitials = (item.initials || item.sender || '信').trim().slice(0, 1);

  const handleCardClick = () => {
    if (!interactive || !onOpen) return;
    onOpen(item);
  };

  // Style 4: Minimal Micro-Note (极简微笺)
  if (stylePreset.id === 'minimal') {
    return (
      <article
        role="status"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onClick={handleCardClick}
        className={`relative overflow-hidden rounded-xl border ${color.surfaceClass} ${color.borderClass} shadow-[0_14px_32px_-10px_rgba(24,18,14,0.22)] transition-transform duration-150 ease-out ${
          interactive ? 'cursor-pointer hover:-translate-y-0.5' : ''
        }`}
      >
        <div className="flex items-center gap-3 px-4 py-3">
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center font-headline text-title-md shrink-0 ${color.monogramBgClass} ${color.monogramTextClass}`}
            aria-hidden="true"
          >
            {safeInitials}
          </div>

          <div className="min-w-0 flex-1 flex flex-col gap-0.5">
            <div className="flex items-center gap-1.5 text-[11px] leading-4 min-w-0">
              {isFilterRuleToast ? (
                <span
                  className={`inline-flex items-center gap-0.5 font-label font-semibold truncate ${color.accentTextClass}`}
                >
                  <span
                    className="material-symbols-outlined text-[13px] shrink-0"
                    aria-hidden="true"
                  >
                    filter_alt
                  </span>
                  <span className="truncate">{headerLabel}</span>
                </span>
              ) : (
                <span className={`font-label font-medium shrink-0 ${color.mutedTextClass}`}>
                  {headerLabel}
                </span>
              )}
              <span className={color.mutedTextClass} aria-hidden="true">
                ·
              </span>
              <span className={`font-body truncate ${color.bodyTextClass}`}>
                {item.sender}
              </span>
              <span className={color.mutedTextClass} aria-hidden="true">
                ·
              </span>
              <span className={`font-mono tabular-nums shrink-0 ${color.mutedTextClass}`}>
                {item.timeLabel}
              </span>
            </div>
            <p className={`font-title text-[13.5px] leading-5 truncate ${color.titleTextClass}`}>
              {item.subject}
            </p>
          </div>

          {interactive && onDismiss && (
            <button
              type="button"
              aria-label="关闭提醒"
              onClick={(e) => {
                e.stopPropagation();
                onDismiss(item);
              }}
              className={`w-7 h-7 rounded-full inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer ${color.mutedTextClass} hover:bg-black/8`}
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                close
              </span>
            </button>
          )}
        </div>

        {autoDismiss && (
          <div className="h-[2px] w-full bg-black/5 overflow-hidden" aria-hidden="true">
            <div
              className={`h-full origin-left transition-[transform] duration-75 linear ${color.progressBarClass}`}
              style={{ transform: `scaleX(${Math.max(0, Math.min(1, progress / 100))})` }}
            />
          </div>
        )}
      </article>
    );
  }

  // Style 2: Urgent Dispatch Band (急件封条)
  if (stylePreset.id === 'urgent') {
    return (
      <article
        role="alert"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onClick={handleCardClick}
        className={`relative overflow-hidden rounded-xl border ${color.surfaceClass} ${color.borderClass} shadow-[0_18px_40px_-10px_rgba(24,18,14,0.28)] transition-transform duration-150 ease-out ${
          interactive ? 'cursor-pointer hover:-translate-y-0.5' : ''
        }`}
      >
        {/* Full-width top dispatch header band */}
        <div
          className={`flex items-center justify-between gap-2 px-4 py-2 ${color.headerBandClass} ${color.headerTextClass}`}
        >
          <div className="flex items-center gap-1.5 min-w-0 text-[12px] font-label font-semibold">
            <span className="material-symbols-outlined text-[15px] shrink-0" aria-hidden="true">
              {isFilterRuleToast ? 'filter_alt' : 'mail'}
            </span>
            <span className="truncate">{headerLabel}</span>
            {item.tag && (
              <>
                <span className="opacity-60" aria-hidden="true">
                  /
                </span>
                <span className="opacity-90 truncate font-normal">{item.tag}</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-mono text-[11px] tabular-nums opacity-90">
              {item.timeLabel}
            </span>
            {interactive && onDismiss && (
              <button
                type="button"
                aria-label="关闭提醒"
                onClick={(e) => {
                  e.stopPropagation();
                  onDismiss(item);
                }}
                className="w-6 h-6 -mr-1 rounded-full inline-flex items-center justify-center opacity-85 hover:opacity-100 hover:bg-white/15 transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  close
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="px-4 py-3 flex flex-col gap-1">
          <div className="flex items-center gap-2 text-[12px] min-w-0">
            <span className={`font-title font-semibold truncate ${color.titleTextClass}`}>
              {item.sender}
            </span>
            <span className={`truncate ${color.mutedTextClass}`}>{item.senderEmail}</span>
          </div>
          <h3 className={`font-headline text-[15px] leading-snug line-clamp-1 ${color.titleTextClass}`}>
            {item.subject}
          </h3>
          <p className={`font-body text-[12.5px] leading-5 line-clamp-2 ${color.bodyTextClass}`}>
            {item.preview}
          </p>
        </div>

        {/* Action Strip */}
        {interactive && (
          <div
            className={`flex items-center justify-between gap-2 px-4 py-2 border-t ${color.actionBarClass}`}
          >
            <span className={`font-label text-[11.5px] ${color.mutedTextClass}`}>
              {item.hasAttachment
                ? '含附件 · 点击直达邮件'
                : isFilterRuleToast
                ? '点击卡片查看邮件详情'
                : '素笺新邮件提醒 · 点击查看详情'}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              {onMarkRead && !item.isPreview && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onMarkRead(item);
                  }}
                  className={`px-2.5 py-1 rounded-md font-label text-[11.5px] transition-colors whitespace-nowrap cursor-pointer ${color.actionBtnClass}`}
                >
                  标为已读
                </button>
              )}
              {onOpen && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpen(item);
                  }}
                  className={`px-2.5 py-1 rounded-md font-label text-[11.5px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${color.actionBtnClass}`}
                >
                  {item.isPreview ? '我知道了' : '打开查看'}
                </button>
              )}
            </div>
          </div>
        )}

        {autoDismiss && (
          <div className="h-[2px] w-full bg-black/5 overflow-hidden" aria-hidden="true">
            <div
              className={`h-full origin-left transition-[transform] duration-75 linear ${color.progressBarClass}`}
              style={{ transform: `scaleX(${Math.max(0, Math.min(1, progress / 100))})` }}
            />
          </div>
        )}
      </article>
    );
  }

  // Style 3: Wax Seal Invitation (朱印请柬)
  if (stylePreset.id === 'wax-seal') {
    return (
      <article
        role="status"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onClick={handleCardClick}
        className={`relative overflow-hidden rounded-xl border p-1.5 ${color.surfaceClass} ${color.borderClass} shadow-[0_18px_38px_-10px_rgba(24,18,14,0.26)] transition-transform duration-150 ease-out ${
          interactive ? 'cursor-pointer hover:-translate-y-0.5' : ''
        }`}
      >
        <div className={`rounded-[9px] ring-1 ring-inset ${color.innerFrameClass} px-3.5 py-3 flex flex-col gap-2.5`}>
          <div className="flex items-start gap-3">
            <WaxSealEmblem
              initials={safeInitials}
              fillHex={color.sealFillHex}
              strokeHex={color.sealStrokeHex}
              textClass={color.sealTextClass}
              size={44}
            />

            <div className="min-w-0 flex-1 flex flex-col gap-0.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0 text-[11.5px]">
                  {isFilterRuleToast ? (
                    <span
                      className={`inline-flex items-center gap-0.5 font-label font-semibold truncate ${color.accentTextClass}`}
                    >
                      <span
                        className="material-symbols-outlined text-[13px] shrink-0"
                        aria-hidden="true"
                      >
                        filter_alt
                      </span>
                      <span className="truncate">{headerLabel}</span>
                    </span>
                  ) : (
                    <span className={`font-label font-medium shrink-0 ${color.mutedTextClass}`}>
                      {headerLabel}
                    </span>
                  )}
                  <span className={color.mutedTextClass} aria-hidden="true">
                    ·
                  </span>
                  <span className={`font-mono tabular-nums shrink-0 ${color.mutedTextClass}`}>
                    {item.timeLabel}
                  </span>
                </div>
                {interactive && onDismiss && (
                  <button
                    type="button"
                    aria-label="关闭提醒"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDismiss(item);
                    }}
                    className={`w-6 h-6 -mr-1 -mt-0.5 rounded-full inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer ${color.mutedTextClass} hover:bg-black/8`}
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      close
                    </span>
                  </button>
                )}
              </div>

              <h3 className={`font-headline text-[15px] leading-snug line-clamp-1 ${color.titleTextClass}`}>
                {item.subject}
              </h3>

              <p className={`font-body text-[12px] leading-4 truncate ${color.bodyTextClass}`}>
                {item.sender}
                {item.tag ? ` · ${item.tag}` : ''}
              </p>
            </div>
          </div>

          <p className={`font-body text-[12.5px] leading-5 line-clamp-2 ${color.bodyTextClass}`}>
            {item.preview}
          </p>

          {interactive && (
            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-current/10">
              <span className={`font-body text-[11.5px] ${color.mutedTextClass}`}>
                {item.hasAttachment
                  ? '附有邮件附件'
                  : isFilterRuleToast
                  ? '规则专属提醒 · 点击查看详情'
                  : '素笺新邮件提醒 · 点击查看详情'}
              </span>
              <div className="flex items-center gap-1">
                {onMarkRead && !item.isPreview && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onMarkRead(item);
                    }}
                    className={`px-2.5 py-1 rounded-md font-label text-[11.5px] transition-colors whitespace-nowrap cursor-pointer ${color.actionBtnClass}`}
                  >
                    标为已读
                  </button>
                )}
                {onOpen && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpen(item);
                    }}
                    className={`px-2.5 py-1 rounded-md font-label text-[11.5px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${color.actionBtnClass}`}
                  >
                    {item.isPreview ? '关闭预览' : '展信阅读'}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {autoDismiss && (
          <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-black/5 overflow-hidden" aria-hidden="true">
            <div
              className={`h-full origin-left transition-[transform] duration-75 linear ${color.progressBarClass}`}
              style={{ transform: `scaleX(${Math.max(0, Math.min(1, progress / 100))})` }}
            />
          </div>
        )}
      </article>
    );
  }

  // Style 1 (Default): Letterpress Envelope (素笺信封)
  return (
    <article
      role="status"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={handleCardClick}
      className={`relative overflow-hidden rounded-xl border ${color.surfaceClass} ${color.borderClass} shadow-[0_16px_36px_-10px_rgba(24,18,14,0.24)] transition-transform duration-150 ease-out ${
        interactive ? 'cursor-pointer hover:-translate-y-0.5' : ''
      }`}
    >
      {/* Subtle envelope-flap crease line across top edge */}
      <svg
        viewBox="0 0 380 18"
        preserveAspectRatio="none"
        className="w-full h-[14px] block opacity-85"
        aria-hidden="true"
      >
        <path
          d="M0 0 L190 15 L380 0"
          fill="none"
          stroke={color.flapStrokeHex}
          strokeWidth="1.2"
        />
      </svg>

      <div className="px-4 pt-1 pb-3 flex flex-col gap-1.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 flex flex-col gap-0.5">
            <div className="flex items-center gap-1.5 text-[11.5px] min-w-0">
              {isFilterRuleToast ? (
                <span
                  className={`inline-flex items-center gap-0.5 font-label font-semibold truncate ${color.accentTextClass}`}
                >
                  <span
                    className="material-symbols-outlined text-[13px] shrink-0"
                    aria-hidden="true"
                  >
                    filter_alt
                  </span>
                  <span className="truncate">{headerLabel}</span>
                </span>
              ) : (
                <span className={`font-label font-medium shrink-0 ${color.mutedTextClass}`}>
                  {headerLabel}
                </span>
              )}
              <span className={color.mutedTextClass} aria-hidden="true">
                ·
              </span>
              <span className={`font-body truncate ${color.bodyTextClass}`}>
                {item.sender}
              </span>
              <span className={color.mutedTextClass} aria-hidden="true">
                ·
              </span>
              <span className={`font-mono tabular-nums shrink-0 ${color.mutedTextClass}`}>
                {item.timeLabel}
              </span>
            </div>

            <h3 className={`font-headline text-[15px] leading-snug line-clamp-1 ${color.titleTextClass}`}>
              {item.subject}
            </h3>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center font-headline text-[13px] font-semibold ${color.monogramBgClass} ${color.monogramTextClass}`}
              aria-hidden="true"
            >
              {safeInitials}
            </div>
            {interactive && onDismiss && (
              <button
                type="button"
                aria-label="关闭提醒"
                onClick={(e) => {
                  e.stopPropagation();
                  onDismiss(item);
                }}
                className={`w-6 h-6 -mr-1 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer ${color.mutedTextClass} hover:bg-black/8`}
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  close
                </span>
              </button>
            )}
          </div>
        </div>

        <p className={`font-body text-[12.5px] leading-5 line-clamp-2 ${color.bodyTextClass}`}>
          {item.preview}
        </p>
      </div>

      {interactive && (
        <div
          className={`flex items-center justify-between gap-2 px-4 py-2 border-t ${color.actionBarClass}`}
        >
          <span className={`font-body text-[11.5px] truncate ${color.mutedTextClass}`}>
            {item.tag
              ? `标签：${item.tag}`
              : item.hasAttachment
              ? '包含附件 · 点击查看详情'
              : isFilterRuleToast
              ? '规则命中提醒 · 点击查看详情'
              : '素笺新邮件提醒 · 点击查看详情'}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {onMarkRead && !item.isPreview && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onMarkRead(item);
                }}
                className={`px-2.5 py-1 rounded-md font-label text-[11.5px] transition-colors whitespace-nowrap cursor-pointer ${color.actionBtnClass}`}
              >
                标为已读
              </button>
            )}
            {onOpen && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpen(item);
                }}
                className={`px-2.5 py-1 rounded-md font-label text-[11.5px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${color.actionBtnClass}`}
              >
                {item.isPreview ? '关闭预览' : '查看邮件'}
              </button>
            )}
          </div>
        </div>
      )}

      {autoDismiss && (
        <div className="h-[2px] w-full bg-black/5 overflow-hidden" aria-hidden="true">
          <div
            className={`h-full origin-left transition-[transform] duration-75 linear ${color.progressBarClass}`}
            style={{ transform: `scaleX(${Math.max(0, Math.min(1, progress / 100))})` }}
          />
        </div>
      )}
    </article>
  );
};
