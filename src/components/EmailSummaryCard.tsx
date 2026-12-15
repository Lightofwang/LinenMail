import React, { useEffect, useRef, useState } from 'react';
import { EmailSummaryRecord } from '../types/mail';
import { EmailSummaryErrorCode, formatSummaryForCopy } from '../utils/emailSummary';

export interface EmailSummaryErrorState {
  message: string;
  code: EmailSummaryErrorCode;
}

interface EmailSummaryCardProps {
  scope: 'single' | 'thread';
  record: EmailSummaryRecord | null;
  fromCache: boolean;
  loading: boolean;
  error: EmailSummaryErrorState | null;
  compact?: boolean;
  onRefresh: () => void;
  onClose: () => void;
  onOpenAiSettings?: () => void;
  onShowNotice?: (msg: string) => void;
}

export const EmailSummaryCard: React.FC<EmailSummaryCardProps> = ({
  scope,
  record,
  fromCache,
  loading,
  error,
  compact = false,
  onRefresh,
  onClose,
  onOpenAiSettings,
  onShowNotice,
}) => {
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    if (!record) return;
    const text = formatSummaryForCopy(record);
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      onShowNotice?.('已复制 3 行要点');
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      onShowNotice?.('复制失败，请手动选中复制');
    }
  };

  if (error) {
    const isTooShort = error.code === 'TOO_SHORT';
    return (
      <div
        role="status"
        className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl px-4 py-2.5 ${
          isTooShort
            ? 'bg-light-surface-container-low/85 border border-light-outline-variant/30 text-light-on-surface-variant'
            : 'bg-light-error-container/55 text-light-on-error-container'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span className="material-symbols-outlined text-title-md shrink-0" aria-hidden="true">
            {isTooShort ? 'info' : 'error_outline'}
          </span>
          <span className="font-body text-body-sm break-words">{error.message}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {error.code === 'NO_AI_KEY' && onOpenAiSettings && (
            <button
              type="button"
              onClick={onOpenAiSettings}
              className="linen-touch-compact px-3 py-1 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-sm whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              前往配置 AI 大模型
            </button>
          )}
          {error.code === 'SUMMARY_FAILED' && (
            <button
              type="button"
              disabled={loading}
              onClick={onRefresh}
              className="linen-touch-compact px-3 py-1 rounded-full bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container font-label text-label-sm whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60"
            >
              重试
            </button>
          )}
          <button
            type="button"
            aria-label="关闭提炼提示"
            onClick={onClose}
            className="linen-touch-compact w-7 h-7 rounded-full inline-flex items-center justify-center hover:bg-light-surface-container-lowest/60 cursor-pointer"
          >
            <span className="material-symbols-outlined text-body-md" aria-hidden="true">
              close
            </span>
          </button>
        </div>
      </div>
    );
  }

  if (loading && !record) {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`rounded-xl bg-light-surface-container-low/85 border border-light-primary/15 ${
          compact ? 'px-3.5 py-2.5' : 'px-4 py-3'
        } flex items-center justify-between gap-3`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="material-symbols-outlined text-title-md text-light-primary animate-spin shrink-0"
            aria-hidden="true"
          >
            progress_activity
          </span>
          <span className="font-body text-body-sm text-light-on-surface-variant truncate">
            {scope === 'thread'
              ? '正在通读整串往来并提炼 3 行要点（结论 / 待办 / 截止时间）...'
              : '正在提炼邮件 3 行要点（结论 / 待办 / 截止时间）...'}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="收起提炼"
          className="linen-touch-compact px-2 py-0.5 rounded-md text-light-on-surface-variant hover:bg-light-surface-container font-label text-label-sm whitespace-nowrap shrink-0 cursor-pointer"
        >
          收起
        </button>
      </div>
    );
  }

  if (!record) return null;

  const titleText = scope === 'thread' ? 'AI 整串 3 行提炼' : 'AI 3 行提炼';
  const hasActions = record.actionItems.length > 0;
  const hasDeadline = Boolean(record.deadline && record.deadline.trim().length > 0);

  return (
    <section
      aria-label={titleText}
      className={`rounded-xl bg-light-surface-container-low/85 border border-light-primary/15 ${
        compact ? 'px-3.5 py-2.5' : 'px-4 py-3'
      } flex flex-col gap-2.5`}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-light-outline-variant/20">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span
            className="material-symbols-outlined text-title-md text-light-primary shrink-0"
            aria-hidden="true"
          >
            summarize
          </span>
          <span className="font-title text-title-sm text-light-on-surface">{titleText}</span>
          {record.providerLabel && (
            <span className="font-label text-label-sm text-light-on-surface-variant/85 truncate max-w-[200px]">
              · {record.providerLabel}
              {fromCache ? ' · 已缓存' : ''}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopy()}
            title="复制 3 行要点"
            className="linen-touch-compact inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface font-label text-label-sm whitespace-nowrap transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-body-md" aria-hidden="true">
              {copied ? 'check' : 'content_copy'}
            </span>
            <span>{copied ? '已复制' : '复制'}</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            title="跳过缓存重新提炼"
            className="linen-touch-compact inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface font-label text-label-sm whitespace-nowrap transition-colors cursor-pointer disabled:opacity-60"
          >
            <span
              className={`material-symbols-outlined text-body-md ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            >
              refresh
            </span>
            <span className="hidden sm:inline">{loading ? '提炼中...' : '重新提炼'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            title="收起提炼卡片"
            aria-label="收起提炼卡片"
            className="linen-touch-compact w-6 h-6 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-body-md" aria-hidden="true">
              close
            </span>
          </button>
        </div>
      </div>

      {/* Strict 3-Line Structured Points (Plain Text Only, Zero Raw HTML) */}
      <div className="flex flex-col gap-2 font-body text-body-sm leading-relaxed text-light-on-surface">
        {/* Line 1: Conclusion */}
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="shrink-0 mt-0.5 px-1.5 py-0.5 rounded bg-light-primary/12 text-light-primary font-label text-[11px] leading-none">
            结论
          </span>
          <p className="min-w-0 flex-1 break-words">{record.conclusion}</p>
        </div>

        {/* Line 2: Action Items */}
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="shrink-0 mt-0.5 px-1.5 py-0.5 rounded bg-light-secondary/12 text-light-secondary font-label text-[11px] leading-none">
            待办
          </span>
          {hasActions ? (
            record.actionItems.length === 1 ? (
              <p className="min-w-0 flex-1 break-words">{record.actionItems[0]}</p>
            ) : (
              <ul className="min-w-0 flex-1 flex flex-col gap-0.5">
                {record.actionItems.map((item, idx) => (
                  <li key={`${idx}-${item}`} className="break-words">
                    <span className="font-mono text-mono-sm text-light-secondary mr-1">
                      {idx + 1}.
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
            )
          ) : (
            <p className="min-w-0 flex-1 text-light-on-surface-variant/75">暂无明确待办</p>
          )}
        </div>

        {/* Line 3: Deadline */}
        <div className="flex items-start gap-2.5 min-w-0">
          <span
            className={`shrink-0 mt-0.5 px-1.5 py-0.5 rounded font-label text-[11px] leading-none ${
              hasDeadline
                ? 'bg-amber-500/15 text-amber-800'
                : 'bg-light-surface-container text-light-on-surface-variant'
            }`}
          >
            截止
          </span>
          {hasDeadline ? (
            <p className="min-w-0 flex-1 break-words font-medium text-amber-900">
              {record.deadline}
            </p>
          ) : (
            <p className="min-w-0 flex-1 text-light-on-surface-variant/75">未提及明确截止时间</p>
          )}
        </div>
      </div>
    </section>
  );
};
