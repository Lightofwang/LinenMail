import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  EmailAttachment,
  EmailItem,
  EmailSummaryRecord,
  EmailTranslationRecord,
  ImapFolderItem,
  LlmProfile,
  TranslationTargetLang,
  TranslationTargetPreference,
} from '../types/mail';
import {
  detectDefaultTargetLang,
  getLangLabel,
  translateEmailUnified,
  TranslationError,
} from '../utils/aiClient';
import { formatEmailFullTime, formatEmailShortTime } from '../utils/dateFormat';
import {
  buildSingleSummaryDescriptor,
  EmailSummaryError,
  summarizeEmailUnified,
} from '../utils/emailSummary';
import { EmailThreadGroup, isEmailSentBySelf } from '../utils/emailThreading';
import { resolveDisplayEmailHeader } from '../utils/mailHeaderDisplay';
import { getCleanEmailPreview } from '../utils/textClean';
import { Avatar } from './Avatar';
import { EmailBodyRenderer } from './EmailBodyRenderer';
import { EmailHeaderMetadataLines } from './EmailHeaderDetailsPanel';
import { EmailSummaryCard, EmailSummaryErrorState } from './EmailSummaryCard';
import { HighlightText } from './HighlightText';

interface ThreadConversationReaderProps {
  thread: EmailThreadGroup;
  expandedMap: Record<string, boolean>;
  onToggleExpand: (emailId: string) => void;
  ownEmailsLower: Set<string>;
  imapFolders: ImapFolderItem[];
  minimalReading?: boolean;
  userName: string;
  userEmail: string;
  accountEmailById: Map<string, string>;
  searchTerms: string[];
  activeLlm: LlmProfile | null;
  translationTargetLang: TranslationTargetPreference;
  onReplyMessage: (mail: EmailItem, mode: 'reply' | 'reply-all') => void;
  onForwardMessage: (mail: EmailItem) => void;
  canReplyAll: (mail: EmailItem) => boolean;
  onToggleStar: (id: string) => void;
  onDownloadAttachment: (email: EmailItem, att: EmailAttachment) => Promise<string>;
  onShowNotice: (msg: string) => void;
  onFetchEmailHtml?: (emailId: string) => Promise<string | null>;
  onOpenAiSettings?: () => void;
  getFolderLabel?: (mail: EmailItem) => string | null;
}

interface CardTranslationState {
  translating: boolean;
  showTranslation: boolean;
  record: EmailTranslationRecord | null;
  fromCache: boolean;
  error: { message: string; code: 'NO_AI_KEY' | 'TRANSLATE_FAILED' } | null;
}

interface CardSummaryState {
  loading: boolean;
  open: boolean;
  record: EmailSummaryRecord | null;
  fromCache: boolean;
  contentHash: string;
  error: EmailSummaryErrorState | null;
}

export const ThreadConversationReader: React.FC<ThreadConversationReaderProps> = ({
  thread,
  expandedMap,
  onToggleExpand,
  ownEmailsLower,
  imapFolders,
  userName,
  userEmail,
  accountEmailById,
  searchTerms,
  activeLlm,
  translationTargetLang,
  onReplyMessage,
  onForwardMessage,
  canReplyAll,
  onToggleStar,
  onDownloadAttachment,
  onShowNotice,
  onFetchEmailHtml,
  onOpenAiSettings,
  getFolderLabel,
}) => {
  const sentFolderIds = useMemo(() => {
    const set = new Set<string>(['sent']);
    for (const f of imapFolders) {
      if (f.kind === 'sent') set.add(f.folderKey);
    }
    return set;
  }, [imapFolders]);

  const [loadingHtmlIds, setLoadingHtmlIds] = useState<Record<string, boolean>>({});
  const fetchedHtmlIdsRef = useRef<Set<string>>(new Set());
  const [translationsById, setTranslationsById] = useState<Record<string, CardTranslationState>>(
    {}
  );
  const [summariesById, setSummariesById] = useState<Record<string, CardSummaryState>>({});
  const activeThreadIdRef = useRef<string>(thread.threadId);
  const summaryReqSeqByIdRef = useRef<Record<string, number>>({});
  const [headerDetailsById, setHeaderDetailsById] = useState<Record<string, boolean>>({});
  const latestCardRef = useRef<HTMLElement>(null);
  const prevCountRef = useRef<number>(thread.messages.length);
  const prevThreadIdRef = useRef<string>(thread.threadId);

  const orderedMessages = useMemo(
    () => [...thread.messages].reverse(),
    [thread.messages]
  );

  // Reset per-card transient panels when switching threads & invalidate in-flight summary requests
  useEffect(() => {
    activeThreadIdRef.current = thread.threadId;
    summaryReqSeqByIdRef.current = {};
    setHeaderDetailsById({});
    setSummariesById({});
  }, [thread.threadId]);

  // Smoothly bring newly appended reply into view at top when user sends a quick reply in-thread
  useEffect(() => {
    if (
      prevThreadIdRef.current === thread.threadId &&
      thread.messages.length > prevCountRef.current
    ) {
      latestCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    prevThreadIdRef.current = thread.threadId;
    prevCountRef.current = thread.messages.length;
  }, [thread.threadId, thread.messages.length]);

  // Lazily fetch HTML bodies for expanded IMAP messages whose HTML hasn't been hydrated yet
  useEffect(() => {
    if (!onFetchEmailHtml) return;
    for (const msg of thread.messages) {
      const isExpanded = Boolean(expandedMap[msg.id]);
      if (
        isExpanded &&
        msg.bodyHtml === null &&
        msg.remoteUid &&
        !fetchedHtmlIdsRef.current.has(msg.id)
      ) {
        fetchedHtmlIdsRef.current.add(msg.id);
        setLoadingHtmlIds((prev) => ({ ...prev, [msg.id]: true }));
        void onFetchEmailHtml(msg.id).finally(() => {
          setLoadingHtmlIds((prev) => {
            const next = { ...prev };
            delete next[msg.id];
            return next;
          });
        });
      }
    }
  }, [thread.messages, expandedMap, onFetchEmailHtml]);

  const handleToggleCardTranslate = async (msg: EmailItem) => {
    const existing = translationsById[msg.id];
    if (existing?.translating) return;

    if (existing?.showTranslation && existing.record) {
      setTranslationsById((prev) => ({
        ...prev,
        [msg.id]: { ...existing, showTranslation: false },
      }));
      return;
    }

    if (existing?.record) {
      setTranslationsById((prev) => ({
        ...prev,
        [msg.id]: { ...existing, showTranslation: true, error: null },
      }));
      return;
    }

    const targetLang: TranslationTargetLang = detectDefaultTargetLang(msg, translationTargetLang);
    setTranslationsById((prev) => ({
      ...prev,
      [msg.id]: {
        translating: true,
        showTranslation: false,
        record: null,
        fromCache: false,
        error: null,
      },
    }));

    try {
      const res = await translateEmailUnified({
        email: msg,
        targetLang,
        llmProfile: activeLlm,
        forceRefresh: false,
      });
      setTranslationsById((prev) => ({
        ...prev,
        [msg.id]: {
          translating: false,
          showTranslation: true,
          record: res.record,
          fromCache: res.fromCache,
          error: null,
        },
      }));
    } catch (err) {
      if (err instanceof TranslationError) {
        setTranslationsById((prev) => ({
          ...prev,
          [msg.id]: {
            translating: false,
            showTranslation: false,
            record: null,
            fromCache: false,
            error: { message: err.message, code: err.code },
          },
        }));
      } else {
        setTranslationsById((prev) => ({
          ...prev,
          [msg.id]: {
            translating: false,
            showTranslation: false,
            record: null,
            fromCache: false,
            error: {
              message: err instanceof Error ? err.message : String(err),
              code: 'TRANSLATE_FAILED',
            },
          },
        }));
      }
    }
  };

  const runCardSummary = async (msg: EmailItem, forceRefresh: boolean) => {
    const descriptor = buildSingleSummaryDescriptor(msg);
    const threadSnapshot = thread.threadId;
    const reqSeq = (summaryReqSeqByIdRef.current[msg.id] || 0) + 1;
    summaryReqSeqByIdRef.current[msg.id] = reqSeq;

    if (descriptor.isTooShort) {
      setSummariesById((prev) => ({
        ...prev,
        [msg.id]: {
          loading: false,
          open: true,
          record: prev[msg.id]?.record || null,
          fromCache: false,
          contentHash: descriptor.contentHash,
          error: { message: '邮件正文过短或仅含图片，无需提炼', code: 'TOO_SHORT' },
        },
      }));
      return;
    }

    setSummariesById((prev) => ({
      ...prev,
      [msg.id]: {
        loading: true,
        open: true,
        record: prev[msg.id]?.record || null,
        fromCache: prev[msg.id]?.fromCache || false,
        contentHash: descriptor.contentHash,
        error: null,
      },
    }));

    try {
      const res = await summarizeEmailUnified({
        email: msg,
        llmProfile: activeLlm,
        forceRefresh,
      });
      if (
        activeThreadIdRef.current !== threadSnapshot ||
        summaryReqSeqByIdRef.current[msg.id] !== reqSeq
      ) {
        return;
      }
      setSummariesById((prev) => ({
        ...prev,
        [msg.id]: {
          loading: false,
          open: true,
          record: res.record,
          fromCache: res.fromCache,
          contentHash: res.record.contentHash,
          error: null,
        },
      }));
    } catch (err) {
      if (
        activeThreadIdRef.current !== threadSnapshot ||
        summaryReqSeqByIdRef.current[msg.id] !== reqSeq
      ) {
        return;
      }
      const errorState: EmailSummaryErrorState =
        err instanceof EmailSummaryError
          ? { message: err.message, code: err.code }
          : {
              message: err instanceof Error ? err.message : String(err),
              code: 'SUMMARY_FAILED',
            };
      setSummariesById((prev) => ({
        ...prev,
        [msg.id]: {
          loading: false,
          open: true,
          record: prev[msg.id]?.record || null,
          fromCache: false,
          contentHash: descriptor.contentHash,
          error: errorState,
        },
      }));
    }
  };

  const handleToggleCardSummary = (msg: EmailItem) => {
    const existing = summariesById[msg.id];
    if (existing?.loading) return;
    const descriptor = buildSingleSummaryDescriptor(msg);

    if (existing?.open && (existing.record || existing.error)) {
      setSummariesById((prev) => ({
        ...prev,
        [msg.id]: { ...existing, open: false, error: null },
      }));
      return;
    }

    if (existing?.record && existing.contentHash === descriptor.contentHash) {
      setSummariesById((prev) => ({
        ...prev,
        [msg.id]: { ...existing, open: true, error: null },
      }));
      return;
    }

    void runCardSummary(msg, false);
  };

  return (
    <div className="flex flex-col gap-3" aria-label="会话往来时间线">
      {orderedMessages.map((msg, idx) => {
        const isLatest = msg.id === thread.latestMessage.id;
        const chronologicalIndex = thread.messages.length - idx;
        const isExpanded = Boolean(expandedMap[msg.id]);
        const sentBySelf = isEmailSentBySelf(msg, ownEmailsLower, sentFolderIds);
        const mailAttachments =
          msg.attachments && msg.attachments.length > 0
            ? msg.attachments
            : msg.attachment
            ? [msg.attachment]
            : [];
        const hasAtt = mailAttachments.length > 0;
        const trState = translationsById[msg.id];
        const showTr = Boolean(trState?.showTranslation && trState?.record);
        const sumState = summariesById[msg.id];
        const showSum = Boolean(sumState && (sumState.open || sumState.loading || sumState.error));
        const mailAccEmail = (msg.accountId && accountEmailById.get(msg.accountId)) || userEmail;
        const folderLabel =
          getFolderLabel?.(msg) || (sentBySelf ? '已发送' : '收件箱');
        const resolvedHeader = resolveDisplayEmailHeader(msg, {
          ownEmailsLower,
          userName,
          fallbackMailboxEmail: mailAccEmail,
          isSentFolder: sentBySelf,
          folderLabel,
        });
        const displaySender = resolvedHeader.fromName;
        const fullTimeLabel = formatEmailFullTime(msg.timestampMs, msg.fullTime);

        if (!isExpanded) {
          return (
            <button
              key={msg.id}
              type="button"
              onClick={() => onToggleExpand(msg.id)}
              aria-expanded={false}
              className="w-full text-left flex items-center gap-3 px-3.5 py-2.5 md:px-4 md:py-3 rounded-xl bg-light-surface-container-low/70 hover:bg-light-surface-container-low border border-light-outline-variant/25 transition-colors duration-state-change cursor-pointer group"
            >
              <Avatar src={msg.avatarImg} initials={msg.initials} alt={displaySender} size="sm" />
              <div className="flex-1 min-w-0 flex items-center gap-2">
                <span className="font-title text-title-sm text-light-on-surface truncate shrink-0 max-w-[140px] sm:max-w-[180px]">
                  <HighlightText text={displaySender} terms={searchTerms} />
                </span>
                {resolvedHeader.isSentByMe && (
                  <span className="px-1.5 py-0.5 rounded bg-light-primary/10 text-light-primary font-label text-[10px] leading-none shrink-0">
                    我发出
                  </span>
                )}
                <span className="font-body text-body-sm text-light-on-surface-variant truncate min-w-0 flex-1">
                  <HighlightText text={getCleanEmailPreview(msg)} terms={searchTerms} />
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {hasAtt && (
                  <span
                    className="material-symbols-outlined text-body-md text-light-on-surface-variant"
                    aria-label="含附件"
                  >
                    attach_file
                  </span>
                )}
                {msg.starred && (
                  <span
                    className="material-symbols-outlined material-symbols-filled text-body-md text-light-primary"
                    aria-label="已标星"
                  >
                    star
                  </span>
                )}
                <time className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                  {formatEmailShortTime(msg.timestampMs, msg.time)}
                </time>
                <span
                  className="material-symbols-outlined text-title-md text-light-on-surface-variant/75 group-hover:text-light-on-surface transition-colors"
                  aria-hidden="true"
                >
                  expand_more
                </span>
              </div>
            </button>
          );
        }

        return (
          <article
            key={msg.id}
            ref={isLatest ? latestCardRef : undefined}
            aria-label={isLatest ? '最新往来邮件' : `第 ${chronologicalIndex} 封往来邮件`}
            className={`rounded-xl bg-light-surface-container-lowest border transition-colors ${
              isLatest
                ? 'border-light-primary/25 shadow-[0_8px_28px_-10px_rgba(35,25,20,0.08)]'
                : 'border-light-outline-variant/30 shadow-[0_4px_16px_-8px_rgba(35,25,20,0.05)]'
            }`}
          >
            {/* Card Header (click to collapse) */}
            <div
              role="button"
              tabIndex={0}
              aria-expanded={true}
              onClick={() => onToggleExpand(msg.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onToggleExpand(msg.id);
                }
              }}
              className="flex flex-col gap-2 px-4 py-3 md:px-5 md:py-4 border-b border-light-surface-container-high/70 cursor-pointer hover:bg-light-surface-container-low/35 rounded-t-xl transition-colors"
            >
              <EmailHeaderMetadataLines
                avatar={
                  <Avatar
                    src={msg.avatarImg}
                    initials={msg.initials}
                    alt={displaySender}
                    size="compact"
                  />
                }
                header={resolvedHeader}
                fullTimeLabel={fullTimeLabel}
                expanded={Boolean(headerDetailsById[msg.id])}
                onToggleExpanded={(e) => {
                  e.stopPropagation();
                  setHeaderDetailsById((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }));
                }}
                searchTerms={searchTerms}
                showSelfBadge={true}
                trailingActions={
                  <div
                    className="flex items-center gap-0.5 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleCardSummary(msg)}
                      disabled={sumState?.loading}
                      title={showSum ? '收起此封提炼' : 'AI 3 行提炼此封邮件'}
                      aria-label={showSum ? '收起此封提炼' : 'AI 3 行提炼此封邮件'}
                      className={`linen-touch-compact inline-flex items-center justify-center w-7 h-7 rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                        showSum
                          ? 'bg-light-primary/14 text-light-primary'
                          : 'text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-primary'
                      }`}
                    >
                      <span
                        className={`material-symbols-outlined text-title-md ${
                          sumState?.loading ? 'animate-spin' : ''
                        }`}
                        aria-hidden="true"
                      >
                        {sumState?.loading ? 'progress_activity' : 'summarize'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleToggleCardTranslate(msg)}
                      disabled={trState?.translating}
                      title={showTr ? '查看原文' : '翻译此封邮件'}
                      aria-label={showTr ? '查看原文' : '翻译此封邮件'}
                      className={`linen-touch-compact hidden sm:inline-flex items-center justify-center w-7 h-7 rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                        showTr
                          ? 'bg-light-secondary-container text-light-on-secondary-container'
                          : 'text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface'
                      }`}
                    >
                      <span
                        className={`material-symbols-outlined text-title-md ${
                          trState?.translating ? 'animate-spin' : ''
                        }`}
                        aria-hidden="true"
                      >
                        {trState?.translating ? 'progress_activity' : 'translate'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onReplyMessage(msg, 'reply')}
                      title="回复此封"
                      aria-label="回复此封"
                      className="linen-touch-compact hidden sm:inline-flex items-center justify-center w-7 h-7 rounded-full text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-primary transition-colors cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                        reply
                      </span>
                    </button>

                    {canReplyAll(msg) && (
                      <button
                        type="button"
                        onClick={() => onReplyMessage(msg, 'reply-all')}
                        title="回复全部"
                        aria-label="回复全部"
                        className="linen-touch-compact hidden sm:inline-flex items-center justify-center w-7 h-7 rounded-full text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-primary transition-colors cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                          reply_all
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onForwardMessage(msg)}
                      title="转发此封"
                      aria-label="转发此封"
                      className="linen-touch-compact hidden sm:inline-flex items-center justify-center w-7 h-7 rounded-full text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                        forward
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleStar(msg.id)}
                      title={msg.starred ? '取消标星' : '标星此封'}
                      aria-label={msg.starred ? '取消标星' : '标星此封'}
                      className={`linen-touch-compact hidden sm:inline-flex items-center justify-center w-7 h-7 rounded-full hover:bg-light-surface-container transition-colors cursor-pointer ${
                        msg.starred ? 'text-light-primary' : 'text-light-on-surface-variant'
                      }`}
                    >
                      <span
                        className={`material-symbols-outlined text-title-md ${
                          msg.starred ? 'material-symbols-filled' : ''
                        }`}
                        aria-hidden="true"
                      >
                        star
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleExpand(msg.id)}
                      title="折叠此封"
                      aria-label="折叠此封"
                      className="linen-touch-compact hidden sm:inline-flex items-center justify-center w-7 h-7 rounded-full text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                        expand_less
                      </span>
                    </button>
                  </div>
                }
              />

              {/* Mobile compact per-message action bar (< sm) so Row 1 never cramps on 360px */}
              <div
                className="flex sm:hidden items-center justify-end gap-1 pt-1.5 border-t border-light-outline-variant/15"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => void handleToggleCardTranslate(msg)}
                  disabled={trState?.translating}
                  title={showTr ? '查看原文' : '翻译此封邮件'}
                  aria-label={showTr ? '查看原文' : '翻译此封邮件'}
                  className={`linen-touch-compact inline-flex items-center justify-center w-7 h-7 rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                    showTr
                      ? 'bg-light-secondary-container text-light-on-secondary-container'
                      : 'text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface'
                  }`}
                >
                  <span
                    className={`material-symbols-outlined text-title-md ${
                      trState?.translating ? 'animate-spin' : ''
                    }`}
                    aria-hidden="true"
                  >
                    {trState?.translating ? 'progress_activity' : 'translate'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onReplyMessage(msg, 'reply')}
                  title="回复此封"
                  aria-label="回复此封"
                  className="linen-touch-compact inline-flex items-center justify-center w-7 h-7 rounded-full text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-primary transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    reply
                  </span>
                </button>

                {canReplyAll(msg) && (
                  <button
                    type="button"
                    onClick={() => onReplyMessage(msg, 'reply-all')}
                    title="回复全部"
                    aria-label="回复全部"
                    className="linen-touch-compact inline-flex items-center justify-center w-7 h-7 rounded-full text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-primary transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                      reply_all
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onForwardMessage(msg)}
                  title="转发此封"
                  aria-label="转发此封"
                  className="linen-touch-compact inline-flex items-center justify-center w-7 h-7 rounded-full text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    forward
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleStar(msg.id)}
                  title={msg.starred ? '取消标星' : '标星此封'}
                  aria-label={msg.starred ? '取消标星' : '标星此封'}
                  className={`linen-touch-compact inline-flex items-center justify-center w-7 h-7 rounded-full hover:bg-light-surface-container transition-colors cursor-pointer ${
                    msg.starred ? 'text-light-primary' : 'text-light-on-surface-variant'
                  }`}
                >
                  <span
                    className={`material-symbols-outlined text-title-md ${
                      msg.starred ? 'material-symbols-filled' : ''
                    }`}
                    aria-hidden="true"
                  >
                    star
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleExpand(msg.id)}
                  title="折叠此封"
                  aria-label="折叠此封"
                  className="linen-touch-compact inline-flex items-center justify-center w-7 h-7 rounded-full text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    expand_less
                  </span>
                </button>
              </div>
            </div>

            {/* Card Body */}
            <div className="px-4 py-4 md:px-6 md:py-5 flex flex-col gap-4">
              {showSum && sumState && (
                <EmailSummaryCard
                  scope="single"
                  compact
                  record={sumState.record}
                  fromCache={sumState.fromCache}
                  loading={sumState.loading}
                  error={sumState.error}
                  onRefresh={() => void runCardSummary(msg, true)}
                  onClose={() =>
                    setSummariesById((prev) => ({
                      ...prev,
                      [msg.id]: { ...sumState, open: false, error: null },
                    }))
                  }
                  onOpenAiSettings={onOpenAiSettings}
                  onShowNotice={onShowNotice}
                />
              )}

              {showTr && trState?.record && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-light-surface-container-low/80 border border-light-outline-variant/25 text-body-sm text-light-on-surface-variant">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-label text-label-sm text-light-secondary">译文</span>
                    <span aria-hidden="true">·</span>
                    <span>{getLangLabel(trState.record.targetLang)}</span>
                    {trState.fromCache && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>本地缓存</span>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleCardTranslate(msg)}
                    className="font-label text-label-sm text-light-primary hover:underline cursor-pointer"
                  >
                    查看原文
                  </button>
                </div>
              )}

              {trState?.error && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-light-error-container/55 text-light-on-error-container text-body-sm">
                  <span>{trState.error.message}</span>
                  {trState.error.code === 'NO_AI_KEY' && onOpenAiSettings && (
                    <button
                      type="button"
                      onClick={onOpenAiSettings}
                      className="px-2.5 py-0.5 rounded-full bg-light-primary text-light-on-primary font-label text-label-sm cursor-pointer"
                    >
                      去配置 AI
                    </button>
                  )}
                </div>
              )}

              <EmailBodyRenderer
                emailId={
                  showTr && trState?.record
                    ? `${msg.id}-tr-${trState.record.targetLang}-${trState.record.engine}`
                    : msg.id
                }
                subject={showTr && trState?.record ? trState.record.subject : msg.subject}
                paragraphs={showTr && trState?.record ? trState.record.paragraphs : msg.paragraphs}
                bodyHtml={msg.bodyHtml}
                isTranslated={showTr}
                loadingHtml={Boolean(loadingHtmlIds[msg.id])}
                signoff={showTr ? '' : msg.signoff}
                highlightTerms={searchTerms}
              />

              {hasAtt && (
                <div className="pt-4 border-t border-light-outline-variant/25 flex flex-col gap-2">
                  <div className="flex items-center gap-1.5 font-label text-label-sm text-light-on-surface-variant tabular-nums">
                    <span>附件</span>
                    <span aria-hidden="true">·</span>
                    <span>{mailAttachments.length} 个</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {mailAttachments.map((att, attIdx) => (
                      <button
                        key={att.id || `${att.name}-${attIdx}`}
                        type="button"
                        onClick={async () => {
                          const notice = await onDownloadAttachment(msg, att);
                          onShowNotice(notice);
                        }}
                        className="inline-flex items-center gap-2 px-3 py-2 rounded-md bg-light-surface-container-low/80 hover:bg-light-surface-container border border-light-outline-variant/25 transition-colors text-light-on-surface cursor-pointer text-left"
                      >
                        <span
                          className="material-symbols-outlined text-title-md text-light-primary shrink-0"
                          aria-hidden="true"
                        >
                          description
                        </span>
                        <div className="flex flex-col min-w-0">
                          <span className="font-label text-label-sm text-light-on-surface truncate max-w-[220px]">
                            <HighlightText text={att.name} terms={searchTerms} />
                          </span>
                          <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                            {att.size}
                          </span>
                        </div>
                        <span
                          className="material-symbols-outlined text-body-lg text-light-on-surface-variant ml-1 shrink-0"
                          aria-hidden="true"
                        >
                          download
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
};
