import { ConnectedAccount, DraftItem, EmailItem, ImapFolderItem } from '../types/mail';
import { isEmailInTrash } from './folderMatching';

export type AccountScope = 'all' | string;

/**
 * Checks whether an email belongs to the selected account scope.
 * - `'all'` matches every email.
 * - A specific `accountId` matches emails with that `accountId`.
 * - Legacy/local emails with `accountId == null` fall back to `defaultAccountId`
 *   so previously saved local messages remain accessible under the default account.
 */
export function emailBelongsToAccount(
  email: Pick<EmailItem, 'accountId'>,
  scope: AccountScope,
  defaultAccountId?: string | null
): boolean {
  if (!scope || scope === 'all') return true;
  if (email.accountId) {
    return email.accountId === scope;
  }
  return Boolean(defaultAccountId && scope === defaultAccountId);
}

export function filterEmailsByAccount(
  emails: EmailItem[],
  scope: AccountScope,
  defaultAccountId?: string | null
): EmailItem[] {
  if (!scope || scope === 'all') return emails;
  return emails.filter((e) => emailBelongsToAccount(e, scope, defaultAccountId));
}

export function filterImapFoldersByAccount(
  imapFolders: ImapFolderItem[],
  scope: AccountScope
): ImapFolderItem[] {
  if (!scope || scope === 'all') return imapFolders;
  return imapFolders.filter((f) => f.accountId === scope);
}

/**
 * Computes unread inbox count for a given account (or `'all'` accounts),
 * excluding archived and trash messages.
 */
export function getAccountInboxUnreadCount(
  emails: EmailItem[],
  scope: AccountScope,
  defaultAccountId: string | null | undefined,
  imapFolders: ImapFolderItem[]
): number {
  return emails.filter(
    (e) =>
      e.folder === 'inbox' &&
      !e.archived &&
      e.unread &&
      !isEmailInTrash(e, imapFolders) &&
      emailBelongsToAccount(e, scope, defaultAccountId)
  ).length;
}

/**
 * Resolves a persisted or requested account scope against the current list of accounts.
 * Falls back to `'all'` if there are <= 1 accounts or the stored account no longer exists.
 */
export function resolveSelectedAccountId(
  candidate: string | null | undefined,
  accounts: Pick<ConnectedAccount, 'id'>[]
): AccountScope {
  if (!candidate || candidate === 'all' || accounts.length <= 1) {
    return 'all';
  }
  return accounts.some((a) => a.id === candidate) ? candidate : 'all';
}

/**
 * Resolves which account ID should be used when composing/sending an email.
 */
export function resolveComposeAccountId(
  selectedAccountId: AccountScope,
  accounts: Pick<ConnectedAccount, 'id' | 'isDefault'>[],
  preferredAccountId?: string | null
): string | undefined {
  if (preferredAccountId && accounts.some((a) => a.id === preferredAccountId)) {
    return preferredAccountId;
  }
  if (
    selectedAccountId !== 'all' &&
    accounts.some((a) => a.id === selectedAccountId)
  ) {
    return selectedAccountId;
  }
  return (accounts.find((a) => a.isDefault) || accounts[0])?.id;
}

/**
 * Filters unified drafts (local + remote cloud drafts) by selected account scope.
 * Local drafts stay visible across accounts unless they explicitly belong to a remote account.
 */
export function filterUnifiedDraftsByAccount(
  unifiedDrafts: DraftItem[],
  scope: AccountScope,
  accounts: Pick<ConnectedAccount, 'id' | 'email'>[]
): DraftItem[] {
  if (!scope || scope === 'all') return unifiedDrafts;
  const targetAcc = accounts.find((a) => a.id === scope);
  if (!targetAcc) return unifiedDrafts;
  const targetEmailLower = targetAcc.email.trim().toLowerCase();
  return unifiedDrafts.filter((d) => {
    if (d.source !== 'remote') return true;
    if (!d.accountEmail) return true;
    return d.accountEmail.trim().toLowerCase() === targetEmailLower;
  });
}

/**
 * Returns a concise human-readable mailbox label for subtle attribution in "All Mailboxes" mode.
 */
export function getAccountCompactLabel(
  account: Pick<ConnectedAccount, 'email' | 'provider' | 'badgeChar'>
): string {
  const email = account.email.trim();
  const atIdx = email.indexOf('@');
  if (atIdx > 0) {
    const domain = email.slice(atIdx + 1).toLowerCase();
    if (domain === 'qq.com') return 'QQ 邮箱';
    if (domain === 'foxmail.com') return 'Foxmail';
    if (domain === 'gmail.com') return 'Gmail';
    if (domain === '163.com') return '网易 163';
    if (domain === '126.com') return '网易 126';
    if (domain === 'outlook.com' || domain === 'hotmail.com' || domain === 'live.com') {
      return 'Outlook';
    }
    if (domain === 'icloud.com' || domain === 'me.com') return 'iCloud';
    return domain;
  }
  return account.provider || account.badgeChar || email;
}

export interface HeaderAccountContext {
  mode: 'all' | 'account' | 'none';
  label: string;
  subtitle?: string;
  badgeChar?: string;
  accountId?: string;
  canSwitch: boolean;
}

/**
 * Resolves the top AppHeader account context display (icon + name).
 * - Multi-account + 'all' scope -> '全部邮箱' with all_inbox icon.
 * - Multi-account + specific account -> that account's badgeChar + email.
 * - Single connected account -> that account's badgeChar + email (no switcher).
 */
export function getHeaderAccountContext(
  selectedAccountId: AccountScope,
  accounts: Pick<ConnectedAccount, 'id' | 'email' | 'badgeChar' | 'description' | 'provider'>[]
): HeaderAccountContext {
  if (accounts.length === 0) {
    return { mode: 'none', label: '', canSwitch: false };
  }
  if (accounts.length === 1) {
    const sole = accounts[0];
    return {
      mode: 'account',
      label: sole.email,
      subtitle: sole.description || sole.provider,
      badgeChar: sole.badgeChar || sole.email.charAt(0).toUpperCase(),
      accountId: sole.id,
      canSwitch: false,
    };
  }
  if (selectedAccountId !== 'all') {
    const active = accounts.find((a) => a.id === selectedAccountId);
    if (active) {
      return {
        mode: 'account',
        label: active.email,
        subtitle: active.description || active.provider,
        badgeChar: active.badgeChar || active.email.charAt(0).toUpperCase(),
        accountId: active.id,
        canSwitch: true,
      };
    }
  }
  return {
    mode: 'all',
    label: '全部邮箱',
    subtitle: `${accounts.length} 个已连接邮箱`,
    canSwitch: true,
  };
}

