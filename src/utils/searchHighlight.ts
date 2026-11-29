import { EmailItem, EmailSearchMatch, SearchMatchField } from '../types/mail';
import { cleanMailText, looksLikeCssOrHtmlText } from './textClean';

export interface HighlightSegment {
  text: string;
  highlighted: boolean;
}

const MAX_SEARCH_TERMS = 8;

/**
 * Splits a user query into deduplicated, non-empty search terms (preserving display case,
 * deduplicating case-insensitively).
 */
export function tokenizeSearchQuery(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const rawParts = trimmed.split(/\s+/).filter(Boolean);
  const seen = new Set<string>();
  const terms: string[] = [];

  for (const part of rawParts) {
    const key = part.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    terms.push(part);
    if (terms.length >= MAX_SEARCH_TERMS) break;
  }

  return terms;
}

/**
 * Converts HTML email content into clean searchable plain text while stripping
 * <style>, <script>, <head>, comments, and markup tags so queries like "div" or
 * "style" do not produce false positives against HTML markup.
 */
export function stripHtmlToSearchText(html?: string | null): string {
  if (!html || !html.trim()) return '';

  const withoutNonText = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(style|script|head|title|noscript|template|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|hr)\b[^>]*\/?>/gi, ' ')
    .replace(/<\/(p|div|li|tr|td|th|h[1-6]|blockquote|section|article|header|footer)>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');

  return cleanMailText(withoutNonText).replace(/\s+/g, ' ').trim();
}

/**
 * Extracts normalized, searchable body prose from an email (paragraphs + signoff +
 * stripped HTML body if it adds content not already covered by paragraphs).
 */
export function getEmailSearchableBodyText(mail: EmailItem): string {
  const paraParts = (mail.paragraphs || [])
    .map((p) => cleanMailText(p).replace(/\s+/g, ' ').trim())
    .filter((p) => p.length > 0 && !looksLikeCssOrHtmlText(p));

  const signoff = mail.signoff ? cleanMailText(mail.signoff).replace(/\s+/g, ' ').trim() : '';
  const plainJoined = [...paraParts, signoff].filter(Boolean).join(' ');
  const htmlText = stripHtmlToSearchText(mail.bodyHtml);

  if (htmlText) {
    if (!plainJoined) return htmlText;
    // Append stripped HTML text only if it differs meaningfully from plain paragraphs
    const plainNorm = plainJoined.toLowerCase();
    const htmlNorm = htmlText.toLowerCase();
    if (!plainNorm.includes(htmlNorm.slice(0, Math.min(80, htmlNorm.length)))) {
      return `${plainJoined} ${htmlText}`;
    }
    if (htmlText.length > plainJoined.length * 1.15) {
      return `${plainJoined} ${htmlText}`;
    }
  }

  if (plainJoined) return plainJoined;
  const fallbackPreview = cleanMailText(mail.preview || '').replace(/\s+/g, ' ').trim();
  return looksLikeCssOrHtmlText(fallbackPreview) ? '' : fallbackPreview;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildHighlightRegex(terms: string[]): RegExp | null {
  const unique = Array.from(
    new Set(
      terms
        .map((t) => t.trim())
        .filter(Boolean)
    )
  ).sort((a, b) => b.length - a.length);

  if (unique.length === 0) return null;
  const pattern = unique.map(escapeRegExp).join('|');
  return new RegExp(`(${pattern})`, 'gi');
}

/**
 * Splits a text string into plain & highlighted segments for safe React rendering
 * (no raw HTML injection). Longest terms take precedence when overlapping.
 */
export function splitTextByHighlightTerms(text: string, terms: string[]): HighlightSegment[] {
  if (!text) return [];
  const regex = buildHighlightRegex(terms);
  if (!regex) return [{ text, highlighted: false }];

  const segments: HighlightSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(regex)) {
    const start = match.index ?? 0;
    const matchedText = match[0];
    if (!matchedText) continue;

    if (start > lastIndex) {
      segments.push({ text: text.slice(lastIndex, start), highlighted: false });
    }
    segments.push({ text: matchedText, highlighted: true });
    lastIndex = start + matchedText.length;
  }

  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex), highlighted: false });
  }

  return segments.length > 0 ? segments : [{ text, highlighted: false }];
}

export function countTermOccurrences(text: string, terms: string[]): number {
  if (!text || terms.length === 0) return 0;
  const regex = buildHighlightRegex(terms);
  if (!regex) return 0;
  let count = 0;
  for (const match of text.matchAll(regex)) {
    if (match[0]) count += 1;
  }
  return count;
}

/**
 * Builds a concise context excerpt centered around the earliest search term hit
 * in the email body so search results show why a body-only match appeared.
 */
export function extractBodyContextSnippet(
  bodyText: string,
  terms: string[],
  maxLen = 112
): string | null {
  const normalized = bodyText.replace(/\s+/g, ' ').trim();
  if (!normalized || terms.length === 0) return null;

  const lower = normalized.toLowerCase();
  let earliestIdx = -1;
  let earliestLen = 0;

  for (const term of terms) {
    const idx = lower.indexOf(term.toLowerCase());
    if (idx !== -1 && (earliestIdx === -1 || idx < earliestIdx)) {
      earliestIdx = idx;
      earliestLen = term.length;
    }
  }

  if (earliestIdx === -1) return null;

  const leadContext = Math.min(30, Math.floor(maxLen * 0.28));
  let start = Math.max(0, earliestIdx - leadContext);
  let end = Math.min(normalized.length, start + maxLen);

  // Ensure the full matched token fits if near the end
  if (earliestIdx + earliestLen > end) {
    end = Math.min(normalized.length, earliestIdx + earliestLen + 24);
    start = Math.max(0, end - maxLen);
  }

  // Pull back window if we hit the end of short text so we use available space cleanly
  if (end === normalized.length && end - start < maxLen) {
    start = Math.max(0, end - maxLen);
  }

  // Avoid cutting right in the middle of an ASCII word at the start boundary
  if (start > 0 && /[A-Za-z0-9]/.test(normalized[start]) && /[A-Za-z0-9]/.test(normalized[start - 1])) {
    const nextSpace = normalized.indexOf(' ', start);
    if (nextSpace !== -1 && nextSpace < earliestIdx) {
      start = nextSpace + 1;
    }
  }

  const prefix = start > 0 ? '…' : '';
  const suffix = end < normalized.length ? '…' : '';
  return `${prefix}${normalized.slice(start, end).trim()}${suffix}`;
}

export function textContainsAnyTerm(text: string, terms: string[]): boolean {
  if (!text || terms.length === 0) return false;
  const lower = text.toLowerCase();
  return terms.some((t) => lower.includes(t.toLowerCase()));
}

/**
 * Evaluates whether an email matches all space-separated tokens across sender,
 * recipient/cc, subject, full body (paragraphs + signoff + stripped HTML), and
 * attachment filenames. Returns match metadata & context snippet when matched.
 */
export function evaluateEmailSearchMatch(
  mail: EmailItem,
  query: string
): EmailSearchMatch | null {
  const terms = tokenizeSearchQuery(query);
  if (terms.length === 0) return null;

  const senderText = cleanMailText(
    [mail.sender, mail.email, mail.recipient || '', mail.cc || ''].filter(Boolean).join(' ')
  );
  const subjectText = cleanMailText(mail.subject || '');
  const bodyText = getEmailSearchableBodyText(mail);
  const attachments =
    mail.attachments && mail.attachments.length > 0
      ? mail.attachments
      : mail.attachment
      ? [mail.attachment]
      : [];
  const attachmentNames = attachments.map((a) => cleanMailText(a.name || '')).filter(Boolean);

  const senderLower = senderText.toLowerCase();
  const subjectLower = subjectText.toLowerCase();
  const bodyLower = bodyText.toLowerCase();
  const attachmentLowers = attachmentNames.map((n) => n.toLowerCase());

  let senderMatched = false;
  let subjectMatched = false;
  let bodyMatched = false;
  let matchedAttachmentName: string | null = null;

  // Every query token must match at least one searchable field (AND across tokens)
  for (const term of terms) {
    const needle = term.toLowerCase();
    const inSender = senderLower.includes(needle);
    const inSubject = subjectLower.includes(needle);
    const inBody = bodyLower.includes(needle);
    const attIdx = attachmentLowers.findIndex((n) => n.includes(needle));
    const inAttachment = attIdx !== -1;

    if (!inSender && !inSubject && !inBody && !inAttachment) {
      return null;
    }

    if (inSender) senderMatched = true;
    if (inSubject) subjectMatched = true;
    if (inBody) bodyMatched = true;
    if (inAttachment && !matchedAttachmentName) {
      matchedAttachmentName = attachmentNames[attIdx];
    }
  }

  const matchedFields: SearchMatchField[] = [];
  if (subjectMatched) matchedFields.push('subject');
  if (bodyMatched) matchedFields.push('body');
  if (senderMatched) matchedFields.push('sender');
  if (matchedAttachmentName) matchedFields.push('attachment');

  const subjectHits = countTermOccurrences(subjectText, terms);
  const bodyHits = countTermOccurrences(bodyText, terms);
  const senderHits = countTermOccurrences(senderText, terms);
  const attHits = attachmentNames.reduce((sum, name) => sum + countTermOccurrences(name, terms), 0);

  const bodySnippet = bodyMatched ? extractBodyContextSnippet(bodyText, terms) : null;
  const hitCount = subjectHits + bodyHits + senderHits + attHits;
  const score =
    subjectHits * 6 +
    senderHits * 4 +
    Math.min(bodyHits, 12) * 3 +
    attHits * 2 +
    (bodyMatched ? 1 : 0);

  return {
    emailId: mail.id,
    matchedFields,
    bodySnippet,
    matchedAttachmentName,
    hitCount,
    score,
  };
}
