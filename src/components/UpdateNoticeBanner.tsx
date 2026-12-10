import React from 'react';

export interface UpdateNoticeBannerProps {
  latestVersion: string;
  onUpdate: () => void;
  onDismiss: () => void;
  onSkip: () => void;
  className?: string;
}

export const UpdateNoticeBanner: React.FC<UpdateNoticeBannerProps> = ({
  latestVersion,
  onUpdate,
  onDismiss,
  onSkip,
  className = '',
}) => {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`w-full rounded-2xl md:rounded-xl bg-gradient-to-r from-[#FFF6EC] via-[#FFFBF7] to-[#FFF4E8] border border-light-primary/20 shadow-[0_6px_20px_-6px_rgba(139,69,19,0.12)] ${className}`.trim()}
    >
      {/* Mobile (< md): compact single-row linen capsule (44-48px tall, zero wrap on 360px screens) */}
      <div className="flex md:hidden items-center justify-between gap-2 px-3 py-2 min-w-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span
            className="w-7 h-7 rounded-lg bg-light-primary/12 text-light-primary inline-flex items-center justify-center shrink-0"
            aria-hidden="true"
          >
            <span className="material-symbols-outlined text-[16px]">system_update</span>
          </span>
          <span className="font-label text-label-md font-medium text-light-on-surface truncate">
            新版本 v{latestVersion}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onUpdate}
            aria-label={`更新至 v${latestVersion}`}
            title={`更新至 v${latestVersion}`}
            className="linen-touch-compact h-7 px-3 rounded-full bg-light-primary text-light-on-primary active:bg-light-primary-container font-label text-label-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
          >
            更新
          </button>
          <button
            type="button"
            onClick={onSkip}
            aria-label={`跳过版本 v${latestVersion}`}
            title="跳过此版本"
            className="linen-touch-compact h-7 px-2 rounded-full text-light-on-surface-variant active:bg-light-surface-container font-label text-label-sm whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
          >
            跳过
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="稍后提醒"
            title="稍后提醒"
            className="linen-touch-compact w-7 h-7 rounded-full inline-flex items-center justify-center text-light-on-surface-variant active:bg-light-surface-container transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>
      </div>

      {/* Desktop (>= md): slender single-row linen paper notice bar (40-44px tall) */}
      <div className="hidden md:flex items-center justify-between gap-3 px-4 py-1.5 min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span
            className="w-7 h-7 rounded-lg bg-light-primary/12 text-light-primary inline-flex items-center justify-center shrink-0"
            aria-hidden="true"
          >
            <span className="material-symbols-outlined text-[17px]">system_update</span>
          </span>
          <span className="font-label text-label-md font-medium text-light-on-surface truncate">
            发现素笺新版本 v{latestVersion}
          </span>
          <span className="hidden lg:inline-flex items-center px-2 py-0.5 rounded-full bg-light-primary/10 text-light-primary font-label text-[11px] whitespace-nowrap shrink-0">
            新功能与体验优化
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onUpdate}
            className="linen-touch-compact h-7 px-3.5 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container active:bg-light-primary-container font-label text-label-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
          >
            立即更新
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="linen-touch-compact h-7 px-3 rounded-full bg-light-surface-container-low hover:bg-light-surface-container active:bg-light-surface-container text-light-on-surface font-label text-label-sm whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
          >
            稍后提醒
          </button>
          <button
            type="button"
            onClick={onSkip}
            className="linen-touch-compact h-7 px-2.5 rounded-full text-light-on-surface-variant hover:bg-light-surface-container-low active:bg-light-surface-container font-label text-label-sm whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
          >
            跳过此版本
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="关闭更新提示"
            title="稍后提醒"
            className="linen-touch-compact w-7 h-7 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container-low active:bg-light-surface-container transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
