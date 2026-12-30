import { invoke } from '@tauri-apps/api/core';
import { listen, UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { formatEmailFullTime } from '../utils/dateFormat';
import {
  AccountConfigInput,
  AppVersionInfo,
  BackupExportResult,
  BackupImportMode,
  BackupImportSummary,
  BatchEmailAction,
  CacheStats,
  CardDavConfigInput,
  CardDavConfigState,
  ConnectedAccount,
  ContactAttachment,
  ContactItem,
  ContactSyncResult,
  DirectoryContact,
  DraftItem,
  EmailAttachment,
  EmailItem,
  EmailSearchMatch,
  EmailSearchResult,
  EmailSummaryRecord,
  EmailTranslationRecord,
  FilterRuleItem,
  FilterToastItem,
  ImapFolderItem,
  InstallUpdateResult,
  LlmProfile,
  LoadOlderResult,
  PickedBackupFile,
  ScheduledEmailItem,
  SendEmailPayload,
  SmartFolderItem,
  SyncSummary,
  SystemSettingsState,
  TestConnectionInput,
  TestConnectionResult,
  TranslationEngine,
  TranslationTargetLang,
  UpdateCheckResult,
  UpdateDownloadResult,
  UpdateProgressEvent,
  UserProfile,
  WorkspaceSnapshot,
} from '../types/mail';
import { isMobileUserAgent } from '../utils/mobileSync';
import { evaluateEmailSearchMatch, tokenizeSearchQuery } from '../utils/searchHighlight';

export interface ProviderPreset {
  id: string;
  label: string;
  icon: string;
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
  hint: string;
}

export const EMAIL_PROVIDER_PRESETS: Record<string, ProviderPreset> = {
  qq: {
    id: 'qq',
    label: 'QQ 邮箱',
    icon: 'mark_email_read',
    imapHost: 'imap.qq.com',
    imapPort: 993,
    smtpHost: 'smtp.qq.com',
    smtpPort: 465,
    hint: '需在 QQ 邮箱「设置 → 账户」中开启 IMAP/SMTP 服务并获取 16 位授权码',
  },
  netease163: {
    id: 'netease163',
    label: '网易 163',
    icon: 'mail',
    imapHost: 'imap.163.com',
    imapPort: 993,
    smtpHost: 'smtp.163.com',
    smtpPort: 465,
    hint: '需在 163 邮箱「设置 → POP3/SMTP/IMAP」中开启服务并生成客户端授权密码',
  },
  gmail: {
    id: 'gmail',
    label: 'Gmail',
    icon: 'alternate_email',
    imapHost: 'imap.gmail.com',
    imapPort: 993,
    smtpHost: 'smtp.gmail.com',
    smtpPort: 465,
    hint: '需开启 Google 两步验证后生成 16 位「应用专用密码」',
  },
  outlook: {
    id: 'outlook',
    label: 'Outlook / 365',
    icon: 'business',
    imapHost: 'outlook.office365.com',
    imapPort: 993,
    smtpHost: 'smtp.office365.com',
    smtpPort: 587,
    hint: '支持 STARTTLS (587) 安全认证发信',
  },
  custom: {
    id: 'custom',
    label: '企业 / 自定义 IMAP',
    icon: 'dns',
    imapHost: 'imap.exmail.qq.com',
    imapPort: 993,
    smtpHost: 'smtp.exmail.qq.com',
    smtpPort: 465,
    hint: '支持任意标准 IMAP/SMTP 邮箱（腾讯企业邮、阿里企业邮、自建邮局等）',
  },
};

export interface CardDavPreset {
  id: string;
  label: string;
  serverUrl: string;
  hint: string;
}

export const CARDDAV_PRESETS: CardDavPreset[] = [
  {
    id: 'exmail_qq',
    label: '企业微信 / 腾讯企业邮',
    serverUrl: 'https://dav.exmail.qq.com',
    hint: '使用企业邮箱账号 + 客户端专用密码（默认自动复用已连接的邮箱凭证）',
  },
  {
    id: 'qq',
    label: 'QQ 邮箱',
    serverUrl: 'https://carddav.qq.com',
    hint: '使用 QQ 邮箱账号与授权码同步通讯录',
  },
  {
    id: 'qiye163',
    label: '网易企业邮',
    serverUrl: 'https://dav.qiye.163.com',
    hint: '支持网易企业邮箱 CardDAV 通讯录同步',
  },
  {
    id: 'alimail',
    label: '阿里企业邮',
    serverUrl: 'https://dav.alimail.com',
    hint: '使用阿里企业邮箱账号与客户端密码同步',
  },
  {
    id: 'icloud',
    label: 'iCloud 通讯录',
    serverUrl: 'https://contacts.icloud.com',
    hint: '需使用 Apple ID 与 App 专用密码',
  },
  {
    id: 'custom',
    label: '自定义 CardDAV',
    serverUrl: '',
    hint: '填写任意标准 RFC 6352 CardDAV 服务器地址（如 Nextcloud / 自建邮局）',
  },
];

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
  );
}

function isDevMobileDemoPreview(): boolean {
  if (!import.meta.env.DEV || typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return Boolean(params.get('demoView')) && params.get('demoPlatform') === 'mobile';
  } catch {
    return false;
  }
}

interface LinenAndroidBackupBridge {
  pickBackupFile?: () => string;
  saveBackupFile?: (fileName: string, content: string) => string;
  shareBackupFile?: (fileName: string, content: string) => string;
  resetPendingState?: () => string;
}

interface LinenAndroidWindow extends Window {
  LinenAndroidBackup?: LinenAndroidBackupBridge;
  LinenAndroidUpdater?: unknown;
  __linenOnAndroidBackupPicked?: (payload: {
    status?: string;
    fileName?: string;
    content?: string;
    message?: string;
  }) => void;
  __linenOnAndroidBackupSaved?: (payload: {
    status?: string;
    fileName?: string;
    message?: string;
  }) => void;
  __linenOnAndroidBackupShared?: (payload: {
    status?: string;
    fileName?: string;
    message?: string;
  }) => void;
}

let cancelPendingAndroidPick: (() => void) | null = null;
let cancelPendingAndroidSave: (() => void) | null = null;
let cancelPendingAndroidShare: (() => void) | null = null;

export class AndroidBackupBridgeLaunchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AndroidBackupBridgeLaunchError';
  }
}

function getAndroidBackupBridge(): LinenAndroidBackupBridge | null {
  if (typeof window === 'undefined') return null;
  const w = window as LinenAndroidWindow;
  return w.LinenAndroidBackup ?? null;
}

function hasAndroidNativeBridge(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as LinenAndroidWindow;
  return Boolean(w.LinenAndroidBackup || w.LinenAndroidUpdater);
}

export function isMobileNativeRuntime(): boolean {
  return (
    hasAndroidNativeBridge() ||
    (isTauriRuntime() && isMobileUserAgent()) ||
    isDevMobileDemoPreview()
  );
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function isSafeExternalUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export function matchesFilterRule(mail: EmailItem, rule: FilterRuleItem): boolean {
  const requireAtt = Boolean(rule.hasAttachment);
  if (requireAtt && !mail.attachment && (!mail.attachments || mail.attachments.length === 0)) {
    return false;
  }
  const activeConds = (rule.conditions || []).filter((c) => c.value.trim().length > 0);
  if (activeConds.length === 0) {
    return requireAtt;
  }
  const body = mail.paragraphs.join('\n').toLowerCase();
  const senderEmailLower = mail.email.trim().toLowerCase();
  const senderNameLower = mail.sender.trim().toLowerCase();
  const recipientLower = (mail.recipient || '').toLowerCase();

  const evalCond = (c: { field: string; op: string; value: string }) => {
    const needle = c.value.trim().toLowerCase();
    if (!needle) return false;
    let hay = mail.subject.toLowerCase();
    if (c.field === '发件人') hay = `${senderNameLower} ${senderEmailLower}`;
    else if (c.field === '收件人') hay = recipientLower;
    else if (c.field === '正文') hay = body;
    if (c.op === '包含') return hay.includes(needle);
    if (c.op === '不包含') return !hay.includes(needle);
    if (c.op === '完全等于') {
      if (c.field === '发件人') {
        return (
          senderEmailLower === needle ||
          senderNameLower === needle ||
          hay.trim() === needle
        );
      }
      if (c.field === '收件人') {
        return (
          recipientLower.trim() === needle ||
          recipientLower.split(/[,;]/).some((part) => part.trim() === needle)
        );
      }
      return hay.trim() === needle;
    }
    return hay.includes(needle);
  };
  return rule.logic === 'OR'
    ? activeConds.some(evalCond)
    : activeConds.every(evalCond);
}

function guessAttachmentIcon(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.png') || lower.endsWith('.webp')) {
    return 'image';
  }
  if (lower.endsWith('.csv') || lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
    return 'table_chart';
  }
  if (lower.endsWith('.zip') || lower.endsWith('.rar') || lower.endsWith('.7z')) {
    return 'folder_zip';
  }
  return 'description';
}

function extractEmailsFromHeaderStr(raw?: string | null): string[] {
  if (!raw) return [];
  const out: string[] = [];
  for (const part of raw.split(/[,;]/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/<([^>]+)>/);
    const addr = (match ? match[1] : trimmed).replace(/^"|"$/g, '').trim().toLowerCase();
    if (addr.includes('@') && !addr.includes(' ')) {
      out.push(addr);
    }
  }
  return out;
}

/**
 * Merges static/seeded contacts, SQLite directory contacts (CardDAV / VCF / CSV / harvested To & Cc),
 * and live email threads & attachments into a unified ContactItem list.
 */
export function aggregateContactsFromEmails(
  emails: EmailItem[],
  seedContacts: ContactItem[],
  starredEmails: string[],
  directoryContacts: DirectoryContact[] = [],
  primaryEmail = ''
): ContactItem[] {
  const byEmail = new Map<string, ContactItem>();
  const starSet = new Set(starredEmails.map((s) => s.toLowerCase()));
  const myDomain = primaryEmail.includes('@') ? primaryEmail.split('@')[1].toLowerCase() : '';

  for (const c of seedContacts) {
    const key = c.email.toLowerCase();
    byEmail.set(key, {
      ...c,
      starred: starSet.size > 0 ? starSet.has(key) || c.starred : c.starred,
      attachments: [...c.attachments],
      threads: [...c.threads],
    });
  }

  for (const dc of directoryContacts) {
    const key = dc.email.trim().toLowerCase();
    if (!key || !key.includes('@') || key === 'unknown@unknown') continue;
    const domain = key.split('@')[1] || '外部联系人';
    const localPart = key.split('@')[0] || key;
    const displayName = dc.name.trim() || localPart;
    const isTeam =
      dc.source === 'carddav' ||
      dc.source === 'import' ||
      (myDomain !== '' && domain === myDomain);
    const roleLabel =
      [dc.department, dc.role].filter(Boolean).join(' · ') ||
      (dc.source === 'carddav'
        ? '企业通讯录'
        : dc.source === 'import'
        ? '已导入通讯录'
        : domain);
    const normalizedSource: 'carddav' | 'import' | 'email' =
      dc.source === 'carddav' ? 'carddav' : dc.source === 'import' ? 'import' : 'email';

    const existing = byEmail.get(key);
    if (!existing) {
      byEmail.set(key, {
        id: `contact-${key}`,
        name: displayName,
        role: roleLabel,
        department: dc.department || '',
        source: normalizedSource,
        email: key,
        avatarImg: null,
        initials: displayName.charAt(0).toUpperCase() || '联',
        group: isTeam ? 'team' : 'partner',
        groupLabel:
          dc.source === 'carddav'
            ? '企业通讯录'
            : dc.source === 'import'
            ? '导入通讯录'
            : isTeam
            ? '团队协作'
            : '往来联系人',
        starred: starSet.has(key),
        lastActive: dc.updatedAt || '通讯录',
        attachments: [],
        threads: [],
      });
    } else {
      const existingIsFallback = existing.name.toLowerCase() === localPart;
      if (existingIsFallback && displayName.toLowerCase() !== localPart) {
        existing.name = displayName;
        existing.initials = displayName.charAt(0).toUpperCase();
      }
      if (dc.department) existing.department = dc.department;
      if (dc.role || dc.department) existing.role = roleLabel;
      if (normalizedSource === 'carddav' || normalizedSource === 'import') {
        existing.source = normalizedSource;
        existing.group = 'team';
        existing.groupLabel = normalizedSource === 'carddav' ? '企业通讯录' : '导入通讯录';
      }
    }
  }

  for (const mail of emails) {
    const key = mail.email.trim().toLowerCase();
    if (!key || key === 'unknown@unknown') continue;

    let contact = byEmail.get(key);
    const cleanName = mail.sender.replace(/^我\s*→\s*/, '').trim() || key.split('@')[0];
    if (!contact) {
      const domain = key.split('@')[1] || '外部联系人';
      const isSameCompany = myDomain !== '' && domain === myDomain;
      contact = {
        id: `contact-${key}`,
        name: cleanName,
        role: domain,
        source: 'email',
        email: mail.email,
        avatarImg: mail.avatarImg,
        initials: mail.initials || cleanName.charAt(0).toUpperCase(),
        group: isSameCompany ? 'team' : 'partner',
        groupLabel: isSameCompany ? '团队协作' : '往来联系人',
        starred: starSet.has(key),
        lastActive: formatEmailFullTime(mail.timestampMs, mail.fullTime),
        attachments: [],
        threads: [],
      };
      byEmail.set(key, contact);
    } else {
      const localPart = key.split('@')[0];
      if (
        contact.name.toLowerCase() === localPart &&
        cleanName.toLowerCase() !== localPart &&
        !cleanName.includes('@')
      ) {
        contact.name = cleanName;
        contact.initials = cleanName.charAt(0).toUpperCase();
      }
      if (!contact.lastActive || contact.lastActive === '通讯录') {
        contact.lastActive = formatEmailFullTime(mail.timestampMs, mail.fullTime);
      }
    }

    const resolvedFullTime = formatEmailFullTime(mail.timestampMs, mail.fullTime);

    if (!contact.threads.some((t) => t.emailId === mail.id || t.subject === mail.subject)) {
      contact.threads.unshift({
        subject: mail.subject,
        time: resolvedFullTime,
        snippet: mail.preview,
        emailId: mail.id,
      });
    }

    const mailAtts: EmailAttachment[] =
      mail.attachments && mail.attachments.length > 0
        ? mail.attachments
        : mail.attachment
        ? [mail.attachment]
        : [];

    for (const att of mailAtts) {
      if (
        !contact.attachments.some(
          (a) => (att.id && a.id === att.id) || (a.name === att.name && a.emailId === mail.id)
        )
      ) {
        const entry: ContactAttachment = {
          id: att.id,
          name: att.name,
          size: att.size,
          date: resolvedFullTime,
          dir: mail.folder === 'sent' ? '我发送' : '对方发送',
          icon: guessAttachmentIcon(att.name),
          emailId: mail.id,
          contentBase64: att.contentBase64,
        };
        contact.attachments.unshift(entry);
      }
    }

    // Also harvest To & Cc participants from emails in case directoryContacts hasn't synced them yet
    const otherAddresses = [
      ...extractEmailsFromHeaderStr(mail.recipient),
      ...extractEmailsFromHeaderStr(mail.cc),
    ];
    for (const otherEmail of otherAddresses) {
      if (
        otherEmail === key ||
        otherEmail === 'unknown@unknown' ||
        (primaryEmail && otherEmail === primaryEmail.trim().toLowerCase())
      ) {
        continue;
      }
      if (!byEmail.has(otherEmail)) {
        const domain = otherEmail.split('@')[1] || '外部联系人';
        const localPart = otherEmail.split('@')[0] || otherEmail;
        const isSameCompany = myDomain !== '' && domain === myDomain;
        byEmail.set(otherEmail, {
          id: `contact-${otherEmail}`,
          name: localPart,
          role: domain,
          source: 'email',
          email: otherEmail,
          avatarImg: null,
          initials: localPart.charAt(0).toUpperCase(),
          group: isSameCompany ? 'team' : 'partner',
          groupLabel: isSameCompany ? '团队协作' : '往来联系人',
          starred: starSet.has(otherEmail),
          lastActive: resolvedFullTime,
          attachments: [],
          threads: [
            {
              subject: mail.subject,
              time: resolvedFullTime,
              snippet: mail.preview,
              emailId: mail.id,
            },
          ],
        });
      }
    }
  }

  return Array.from(byEmail.values());
}

export const mailService = {
  isDesktop: isTauriRuntime,

  async getWorkspace(): Promise<WorkspaceSnapshot | null> {
    if (!isTauriRuntime()) return null;
    return invoke<WorkspaceSnapshot>('get_workspace');
  },

  async searchEmails(
    query: string,
    options?: {
      accountId?: string | null;
      fallbackEmails?: EmailItem[];
      limit?: number;
    }
  ): Promise<EmailSearchResult> {
    const terms = tokenizeSearchQuery(query);
    if (terms.length === 0) {
      return {
        query,
        terms: [],
        emails: [],
        matchesById: {},
        source: isTauriRuntime() ? 'sqlite' : 'memory',
        total: 0,
      };
    }

    const scopedAccountId =
      options?.accountId && options.accountId !== 'all' ? options.accountId : null;
    const limit = options?.limit ?? 200;

    if (isTauriRuntime()) {
      try {
        const rows = await invoke<EmailItem[]>('search_emails', {
          query: query.trim(),
          accountId: scopedAccountId,
          limit,
        });
        const matchesById: Record<string, EmailSearchMatch> = {};
        const matchedEmails: EmailItem[] = [];

        for (const item of rows) {
          const match = evaluateEmailSearchMatch(item, query);
          if (match) {
            matchesById[item.id] = match;
            matchedEmails.push(item);
          }
        }

        return {
          query,
          terms,
          emails: matchedEmails,
          matchesById,
          source: 'sqlite',
          total: matchedEmails.length,
        };
      } catch {
        // Fall through cleanly to local in-memory full-text search if SQLite invoke fails
      }
    }

    const pool = options?.fallbackEmails || [];
    const matchesById: Record<string, EmailSearchMatch> = {};
    const matchedEmails: EmailItem[] = [];

    for (const item of pool) {
      if (scopedAccountId && item.accountId && item.accountId !== scopedAccountId) {
        continue;
      }
      const match = evaluateEmailSearchMatch(item, query);
      if (match) {
        matchesById[item.id] = match;
        matchedEmails.push(item);
        if (matchedEmails.length >= limit) break;
      }
    }

    return {
      query,
      terms,
      emails: matchedEmails,
      matchesById,
      source: 'memory',
      total: matchedEmails.length,
    };
  },

  async testAccountConnection(input: TestConnectionInput): Promise<TestConnectionResult> {
    if (isTauriRuntime()) {
      return invoke<TestConnectionResult>('test_account_connection', { input });
    }
    // Web preview fallback validation
    if (!input.email.includes('@') || !input.imapHost || !input.smtpHost) {
      return {
        success: false,
        imapOk: false,
        smtpOk: false,
        latencyMs: 0,
        message: '请填写完整的邮箱地址、IMAP 与 SMTP 主机地址',
      };
    }
    if (!input.authCode.trim()) {
      return {
        success: false,
        imapOk: false,
        smtpOk: false,
        latencyMs: 0,
        message: '请输入邮箱授权码或密码',
      };
    }
    return {
      success: true,
      imapOk: true,
      smtpOk: true,
      latencyMs: 128,
      message: '参数格式校验通过（打包为 Windows .exe 后将执行真实 TLS IMAP/SMTP 握手测试）',
    };
  },

  async saveAccount(input: AccountConfigInput): Promise<ConnectedAccount | null> {
    if (!isTauriRuntime()) return null;
    return invoke<ConnectedAccount>('save_account', { input });
  },

  async setDefaultAccount(accountId: string): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('set_default_account', { accountId });
  },

  async deleteAccount(accountId: string): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('delete_account', { accountId });
  },

  async syncAllAccounts(): Promise<SyncSummary> {
    if (isTauriRuntime()) {
      return invoke<SyncSummary>('sync_all_accounts');
    }
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    return {
      fetchedCount: 0,
      newUnreadCount: 0,
      syncedAccounts: 1,
      errors: [],
      syncedAt: `${hh}:${mm}:${ss}`,
    };
  },

  async loadOlderEmails(
    batchSize = 100,
    folderKey?: string,
    accountId?: string | null
  ): Promise<LoadOlderResult> {
    if (isTauriRuntime()) {
      return invoke<LoadOlderResult>('load_older_emails', {
        batchSize,
        folderKey: folderKey && folderKey !== 'inbox' ? folderKey : null,
        accountId: accountId && accountId !== 'all' ? accountId : null,
      });
    }
    return {
      fetchedCount: 0,
      hasMore: false,
      remainingCount: 0,
      errors: [],
    };
  },

  async refreshImapFolders(): Promise<ImapFolderItem[]> {
    if (isTauriRuntime()) {
      return invoke<ImapFolderItem[]>('refresh_imap_folders');
    }
    return [];
  },

  async syncImapFolder(folderId: string): Promise<number> {
    if (isTauriRuntime()) {
      return invoke<number>('sync_imap_folder', { folderId });
    }
    return 0;
  },

  async createImapFolder(folderName: string, accountId?: string): Promise<ImapFolderItem> {
    const clean = folderName.trim();
    if (!clean) {
      throw new Error('文件夹名称不能为空');
    }
    if (clean.includes('/') || clean.includes('\\')) {
      throw new Error('文件夹名称不能包含斜杠 / 或 \\');
    }
    if (isTauriRuntime()) {
      return invoke<ImapFolderItem>('create_imap_folder', {
        folderName: clean,
        accountId: accountId || null,
      });
    }
    const accId = accountId || 'local';
    const id = `${accId}:${clean}`;
    return {
      id,
      accountId: accId,
      accountEmail: '',
      rawName: clean,
      displayName: clean,
      folderKey: `imap:${accId}:${clean}`,
      delimiter: '/',
      kind: 'custom',
      lastUid: 0,
      syncedAt: null,
      emailCount: 0,
      unreadCount: 0,
    };
  },

  async renameImapFolder(folderId: string, newName: string): Promise<ImapFolderItem> {
    const clean = newName.trim();
    if (!clean) {
      throw new Error('新文件夹名称不能为空');
    }
    if (/[\\/*%]/.test(clean)) {
      throw new Error('文件夹名称不能包含 /、\\、* 或 % 等特殊字符');
    }
    if (isTauriRuntime()) {
      return invoke<ImapFolderItem>('rename_imap_folder', {
        folderId,
        newName: clean,
      });
    }
    const colonIdx = folderId.indexOf(':');
    const accId = colonIdx > 0 ? folderId.slice(0, colonIdx) : 'local';
    const nextId = `${accId}:${clean}`;
    return {
      id: nextId,
      accountId: accId,
      accountEmail: '',
      rawName: clean,
      displayName: clean,
      folderKey: `imap:${accId}:${clean}`,
      delimiter: '/',
      kind: 'custom',
      lastUid: 0,
      syncedAt: null,
      emailCount: 0,
      unreadCount: 0,
    };
  },

  async deleteImapFolder(folderId: string): Promise<void> {
    if (isTauriRuntime()) {
      await invoke('delete_imap_folder', { folderId });
    }
  },

  async moveEmailToFolder(emailId: string, targetFolderKey: string): Promise<void> {
    if (isTauriRuntime()) {
      await invoke('move_email_to_folder', { emailId, targetFolderKey });
    }
  },

  async sendEmail(payload: SendEmailPayload): Promise<EmailItem | null> {
    if (!isTauriRuntime()) return null;
    return invoke<EmailItem>('send_email', { payload });
  },

  async scheduleEmail(item: ScheduledEmailItem): Promise<ScheduledEmailItem | null> {
    if (!isTauriRuntime()) return null;
    return invoke<ScheduledEmailItem>('schedule_email', { item });
  },

  async cancelScheduledEmail(id: string): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('cancel_scheduled_email', { id });
  },

  async saveDraft(draft: DraftItem): Promise<DraftItem | null> {
    if (!isTauriRuntime()) return null;
    return invoke<DraftItem>('save_draft', { draft });
  },

  async deleteDraft(id: string): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('delete_draft', { id });
  },

  async updateEmailFlags(
    emailId: string,
    patch: { unread?: boolean; starred?: boolean; archived?: boolean; tag?: string }
  ): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('update_email_flags', {
      emailId,
      unread: patch.unread ?? null,
      starred: patch.starred ?? null,
      archived: patch.archived ?? null,
      tag: patch.tag ?? null,
    });
  },

  async deleteEmail(emailId: string): Promise<boolean> {
    if (!isTauriRuntime()) return false;
    return invoke<boolean>('delete_email', { emailId });
  },

  async permanentDeleteEmail(emailId: string): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('permanent_delete_email', { emailId });
  },

  async emptyTrash(accountId?: string | null): Promise<number> {
    if (!isTauriRuntime()) return 0;
    return invoke<number>('empty_trash', {
      accountId: accountId && accountId !== 'all' ? accountId : null,
    });
  },

  async markFolderAllRead(folderKey: string, accountId?: string | null): Promise<number> {
    const trimmed = folderKey.trim();
    if (!trimmed || !isTauriRuntime()) return 0;
    return invoke<number>('mark_folder_all_read', {
      folderKey: trimmed,
      accountId: accountId && accountId !== 'all' ? accountId : null,
    });
  },

  async batchOperateEmails(
    emailIds: string[],
    action: BatchEmailAction,
    value?: string | null
  ): Promise<number> {
    const uniqueIds = Array.from(new Set(emailIds.map((id) => id.trim()).filter(Boolean)));
    if (uniqueIds.length === 0) return 0;
    if (!isTauriRuntime()) return uniqueIds.length;
    return invoke<number>('batch_operate_emails', {
      emailIds: uniqueIds,
      action,
      value: value ?? null,
    });
  },

  async pickAttachmentFiles(): Promise<EmailAttachment[] | null> {
    if (!isTauriRuntime() || isMobileNativeRuntime()) return null;
    return invoke<EmailAttachment[]>('pick_attachment_files');
  },

  async readAttachmentPaths(paths: string[]): Promise<EmailAttachment[]> {
    if (!isTauriRuntime() || paths.length === 0) return [];
    return invoke<EmailAttachment[]>('read_attachment_paths', { paths });
  },

  async subscribeDragDrop(
    handler: (event: { type: 'enter' | 'over' | 'drop' | 'leave'; paths?: string[] }) => void
  ): Promise<() => void> {
    if (!isTauriRuntime()) return () => {};
    try {
      const unlisten = await getCurrentWebview().onDragDropEvent((ev) => {
        const p = ev.payload;
        if (p.type === 'enter' || p.type === 'drop') {
          handler({ type: p.type, paths: p.paths });
        } else if (p.type === 'over' || p.type === 'leave') {
          handler({ type: p.type });
        }
      });
      return unlisten;
    } catch {
      return () => {};
    }
  },

  async downloadAttachment(
    att: { id?: string; name: string; contentBase64?: string | null },
    fallbackText?: string
  ): Promise<{ saved: boolean; message: string }> {
    if (isTauriRuntime() && att.id) {
      try {
        const savedPath = await invoke<string | null>('download_attachment', {
          attachmentId: att.id,
          fallbackName: att.name,
        });
        if (!savedPath) {
          return { saved: false, message: '已取消保存' };
        }
        return { saved: true, message: `已保存至 ${savedPath}` };
      } catch (err) {
        if (isMobileNativeRuntime()) {
          try {
            const [name, b64] = await invoke<[string, string]>('get_attachment_base64', {
              attachmentId: att.id,
              fallbackName: att.name,
            });
            const bin = atob(b64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            const blob = new Blob([bytes]);
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = name || att.name;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
            return { saved: true, message: `已开始下载 ${name || att.name}` };
          } catch {
            // fall through to original error
          }
        }
        return { saved: false, message: String(err) };
      }
    }

    // Browser download fallback (supports real uploaded base64 blobs or demo preview files)
    try {
      let blob: Blob;
      if (att.contentBase64) {
        const bin = atob(att.contentBase64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        blob = new Blob([bytes]);
      } else {
        const content =
          fallbackText ||
          `素笺 LinenMail 附件预览\n文件名：${att.name}\n\n（在 Windows Tauri 桌面版中将直接通过系统「另存为」对话框保存真实 IMAP 附件二进制文件。）\n`;
        blob = new Blob([content], { type: 'application/octet-stream' });
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = att.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      return { saved: true, message: `已开始下载 ${att.name}` };
    } catch {
      return { saved: false, message: `下载 ${att.name} 失败` };
    }
  },

  async getCacheStats(): Promise<CacheStats | null> {
    if (!isTauriRuntime()) return null;
    return invoke<CacheStats>('get_cache_stats');
  },

  async clearAttachmentCache(): Promise<CacheStats | null> {
    if (!isTauriRuntime()) return null;
    return invoke<CacheStats>('clear_attachment_cache');
  },

  async saveFilterRule(rule: FilterRuleItem, applyExisting: boolean): Promise<number | null> {
    if (!isTauriRuntime()) return null;
    return invoke<number>('save_filter_rule', { rule, applyExisting });
  },

  async runFilterRule(id: string): Promise<number | null> {
    if (!isTauriRuntime()) return null;
    return invoke<number>('run_filter_rule', { id });
  },

  async toggleFilterRule(id: string): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('toggle_filter_rule', { id });
  },

  async deleteFilterRule(id: string): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('delete_filter_rule', { id });
  },

  async saveSmartFolder(folder: SmartFolderItem): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('save_smart_folder', { folder });
  },

  async toggleSmartFolder(id: string): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('toggle_smart_folder', { id });
  },

  async deleteSmartFolder(id: string): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('delete_smart_folder', { id });
  },

  async saveLabel(id: string, name: string, dotClass: string): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('save_label', { id, name, dotClass });
  },

  async deleteLabel(id: string): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('delete_label', { id });
  },

  async saveLlmProfile(profile: LlmProfile): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('save_llm_profile', { profile });
  },

  async activateLlmProfile(id: string): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('activate_llm_profile', { id });
  },

  async deleteLlmProfile(id: string): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    return invoke<string | null>('delete_llm_profile', { id });
  },

  async invokeLlmChat(req: {
    profileId?: string;
    baseUrl?: string;
    apiKey?: string;
    model?: string;
    temperature?: number;
    apiFormat?: 'openai' | 'anthropic';
    messages: { role: string; content: string }[];
  }): Promise<string> {
    if (isTauriRuntime()) {
      return invoke<string>('invoke_llm_chat', { req });
    }
    const baseUrl = (req.baseUrl || '').trim().replace(/\/+$/, '');
    const lowerBase = baseUrl.toLowerCase();
    const useAnthropic =
      req.apiFormat === 'anthropic' ||
      (!req.apiFormat && (lowerBase.includes('anthropic') || lowerBase.endsWith('/messages')));

    if (useAnthropic) {
      const endpoint = lowerBase.endsWith('/messages')
        ? baseUrl
        : lowerBase.endsWith('/v1')
        ? `${baseUrl}/messages`
        : lowerBase.includes('anthropic.com') && !lowerBase.includes('/v1/')
        ? `${baseUrl}/v1/messages`
        : `${baseUrl}/messages`;
      const systemParts = req.messages
        .filter((m) => m.role === 'system' && m.content.trim())
        .map((m) => m.content);
      const chatMessages = req.messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: m.content,
        }));
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'anthropic-version': '2023-06-01',
          ...(req.apiKey ? { 'x-api-key': req.apiKey } : {}),
        },
        body: JSON.stringify({
          model: req.model || 'claude-sonnet-4-20250514',
          max_tokens: 4096,
          temperature: Math.min(1, Math.max(0, req.temperature ?? 0.3)),
          ...(systemParts.length > 0 ? { system: systemParts.join('\n\n') } : {}),
          messages: chatMessages.length > 0 ? chatMessages : [{ role: 'user', content: 'ping' }],
        }),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      const blocks = Array.isArray(data.content)
        ? data.content
            .map((b: { text?: string }) => b?.text || '')
            .filter(Boolean)
            .join('\n')
        : '';
      const content = blocks || data.choices?.[0]?.message?.content;
      if (!content) throw new Error('Empty Claude response');
      return content;
    }

    const endpoint = lowerBase.endsWith('/chat/completions')
      ? baseUrl
      : `${baseUrl}/chat/completions`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(req.apiKey ? { Authorization: `Bearer ${req.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: req.model || 'gpt-4o-mini',
        temperature: req.temperature ?? 0.3,
        messages: req.messages,
      }),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error('Empty AI response');
    return content;
  },

  async getEmailTranslation(
    emailId: string,
    targetLang?: TranslationTargetLang,
    engine?: TranslationEngine
  ): Promise<EmailTranslationRecord | null> {
    if (isTauriRuntime()) {
      return invoke<EmailTranslationRecord | null>('get_email_translation', {
        emailId,
        targetLang: targetLang ?? null,
        engine: engine ?? null,
      });
    }
    try {
      const raw = localStorage.getItem('linenmail_translations_v1');
      if (!raw) return null;
      const map = JSON.parse(raw) as Record<string, EmailTranslationRecord>;
      if (targetLang && engine) {
        return map[`${emailId}::${targetLang}::${engine}`] || null;
      }
      const candidates = Object.values(map)
        .filter((r) => r.emailId === emailId)
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      return candidates[0] || null;
    } catch {
      return null;
    }
  },

  async saveEmailTranslation(record: EmailTranslationRecord): Promise<void> {
    if (isTauriRuntime()) {
      await invoke('save_email_translation', { record });
      return;
    }
    try {
      const raw = localStorage.getItem('linenmail_translations_v1');
      const map: Record<string, EmailTranslationRecord> = raw ? JSON.parse(raw) : {};
      map[`${record.emailId}::${record.targetLang}::${record.engine}`] = record;
      const entries = Object.entries(map);
      if (entries.length > 120) {
        entries.sort((a, b) => (b[1].updatedAt || '').localeCompare(a[1].updatedAt || ''));
        const trimmed = Object.fromEntries(entries.slice(0, 120));
        localStorage.setItem('linenmail_translations_v1', JSON.stringify(trimmed));
      } else {
        localStorage.setItem('linenmail_translations_v1', JSON.stringify(map));
      }
    } catch {
      // Ignore storage quota errors in preview
    }
  },

  async getEmailSummary(cacheKey: string): Promise<EmailSummaryRecord | null> {
    if (isTauriRuntime()) {
      return invoke<EmailSummaryRecord | null>('get_email_summary', { cacheKey });
    }
    try {
      const raw = localStorage.getItem('linenmail_summaries_v1');
      if (!raw) return null;
      const map = JSON.parse(raw) as Record<string, EmailSummaryRecord>;
      return map[cacheKey] || null;
    } catch {
      return null;
    }
  },

  async saveEmailSummary(record: EmailSummaryRecord): Promise<void> {
    if (isTauriRuntime()) {
      await invoke('save_email_summary', { record });
      return;
    }
    try {
      const raw = localStorage.getItem('linenmail_summaries_v1');
      const map: Record<string, EmailSummaryRecord> = raw ? JSON.parse(raw) : {};
      map[record.cacheKey] = record;
      const entries = Object.entries(map);
      if (entries.length > 80) {
        entries.sort((a, b) => (b[1].updatedAt || '').localeCompare(a[1].updatedAt || ''));
        const trimmed = Object.fromEntries(entries.slice(0, 80));
        localStorage.setItem('linenmail_summaries_v1', JSON.stringify(trimmed));
      } else {
        localStorage.setItem('linenmail_summaries_v1', JSON.stringify(map));
      }
    } catch {
      // Ignore storage quota errors in preview
    }
  },

  async fetchEmailHtml(emailId: string): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    return invoke<string | null>('fetch_email_html', { emailId });
  },

  async saveUserProfile(profile: UserProfile): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('save_user_profile', { profile });
  },

  async saveSystemSettings(settings: SystemSettingsState): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('save_system_settings', { settings });
  },

  async toggleContactStar(email: string): Promise<string[] | null> {
    if (!isTauriRuntime()) return null;
    return invoke<string[]>('toggle_contact_star', { email });
  },

  async getCardDavConfig(): Promise<CardDavConfigState | null> {
    if (!isTauriRuntime()) return null;
    return invoke<CardDavConfigState>('get_carddav_config');
  },

  async syncCardDavContacts(input: CardDavConfigInput): Promise<ContactSyncResult> {
    if (isTauriRuntime()) {
      return invoke<ContactSyncResult>('sync_carddav_contacts', { input });
    }
    throw new Error('CardDAV 网络同步需要在本地客户端运行，网页预览请使用「导入 VCF/CSV」体验');
  },

  async importContactsFile(): Promise<ContactSyncResult | null> {
    if (!isTauriRuntime() || isMobileNativeRuntime()) return null;
    return invoke<ContactSyncResult | null>('import_contacts_file');
  },

  async importContactsText(
    content: string,
    fileName: string
  ): Promise<ContactSyncResult | null> {
    if (!isTauriRuntime()) return null;
    return invoke<ContactSyncResult>('import_contacts_text', { content, fileName });
  },

  isMobileNative(): boolean {
    return isMobileNativeRuntime();
  },

  async previewFilterToast(
    payload: FilterToastItem
  ): Promise<{ mode: 'desktop' | 'web'; message: string }> {
    if (isTauriRuntime() && !isMobileNativeRuntime()) {
      await invoke('preview_filter_toast', { payload });
      return { mode: 'desktop', message: '已在屏幕右下角弹出自定义提醒' };
    }
    return { mode: 'web', message: '已在当前页面右下角展示样式预览' };
  },

  async sendTestNotification(): Promise<{ ok: boolean; mode?: 'desktop' | 'web'; message: string }> {
    if (isTauriRuntime()) {
      try {
        await invoke('send_test_notification');
        return {
          ok: true,
          mode: 'desktop',
          message: isMobileNativeRuntime()
            ? '已触发系统通知'
            : '已在屏幕右下角弹出过滤器样式提醒',
        };
      } catch (e) {
        return { ok: false, message: String(e) };
      }
    }
    return {
      ok: true,
      mode: 'web',
      message: '已在页面右下角展示自定义提醒预览（Windows 桌面端将浮于屏幕右下角）',
    };
  },

  async subscribeDesktopEvents(handlers: {
    onSyncComplete?: (summary: SyncSummary) => void;
    onTrayCompose?: () => void;
    onScheduledSent?: (id: string) => void;
    onOpenEmail?: (emailId: string) => void;
  }): Promise<() => void> {
    if (!isTauriRuntime()) return () => {};
    const unlisteners: UnlistenFn[] = [];
    if (handlers.onSyncComplete) {
      unlisteners.push(
        await listen<SyncSummary>('linenmail://sync-complete', (ev) =>
          handlers.onSyncComplete?.(ev.payload)
        )
      );
    }
    if (handlers.onTrayCompose) {
      unlisteners.push(
        await listen('linenmail://tray-compose', () => handlers.onTrayCompose?.())
      );
    }
    if (handlers.onScheduledSent) {
      unlisteners.push(
        await listen<string>('linenmail://scheduled-sent', (ev) =>
          handlers.onScheduledSent?.(ev.payload)
        )
      );
    }
    if (handlers.onOpenEmail) {
      unlisteners.push(
        await listen<string>('linenmail://open-email', (ev) =>
          handlers.onOpenEmail?.(ev.payload)
        )
      );
    }
    return () => {
      for (const fn of unlisteners) fn();
    };
  },

  async getAppVersionInfo(): Promise<AppVersionInfo> {
    if (!isTauriRuntime()) {
      return {
        version: '1.0.1',
        platform: 'web',
        arch: 'browser',
        channel: 'web-preview',
        channelLabel: '网页预览模式',
        portableMode: false,
      };
    }
    return invoke<AppVersionInfo>('get_app_version_info');
  },

  async checkForUpdates(mirrorUrl?: string): Promise<UpdateCheckResult> {
    if (!isTauriRuntime()) {
      return {
        hasUpdate: false,
        currentVersion: '1.0.1',
        latestVersion: '1.0.1',
        publishedAt: '',
        notes: '当前运行在网页预览环境，请在 Windows / macOS / Android 客户端中检查正式版本更新。',
        channel: 'web-preview',
        portableMode: false,
        downloadUrl: '',
        releasePageUrl: 'https://github.com/Lightofwang/LinenMail/releases/latest',
        fileName: '',
        sha256: '',
        size: 0,
        sourceUsed: 'github',
        usedFallback: false,
      };
    }
    return invoke<UpdateCheckResult>('check_for_updates', {
      mirrorUrl: mirrorUrl !== undefined ? mirrorUrl : null,
    });
  },

  async downloadUpdatePackage(version: string): Promise<UpdateDownloadResult> {
    if (!isTauriRuntime()) {
      throw new Error('在线下载与校验安装包仅支持在本地客户端环境中使用');
    }
    return invoke<UpdateDownloadResult>('download_update_package', {
      version,
    });
  },

  async cancelUpdateDownload(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke('cancel_update_download');
  },

  async installDownloadedUpdate(): Promise<InstallUpdateResult> {
    if (!isTauriRuntime()) {
      throw new Error('安装更新仅支持在本地客户端环境中使用');
    }
    return invoke<InstallUpdateResult>('install_downloaded_update');
  },

  async openReleasePage(url?: string): Promise<string> {
    if (!isTauriRuntime()) {
      const target =
        url && url.startsWith('https://github.com/Lightofwang/LinenMail')
          ? url
          : 'https://github.com/Lightofwang/LinenMail/releases/latest';
      return target;
    }
    const validatedUrl = await invoke<string>('open_release_page', {
      url: url ?? null,
    });
    // On Android mobile runtime, open the backend-validated HTTPS link via an anchor element
    if (isMobileNativeRuntime() && validatedUrl.startsWith('https://')) {
      const link = document.createElement('a');
      link.href = validatedUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
    return validatedUrl;
  },

  async onUpdateProgress(
    handler: (event: UpdateProgressEvent) => void
  ): Promise<() => void> {
    if (!isTauriRuntime()) return () => {};
    const unlisten = await listen<UpdateProgressEvent>('linenmail://update-progress', (ev) => {
      handler(ev.payload);
    });
    return () => {
      unlisten();
    };
  },

  async exportEncryptedBackupDesktop(passphrase: string): Promise<BackupExportResult | null> {
    if (!isTauriRuntime()) {
      throw new Error('配置加密备份与恢复仅在素笺桌面端或 Android 客户端中可用');
    }
    return invoke<BackupExportResult | null>('export_encrypted_backup_desktop', { passphrase });
  },

  async exportEncryptedBackupText(passphrase: string): Promise<BackupExportResult> {
    if (!isTauriRuntime()) {
      throw new Error('配置加密备份与恢复仅在素笺桌面端或 Android 客户端中可用');
    }
    return invoke<BackupExportResult>('export_encrypted_backup_text', { passphrase });
  },

  hasAndroidBackupBridge(): boolean {
    const bridge = getAndroidBackupBridge();
    return Boolean(
      bridge &&
        typeof bridge.pickBackupFile === 'function' &&
        typeof bridge.saveBackupFile === 'function'
    );
  },

  cancelPendingAndroidBackupOps(kind: 'pick' | 'save' | 'share' | 'all' = 'all'): void {
    if (kind === 'pick' || kind === 'all') {
      cancelPendingAndroidPick?.();
    }
    if (kind === 'save' || kind === 'all') {
      cancelPendingAndroidSave?.();
    }
    if (kind === 'share' || kind === 'all') {
      cancelPendingAndroidShare?.();
    }
    if (kind === 'pick' || kind === 'save' || kind === 'all') {
      try {
        getAndroidBackupBridge()?.resetPendingState?.();
      } catch {
        // Ignore bridge reset failures on older APK builds
      }
    }
  },

  async pickEncryptedBackupAndroid(): Promise<PickedBackupFile | { cancelled: true } | null> {
    const bridge = getAndroidBackupBridge();
    if (!bridge || typeof bridge.pickBackupFile !== 'function' || typeof window === 'undefined') {
      return null;
    }
    const w = window as LinenAndroidWindow;

    return new Promise<PickedBackupFile | { cancelled: true } | null>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        if (w.__linenOnAndroidBackupPicked === onPicked) {
          delete w.__linenOnAndroidBackupPicked;
        }
        if (cancelPendingAndroidPick === cancelThis) {
          cancelPendingAndroidPick = null;
        }
      };
      const settleResolve = (value: PickedBackupFile | { cancelled: true } | null) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      };
      const settleReject = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      };
      const cancelThis = () => {
        settleResolve({ cancelled: true });
      };

      const onPicked: NonNullable<LinenAndroidWindow['__linenOnAndroidBackupPicked']> = (
        payload
      ) => {
        if (!payload || payload.status === 'cancelled') {
          settleResolve({ cancelled: true });
          return;
        }
        if (payload.status === 'ok' && typeof payload.content === 'string') {
          settleResolve({
            fileName: payload.fileName || 'backup.linenbackup',
            content: payload.content,
            createdAt: '',
            appVersion: '',
          });
          return;
        }
        if (payload.status === 'launch_error') {
          settleReject(
            new AndroidBackupBridgeLaunchError(payload.message || '无法调起系统文件选择器')
          );
          return;
        }
        settleReject(new Error(payload.message || '读取备份文件失败，请重试'));
      };

      w.__linenOnAndroidBackupPicked = onPicked;
      cancelPendingAndroidPick = cancelThis;

      try {
        const raw = bridge.pickBackupFile!();
        let parsed: { status?: string; message?: string } | null = null;
        try {
          parsed = raw ? JSON.parse(raw) : null;
        } catch {
          parsed = null;
        }
        if (parsed?.status === 'busy') {
          settleReject(new Error(parsed.message || '正在打开系统文件选择器，请稍候'));
          return;
        }
        if (parsed?.status === 'error') {
          settleReject(
            new AndroidBackupBridgeLaunchError(parsed.message || '调起系统文件选择器失败')
          );
          return;
        }
      } catch (err) {
        settleReject(
          new AndroidBackupBridgeLaunchError(
            err instanceof Error ? err.message : String(err)
          )
        );
      }
    });
  },

  async saveEncryptedBackupAndroid(
    fileName: string,
    content: string
  ): Promise<{ status: 'saved' | 'cancelled' | 'error'; fileName?: string; message?: string } | null> {
    const bridge = getAndroidBackupBridge();
    if (!bridge || typeof bridge.saveBackupFile !== 'function' || typeof window === 'undefined') {
      return null;
    }
    const w = window as LinenAndroidWindow;

    return new Promise((resolve) => {
      let settled = false;
      const cleanup = () => {
        if (w.__linenOnAndroidBackupSaved === onSaved) {
          delete w.__linenOnAndroidBackupSaved;
        }
        if (cancelPendingAndroidSave === cancelThis) {
          cancelPendingAndroidSave = null;
        }
      };
      const finish = (result: {
        status: 'saved' | 'cancelled' | 'error';
        fileName?: string;
        message?: string;
      }) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(result);
      };
      const cancelThis = () => {
        finish({ status: 'cancelled' });
      };

      const onSaved: NonNullable<LinenAndroidWindow['__linenOnAndroidBackupSaved']> = (payload) => {
        if (!payload || payload.status === 'cancelled') {
          finish({ status: 'cancelled' });
          return;
        }
        if (payload.status === 'saved') {
          finish({ status: 'saved', fileName: payload.fileName || fileName });
          return;
        }
        finish({
          status: 'error',
          message: payload.message || '保存备份文件失败，请改用系统分享或复制加密文本',
        });
      };

      w.__linenOnAndroidBackupSaved = onSaved;
      cancelPendingAndroidSave = cancelThis;

      try {
        const raw = bridge.saveBackupFile!(fileName, content);
        let parsed: { status?: string; message?: string } | null = null;
        try {
          parsed = raw ? JSON.parse(raw) : null;
        } catch {
          parsed = null;
        }
        if (parsed?.status === 'busy' || parsed?.status === 'error') {
          finish({
            status: 'error',
            message: parsed.message || '无法打开系统保存对话框',
          });
          return;
        }
      } catch (err) {
        finish({
          status: 'error',
          message: err instanceof Error ? err.message : String(err),
        });
      }
    });
  },

  async shareEncryptedBackupAndroid(
    fileName: string,
    content: string
  ): Promise<{ status: 'launched' | 'error'; message?: string } | null> {
    const bridge = getAndroidBackupBridge();
    if (!bridge || typeof bridge.shareBackupFile !== 'function' || typeof window === 'undefined') {
      return null;
    }
    const w = window as LinenAndroidWindow;

    return new Promise((resolve) => {
      let settled = false;
      let timerId: number | null = null;
      const cleanup = () => {
        if (timerId !== null) {
          window.clearTimeout(timerId);
          timerId = null;
        }
        if (w.__linenOnAndroidBackupShared === onShared) {
          delete w.__linenOnAndroidBackupShared;
        }
        if (cancelPendingAndroidShare === cancelThis) {
          cancelPendingAndroidShare = null;
        }
      };
      const finish = (result: { status: 'launched' | 'error'; message?: string }) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(result);
      };
      const cancelThis = () => {
        finish({ status: 'error', message: '已取消系统分享' });
      };

      const onShared: NonNullable<LinenAndroidWindow['__linenOnAndroidBackupShared']> = (
        payload
      ) => {
        if (payload?.status === 'launched') {
          finish({
            status: 'launched',
            message: payload.message || '已调起系统分享面板',
          });
          return;
        }
        finish({
          status: 'error',
          message: payload?.message || '调起系统分享失败',
        });
      };

      w.__linenOnAndroidBackupShared = onShared;
      cancelPendingAndroidShare = cancelThis;

      try {
        const raw = bridge.shareBackupFile!(fileName, content);
        let parsed: { status?: string; message?: string } | null = null;
        try {
          parsed = raw ? JSON.parse(raw) : null;
        } catch {
          parsed = null;
        }
        if (parsed?.status === 'launched') {
          finish({
            status: 'launched',
            message: parsed.message || '已调起系统分享面板',
          });
          return;
        }
        if (parsed?.status === 'launching') {
          timerId = window.setTimeout(() => {
            finish({
              status: 'error',
              message: '调起系统分享超时，请改用「保存 .linenbackup 文件」或「复制加密备份文本」',
            });
          }, 8000);
          return;
        }
        finish({
          status: 'error',
          message: parsed?.message || '调起系统分享失败',
        });
      } catch (err) {
        finish({
          status: 'error',
          message: err instanceof Error ? err.message : String(err),
        });
      }
    });
  },

  async pickEncryptedBackupDesktop(): Promise<PickedBackupFile | null> {
    if (!isTauriRuntime()) {
      throw new Error('配置加密备份与恢复仅在素笺桌面端或 Android 客户端中可用');
    }
    return invoke<PickedBackupFile | null>('pick_encrypted_backup_desktop');
  },

  async importEncryptedBackupText(
    content: string,
    passphrase: string,
    mode: BackupImportMode
  ): Promise<BackupImportSummary> {
    if (!isTauriRuntime()) {
      throw new Error('配置加密备份与恢复仅在素笺桌面端或 Android 客户端中可用');
    }
    return invoke<BackupImportSummary>('import_encrypted_backup_text', {
      content,
      passphrase,
      mode,
    });
  },

  async startWindowDrag(options?: {
    unmaximizeIfNeeded?: boolean;
    cursorXRatio?: number;
  }): Promise<void> {
    if (!isTauriRuntime() || isMobileNativeRuntime()) return;
    await invoke('start_window_drag', {
      unmaximizeIfNeeded: options?.unmaximizeIfNeeded ?? false,
      cursorXRatio:
        typeof options?.cursorXRatio === 'number' && Number.isFinite(options.cursorXRatio)
          ? options.cursorXRatio
          : null,
    });
  },
};
