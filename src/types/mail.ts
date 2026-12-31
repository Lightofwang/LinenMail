export type AppRoute =
  | 'inbox'
  | 'drafts'
  | 'contacts'
  | 'compose'
  | 'account'
  | 'system-settings'
  | 'onboarding';

export type MailFolder = 'inbox' | 'sent' | 'archive' | 'trash' | 'junk' | (string & {});

export type InboxFilter = 'all' | 'unread' | 'starred' | 'attachment';

export type BatchEmailAction =
  | 'mark_read'
  | 'mark_unread'
  | 'archive'
  | 'delete'
  | 'move_folder'
  | 'set_tag';

export interface EmailAttachment {
  id?: string;
  name: string;
  size: string;
  sizeBytes?: number;
  mimeType?: string;
  localPath?: string | null;
  cached?: boolean;
  contentBase64?: string | null;
}

export interface EmailItem {
  id: string;
  accountId?: string | null;
  remoteUid?: number | null;
  sender: string;
  email: string;
  recipient?: string | null;
  cc?: string | null;
  avatarImg: string | null;
  initials: string;
  subject: string;
  preview: string;
  time: string;
  fullTime: string;
  timestampMs?: number;
  unread: boolean;
  starred: boolean;
  archived?: boolean;
  folder: MailFolder;
  tag: string;
  attachment: EmailAttachment | null;
  attachments?: EmailAttachment[];
  paragraphs: string[];
  bodyHtml?: string | null;
  signoff: string;
  messageId?: string | null;
  inReplyTo?: string | null;
  references?: string[];
}

export interface ContactAttachment {
  id?: string;
  name: string;
  size: string;
  date: string;
  dir: '对方发送' | '我发送';
  icon: string;
  emailId?: string;
  contentBase64?: string | null;
}

export interface ContactThread {
  subject: string;
  time: string;
  snippet: string;
  emailId?: string;
}

export interface ContactItem {
  id: string;
  name: string;
  role: string;
  department?: string;
  source?: 'carddav' | 'import' | 'email';
  email: string;
  avatarImg: string | null;
  initials: string;
  group: 'team' | 'partner';
  groupLabel: string;
  starred: boolean;
  lastActive: string;
  attachments: ContactAttachment[];
  threads: ContactThread[];
}

export interface DirectoryContact {
  email: string;
  name: string;
  role: string;
  department: string;
  source: 'carddav' | 'import' | 'email' | string;
  updatedAt: string;
}

export interface CardDavConfigInput {
  serverUrl: string;
  username: string;
  password: string;
  useDefaultAccount: boolean;
}

export interface CardDavConfigState {
  serverUrl: string;
  username: string;
  hasPassword: boolean;
  useDefaultAccount: boolean;
  lastSyncAt?: string | null;
  lastSyncCount: number;
}

export interface ContactSyncResult {
  importedCount: number;
  totalDirectoryCount: number;
  sourceLabel: string;
  message: string;
}

export interface SmartFolderItem {
  id: string;
  name: string;
  icon: string;
  total: number;
  unread: number;
  enabled: boolean;
  conditions: string[];
  actionText: string;
  tag: string;
}

export interface LabelItem {
  id: string;
  name: string;
  count: number;
  dotClass: string;
}

export interface FilterCondition {
  field: '发件人' | '收件人' | '主题' | '正文';
  op: '包含' | '不包含' | '完全等于';
  value: string;
}

export type FilterNotifyColor =
  | 'terracotta'
  | 'crimson'
  | 'jade'
  | 'cobalt'
  | 'amber'
  | 'obsidian';

export type FilterNotifyStyle =
  | 'letterpress'
  | 'urgent'
  | 'wax-seal'
  | 'minimal';

export interface FilterRuleItem {
  id: string;
  name: string;
  condition: string;
  action: string;
  hits: number;
  enabled: boolean;
  logic?: 'AND' | 'OR';
  conditions?: FilterCondition[];
  hasAttachment?: boolean;
  actionTag?: string | null;
  actionFolder?: string | null;
  actionFolderName?: string | null;
  actionArchive?: boolean;
  actionMarkRead?: boolean;
  actionStar?: boolean;
  notifyEnabled?: boolean | null;
  notifyColor?: FilterNotifyColor | string | null;
  notifyStyle?: FilterNotifyStyle | string | null;
}

export interface FilterToastItem {
  id: string;
  emailId: string;
  accountId?: string | null;
  sender: string;
  senderEmail: string;
  initials: string;
  subject: string;
  preview: string;
  timeLabel: string;
  ruleId?: string | null;
  ruleName?: string | null;
  tag?: string | null;
  folder: string;
  notifyColor: FilterNotifyColor | string;
  notifyStyle: FilterNotifyStyle | string;
  hasAttachment?: boolean;
  isPreview?: boolean;
}

export type LlmApiFormat = 'openai' | 'anthropic';

export interface LlmProfile {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  hasApiKey?: boolean;
  model: string;
  temperature: number;
  active: boolean;
  apiFormat?: LlmApiFormat;
  enableTranslate?: boolean;
  enablePolish?: boolean;
}

export interface ConnectedAccount {
  id: string;
  email: string;
  badgeChar: string;
  description: string;
  isDefault: boolean;
  provider?: string;
  imapHost?: string;
  imapPort?: number;
  smtpHost?: string;
  smtpPort?: number;
  hasCredentials?: boolean;
  lastSyncAt?: string | null;
}

export interface AccountConfigInput {
  id?: string;
  email: string;
  badgeChar?: string;
  label?: string;
  provider: string;
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
  authCode: string;
  isDefault?: boolean;
}

export interface TestConnectionInput {
  email: string;
  authCode: string;
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
}

export interface TestConnectionResult {
  success: boolean;
  imapOk: boolean;
  smtpOk: boolean;
  latencyMs: number;
  message: string;
}

export interface UserProfile {
  name: string;
  initial: string;
  primaryEmail: string;
  signature: string;
  undoSeconds: number;
  minimalReading: boolean;
  enableShortcuts: boolean;
  quietNightMode: boolean;
  conversationThreading?: boolean;
  accountSignatures?: Record<string, string>;
}

export type TranslationEngine = 'ai';

export type TranslationTargetLang = 'zh-CN' | 'en' | 'ja';

export type TranslationTargetPreference = 'auto' | TranslationTargetLang;

export interface EmailTranslationRecord {
  emailId: string;
  targetLang: TranslationTargetLang;
  engine: TranslationEngine;
  subject: string;
  paragraphs: string[];
  providerLabel: string;
  updatedAt: string;
}

export type EmailSummaryScope = 'single' | 'thread';

export interface EmailSummaryRecord {
  cacheKey: string;
  emailId: string;
  scope: EmailSummaryScope;
  contentHash: string;
  conclusion: string;
  actionItems: string[];
  deadline: string | null;
  providerLabel: string;
  updatedAt: string;
}

export interface SystemSettingsState {
  vacationResponder: boolean;
  autoForward: boolean;
  blocklist: string[];
  syncFrequency: '实时推送' | '每 5 分钟' | '每 15 分钟' | '手动';
  cacheText: string;
  minimizeToTray?: boolean;
  desktopNotifications?: boolean;
  cacheBytes?: number;
  dbSizeBytes?: number;
  translationEngine?: TranslationEngine;
  translationTargetLang?: TranslationTargetPreference;
  autoCheckUpdates?: boolean;
  skippedUpdateVersion?: string;
  updateMirrorUrl?: string;
  defaultNotifyColor?: FilterNotifyColor;
  defaultNotifyStyle?: FilterNotifyStyle;
}

export interface InlineImageAttachment {
  cid: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  contentBase64: string;
}

export interface SendEmailPayload {
  accountId?: string | null;
  recipients: string[];
  cc: string;
  subject: string;
  body: string;
  bodyHtml?: string | null;
  attachments: EmailAttachment[];
  inlineImages?: InlineImageAttachment[];
  inReplyTo?: string | null;
  references?: string[];
}

export interface ScheduledEmailItem {
  id: string;
  accountId?: string | null;
  recipients: string[];
  cc: string;
  subject: string;
  body: string;
  bodyHtml?: string | null;
  attachments: EmailAttachment[];
  inlineImages?: InlineImageAttachment[];
  inReplyTo?: string | null;
  references?: string[];
  scheduledAtMs: number;
  scheduledLabel: string;
  status: string;
}

export interface DraftItem {
  id: string;
  recipients: string[];
  cc: string;
  subject: string;
  body: string;
  bodyHtml?: string | null;
  attachments: EmailAttachment[];
  inlineImages?: InlineImageAttachment[];
  inReplyTo?: string | null;
  references?: string[];
  updatedAt: string;
  source?: 'local' | 'remote';
  remoteEmailId?: string;
  accountEmail?: string;
}

export interface SyncSummary {
  fetchedCount: number;
  newUnreadCount: number;
  syncedAccounts: number;
  errors: string[];
  syncedAt: string;
}

export interface LoadOlderResult {
  fetchedCount: number;
  hasMore: boolean;
  remainingCount?: number | null;
  errors: string[];
}

export interface CacheStats {
  cacheBytes: number;
  dbSizeBytes: number;
  cachedFiles: number;
  cacheText: string;
  dataDir: string;
  portableMode: boolean;
}

export interface ImapFolderItem {
  id: string;
  accountId: string;
  accountEmail: string;
  rawName: string;
  displayName: string;
  folderKey: string;
  delimiter: string;
  kind: 'custom' | 'sent' | 'drafts' | 'junk' | 'trash' | 'archive' | string;
  lastUid: number;
  syncedAt?: string | null;
  emailCount: number;
  unreadCount: number;
}

export interface WorkspaceSnapshot {
  emails: EmailItem[];
  accounts: ConnectedAccount[];
  smartFolders: SmartFolderItem[];
  labels: LabelItem[];
  filters: FilterRuleItem[];
  llmProfiles: LlmProfile[];
  profile: UserProfile;
  systemSettings: SystemSettingsState;
  drafts: DraftItem[];
  scheduledEmails: ScheduledEmailItem[];
  starredContacts: string[];
  directoryContacts?: DirectoryContact[];
  imapFolders?: ImapFolderItem[];
  dataDir: string;
  portableMode: boolean;
}

export interface ComposePrefill {
  draftId?: string;
  accountId?: string | null;
  recipients?: string[];
  cc?: string;
  subject?: string;
  body?: string;
  bodyHtml?: string | null;
  attachment?: EmailAttachment | null;
  attachments?: EmailAttachment[];
  inlineImages?: InlineImageAttachment[];
  inReplyTo?: string | null;
  references?: string[];
}

export type SearchMatchField = 'sender' | 'subject' | 'body' | 'attachment';

export interface EmailSearchMatch {
  emailId: string;
  matchedFields: SearchMatchField[];
  bodySnippet: string | null;
  matchedAttachmentName: string | null;
  hitCount: number;
  score: number;
}

export interface EmailSearchResult {
  query: string;
  terms: string[];
  emails: EmailItem[];
  matchesById: Record<string, EmailSearchMatch>;
  source: 'sqlite' | 'memory';
  total: number;
}

export interface AppVersionInfo {
  version: string;
  platform: string;
  arch: string;
  channel: string;
  channelLabel: string;
  portableMode: boolean;
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  publishedAt: string;
  notes: string;
  channel: string;
  portableMode: boolean;
  downloadUrl: string;
  releasePageUrl: string;
  fileName: string;
  sha256: string;
  size: number;
  sourceUsed: 'mirror' | 'github' | string;
  usedFallback: boolean;
}

export interface UpdateDownloadResult {
  filePath: string;
  fileName: string;
  version: string;
  sha256: string;
  size: number;
  channel: string;
}

export interface UpdateProgressEvent {
  stage: 'downloading' | 'verifying' | 'completed' | 'cancelled' | 'error' | string;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  message?: string | null;
}

export interface InstallUpdateResult {
  action:
    | 'restarting_nsis'
    | 'restarting_portable'
    | 'opened_dmg'
    | 'install_android_apk'
    | 'open_url'
    | 'unsupported'
    | string;
  message: string;
  downloadUrl?: string | null;
  filePath?: string | null;
}

export type BackupImportMode = 'merge' | 'replace';

export interface BackupCounts {
  accountsCount: number;
  llmProfilesCount: number;
  filterRulesCount: number;
  labelsCount: number;
  smartFoldersCount: number;
  contactsCount: number;
  hasCarddav: boolean;
  hasProfile: boolean;
  hasSettings: boolean;
}

export interface BackupExportResult {
  fileName: string;
  savedPath?: string | null;
  content?: string | null;
  counts: BackupCounts;
  createdAt: string;
}

export interface PickedBackupFile {
  fileName: string;
  content: string;
  createdAt: string;
  appVersion: string;
}

export interface BackupImportSummary {
  accountsCount: number;
  llmProfilesCount: number;
  filterRulesCount: number;
  labelsCount: number;
  smartFoldersCount: number;
  contactsCount: number;
  hasCarddav: boolean;
  restoredProfile: boolean;
  restoredSettings: boolean;
  mode: BackupImportMode | string;
  createdAt: string;
  appVersion: string;
}
