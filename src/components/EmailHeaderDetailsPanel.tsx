import React from 'react';
import { ResolvedEmailHeaderDisplay } from '../utils/mailHeaderDisplay';
import { HighlightText } from './HighlightText';

interface EmailHeaderDetailsPanelProps {
  header: ResolvedEmailHeaderDisplay;
  fullTimeLabel: string;
  minimalReading?: boolean;
  expanded: boolean;
  onToggleExpanded: (e: React.MouseEvent) => void;
  searchTerms?: string[];
  showSelfBadge?: boolean;
  avatar?: React.ReactNode;
  inlineTime?: boolean;
  trailingActions?: React.ReactNode;
}

export const EmailHeaderMetadataLines: React.FC<EmailHeaderDetailsPanelProps> = ({
  header,
  fullTimeLabel,
  expanded,
  onToggleExpanded,
  searchTerms = [],
  showSelfBadge = false,
  avatar,
  inlineTime = true,
  trailingActions,
}) => {
  const compactToDisplay =
    header.toList.length > 1
      ? `${header.toList[0]} 等 ${header.toList.length} 人`
      : header.toDisplay;

  const hasCc = header.ccList.length > 0;
  const ccBadgeLabel =
    header.ccList.length === 1
      ? `抄送 ${header.ccList[0]}`
      : `抄送 ${header.ccList.length}人`;

  return (
    <div className="flex flex-col gap-2 min-w-0 flex-1">
      {/* Main 2-line compact row (avatar vertically centered alongside 2 crisp lines) */}
      <div className="flex items-center gap-3 min-w-0">
        {avatar}

        <div className="flex flex-col min-w-0 flex-1">
          {/* Row 1: Sender Name + Optional Self Badge + Desktop-only Email | Inline Time + Trailing Actions */}
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-title font-semibold text-[15px] leading-snug text-light-on-surface truncate">
                <HighlightText text={header.fromName} terms={searchTerms} />
              </span>
              {showSelfBadge && header.isSentByMe && (
                <span className="px-1.5 py-0.5 rounded bg-light-primary/10 text-light-primary font-label text-[10px] leading-none shrink-0">
                  我发出
                </span>
              )}
              {header.showFromEmail && (
                <span className="hidden sm:inline font-body text-[12.5px] text-light-on-surface-variant truncate">
                  &lt;<HighlightText text={header.fromEmail} terms={searchTerms} />&gt;
                </span>
              )}
            </div>

            {(inlineTime || trailingActions) && (
              <div className="flex items-center gap-1 shrink-0">
                {inlineTime && (
                  <time className="font-mono text-[12px] text-light-on-surface-variant/90 tabular-nums whitespace-nowrap">
                    {fullTimeLabel}
                  </time>
                )}
                {trailingActions}
              </div>
            )}
          </div>

          {/* Row 2: Single-line To + Folder + Optional CC Pill | Always-available Details Toggle */}
          <div className="flex items-center justify-between gap-2 min-w-0 mt-0.5">
            <div className="flex items-center gap-1.5 min-w-0 flex-1 font-body text-[12.5px] leading-snug text-light-on-surface-variant">
              <span className="truncate min-w-0">
                至 <HighlightText text={compactToDisplay} terms={searchTerms} />
              </span>

              {header.folderLabel && (
                <>
                  <span aria-hidden="true" className="shrink-0 text-light-on-surface-variant/60">
                    ·
                  </span>
                  <span className="shrink-0 text-light-on-surface-variant/85">
                    {header.folderLabel}
                  </span>
                </>
              )}

              {hasCc && (
                <span className="px-1.5 py-0.5 rounded-full bg-light-surface-container-low text-light-on-surface-variant font-label text-[11px] leading-none shrink-0 max-w-[110px] sm:max-w-[180px] truncate">
                  <HighlightText text={ccBadgeLabel} terms={searchTerms} />
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={onToggleExpanded}
              aria-expanded={expanded}
              className="linen-touch-compact inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md font-label text-[11.5px] text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <span>{expanded ? '收起' : '详情'}</span>
              <span className="material-symbols-outlined text-[15px] leading-none" aria-hidden="true">
                {expanded ? 'expand_less' : 'expand_more'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Expandable Full-Width Header Details Card (never indented by avatar) */}
      {expanded && (
        <dl
          onClick={(e) => e.stopPropagation()}
          className="rounded-xl bg-light-surface-container-low/80 border border-light-outline-variant/20 px-3.5 py-2.5 text-[12.5px] flex flex-col gap-1.5 min-w-0 cursor-default"
        >
          <div className="flex items-baseline gap-2.5 min-w-0">
            <dt className="font-label text-[11.5px] text-light-on-surface-variant/80 shrink-0 w-11 sm:w-14">
              发件人
            </dt>
            <dd className="text-light-on-surface break-words [overflow-wrap:anywhere] min-w-0 flex-1">
              <HighlightText text={header.fromName} terms={searchTerms} />
              {header.showFromEmail && (
                <span className="text-light-on-surface-variant ml-1">
                  &lt;<HighlightText text={header.fromEmail} terms={searchTerms} />&gt;
                </span>
              )}
            </dd>
          </div>

          <div className="flex items-baseline gap-2.5 min-w-0">
            <dt className="font-label text-[11.5px] text-light-on-surface-variant/80 shrink-0 w-11 sm:w-14">
              收件人
            </dt>
            <dd className="text-light-on-surface break-words [overflow-wrap:anywhere] min-w-0 flex-1">
              <HighlightText text={header.toDisplay} terms={searchTerms} />
            </dd>
          </div>

          {header.ccDisplay && (
            <div className="flex items-baseline gap-2.5 min-w-0">
              <dt className="font-label text-[11.5px] text-light-on-surface-variant/80 shrink-0 w-11 sm:w-14">
                抄送
              </dt>
              <dd className="text-light-on-surface break-words [overflow-wrap:anywhere] min-w-0 flex-1">
                <HighlightText text={header.ccDisplay} terms={searchTerms} />
              </dd>
            </div>
          )}

          <div className="flex items-baseline gap-2.5 min-w-0">
            <dt className="font-label text-[11.5px] text-light-on-surface-variant/80 shrink-0 w-11 sm:w-14">
              时间
            </dt>
            <dd className="font-mono text-[12px] text-light-on-surface-variant tabular-nums">
              {fullTimeLabel}
            </dd>
          </div>

          {header.folderLabel && (
            <div className="flex items-baseline gap-2.5 min-w-0">
              <dt className="font-label text-[11.5px] text-light-on-surface-variant/80 shrink-0 w-11 sm:w-14">
                文件夹
              </dt>
              <dd className="text-light-on-surface-variant flex flex-wrap items-center gap-x-1.5">
                <span>{header.folderLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="text-light-secondary font-label text-[11.5px]">TLS 已加密</span>
              </dd>
            </div>
          )}
        </dl>
      )}
    </div>
  );
};
