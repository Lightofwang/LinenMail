// Strict ArkTS DTO interfaces aligned 1:1 with crates/linenmail-core/src/models.rs,
// crates/linenmail-core/src/engine.rs, and crates/linenmail-ohos/src/lib.rs (camelCase JSON).

export interface EngineStatusDto {
  initialized: boolean;
  dataDir?: string | null;
  version: string;
}

export interface AttachmentBase64Dto {
  fileName: string;
  base64: string;
}

export interface EmailAttachmentDto {
  id: string;
  name: string;
  size: string;
  sizeBytes: number;
  mimeType: string;
  localPath?: string | null;
  cached: boolean;
  contentBase64?: string | null;
}

export interface InlineImageAttachmentDto {
  cid: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  contentBase64: string;
}

export interface EmailItemDto {
  id: string;
  accountId?: string | null;
  remoteUid?: number | null;
  sender: string;
  email: string;
  recipient?: string | null;
  cc?: string | null;
  avatarImg?: string | null;
  initials: string;
  subject: string;
  preview: string;
  time: string;
  fullTime: string;
  timestampMs: number;
  unread: boolean;
  starred: boolean;
  archived: boolean;
  folder: string;
  tag: string;
  attachment?: EmailAttachmentDto | null;
  attachments: EmailAttachmentDto[];
  paragraphs: string[];
  bodyHtml?: string | null;
  signoff: string;
  messageId?: string | null;
  inReplyTo?: string | null;
  references: string[];
}

export interface ConnectedAccountDto {
  id: string;
  email: string;
  badgeChar: string;
  description: string;
  isDefault: boolean;
  provider?: string | null;
  imapHost?: string | null;
  imapPort?: number | null;
  smtpHost?: string | null;
  smtpPort?: number | null;
  hasCredentials: boolean;
  lastSyncAt?: string | null;
}

export interface AccountConfigInputDto {
  id?: string | null;
  email: string;
  badgeChar?: string | null;
  label?: string | null;
  provider: string;
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
  authCode: string;
  isDefault: boolean;
}

export interface TestConnectionInputDto {
  email: string;
  authCode: string;
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
}

export interface TestConnectionResultDto {
  success: boolean;
  imapOk: boolean;
  smtpOk: boolean;
  latencyMs: number;
  message: string;
}

export interface SmartFolderItemDto {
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

export interface LabelItemDto {
  id: string;
  name: string;
  count: number;
  dotClass: string;
}

export interface FilterConditionDto {
  field: string;
  op: string;
  value: string;
}

export interface FilterRuleItemDto {
  id: string;
  name: string;
  condition: string;
  action: string;
  hits: number;
  enabled: boolean;
  logic?: string | null;
  conditions?: FilterConditionDto[] | null;
  hasAttachment?: boolean | null;
  actionTag?: string | null;
  actionFolder?: string | null;
  actionFolderName?: string | null;
  actionArchive?: boolean | null;
  actionMarkRead?: boolean | null;
  actionStar?: boolean | null;
  notifyEnabled?: boolean | null;
  notifyColor?: string | null;
  notifyStyle?: string | null;
}

export interface LlmProfileDto {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  hasApiKey: boolean;
  model: string;
  temperature: number;
  active: boolean;
  apiFormat?: string | null;
  enableTranslate?: boolean | null;
  enablePolish?: boolean | null;
}

export interface UserProfileDto {
  name: string;
  initial: string;
  primaryEmail: string;
  signature: string;
  undoSeconds: number;
  minimalReading: boolean;
  enableShortcuts: boolean;
  quietNightMode: boolean;
  conversationThreading: boolean;
}

export interface SystemSettingsStateDto {
  vacationResponder: boolean;
  autoForward: boolean;
  blocklist: string[];
  syncFrequency: string;
  cacheText: string;
  minimizeToTray: boolean;
  desktopNotifications: boolean;
  cacheBytes: number;
  dbSizeBytes: number;
  translationEngine: string;
  translationTargetLang: string;
  autoCheckUpdates: boolean;
  skippedUpdateVersion: string;
  updateMirrorUrl: string;
  defaultNotifyColor: string;
  defaultNotifyStyle: string;
}

export interface SendEmailPayloadDto {
  accountId?: string | null;
  recipients: string[];
  cc: string;
  subject: string;
  body: string;
  bodyHtml?: string | null;
  attachments: EmailAttachmentDto[];
  inlineImages: InlineImageAttachmentDto[];
  inReplyTo?: string | null;
  references: string[];
}

export interface DraftItemDto {
  id: string;
  recipients: string[];
  cc: string;
  subject: string;
  body: string;
  bodyHtml?: string | null;
  attachments: EmailAttachmentDto[];
  inlineImages: InlineImageAttachmentDto[];
  inReplyTo?: string | null;
  references: string[];
  updatedAt: string;
}

export interface ScheduledEmailItemDto {
  id: string;
  accountId?: string | null;
  recipients: string[];
  cc: string;
  subject: string;
  body: string;
  bodyHtml?: string | null;
  attachments: EmailAttachmentDto[];
  inlineImages: InlineImageAttachmentDto[];
  inReplyTo?: string | null;
  references: string[];
  scheduledAtMs: number;
  scheduledLabel: string;
  status: string;
}

export interface SyncSummaryDto {
  fetchedCount: number;
  newUnreadCount: number;
  syncedAccounts: number;
  errors: string[];
  syncedAt: string;
}

export interface SyncedMailNotificationDto {
  emailId: string;
  accountId?: string | null;
  sender: string;
  senderEmail: string;
  initials: string;
  subject: string;
  preview: string;
  timeLabel: string;
  folder: string;
  tag?: string | null;
  hasAttachment: boolean;
  ruleId?: string | null;
  ruleName?: string | null;
  notifyColor?: string | null;
  notifyStyle?: string | null;
}

export interface SyncOutcomeDto {
  summary: SyncSummaryDto;
  incomingNotifications: SyncedMailNotificationDto[];
  notifyEnabled: boolean;
  quietNightMode: boolean;
}

export interface LoadOlderResultDto {
  fetchedCount: number;
  hasMore: boolean;
  remainingCount?: number | null;
  errors: string[];
}

export interface CacheStatsDto {
  cacheBytes: number;
  dbSizeBytes: number;
  cachedFiles: number;
  cacheText: string;
  dataDir: string;
  portableMode: boolean;
}

export interface DirectoryContactDto {
  email: string;
  name: string;
  role: string;
  department: string;
  source: string;
  updatedAt: string;
}

export interface CardDavConfigInputDto {
  serverUrl: string;
  username: string;
  password: string;
  useDefaultAccount: boolean;
}

export interface CardDavConfigStateDto {
  serverUrl: string;
  username: string;
  hasPassword: boolean;
  useDefaultAccount: boolean;
  lastSyncAt?: string | null;
  lastSyncCount: number;
}

export interface ContactSyncResultDto {
  importedCount: number;
  totalDirectoryCount: number;
  sourceLabel: string;
  message: string;
}

export interface ImapFolderItemDto {
  id: string;
  accountId: string;
  accountEmail: string;
  rawName: string;
  displayName: string;
  folderKey: string;
  delimiter: string;
  kind: string;
  lastUid: number;
  syncedAt?: string | null;
  emailCount: number;
  unreadCount: number;
}

export interface WorkspaceSnapshotDto {
  emails: EmailItemDto[];
  accounts: ConnectedAccountDto[];
  smartFolders: SmartFolderItemDto[];
  labels: LabelItemDto[];
  filters: FilterRuleItemDto[];
  llmProfiles: LlmProfileDto[];
  profile: UserProfileDto;
  systemSettings: SystemSettingsStateDto;
  drafts: DraftItemDto[];
  scheduledEmails: ScheduledEmailItemDto[];
  starredContacts: string[];
  directoryContacts: DirectoryContactDto[];
  imapFolders: ImapFolderItemDto[];
  dataDir: string;
  portableMode: boolean;
}

export interface LlmChatMessageDto {
  role: string;
  content: string;
}

export interface LlmChatRequestDto {
  profileId?: string | null;
  baseUrl?: string | null;
  apiKey?: string | null;
  model?: string | null;
  temperature?: number | null;
  apiFormat?: string | null;
  messages: LlmChatMessageDto[];
}

export interface EmailTranslationRecordDto {
  emailId: string;
  targetLang: string;
  engine: string;
  subject: string;
  paragraphs: string[];
  providerLabel: string;
  updatedAt: string;
}

export interface EmailSummaryRecordDto {
  cacheKey: string;
  emailId: string;
  scope: string;
  contentHash: string;
  conclusion: string;
  actionItems: string[];
  deadline?: string | null;
  providerLabel: string;
  updatedAt: string;
}

export interface BackupCountsDto {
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

export interface BackupExportResultDto {
  fileName: string;
  savedPath?: string | null;
  content?: string | null;
  counts: BackupCountsDto;
  createdAt: string;
}

export interface BackupEnvelopeMetaDto {
  createdAt: string;
  appVersion: string;
}

export interface BackupImportSummaryDto {
  accountsCount: number;
  llmProfilesCount: number;
  filterRulesCount: number;
  labelsCount: number;
  smartFoldersCount: number;
  contactsCount: number;
  hasCarddav: boolean;
  restoredProfile: boolean;
  restoredSettings: boolean;
  mode: string;
  createdAt: string;
  appVersion: string;
}
