import React, { useEffect, useMemo, useState } from 'react';
import { isSafeExternalUrl } from '../services/mailService';
import { SafeEmailHtml, SmartActionLinkButton } from '../utils/safeHtmlRenderer';
import { textContainsAnyTerm } from '../utils/searchHighlight';
import { cleanMailText, getCleanEmailParagraphs } from '../utils/textClean';
import { parseEmailThread, QuotedMessage } from '../utils/threadParser';
import { HighlightText } from './HighlightText';

interface EmailBodyRendererProps {
  emailId: string;
  subject: string;
  paragraphs: string[];
  bodyHtml?: string | null;
  isTranslated?: boolean;
  loadingHtml?: boolean;
  signoff?: string;
  highlightTerms?: string[];
}

const STANDALONE_URL_RE = /^[<(\[（【]?\s*(https?:\/\/[^\s<>()[\]]+)\s*[>)\]）】]?[。.,;；!?！？]?$/;
const INLINE_LINK_TOKEN_RE = /(<\s*https?:\/\/[^\s<>()]+\s*>|https?:\/\/[^\s<>()]+|mailto:[^\s<>()]+)/g;

function extractStandaloneUrl(rawText: string): string | null {
  const cleaned = cleanMailText(rawText).trim();
  const match = cleaned.match(STANDALONE_URL_RE);
  if (!match) return null;
  const url = match[1].replace(/[.,;!?]+$/, '');
  return isSafeExternalUrl(url) ? url : null;
}

function shouldRenderInlineAsButton(rawToken: string, cleanUrl: string): boolean {
  if (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://')) {
    return false;
  }
  const wrappedInAngleBrackets = rawToken.startsWith('<') && rawToken.endsWith('>');
  if (wrappedInAngleBrackets) return true;
  // Convert long tokenized/query URLs into neat inline action buttons
  return cleanUrl.length >= 48 && (cleanUrl.includes('?') || cleanUrl.split('/').length >= 4);
}

function renderSafeInlineLinks(
  rawText: string,
  contextHint?: string,
  highlightTerms?: string[]
): React.ReactNode {
  const text = cleanMailText(rawText);
  const parts = text.split(INLINE_LINK_TOKEN_RE);
  if (parts.length === 1) {
    return <HighlightText text={text} terms={highlightTerms} trackHit />;
  }
  const combinedHint = [contextHint, text].filter(Boolean).join(' ');

  return parts.map((part, idx) => {
    if (!part) return null;
    const isAngleWrapped = part.startsWith('<') && part.endsWith('>');
    const rawCandidate = isAngleWrapped ? part.slice(1, -1).trim() : part;
    const trimmedUrl = rawCandidate.replace(/[.,;!?。，；！？]+$/, '');
    const trailingPunct = rawCandidate.slice(trimmedUrl.length);

    if (isSafeExternalUrl(trimmedUrl)) {
      if (shouldRenderInlineAsButton(part, trimmedUrl)) {
        return (
          <React.Fragment key={idx}>
            <SmartActionLinkButton
              url={trimmedUrl}
              contextHint={combinedHint}
              inline
            />
            {trailingPunct}
          </React.Fragment>
        );
      }
      return (
        <React.Fragment key={idx}>
          <a
            href={trimmedUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={trimmedUrl}
            className="text-light-primary underline decoration-light-primary/40 hover:decoration-light-primary break-all"
          >
            <HighlightText text={trimmedUrl} terms={highlightTerms} trackHit />
          </a>
          {trailingPunct}
        </React.Fragment>
      );
    }
    return (
      <React.Fragment key={idx}>
        <HighlightText text={part} terms={highlightTerms} trackHit />
      </React.Fragment>
    );
  });
}

function renderPlainParagraph(
  rawText: string,
  idx: number,
  allParagraphs: string[],
  subjectHint?: string,
  highlightTerms?: string[]
): React.ReactNode {
  const standaloneUrl = extractStandaloneUrl(rawText);
  if (standaloneUrl) {
    const prev = idx > 0 ? allParagraphs[idx - 1] : '';
    const next = idx + 1 < allParagraphs.length ? allParagraphs[idx + 1] : '';
    const contextHint = [subjectHint, prev, next].filter(Boolean).join(' ');
    return (
      <SmartActionLinkButton
        key={idx}
        url={standaloneUrl}
        contextHint={contextHint}
      />
    );
  }
  const prev = idx > 0 ? allParagraphs[idx - 1] : '';
  return (
    <p key={idx}>
      {renderSafeInlineLinks(rawText, [subjectHint, prev].filter(Boolean).join(' '), highlightTerms)}
    </p>
  );
}

const SignatureBlock: React.FC<{
  lines: string[];
  compact?: boolean;
  highlightTerms?: string[];
}> = ({ lines, compact = false, highlightTerms }) => {
  if (lines.length === 0) return null;
  return (
    <div
      className={`border-l-2 border-light-outline-variant/50 pl-3.5 flex flex-col gap-0.5 text-light-on-surface-variant ${
        compact ? 'text-body-sm mt-1' : 'text-body-sm mt-2'
      }`}
    >
      {lines.map((line, i) => (
        <p
          key={i}
          className={`leading-snug ${
            i === 0 ? 'font-medium text-light-on-surface/85' : ''
          }`}
        >
          {renderSafeInlineLinks(line, undefined, highlightTerms)}
        </p>
      ))}
    </div>
  );
};

const QuotedMessageCard: React.FC<{
  message: QuotedMessage;
  index: number;
  defaultExpanded: boolean;
  highlightTerms?: string[];
}> = ({ message, index, defaultExpanded, highlightTerms }) => {
  const hasMatchInside = useMemo(() => {
    if (!highlightTerms || highlightTerms.length === 0) return false;
    const combined = [
      message.attribution || '',
      ...message.headers.map((h) => h.value),
      ...message.body,
      ...message.signature,
    ].join(' ');
    return textContainsAnyTerm(combined, highlightTerms);
  }, [message, highlightTerms]);

  const [expanded, setExpanded] = useState(defaultExpanded || hasMatchInside);

  useEffect(() => {
    if (hasMatchInside) {
      setExpanded(true);
    }
  }, [hasMatchInside]);

  const fromField = message.headers.find((h) => h.key === 'from');
  const dateField = message.headers.find((h) => h.key === 'date');
  const subjectField = message.headers.find((h) => h.key === 'subject');

  const isForward = message.kind === 'forwarded';

  return (
    <section
      aria-label={message.title}
      className="rounded-xl bg-light-surface-container-low/80 border-l-[3px] border-light-primary/65 overflow-hidden flex flex-col"
    >
      {/* Card Header Bar (Clickable to collapse/expand) */}
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between gap-gutter-md px-4 py-3 text-left hover:bg-light-surface-container/60 transition-colors duration-state-change cursor-pointer"
      >
        <div className="flex items-center gap-gutter-sm min-w-0">
          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-light-primary/12 text-light-primary shrink-0">
            <span className="material-symbols-outlined text-body-md" aria-hidden="true">
              {isForward ? 'forward' : 'format_quote'}
            </span>
          </span>
          <span className="font-label text-label-md text-light-primary shrink-0">
            {index > 0 ? `更早的${message.title}` : message.title}
          </span>
          {!expanded && (fromField || message.attribution) && (
            <span className="font-body text-body-sm text-light-on-surface-variant truncate">
              · {fromField ? fromField.value : message.attribution}
              {dateField ? ` (${dateField.value})` : ''}
            </span>
          )}
        </div>

        <span className="inline-flex items-center gap-1 font-label text-label-sm text-light-on-surface-variant shrink-0">
          <span>{expanded ? '收起' : '展开'}</span>
          <span
            className={`material-symbols-outlined text-title-md transition-transform duration-200 ${
              expanded ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          >
            expand_more
          </span>
        </span>
      </button>

      {expanded && (
        <div className="px-4 pb-4 pt-1 flex flex-col gap-3.5">
          {message.attribution && (
            <p className="font-body text-body-sm text-light-on-surface-variant">
              <HighlightText text={message.attribution} terms={highlightTerms} trackHit />
            </p>
          )}

          {message.headers.length > 0 && (
            <dl className="rounded-lg bg-light-surface-container-lowest/90 px-3.5 py-2.5 flex flex-col gap-1.5 border border-light-outline-variant/25">
              {message.headers.map((h, hIdx) => (
                <div
                  key={`${h.key}-${hIdx}`}
                  className="flex items-baseline gap-3 text-body-sm leading-snug"
                >
                  <dt className="w-16 shrink-0 font-label text-label-md text-light-on-surface-variant">
                    {h.label}
                  </dt>
                  <dd
                    className={`min-w-0 flex-1 break-words ${
                      h.key === 'date'
                        ? 'font-mono text-mono-sm text-light-on-surface-variant tabular-nums'
                        : h.key === 'from' || h.key === 'subject'
                        ? 'font-medium text-light-on-surface'
                        : 'text-light-on-surface/90'
                    }`}
                  >
                    <HighlightText text={h.value} terms={highlightTerms} trackHit />
                  </dd>
                </div>
              ))}
            </dl>
          )}

          {message.body.length > 0 ? (
            <div className="font-body text-body-md text-light-on-surface leading-relaxed flex flex-col gap-2.5 pt-0.5">
              {message.body.map((p, pIdx) =>
                renderPlainParagraph(p, pIdx, message.body, subjectField?.value, highlightTerms)
              )}
            </div>
          ) : (
            !subjectField && (
              <p className="font-body text-body-sm text-light-on-surface-variant italic">
                （原邮件无额外纯文本内容）
              </p>
            )
          )}

          {message.signature.length > 0 && (
            <SignatureBlock lines={message.signature} compact highlightTerms={highlightTerms} />
          )}
        </div>
      )}
    </section>
  );
};

export const EmailBodyRenderer: React.FC<EmailBodyRendererProps> = ({
  emailId,
  subject,
  paragraphs,
  bodyHtml,
  isTranslated = false,
  loadingHtml = false,
  signoff,
  highlightTerms,
}) => {
  const [preferPlain, setPreferPlain] = useState(false);

  useEffect(() => {
    setPreferPlain(false);
  }, [emailId]);

  const hasRichHtml = Boolean(!isTranslated && bodyHtml && bodyHtml.trim().length > 0);

  const cleanedParagraphs = useMemo(
    () => getCleanEmailParagraphs(paragraphs, bodyHtml, isTranslated),
    [paragraphs, bodyHtml, isTranslated]
  );

  const parsed = useMemo(
    () => parseEmailThread(cleanedParagraphs, subject),
    [cleanedParagraphs, subject]
  );

  const hasQuoted = parsed.quotedMessages.length > 0;
  const hasPrimaryProse = parsed.primaryBody.length > 0;

  if (hasRichHtml && !preferPlain) {
    return (
      <div className="w-full flex flex-col gap-3">
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={() => setPreferPlain(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface font-label text-label-sm transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              subject
            </span>
            <span>切换纯文本视图</span>
          </button>
        </div>

        <SafeEmailHtml html={bodyHtml!} highlightTerms={highlightTerms} />

        {signoff && (
          <p className="font-body text-body-md text-light-on-surface-variant whitespace-pre-line pt-2">
            <HighlightText text={cleanMailText(signoff)} terms={highlightTerms} trackHit />
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col gap-5">
      {(hasRichHtml || loadingHtml) && (
        <div className="w-full flex items-center justify-between gap-2">
          {loadingHtml && !hasRichHtml ? (
            <span className="inline-flex items-center gap-1.5 font-label text-label-sm text-light-on-surface-variant">
              <span
                className="material-symbols-outlined text-[15px] animate-spin text-light-primary"
                aria-hidden="true"
              >
                progress_activity
              </span>
              <span>正在加载原邮件图片与排版…</span>
            </span>
          ) : (
            <span />
          )}

          {hasRichHtml && preferPlain && (
            <button
              type="button"
              onClick={() => setPreferPlain(false)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-light-primary hover:bg-light-surface-container-low font-label text-label-sm transition-colors cursor-pointer"
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                wysiwyg
              </span>
              <span>恢复原邮件排版与图片</span>
            </button>
          )}
        </div>
      )}

      {/* Centered Plain-Text Reading Column */}
      <div className="w-full max-w-[82ch] mx-auto flex flex-col gap-5">
        {/* Primary Sender Message */}
        {(hasPrimaryProse || parsed.primarySignature.length > 0 || signoff) && (
          <div className="flex flex-col gap-3">
            {hasPrimaryProse ? (
              <div className="font-body text-body-lg text-light-on-surface text-pretty flex flex-col gap-gutter-md leading-relaxed">
                {parsed.primaryBody.map((p, idx) =>
                  renderPlainParagraph(p, idx, parsed.primaryBody, subject, highlightTerms)
                )}
              </div>
            ) : (
              hasQuoted && (
                <div className="inline-flex items-center gap-1.5 font-label text-label-md text-light-on-surface-variant">
                  <span className="material-symbols-outlined text-title-md text-light-primary" aria-hidden="true">
                    forward
                  </span>
                  <span>发件人直接转发了以下邮件（未附加留言）</span>
                </div>
              )
            )}

            {parsed.primarySignature.length > 0 && (
              <SignatureBlock lines={parsed.primarySignature} highlightTerms={highlightTerms} />
            )}

            {signoff && (
              <p className="font-body text-body-md text-light-on-surface-variant whitespace-pre-line">
                <HighlightText text={cleanMailText(signoff)} terms={highlightTerms} trackHit />
              </p>
            )}
          </div>
        )}

        {/* Forwarded / Quoted Message Cards */}
        {hasQuoted && (
          <div className="flex flex-col gap-4" key={emailId}>
            {parsed.quotedMessages.map((qm, idx) => (
              <QuotedMessageCard
                key={`${emailId}-q-${idx}`}
                message={qm}
                index={idx}
                defaultExpanded={idx === 0}
                highlightTerms={highlightTerms}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
