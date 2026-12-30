import { DraftItem, EmailItem, ImapFolderItem, MailFolder } from '../types/mail';

export type UnifiedSystemKind = 'sent' | 'drafts' | 'archive' | 'trash' | 'junk';

export const UNIFIED_SYSTEM_KINDS = new Set<string>([
  'sent',
  'drafts',
  'archive',
  'trash',
  'junk',
]);

export function isUnifiedSystemKind(value: string): value is UnifiedSystemKind {
  return (
    value === 'sent' ||
    value === 'drafts' ||
    value === 'archive' ||
    value === 'trash' ||
    value === 'junk'
  );
}

export function resolveCanonicalFolder(
  folder: MailFolder,
  imapFolders: ImapFolderItem[]
): MailFolder {
  if (!folder.startsWith('imap:')) return folder;
  const matched = imapFolders.find((f) => f.folderKey === folder);
  if (matched && isUnifiedSystemKind(matched.kind) && matched.kind !== 'drafts') {
    return matched.kind;
  }
  return folder;
}

const VIRTUAL_CONTAINER_NAMES = new Set<string>([
  '其他文件夹',
  '我的文件夹',
  'other folders',
  '[gmail]',
  '[google mail]',
  '[qqmail]',
  '[exmail]',
]);

export function isVirtualContainerFolder(folder: ImapFolderItem): boolean {
  if (folder.emailCount > 0) return false;
  return VIRTUAL_CONTAINER_NAMES.has(folder.displayName.trim().toLowerCase());
}

export function getCustomImapFolders(imapFolders: ImapFolderItem[]): ImapFolderItem[] {
  return imapFolders.filter((f) => f.kind === 'custom' && !isVirtualContainerFolder(f));
}

export function getSystemImapFoldersByKind(
  imapFolders: ImapFolderItem[],
  kind: UnifiedSystemKind
): ImapFolderItem[] {
  return imapFolders.filter((f) => f.kind === kind);
}

export function getFolderKeysByKind(
  imapFolders: ImapFolderItem[],
  kind: UnifiedSystemKind
): Set<string> {
  return new Set(imapFolders.filter((f) => f.kind === kind).map((f) => f.folderKey));
}

export function isEmailInTrash(email: EmailItem, imapFolders: ImapFolderItem[]): boolean {
  if (email.folder === 'trash') return true;
  return imapFolders.some((f) => f.kind === 'trash' && f.folderKey === email.folder);
}

export function isEmailInDrafts(email: EmailItem, imapFolders: ImapFolderItem[]): boolean {
  if (email.folder === 'drafts') return true;
  return imapFolders.some((f) => f.kind === 'drafts' && f.folderKey === email.folder);
}

export function emailBelongsToFolder(
  email: EmailItem,
  activeFolder: MailFolder,
  imapFolders: ImapFolderItem[]
): boolean {
  const trashKeys = getFolderKeysByKind(imapFolders, 'trash');
  const inTrash = email.folder === 'trash' || trashKeys.has(email.folder);

  if (activeFolder === 'trash') {
    return inTrash;
  }

  // Never leak Trash emails into other views
  if (inTrash) {
    return false;
  }

  if (activeFolder === 'inbox') {
    return email.folder === 'inbox' && !email.archived;
  }

  if (activeFolder === 'sent') {
    const sentKeys = getFolderKeysByKind(imapFolders, 'sent');
    return !email.archived && (email.folder === 'sent' || sentKeys.has(email.folder));
  }

  if (activeFolder === 'archive') {
    const archiveKeys = getFolderKeysByKind(imapFolders, 'archive');
    return email.folder === 'archive' || !!email.archived || archiveKeys.has(email.folder);
  }

  if (activeFolder === 'junk') {
    const junkKeys = getFolderKeysByKind(imapFolders, 'junk');
    return !email.archived && (email.folder === 'junk' || junkKeys.has(email.folder));
  }

  return email.folder === activeFolder && !email.archived;
}

function parseRecipientList(raw?: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(/[,;]/)
    .map((part) => {
      const trimmed = part.trim();
      if (!trimmed) return '';
      const angle = trimmed.match(/<([^>]+)>/);
      return (angle ? angle[1] : trimmed).trim();
    })
    .filter((v) => v.length > 0 && v !== '我' && v !== 'unknown@unknown');
}

export function buildUnifiedDrafts(
  localDrafts: DraftItem[],
  emails: EmailItem[],
  imapFolders: ImapFolderItem[]
): DraftItem[] {
  const draftFolders = getSystemImapFoldersByKind(imapFolders, 'drafts');
  const draftFolderMap = new Map(draftFolders.map((f) => [f.folderKey, f]));

  const normalizedLocal: DraftItem[] = localDrafts.map((d) => ({
    ...d,
    source: 'local',
  }));

  const remoteDrafts: DraftItem[] = emails
    .filter((m) => draftFolderMap.has(m.folder))
    .map((m) => {
      const folderMeta = draftFolderMap.get(m.folder);
      const recipients = parseRecipientList(m.recipient);
      const bodyText = m.paragraphs
        .filter((p) => p !== '（此邮件暂无纯文本正文）')
        .join('\n\n');
      return {
        id: `remote-draft-${m.id}`,
        recipients,
        cc: m.cc || '',
        subject: m.subject === '（无主题）' ? '' : m.subject,
        body: bodyText,
        bodyHtml: m.bodyHtml ?? null,
        attachments: m.attachments && m.attachments.length > 0 ? m.attachments : m.attachment ? [m.attachment] : [],
        updatedAt: m.time || m.fullTime,
        source: 'remote' as const,
        remoteEmailId: m.id,
        accountEmail: folderMeta?.accountEmail || undefined,
      };
    });

  return [...normalizedLocal, ...remoteDrafts];
}
