import { EmailItem } from '../model/LinenModels';

const LEGACY_SUBJECT_WINDOW_MS: number = 30 * 24 * 60 * 60 * 1000;

const SUBJECT_PREFIX_REGEX: RegExp =
  /^(?:(?:re|fwd|fw|回复|答复|转发)\s*[:：]\s*|\[(?:外部邮件|external)\]\s*|【外部邮件】\s*)+/i;

function buildGenericSubjectBlocklist(): Set<string> {
  const blocklist: Set<string> = new Set<string>();
  const items: string[] = [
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
    'no subject'
  ];
  for (let i: number = 0; i < items.length; i++) {
    blocklist.add(items[i]);
  }
  return blocklist;
}

const GENERIC_SUBJECT_BLOCKLIST: Set<string> = buildGenericSubjectBlocklist();

export class EmailThreadGroup {
  threadId: string = '';
  /** Chronological ascending (oldest -> newest) */
  messages: EmailItem[] = [];
  /** Reverse chronological (newest -> oldest), index 0 is always latestMessage */
  orderedMessages: EmailItem[] = [];
  latestMessage: EmailItem;
  displayMessage: EmailItem;
  messageCount: number = 0;
  unreadCount: number = 0;
  hasUnread: boolean = false;
  hasStarred: boolean = false;
  hasAttachment: boolean = false;
  subject: string = '';
  participantSummary: string = '';
  sortTimestampMs: number = 0;

  constructor(
    threadId: string,
    messages: EmailItem[],
    orderedMessages: EmailItem[],
    latestMessage: EmailItem,
    displayMessage: EmailItem,
    messageCount: number,
    unreadCount: number,
    hasUnread: boolean,
    hasStarred: boolean,
    hasAttachment: boolean,
    subject: string,
    participantSummary: string,
    sortTimestampMs: number
  ) {
    this.threadId = threadId;
    this.messages = messages;
    this.orderedMessages = orderedMessages;
    this.latestMessage = latestMessage;
    this.displayMessage = displayMessage;
    this.messageCount = messageCount;
    this.unreadCount = unreadCount;
    this.hasUnread = hasUnread;
    this.hasStarred = hasStarred;
    this.hasAttachment = hasAttachment;
    this.subject = subject;
    this.participantSummary = participantSummary;
    this.sortTimestampMs = sortTimestampMs;
  }
}

/**
 * Strictly normalize and validate an RFC 5322 Message-ID (without outer angle brackets).
 * Returns empty string when invalid.
 */
export function normalizeMessageId(raw: string): string {
  if (raw.length === 0) {
    return '';
  }
  const trimmed: string = raw.trim().replace(/^<+/, '').replace(/>+$/, '').trim();
  if (trimmed.length === 0 || trimmed.length > 255 || trimmed.indexOf('@') < 0) {
    return '';
  }
  for (let i: number = 0; i < trimmed.length; i++) {
    const code: number = trimmed.charCodeAt(i);
    if (code <= 0x20 || code >= 0x7f || code === 0x3c || code === 0x3e) {
      return '';
    }
  }
  return trimmed;
}

/**
 * Normalize an email subject for conservative legacy fallback grouping.
 * Returns empty string when subject is too short or generic.
 */
export function normalizeThreadSubject(subject: string): string {
  if (subject.length === 0) {
    return '';
  }
  let cleaned: string = subject.trim();
  let prev: string = '';
  while (cleaned !== prev) {
    prev = cleaned;
    cleaned = cleaned.replace(SUBJECT_PREFIX_REGEX, '').trim();
  }
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2) {
    return '';
  }
  if (GENERIC_SUBJECT_BLOCKLIST.has(cleaned.toLowerCase())) {
    return '';
  }
  return cleaned;
}

export function isEmailSentBySelf(
  mail: EmailItem,
  ownEmailsLower: Set<string>,
  sentFolderKeys: Set<string>
): boolean {
  if (mail.folder === 'sent') {
    return true;
  }
  if (sentFolderKeys.has(mail.folder)) {
    return true;
  }
  if (mail.sender.indexOf('我 →') === 0) {
    return true;
  }
  if (ownEmailsLower.size > 0) {
    const addr: string = mail.emailAddress.trim().toLowerCase();
    if (addr.length > 0 && ownEmailsLower.has(addr)) {
      return true;
    }
  }
  return false;
}

function getCleanSenderLabel(
  mail: EmailItem,
  ownEmailsLower: Set<string>,
  sentFolderKeys: Set<string>
): string {
  if (isEmailSentBySelf(mail, ownEmailsLower, sentFolderKeys)) {
    return '我';
  }
  const raw: string = mail.sender.trim();
  if (raw.length === 0) {
    const atIndex: number = mail.emailAddress.indexOf('@');
    if (atIndex > 0) {
      return mail.emailAddress.substring(0, atIndex);
    }
    return '未知发件人';
  }
  return raw;
}

function buildParticipantSummary(
  messages: EmailItem[],
  ownEmailsLower: Set<string>,
  sentFolderKeys: Set<string>
): string {
  const ordered: string[] = [];
  const seen: Set<string> = new Set<string>();

  for (let i: number = 0; i < messages.length; i++) {
    const label: string = getCleanSenderLabel(messages[i], ownEmailsLower, sentFolderKeys);
    const key: string = label.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      ordered.push(label);
    }
  }

  if (ordered.length === 0) {
    return '未知发件人';
  }
  if (ordered.length <= 3) {
    return ordered.join('、');
  }
  return `${ordered[0]}、${ordered[1]} 等 ${ordered.length} 人`;
}

function compareEmailsAsc(a: EmailItem, b: EmailItem): number {
  const diff: number = a.timestampMs - b.timestampMs;
  if (diff !== 0) {
    return diff;
  }
  return a.id.localeCompare(b.id);
}

function findRoot(parent: number[], x: number): number {
  let root: number = x;
  while (parent[root] !== root) {
    root = parent[root];
  }
  let curr: number = x;
  while (parent[curr] !== root) {
    const next: number = parent[curr];
    parent[curr] = root;
    curr = next;
  }
  return root;
}

function unionSets(parent: number[], rank: number[], a: number, b: number): void {
  const ra: number = findRoot(parent, a);
  const rb: number = findRoot(parent, b);
  if (ra === rb) {
    return;
  }
  if (rank[ra] < rank[rb]) {
    parent[ra] = rb;
  } else if (rank[ra] > rank[rb]) {
    parent[rb] = ra;
  } else {
    parent[rb] = ra;
    rank[ra] = rank[ra] + 1;
  }
}

/**
 * Pure ArkTS Union-Find conversation builder aligned 100% with desktop `src/utils/emailThreading.ts`.
 *
 * Level 1 (Protocol Chain): merges emails across active folders (excluding trash/junk)
 *   sharing any normalized Message-ID / In-Reply-To / References.
 * Level 2 (Legacy Fallback): ONLY for emails lacking both `inReplyTo` and `references`,
 *   conservatively merges within same `accountId`, identical non-generic normalized subject,
 *   and <= 30 days between adjacent messages.
 */
export function buildEmailThreads(
  visibleEmails: EmailItem[],
  allScopedEmails: EmailItem[],
  ownEmailsLower: Set<string>,
  sentFolderKeys: Set<string>
): EmailThreadGroup[] {
  if (visibleEmails.length === 0) {
    return [];
  }

  const visibleIdSet: Set<string> = new Set<string>();
  for (let i: number = 0; i < visibleEmails.length; i++) {
    visibleIdSet.add(visibleEmails[i].id);
  }

  const pool: EmailItem[] = [];
  const poolSeen: Set<string> = new Set<string>();
  for (let i: number = 0; i < allScopedEmails.length; i++) {
    const mail: EmailItem = allScopedEmails[i];
    if (mail.folder === 'trash' || mail.folder === 'junk') {
      continue;
    }
    if (!poolSeen.has(mail.id)) {
      poolSeen.add(mail.id);
      pool.push(mail);
    }
  }
  for (let i: number = 0; i < visibleEmails.length; i++) {
    const mail: EmailItem = visibleEmails[i];
    if (!poolSeen.has(mail.id)) {
      poolSeen.add(mail.id);
      pool.push(mail);
    }
  }

  const n: number = pool.length;
  const parent: number[] = [];
  const rank: number[] = [];
  const hasExplicitReplyHeaders: boolean[] = [];
  for (let i: number = 0; i < n; i++) {
    parent.push(i);
    rank.push(0);
    hasExplicitReplyHeaders.push(false);
  }

  // Level 1: RFC 5322 Message-ID / In-Reply-To / References matching
  const msgIdToIndex: Map<string, number> = new Map<string, number>();
  for (let i: number = 0; i < n; i++) {
    const mail: EmailItem = pool[i];
    if (mail.folder === 'trash' || mail.folder === 'junk') {
      continue;
    }

    const mid: string = normalizeMessageId(mail.messageId);
    const irt: string = normalizeMessageId(mail.inReplyTo);
    const cleanRefs: string[] = [];
    for (let r: number = 0; r < mail.references.length; r++) {
      const cleanRef: string = normalizeMessageId(mail.references[r]);
      if (cleanRef.length > 0) {
        cleanRefs.push(cleanRef);
      }
    }

    if (irt.length > 0 || cleanRefs.length > 0) {
      hasExplicitReplyHeaders[i] = true;
    }

    const keys: string[] = [];
    if (mid.length > 0) {
      keys.push(mid);
    }
    if (irt.length > 0) {
      keys.push(irt);
    }
    for (let r: number = 0; r < cleanRefs.length; r++) {
      keys.push(cleanRefs[r]);
    }

    for (let k: number = 0; k < keys.length; k++) {
      const key: string = keys[k];
      const existing: number | undefined = msgIdToIndex.get(key);
      if (existing === undefined) {
        msgIdToIndex.set(key, i);
      } else {
        unionSets(parent, rank, existing, i);
      }
    }
  }

  // Level 2: Conservative legacy subject fallback ONLY for emails without reply headers
  const legacyBuckets: Map<string, number[]> = new Map<string, number[]>();
  for (let i: number = 0; i < n; i++) {
    const mail: EmailItem = pool[i];
    if (mail.folder === 'trash' || mail.folder === 'junk') {
      continue;
    }
    if (hasExplicitReplyHeaders[i]) {
      continue;
    }
    const normSubj: string = normalizeThreadSubject(mail.subject);
    if (normSubj.length === 0) {
      continue;
    }
    const accKey: string = mail.accountId.length > 0 ? mail.accountId : '__default__';
    const bucketKey: string = `${accKey}\u0000${normSubj.toLowerCase()}`;
    const bucket: number[] | undefined = legacyBuckets.get(bucketKey);
    if (bucket !== undefined) {
      bucket.push(i);
    } else {
      legacyBuckets.set(bucketKey, [i]);
    }
  }

  legacyBuckets.forEach((indices: number[]): void => {
    if (indices.length < 2) {
      return;
    }
    indices.sort((a: number, b: number): number => pool[a].timestampMs - pool[b].timestampMs);
    for (let j: number = 1; j < indices.length; j++) {
      const prevIdx: number = indices[j - 1];
      const currIdx: number = indices[j];
      const delta: number = Math.abs(pool[currIdx].timestampMs - pool[prevIdx].timestampMs);
      if (delta <= LEGACY_SUBJECT_WINDOW_MS) {
        unionSets(parent, rank, prevIdx, currIdx);
      }
    }
  });

  // Group by connected component root
  const components: Map<number, EmailItem[]> = new Map<number, EmailItem[]>();
  for (let i: number = 0; i < n; i++) {
    const root: number = findRoot(parent, i);
    const list: EmailItem[] | undefined = components.get(root);
    if (list !== undefined) {
      list.push(pool[i]);
    } else {
      components.set(root, [pool[i]]);
    }
  }

  const threads: EmailThreadGroup[] = [];
  components.forEach((group: EmailItem[]): void => {
    const visibleInGroup: EmailItem[] = [];
    for (let i: number = 0; i < group.length; i++) {
      if (visibleIdSet.has(group[i].id)) {
        visibleInGroup.push(group[i]);
      }
    }
    if (visibleInGroup.length === 0) {
      return;
    }

    const sortedMessages: EmailItem[] = group.slice();
    sortedMessages.sort(compareEmailsAsc);

    const sortedVisible: EmailItem[] = visibleInGroup.slice();
    sortedVisible.sort(compareEmailsAsc);

    const orderedMessages: EmailItem[] = sortedMessages.slice().reverse();
    const earliest: EmailItem = sortedMessages[0];
    const latestMessage: EmailItem = sortedMessages[sortedMessages.length - 1];
    const displayMessage: EmailItem = sortedVisible.length > 0
      ? sortedVisible[sortedVisible.length - 1]
      : latestMessage;

    let unreadCount: number = 0;
    let hasStarred: boolean = false;
    let hasAttachment: boolean = false;
    for (let i: number = 0; i < sortedMessages.length; i++) {
      const m: EmailItem = sortedMessages[i];
      if (m.unread) {
        unreadCount += 1;
      }
      if (m.starred) {
        hasStarred = true;
      }
      if (m.attachment !== null || m.attachments.length > 0) {
        hasAttachment = true;
      }
    }

    const earliestNorm: string = normalizeThreadSubject(earliest.subject);
    const latestNorm: string = normalizeThreadSubject(latestMessage.subject);
    let cleanSubject: string = earliestNorm;
    if (cleanSubject.length === 0) {
      cleanSubject = latestNorm;
    }
    if (cleanSubject.length === 0) {
      cleanSubject = displayMessage.subject.trim().length > 0 ? displayMessage.subject : '（无主题）';
    }

    const rootMid: string = normalizeMessageId(earliest.messageId);
    const threadId: string = rootMid.length > 0 ? `thread:mid:${rootMid}` : `thread:id:${earliest.id}`;
    const sortTimestampMs: number = Math.max(latestMessage.timestampMs, displayMessage.timestampMs);
    const participantSummary: string = buildParticipantSummary(sortedMessages, ownEmailsLower, sentFolderKeys);

    threads.push(
      new EmailThreadGroup(
        threadId,
        sortedMessages,
        orderedMessages,
        latestMessage,
        displayMessage,
        sortedMessages.length,
        unreadCount,
        unreadCount > 0,
        hasStarred,
        hasAttachment,
        cleanSubject,
        participantSummary,
        sortTimestampMs
      )
    );
  });

  threads.sort((a: EmailThreadGroup, b: EmailThreadGroup): number => {
    const diff: number = b.sortTimestampMs - a.sortTimestampMs;
    if (diff !== 0) {
      return diff;
    }
    return b.latestMessage.id.localeCompare(a.latestMessage.id);
  });

  return threads;
}

export function findThreadForEmail(
  emailId: string,
  allScopedEmails: EmailItem[],
  ownEmailsLower: Set<string>,
  sentFolderKeys: Set<string>
): EmailThreadGroup | null {
  if (emailId.length === 0) {
    return null;
  }
  let target: EmailItem | null = null;
  for (let i: number = 0; i < allScopedEmails.length; i++) {
    if (allScopedEmails[i].id === emailId) {
      target = allScopedEmails[i];
      break;
    }
  }
  if (target === null) {
    return null;
  }
  const groups: EmailThreadGroup[] = buildEmailThreads(
    [target],
    allScopedEmails,
    ownEmailsLower,
    sentFolderKeys
  );
  return groups.length > 0 ? groups[0] : null;
}
