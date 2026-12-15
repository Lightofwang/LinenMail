import { EmailItem } from '../types/mail';
import { cleanMailText } from './textClean';

export interface MailHeaderDisplayContext {
  ownEmailsLower: Set<string>;
  userName: string;
  fallbackMailboxEmail: string;
  isSentFolder: boolean;
  folderLabel: string;
}

export interface ResolvedEmailHeaderDisplay {
  isSentByMe: boolean;
  fromName: string;
  fromEmail: string;
  showFromEmail: boolean;
  toDisplay: string;
  toList: string[];
  ccDisplay: string;
  ccList: string[];
  /** Clean label for list rows (shows recipient clearly in Sent folder without duplicate <email>) */
  listDisplaySender: string;
  folderLabel: string;
}

const ME_ARROW_PREFIX_RE = /^我\s*(?:→|->)\s*/;

export function splitAddressDisplayList(raw?: string | null): string[] {
  if (!raw) return [];
  const cleaned = cleanMailText(raw);
  if (!cleaned) return [];
  const parts = cleaned.split(/[,;，；\r\n]+/);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of parts) {
    const item = part.trim();
    if (!item) continue;
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(item);
    }
  }
  return result;
}

/**
 * Unambiguously resolves From / To / CC display metadata for any email,
 * handling both locally-saved Sent items (`sender = "我 → ..."`, `email = firstRecipient`)
 * and IMAP-synced Sent/Inbox items identically across single-email and thread views.
 */
export function resolveDisplayEmailHeader(
  mail: EmailItem,
  ctx: MailHeaderDisplayContext
): ResolvedEmailHeaderDisplay {
  const rawSender = (mail.sender || '').trim();
  const rawEmail = (mail.email || '').trim();
  const emailLower = rawEmail.toLowerCase();
  const emailIsOwn = Boolean(emailLower && ctx.ownEmailsLower.has(emailLower));
  const startsWithMeArrow = ME_ARROW_PREFIX_RE.test(rawSender);
  const isSentByMe = ctx.isSentFolder || mail.folder === 'sent' || startsWithMeArrow;

  const fallbackMailbox = (ctx.fallbackMailboxEmail || '').trim();
  const ccList = splitAddressDisplayList(mail.cc);
  const ccDisplay = ccList.join(', ');

  let fromName = '';
  let fromEmail = '';
  let toList: string[] = [];
  let toDisplay = '';
  let listDisplaySender = '';

  if (isSentByMe) {
    const cleanSender = cleanMailText(rawSender);
    fromName =
      emailIsOwn && !startsWithMeArrow && cleanSender
        ? cleanSender
        : (ctx.userName || '').trim() || '我';
    fromEmail = emailIsOwn ? rawEmail : fallbackMailbox;

    toList = splitAddressDisplayList(mail.recipient);
    if (toList.length === 0 && rawEmail && !emailIsOwn) {
      toList = splitAddressDisplayList(rawEmail);
    }
    if (toList.length === 0 && startsWithMeArrow) {
      const stripped = cleanMailText(rawSender.replace(ME_ARROW_PREFIX_RE, ''));
      if (stripped) toList = [stripped];
    }
    toDisplay = toList.join(', ');

    if (toList.length > 0) {
      listDisplaySender =
        toList.length > 1 ? `我 → ${toList[0]} 等 ${toList.length} 人` : `我 → ${toList[0]}`;
    } else if (startsWithMeArrow) {
      listDisplaySender = cleanMailText(rawSender);
    } else {
      listDisplaySender = fromName;
    }
  } else {
    fromName = cleanMailText(rawSender) || rawEmail || '未知发件人';
    fromEmail = rawEmail;

    toList = splitAddressDisplayList(mail.recipient);
    if (toList.length === 0 && fallbackMailbox) {
      toList = [fallbackMailbox];
    }
    toDisplay = toList.join(', ') || (ctx.userName || '').trim() || '我';
    listDisplaySender = fromName;
  }

  const showFromEmail =
    Boolean(fromEmail) && fromName.trim().toLowerCase() !== fromEmail.trim().toLowerCase();

  return {
    isSentByMe,
    fromName,
    fromEmail,
    showFromEmail,
    toDisplay,
    toList,
    ccDisplay,
    ccList,
    listDisplaySender,
    folderLabel: ctx.folderLabel,
  };
}
