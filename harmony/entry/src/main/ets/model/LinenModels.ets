export class MailAttachment {
  id: string = '';
  name: string = '';
  sizeText: string = '';
  sizeBytes: number = 0;
  mimeType: string = 'application/octet-stream';
  cached: boolean = false;
  localPath: string = '';
  contentBase64: string = '';

  constructor(
    name: string,
    sizeText: string,
    mimeType?: string,
    cached?: boolean,
    id?: string,
    sizeBytes?: number,
    localPath?: string,
    contentBase64?: string
  ) {
    this.name = name;
    this.sizeText = sizeText;
    this.mimeType = mimeType ?? 'application/octet-stream';
    this.cached = cached ?? false;
    this.id = id ?? '';
    this.sizeBytes = sizeBytes ?? 0;
    this.localPath = localPath ?? '';
    this.contentBase64 = contentBase64 ?? '';
  }

  get isImage(): boolean {
    return this.mimeType.indexOf('image/') === 0;
  }
}

export interface EmailSeed {
  id: string;
  accountId: string;
  remoteUid?: number;
  sender: string;
  emailAddress: string;
  initials: string;
  subject: string;
  preview: string;
  timeLabel: string;
  fullTime: string;
  timestampMs?: number;
  unread?: boolean;
  starred?: boolean;
  archived?: boolean;
  folder?: string;
  tag?: string;
  attachment?: MailAttachment | null;
  attachments?: MailAttachment[];
  paragraphs: string[];
  bodyHtml?: string;
  signoff: string;
  to?: string;
  cc?: string;
  messageId?: string;
  inReplyTo?: string;
  references?: string[];
}

@ObservedV2
export class EmailItem {
  id: string = '';
  accountId: string = '';
  remoteUid: number = 0;
  sender: string = '';
  emailAddress: string = '';
  initials: string = '';
  subject: string = '';
  preview: string = '';
  timeLabel: string = '';
  fullTime: string = '';
  timestampMs: number = 0;
  @Trace unread: boolean = false;
  @Trace starred: boolean = false;
  @Trace archived: boolean = false;
  @Trace folder: string = 'inbox';
  @Trace tag: string = '';
  attachment: MailAttachment | null = null;
  attachments: MailAttachment[] = [];
  paragraphs: string[] = [];
  @Trace bodyHtml: string = '';
  signoff: string = '';
  to: string = '';
  cc: string = '';
  messageId: string = '';
  inReplyTo: string = '';
  references: string[] = [];

  constructor(seed: EmailSeed) {
    this.id = seed.id;
    this.accountId = seed.accountId;
    this.remoteUid = seed.remoteUid ?? 0;
    this.sender = seed.sender;
    this.emailAddress = seed.emailAddress;
    this.initials = seed.initials;
    this.subject = seed.subject;
    this.preview = seed.preview;
    this.timeLabel = seed.timeLabel;
    this.fullTime = seed.fullTime;
    this.timestampMs = seed.timestampMs ?? 0;
    this.unread = seed.unread ?? false;
    this.starred = seed.starred ?? false;
    this.archived = seed.archived ?? false;
    this.folder = seed.folder ?? 'inbox';
    this.tag = seed.tag ?? '';
    this.attachments = seed.attachments ?? (seed.attachment !== undefined && seed.attachment !== null ? [seed.attachment] : []);
    this.attachment = seed.attachment ?? (this.attachments.length > 0 ? this.attachments[0] : null);
    this.paragraphs = seed.paragraphs;
    this.bodyHtml = seed.bodyHtml ?? '';
    this.signoff = seed.signoff;
    this.to = seed.to ?? '';
    this.cc = seed.cc ?? '';
    this.messageId = seed.messageId ?? '';
    this.inReplyTo = seed.inReplyTo ?? '';
    this.references = seed.references ?? [];
  }

  get domain(): string {
    const at = this.emailAddress.indexOf('@');
    return at >= 0 ? this.emailAddress.substring(at + 1) : this.emailAddress;
  }

  get bodyText(): string {
    return this.paragraphs.join('\n');
  }

  get allAttachments(): MailAttachment[] {
    if (this.attachments.length > 0) {
      return this.attachments;
    }
    return this.attachment !== null ? [this.attachment] : [];
  }
}

export class ContactAttachmentItem {
  name: string = '';
  sizeText: string = '';
  dateLabel: string = '';
  direction: string = '对方发送';
  isImage: boolean = false;
  emailId: string = '';
  attachmentId: string = '';

  constructor(
    name: string,
    sizeText: string,
    dateLabel: string,
    direction: string,
    isImage: boolean,
    emailId?: string,
    attachmentId?: string
  ) {
    this.name = name;
    this.sizeText = sizeText;
    this.dateLabel = dateLabel;
    this.direction = direction;
    this.isImage = isImage;
    this.emailId = emailId ?? '';
    this.attachmentId = attachmentId ?? '';
  }
}

export class ContactThreadItem {
  subject: string = '';
  timeLabel: string = '';
  snippet: string = '';
  emailId: string = '';

  constructor(subject: string, timeLabel: string, snippet: string, emailId: string) {
    this.subject = subject;
    this.timeLabel = timeLabel;
    this.snippet = snippet;
    this.emailId = emailId;
  }
}

export interface ContactSeed {
  id: string;
  name: string;
  role: string;
  emailAddress: string;
  initials: string;
  group: string;
  groupLabel: string;
  starred?: boolean;
  lastActive: string;
  attachments: ContactAttachmentItem[];
  threads: ContactThreadItem[];
}

@ObservedV2
export class ContactItem {
  id: string = '';
  name: string = '';
  role: string = '';
  emailAddress: string = '';
  initials: string = '';
  group: string = 'team';
  groupLabel: string = '团队协作';
  @Trace starred: boolean = false;
  lastActive: string = '';
  attachments: ContactAttachmentItem[] = [];
  threads: ContactThreadItem[] = [];

  constructor(seed: ContactSeed) {
    this.id = seed.id;
    this.name = seed.name;
    this.role = seed.role;
    this.emailAddress = seed.emailAddress;
    this.initials = seed.initials;
    this.group = seed.group;
    this.groupLabel = seed.groupLabel;
    this.starred = seed.starred ?? false;
    this.lastActive = seed.lastActive;
    this.attachments = seed.attachments;
    this.threads = seed.threads;
  }
}

export interface AccountSeed {
  id: string;
  emailAddress: string;
  badgeChar: string;
  description: string;
  isDefault?: boolean;
  provider: string;
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
  hasCredentials?: boolean;
  lastSyncAt?: string;
}

@ObservedV2
export class AccountItem {
  id: string = '';
  emailAddress: string = '';
  badgeChar: string = '';
  description: string = '';
  @Trace isDefault: boolean = false;
  provider: string = '';
  imapHost: string = '';
  imapPort: number = 993;
  smtpHost: string = '';
  smtpPort: number = 465;
  hasCredentials: boolean = false;
  @Trace lastSyncAt: string = '尚未同步';

  constructor(seed: AccountSeed) {
    this.id = seed.id;
    this.emailAddress = seed.emailAddress;
    this.badgeChar = seed.badgeChar;
    this.description = seed.description;
    this.isDefault = seed.isDefault ?? false;
    this.provider = seed.provider;
    this.imapHost = seed.imapHost;
    this.imapPort = seed.imapPort;
    this.smtpHost = seed.smtpHost;
    this.smtpPort = seed.smtpPort;
    this.hasCredentials = seed.hasCredentials ?? false;
    this.lastSyncAt = seed.lastSyncAt ?? '刚刚';
  }

  get compactLabel(): string {
    const at = this.emailAddress.indexOf('@');
    return at > 0 ? this.emailAddress.substring(0, at) : this.emailAddress;
  }
}

@ObservedV2
export class LabelItem {
  id: string = '';
  @Trace labelName: string = '';
  @Trace count: number = 0;
  @Trace color: string = '#903F00';
  @Trace dotClass: string = 'bg-light-primary';

  constructor(id: string, labelName: string, count: number, color: string, dotClass?: string) {
    this.id = id;
    this.labelName = labelName;
    this.count = count;
    this.color = color;
    this.dotClass = dotClass ?? 'bg-light-primary';
  }
}

@ObservedV2
export class FilterRuleItem {
  id: string = '';
  ruleName: string = '';
  condition: string = '';
  actionText: string = '';
  hits: number = 0;
  @Trace enabled: boolean = true;
  logic: string = 'OR';
  actionTag: string = '';
  notifyEnabled: boolean = true;
  notifyColor: string = '';
  notifyStyle: string = '';

  constructor(id: string, ruleName: string, condition: string, actionText: string,
    hits: number, enabled: boolean, logic: string, actionTag: string,
    notifyEnabled: boolean, notifyColor: string, notifyStyle: string) {
    this.id = id;
    this.ruleName = ruleName;
    this.condition = condition;
    this.actionText = actionText;
    this.hits = hits;
    this.enabled = enabled;
    this.logic = logic;
    this.actionTag = actionTag;
    this.notifyEnabled = notifyEnabled;
    this.notifyColor = notifyColor;
    this.notifyStyle = notifyStyle;
  }
}

export interface LlmProfileSeed {
  id: string;
  profileName: string;
  baseUrl: string;
  model: string;
  apiFormat: string;
  active?: boolean;
  enableTranslate?: boolean;
  enablePolish?: boolean;
  hasApiKey?: boolean;
  temperature?: number;
}

@ObservedV2
export class LlmProfileItem {
  id: string = '';
  profileName: string = '';
  baseUrl: string = '';
  model: string = '';
  apiFormat: string = 'openai';
  @Trace active: boolean = false;
  enableTranslate: boolean = true;
  enablePolish: boolean = true;
  hasApiKey: boolean = true;
  temperature: number = 0.3;

  constructor(seed: LlmProfileSeed) {
    this.id = seed.id;
    this.profileName = seed.profileName;
    this.baseUrl = seed.baseUrl;
    this.model = seed.model;
    this.apiFormat = seed.apiFormat;
    this.active = seed.active ?? false;
    this.enableTranslate = seed.enableTranslate ?? true;
    this.enablePolish = seed.enablePolish ?? true;
    this.hasApiKey = seed.hasApiKey ?? true;
    this.temperature = seed.temperature ?? 0.3;
  }
}

@ObservedV2
export class DraftItem {
  id: string = '';
  recipients: string[] = [];
  cc: string = '';
  subject: string = '';
  body: string = '';
  attachment: MailAttachment | null = null;
  updatedAt: string = '';
  accountEmail: string = '';

  constructor(id: string, recipients: string[], cc: string, subject: string, body: string,
    attachment: MailAttachment | null, updatedAt: string, accountEmail: string) {
    this.id = id;
    this.recipients = recipients;
    this.cc = cc;
    this.subject = subject;
    this.body = body;
    this.attachment = attachment;
    this.updatedAt = updatedAt;
    this.accountEmail = accountEmail;
  }

  get summary(): string {
    if (this.subject.length > 0) {
      return this.subject;
    }
    if (this.body.length > 0) {
      return this.body.substring(0, 40);
    }
    return '(无主题)';
  }
}

export class ComposePrefill {
  draftId: string = '';
  accountId: string = '';
  recipients: string[] = [];
  cc: string = '';
  subject: string = '';
  body: string = '';
  attachment: MailAttachment | null = null;
  inReplyToId: string = '';
  references: string[] = [];

  reset(): void {
    this.draftId = '';
    this.accountId = '';
    this.recipients = [];
    this.cc = '';
    this.subject = '';
    this.body = '';
    this.attachment = null;
    this.inReplyToId = '';
    this.references = [];
  }
}

@ObservedV2
export class UserProfileModel {
  @Trace displayName: string = '周明远';
  @Trace initial: string = '周';
  @Trace primaryEmail: string = 'zhou@linenmail.cn';
  @Trace signature: string = '祝好，\n周明远 · 产品设计负责人\nAtelier Studio';
  @Trace undoSeconds: number = 5;
  @Trace minimalReading: boolean = true;
  @Trace enableShortcuts: boolean = true;
  @Trace conversationThreading: boolean = true;
}

@ObservedV2
export class SystemSettingsModel {
  @Trace vacationResponder: boolean = false;
  @Trace autoForward: boolean = false;
  @Trace minimizeToTray: boolean = true;
  @Trace desktopNotifications: boolean = true;
  @Trace quietNightMode: boolean = false;
  @Trace syncFrequency: string = '实时推送';
  @Trace defaultNotifyColor: string = 'terracotta';
  @Trace defaultNotifyStyle: string = 'letterpress';
  @Trace blocklist: string[] = ['promo@linenmail.cn'];
  @Trace blocklistCount: number = 1;
  @Trace cacheBytes: number = 0;
  @Trace dbSizeBytes: number = 0;
  @Trace cacheText: string = '已缓存 18 个附件（14.6 MB） · SQLite 数据库 4.2 MB';
  @Trace cacheBytesText: string = '18.8 MB';
  @Trace translationEngine: string = 'ai';
  @Trace translationTargetLang: string = 'auto';
  @Trace autoCheckUpdates: boolean = true;
  @Trace skippedUpdateVersion: string = '';
  @Trace updateMirrorUrl: string = '';
  @Trace appVersion: string = '1.0.0';
}

export class ProviderPreset {
  id: string = '';
  providerName: string = '';
  imapHost: string = '';
  imapPort: number = 993;
  smtpHost: string = '';
  smtpPort: number = 465;
  hint: string = '';

  constructor(id: string, providerName: string, imapHost: string, smtpHost: string, smtpPort: number, hint: string) {
    this.id = id;
    this.providerName = providerName;
    this.imapHost = imapHost;
    this.smtpHost = smtpHost;
    this.smtpPort = smtpPort;
    this.hint = hint;
  }
}

export class NotifyStyleOption {
  id: string = '';
  optionName: string = '';
  description: string = '';
  accent: string = '';

  constructor(id: string, optionName: string, description: string, accent: string) {
    this.id = id;
    this.optionName = optionName;
    this.description = description;
    this.accent = accent;
  }
}
