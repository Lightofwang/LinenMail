import { EmailItem, ImapFolderItem } from '../types/mail';

const MAX_OUTGOING_REFERENCES = 20;
const LEGACY_SUBJECT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

const GENERIC_SUBJECT_BLOCKLIST = new Set([
  '（无主题）',
  '(无主题)',
  '无主题',
  '通知',
  '提醒',
  '验证码',
  '你好',
  '测试',
  'hello',
  'hi',
  'test',
  'notice',
  'reminder',
  'no subject',
]);

const SUBJECT_PREFIX_REGEX =
  /^(?:(?:re|fwd|fw|回复|答复|转发)\s*[:：]\s*|\[(?:外部邮件|external)\]\s*|【外部邮件】\s*)+/i;

export interface ReplyThreadHeaders {
  inReplyTo: string | null;
  references: string[];
}

export interface EmailThreadGroup {
  threadId: string;
  /** Chronological ascending (oldest -> newest) */
  messages: EmailItem[];
  /** Latest message in the whole conversation (could be inbox or sent) */
  latestMessage: EmailItem;
  /** Latest message that matched the current folder/search filter */
  displayMessage: EmailItem;
  messageCount: number;
  unreadCount: number;
  hasUnread: boolean;
  hasStarred: boolean;
  hasAttachment: boolean;
  /** Clean display subject for thread header */
  subject: string;
  /** Concise participant summary such as "林晨曦、我" */
  participantSummary: string;
  /** Latest timestamp for sorting threads descending */
  sortTimestampMs: number;
}

export interface BuildEmailThreadsOptions {
  ownEmailsLower?: Set<string>;
  imapFolders?: ImapFolderItem[];
}

/**
 * Strictly normalize and validate an RFC 5322 Message-ID (without outer angle brackets).
 * Rejects empty strings, >255 chars, missing `@`, control/whitespace chars, or inner `<`/`>`.
 */
export function normalizeMessageId(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^<+/, '').replace(/>+$/, '').trim();
  if (!trimmed || trimmed.length > 255 || !trimmed.includes('@')) {
    return null;
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x20 || code >= 0x7f || code === 0x3c || code === 0x3e) {
      return null;
    }
  }
  return trimmed;
}

/**
 * Construct RFC 5322 `In-Reply-To` and `References` headers when replying to a given email.
 * Never call this for Forward (`handleForwardMail` must start a fresh thread).
 */
export function buildReplyThreadHeaders(mail: EmailItem): ReplyThreadHeaders {
  const parentMid = normalizeMessageId(mail.messageId);
  const seen = new Set<string>();
  const refs: string[] = [];

  for (const rawRef of mail.references ?? []) {
    const clean = normalizeMessageId(rawRef);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      refs.push(clean);
    }
  }

  if (refs.length === 0) {
    const fallbackParent = normalizeMessageId(mail.inReplyTo);
    if (fallbackParent && !seen.has(fallbackParent)) {
      seen.add(fallbackParent);
      refs.push(fallbackParent);
    }
  }

  if (parentMid && !seen.has(parentMid)) {
    seen.add(parentMid);
    refs.push(parentMid);
  }

  let boundedRefs = refs;
  if (boundedRefs.length > MAX_OUTGOING_REFERENCES) {
    boundedRefs = [
      boundedRefs[0],
      ...boundedRefs.slice(boundedRefs.length - (MAX_OUTGOING_REFERENCES - 1)),
    ];
  }

  return {
    inReplyTo: parentMid,
    references: boundedRefs,
  };
}

/**
 * Normalize an email subject for conservative legacy fallback grouping.
 * Returns `''` when the subject is too short or generic (prevents false merges).
 */
export function normalizeThreadSubject(subject?: string | null): string {
  if (!subject) return '';
  let cleaned = subject.trim();
  let prev = '';
  while (cleaned !== prev) {
    prev = cleaned;
    cleaned = cleaned.replace(SUBJECT_PREFIX_REGEX, '').trim();
  }
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2) return '';
  if (GENERIC_SUBJECT_BLOCKLIST.has(cleaned.toLowerCase())) {
    return '';
  }
  return cleaned;
}

export function isEmailSentBySelf(
  mail: EmailItem,
  ownEmailsLower?: Set<string>,
  sentFolderIds?: Set<string>,
): boolean {
  if (mail.folder === 'sent') return true;
  if (sentFolderIds?.has(mail.folder)) return true;
  if (mail.sender.startsWith('我 →')) return true;
  if (ownEmailsLower && ownEmailsLower.size > 0) {
    const addr = mail.email.trim().toLowerCase();
    if (addr && ownEmailsLower.has(addr)) return true;
  }
  return false;
}

function getCleanSenderLabel(
  mail: EmailItem,
  ownEmailsLower?: Set<string>,
  sentFolderIds?: Set<string>,
): string {
  if (isEmailSentBySelf(mail, ownEmailsLower, sentFolderIds)) {
    return '我';
  }
  const raw = mail.sender.trim();
  if (!raw) {
    return mail.email.split('@')[0] || '未知发件人';
  }
  return raw;
}

function buildParticipantSummary(
  messages: EmailItem[],
  ownEmailsLower?: Set<string>,
  sentFolderIds?: Set<string>,
): string {
  const ordered: string[] = [];
  const seen = new Set<string>();

  for (const m of messages) {
    const label = getCleanSenderLabel(m, ownEmailsLower, sentFolderIds);
    const key = label.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      ordered.push(label);
    }
  }

  if (ordered.length === 0) return '未知发件人';
  if (ordered.length <= 3) return ordered.join('、');
  return `${ordered.slice(0, 2).join('、')} 等 ${ordered.length} 人`;
}

/**
 * Zero-dependency Union-Find email conversation builder.
 *
 * Level 1 (Protocol Chain): merges emails across inbox, sent, archive, and custom folders
 *   (excluding trash/junk) that share any normalized Message-ID / In-Reply-To / References.
 * Level 2 (Legacy Fallback): ONLY for emails lacking both `inReplyTo` and `references`,
 *   conservatively merges within the same `accountId`, identical non-generic normalized
 *   subject, and <= 30 days between adjacent messages.
 */
export function buildEmailThreads(
  allEmails: EmailItem[],
  visibleEmails: EmailItem[],
  options: BuildEmailThreadsOptions = {},
): EmailThreadGroup[] {
  if (visibleEmails.length === 0) return [];

  const { ownEmailsLower, imapFolders = [] } = options;
  const excludedFolderIds = new Set<string>(['trash', 'junk']);
  const sentFolderIds = new Set<string>(['sent']);

  for (const f of imapFolders) {
    if (f.kind === 'trash' || f.kind === 'junk') {
      excludedFolderIds.add(f.folderKey);
    } else if (f.kind === 'sent') {
      sentFolderIds.add(f.folderKey);
    }
  }

  const visibleIdSet = new Set<string>(visibleEmails.map((m) => m.id));

  // Build pool: all active (non-trash, non-junk) emails + ensure visible emails exist
  const pool: EmailItem[] = [];
  const poolSeen = new Set<string>();
  for (const mail of allEmails) {
    if (excludedFolderIds.has(mail.folder)) continue;
    if (!poolSeen.has(mail.id)) {
      poolSeen.add(mail.id);
      pool.push(mail);
    }
  }
  for (const mail of visibleEmails) {
    if (!poolSeen.has(mail.id)) {
      poolSeen.add(mail.id);
      pool.push(mail);
    }
  }

  const n = pool.length;
  const parent = new Int32Array(n);
  const rank = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) {
    parent[i] = i;
  }

  const find = (x: number): number => {
    let root = x;
    while (parent[root] !== root) {
      root = parent[root];
    }
    let curr = x;
    while (parent[curr] !== root) {
      const next = parent[curr];
      parent[curr] = root;
      curr = next;
    }
    return root;
  };

  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    if (rank[ra] < rank[rb]) {
      parent[ra] = rb;
    } else if (rank[ra] > rank[rb]) {
      parent[rb] = ra;
    } else {
      parent[rb] = ra;
      rank[ra] += 1;
    }
  };

  // Level 1: Protocol header matching (Message-ID / In-Reply-To / References)
  const msgIdToIndex = new Map<string, number>();
  const hasExplicitReplyHeaders = new Uint8Array(n);

  for (let i = 0; i < n; i += 1) {
    const mail = pool[i];
    if (excludedFolderIds.has(mail.folder)) continue;

    const mid = normalizeMessageId(mail.messageId);
    const irt = normalizeMessageId(mail.inReplyTo);
    const cleanRefs: string[] = [];
    for (const r of mail.references ?? []) {
      const clean = normalizeMessageId(r);
      if (clean) cleanRefs.push(clean);
    }

    if (irt || cleanRefs.length > 0) {
      hasExplicitReplyHeaders[i] = 1;
    }

    const keys: string[] = [];
    if (mid) keys.push(mid);
    if (irt) keys.push(irt);
    for (const r of cleanRefs) keys.push(r);

    for (const k of keys) {
      const existing = msgIdToIndex.get(k);
      if (existing === undefined) {
        msgIdToIndex.set(k, i);
      } else {
        union(existing, i);
      }
    }
  }

  // Level 2: Conservative legacy subject fallback ONLY for emails without reply headers
  const legacyBuckets = new Map<string, number[]>();
  for (let i = 0; i < n; i += 1) {
    const mail = pool[i];
    if (excludedFolderIds.has(mail.folder)) continue;
    if (hasExplicitReplyHeaders[i] === 1) continue;

    const normSubj = normalizeThreadSubject(mail.subject);
    if (!normSubj) continue;
    const accKey = mail.accountId || '__default__';
    const bucketKey = `${accKey}\u0000${normSubj.toLowerCase()}`;
    const list = legacyBuckets.get(bucketKey);
    if (list) {
      list.push(i);
    } else {
      legacyBuckets.set(bucketKey, [i]);
    }
  }

  for (const indices of legacyBuckets.values()) {
    if (indices.length < 2) continue;
    indices.sort((a, b) => (pool[a].timestampMs ?? 0) - (pool[b].timestampMs ?? 0));
    for (let j = 1; j < indices.length; j += 1) {
      const prevIdx = indices[j - 1];
      const currIdx = indices[j];
      const delta = Math.abs((pool[currIdx].timestampMs ?? 0) - (pool[prevIdx].timestampMs ?? 0));
      if (delta <= LEGACY_SUBJECT_WINDOW_MS) {
        union(prevIdx, currIdx);
      }
    }
  }

  // Group by connected component root
  const components = new Map<number, EmailItem[]>();
  for (let i = 0; i < n; i += 1) {
    const root = find(i);
    const list = components.get(root);
    if (list) {
      list.push(pool[i]);
    } else {
      components.set(root, [pool[i]]);
    }
  }

  const threads: EmailThreadGroup[] = [];
  for (const group of components.values()) {
    const visibleInGroup = group.filter((m) => visibleIdSet.has(m.id));
    if (visibleInGroup.length === 0) continue;

    // Sort chronologically ascending (oldest -> newest)
    const sortedMessages = [...group].sort(
      (a, b) => (a.timestampMs ?? 0) - (b.timestampMs ?? 0) || a.id.localeCompare(b.id),
    );
    const sortedVisible = [...visibleInGroup].sort(
      (a, b) => (a.timestampMs ?? 0) - (b.timestampMs ?? 0) || a.id.localeCompare(b.id),
    );

    const earliest = sortedMessages[0];
    const latestMessage = sortedMessages[sortedMessages.length - 1];
    const displayMessage = sortedVisible[sortedVisible.length - 1] ?? latestMessage;

    const unreadCount = sortedMessages.reduce((acc, m) => acc + (m.unread ? 1 : 0), 0);
    const hasStarred = sortedMessages.some((m) => m.starred);
    const hasAttachment = sortedMessages.some(
      (m) => Boolean(m.attachment) || Boolean(m.attachments && m.attachments.length > 0),
    );
    const cleanSubject =
      normalizeThreadSubject(earliest.subject) ||
      normalizeThreadSubject(latestMessage.subject) ||
      displayMessage.subject ||
      '（无主题）';

    const rootMid = normalizeMessageId(earliest.messageId);
    const threadId = rootMid ? `thread:mid:${rootMid}` : `thread:id:${earliest.id}`;

    threads.push({
      threadId,
      messages: sortedMessages,
      latestMessage,
      displayMessage,
      messageCount: sortedMessages.length,
      unreadCount,
      hasUnread: unreadCount > 0,
      hasStarred,
      hasAttachment,
      subject: cleanSubject,
      participantSummary: buildParticipantSummary(sortedMessages, ownEmailsLower, sentFolderIds),
      sortTimestampMs: Math.max(latestMessage.timestampMs ?? 0, displayMessage.timestampMs ?? 0),
    });
  }

  // Sort threads descending by latest activity
  threads.sort(
    (a, b) =>
      b.sortTimestampMs - a.sortTimestampMs ||
      b.latestMessage.id.localeCompare(a.latestMessage.id),
  );

  return threads;
}
