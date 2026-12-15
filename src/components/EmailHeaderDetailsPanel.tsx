import React from 'react';
import { ResolvedEmailHeaderDisplay } from '../utils/mailHeaderDisplay';
import { HighlightText } from './HighlightText';

interface EmailHeaderDetailsPanelProps {
  header: ResolvedEmailHeaderDisplay;
  fullTimeLabel: string;
  minimalReading: boolean;
  expanded: boolean;
  onToggleExpanded: (e: React.MouseEvent) => void;
  searchTerms?: string[];
  showSelfBadge?: boolean;
}

export const EmailHeaderMetadataLines: React.FC<EmailHeaderDetailsPanelProps> = ({
  header,
  fullTimeLabel,
  minimalReading,
  expanded,
  onToggleExpanded,
  searchTerms = [],
  showSelfBadge = false,
}) => {
  const canToggleDetails =
    header.ccList.length > 0 || header.toList.length > 1 || minimalReading;

  const compactToDisplay =
    minimalReading && header.toList.length > 1
      ? `${header.toList[0]} 等 ${header.toList.length} 人`
      : header.toDisplay;

  const minimalCcBadgeLabel =
    header.ccList.length === 1
      ? `抄送 ${header.ccList[0]}`
      : `抄送 ${header.ccList.length} 人`;

  return (
    <div className="flex flex-col gap-0.5 min-w-0 flex-1">
      {/* Row 1: Unambiguous real From */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
        <span className="font-title text-title-md text-light-on-surface break-words">
          <HighlightText text={header.fromName} terms={searchTerms} />
        </span>
        {showSelfBadge && header.isSentByMe && (
          <span className="px-1.5 py-0.5 rounded bg-light-primary/10 text-light-primary font-label text-[10px] leading-none shrink-0">
            我发出
          </span>
        )}
        {header.showFromEmail && (
          <span className="font-body text-body-sm text-light-on-surface-variant break-all sm:break-words">
            &lt;<HighlightText text={header.fromEmail} terms={searchTerms} />&gt;
          </span>
        )}
      </div>

      {/* Row 2: Real To + folder tag + minimal-mode CC chip + expand/collapse button */}
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 min-w-0 font-body text-body-sm text-light-on-surface-variant">
        <span className="break-words min-w-0">
          发送至 <HighlightText text={compactToDisplay} terms={searchTerms} />
        </span>

        {header.folderLabel && (
          <>
            <span aria-hidden="true">·</span>
            <span className="shrink-0">{header.folderLabel}</span>
          </>
        )}

        {minimalReading && header.ccList.length > 0 && (
          <button
            type="button"
            onClick={onToggleExpanded}
            aria-expanded={expanded}
            className="linen-touch-compact inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface-variant hover:text-light-on-surface font-label text-label-sm max-w-full transition-colors cursor-pointer"
          >
            <span className="truncate max-w-[200px] sm:max-w-[260px]">
              <HighlightText text={minimalCcBadgeLabel} terms={searchTerms} />
            </span>
            <span className="material-symbols-outlined text-[15px] shrink-0" aria-hidden="true">
              {expanded ? 'expand_less' : 'expand_more'}
            </span>
          </button>
        )}

        {canToggleDetails && !(minimalReading && header.ccList.length > 0) && (
          <button
            type="button"
            onClick={onToggleExpanded}
            aria-expanded={expanded}
            className="linen-touch-compact inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface font-label text-label-sm shrink-0 transition-colors cursor-pointer"
          >
            <span>{expanded ? '收起' : '详情'}</span>
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              {expanded ? 'expand_less' : 'expand_more'}
            </span>
          </button>
        )}
      </div>

      {/* Row 3 (Non-minimal mode): Dedicated readable CC line */}
      {!minimalReading && header.ccDisplay && !expanded && (
        <div className="font-body text-body-sm text-light-on-surface-variant break-words leading-snug">
          <span className="font-label text-label-sm text-light-on-surface-variant/85 mr-1">
            抄送：
          </span>
          <HighlightText text={header.ccDisplay} terms={searchTerms} />
        </div>
      )}

      {/* Expandable Full Header Details Card */}
      {expanded && (
        <dl className="mt-2 rounded-lg bg-light-surface-container-low/75 px-3 py-2.5 text-body-sm flex flex-col gap-1.5 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-2 min-w-0">
            <dt className="font-label text-label-sm text-light-on-surface-variant/85 shrink-0 sm:w-14">
              发件人
            </dt>
            <dd className="text-light-on-surface break-words min-w-0 flex-1">
              <HighlightText text={header.fromName} terms={searchTerms} />
              {header.showFromEmail && (
                <span className="text-light-on-surface-variant ml-1 break-all sm:break-words">
                  &lt;<HighlightText text={header.fromEmail} terms={searchTerms} />&gt;
                </span>
              )}
            </dd>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-2 min-w-0">
            <dt className="font-label text-label-sm text-light-on-surface-variant/85 shrink-0 sm:w-14">
              收件人
            </dt>
            <dd className="text-light-on-surface break-words min-w-0 flex-1">
              <HighlightText text={header.toDisplay} terms={searchTerms} />
            </dd>
          </div>

          {header.ccDisplay && (
            <div className="flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-2 min-w-0">
              <dt className="font-label text-label-sm text-light-on-surface-variant/85 shrink-0 sm:w-14">
                抄送
              </dt>
              <dd className="text-light-on-surface break-words min-w-0 flex-1">
                <HighlightText text={header.ccDisplay} terms={searchTerms} />
              </dd>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-2 min-w-0">
            <dt className="font-label text-label-sm text-light-on-surface-variant/85 shrink-0 sm:w-14">
              时间
            </dt>
            <dd className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
              {fullTimeLabel}
            </dd>
          </div>

          {header.folderLabel && (
            <div className="flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-2 min-w-0">
              <dt className="font-label text-label-sm text-light-on-surface-variant/85 shrink-0 sm:w-14">
                文件夹
              </dt>
              <dd className="text-light-on-surface-variant flex flex-wrap items-center gap-x-1.5">
                <span>{header.folderLabel}</span>
                {!minimalReading && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-light-secondary font-label text-label-sm">TLS 已加密</span>
                  </>
                )}
              </dd>
            </div>
          )}
        </dl>
      )}
    </div>
  );
};
