import {
  AccountItem,
  ContactAttachmentItem,
  ContactItem,
  ContactThreadItem,
  DraftItem,
  EmailItem,
  FilterRuleItem,
  LabelItem,
  LlmProfileItem,
  MailAttachment,
  SystemSettingsModel,
  UserProfileModel
} from '../model/LinenModels';
import {
  ConnectedAccountDto,
  DirectoryContactDto,
  DraftItemDto,
  EmailAttachmentDto,
  EmailItemDto,
  FilterRuleItemDto,
  LabelItemDto,
  LlmProfileDto,
  SendEmailPayloadDto,
  SystemSettingsStateDto,
  UserProfileDto,
  WorkspaceSnapshotDto
} from './LinenNativeDtos';
import { formatBytesReadable } from './LinenFileService';

export interface MappedWorkspace {
  emails: EmailItem[];
  accounts: AccountItem[];
  labels: LabelItem[];
  filters: FilterRuleItem[];
  llmProfiles: LlmProfileItem[];
  drafts: DraftItem[];
  contacts: ContactItem[];
  profile: UserProfileModel;
  settings: SystemSettingsModel;
}

export function mapDotClassToHex(dotClass: string): string {
  const trimmed: string = dotClass.trim();
  const hexStart: number = trimmed.indexOf('#');
  if (hexStart >= 0 && hexStart + 7 <= trimmed.length) {
    const candidate: string = trimmed.substring(hexStart, hexStart + 7);
    return candidate;
  }
  if (trimmed === 'bg-light-secondary') {
    return '#2E6A4E';
  }
  if (trimmed === 'bg-light-primary') {
    return '#903F00';
  }
  if (trimmed === 'bg-light-tertiary') {
    return '#395C87';
  }
  if (trimmed.indexOf('emerald') >= 0 || trimmed.indexOf('green') >= 0) {
    return '#346941';
  }
  if (trimmed.indexOf('amber') >= 0 || trimmed.indexOf('orange') >= 0) {
    return '#B85B1C';
  }
  if (trimmed.indexOf('rose') >= 0 || trimmed.indexOf('red') >= 0) {
    return '#BA1A1A';
  }
  if (trimmed.indexOf('blue') >= 0 || trimmed.indexOf('sky') >= 0 || trimmed.indexOf('indigo') >= 0) {
    return '#395C87';
  }
  if (trimmed.indexOf('purple') >= 0 || trimmed.indexOf('violet') >= 0) {
    return '#6E4B8A';
  }
  return '#903F00';
}

export function mapAttachmentFromDto(dto: EmailAttachmentDto): MailAttachment {
  return new MailAttachment(
    dto.name,
    dto.size,
    dto.mimeType.length > 0 ? dto.mimeType : 'application/octet-stream',
    dto.cached,
    dto.id,
    dto.sizeBytes,
    dto.localPath ?? '',
    dto.contentBase64 ?? ''
  );
}

export function mapAttachmentToDto(att: MailAttachment): EmailAttachmentDto {
  const dto: EmailAttachmentDto = {
    id: att.id.length > 0 ? att.id : `att-${Date.now()}`,
    name: att.name,
    size: att.sizeText,
    sizeBytes: att.sizeBytes,
    mimeType: att.mimeType,
    localPath: att.localPath.length > 0 ? att.localPath : null,
    cached: att.cached,
    contentBase64: att.contentBase64.length > 0 ? att.contentBase64 : null
  };
  return dto;
}

export function mapEmailFromDto(dto: EmailItemDto): EmailItem {
  const mappedList: MailAttachment[] = [];
  if (dto.attachments !== undefined && dto.attachments !== null) {
    for (let i = 0; i < dto.attachments.length; i++) {
      mappedList.push(mapAttachmentFromDto(dto.attachments[i]));
    }
  }
  let primaryAttachment: MailAttachment | null = null;
  if (dto.attachment !== undefined && dto.attachment !== null) {
    primaryAttachment = mapAttachmentFromDto(dto.attachment);
  } else if (mappedList.length > 0) {
    primaryAttachment = mappedList[0];
  }

  const remoteUid: number = dto.remoteUid ?? 0;
  const isUnhydratedHeader: boolean =
    dto.paragraphs.length === 0 &&
    (dto.bodyHtml === undefined || dto.bodyHtml === null || dto.bodyHtml.trim().length === 0) &&
    remoteUid > 0;
  const mappedParagraphs: string[] = dto.paragraphs.length > 0
    ? dto.paragraphs
    : (!isUnhydratedHeader && dto.preview.trim().length > 0 ? [dto.preview] : []);

  return new EmailItem({
    id: dto.id,
    accountId: dto.accountId ?? '',
    remoteUid: remoteUid,
    sender: dto.sender,
    emailAddress: dto.email,
    initials: dto.initials.length > 0 ? dto.initials : computeInitials(dto.sender, dto.email),
    subject: dto.subject,
    preview: dto.preview,
    timeLabel: dto.time,
    fullTime: dto.fullTime,
    timestampMs: dto.timestampMs,
    unread: dto.unread,
    starred: dto.starred,
    archived: dto.archived,
    folder: dto.folder,
    tag: dto.tag,
    attachment: primaryAttachment,
    attachments: mappedList,
    paragraphs: mappedParagraphs,
    bodyHtml: dto.bodyHtml ?? '',
    signoff: dto.signoff,
    to: dto.recipient ?? '',
    cc: dto.cc ?? '',
    messageId: dto.messageId ?? '',
    inReplyTo: dto.inReplyTo ?? '',
    references: dto.references ?? []
  });
}

export function mapAccountFromDto(dto: ConnectedAccountDto): AccountItem {
  return new AccountItem({
    id: dto.id,
    emailAddress: dto.email,
    badgeChar: dto.badgeChar.length > 0 ? dto.badgeChar : dto.email.substring(0, 1).toUpperCase(),
    description: dto.description,
    isDefault: dto.isDefault,
    provider: dto.provider ?? '自定义邮箱',
    imapHost: dto.imapHost ?? '',
    imapPort: dto.imapPort ?? 993,
    smtpHost: dto.smtpHost ?? '',
    smtpPort: dto.smtpPort ?? 465,
    hasCredentials: dto.hasCredentials,
    lastSyncAt: dto.lastSyncAt !== undefined && dto.lastSyncAt !== null && dto.lastSyncAt.length > 0
      ? dto.lastSyncAt
      : '尚未同步'
  });
}

export function mapLabelFromDto(dto: LabelItemDto): LabelItem {
  return new LabelItem(dto.id, dto.name, dto.count, mapDotClassToHex(dto.dotClass), dto.dotClass);
}

export function mapFilterFromDto(dto: FilterRuleItemDto): FilterRuleItem {
  return new FilterRuleItem(
    dto.id,
    dto.name,
    dto.condition,
    dto.action,
    dto.hits,
    dto.enabled,
    dto.logic ?? 'OR',
    dto.actionTag ?? '',
    dto.notifyEnabled ?? true,
    dto.notifyColor ?? '',
    dto.notifyStyle ?? ''
  );
}

export function mapLlmFromDto(dto: LlmProfileDto): LlmProfileItem {
  return new LlmProfileItem({
    id: dto.id,
    profileName: dto.name,
    baseUrl: dto.baseUrl,
    model: dto.model,
    apiFormat: dto.apiFormat ?? 'openai',
    active: dto.active,
    enableTranslate: dto.enableTranslate ?? true,
    enablePolish: dto.enablePolish ?? true,
    hasApiKey: dto.hasApiKey,
    temperature: dto.temperature
  });
}

export function mapDraftFromDto(dto: DraftItemDto, fallbackAccountEmail: string): DraftItem {
  let primaryAtt: MailAttachment | null = null;
  if (dto.attachments !== undefined && dto.attachments !== null && dto.attachments.length > 0) {
    primaryAtt = mapAttachmentFromDto(dto.attachments[0]);
  }
  return new DraftItem(
    dto.id,
    dto.recipients.slice(0),
    dto.cc,
    dto.subject,
    dto.body,
    primaryAtt,
    dto.updatedAt,
    fallbackAccountEmail
  );
}

function computeInitials(name: string, email: string): string {
  const clean: string = name.trim();
  if (clean.length > 0) {
    return clean.substring(0, 1).toUpperCase();
  }
  const cleanEmail: string = email.trim();
  return cleanEmail.length > 0 ? cleanEmail.substring(0, 1).toUpperCase() : '邮';
}

export function buildContactsFromSnapshot(
  emails: EmailItem[],
  directoryContacts: DirectoryContactDto[],
  starredEmails: string[]
): ContactItem[] {
  const starredSet: Set<string> = new Set<string>();
  for (let i = 0; i < starredEmails.length; i++) {
    starredSet.add(starredEmails[i].trim().toLowerCase());
  }

  const byEmail: Map<string, ContactItem> = new Map<string, ContactItem>();

  for (let i = 0; i < directoryContacts.length; i++) {
    const dir: DirectoryContactDto = directoryContacts[i];
    const key: string = dir.email.trim().toLowerCase();
    if (key.length === 0) {
      continue;
    }
    const group: string = dir.department.length > 0 || dir.source === 'carddav' ? 'team' : 'partner';
    const groupLabel: string = dir.department.length > 0
      ? dir.department
      : (dir.source === 'carddav' ? '企业通讯录' : '导入联系人');
    const item = new ContactItem({
      id: `contact-${key}`,
      name: dir.name.length > 0 ? dir.name : key,
      role: dir.role,
      emailAddress: dir.email.trim(),
      initials: computeInitials(dir.name, dir.email),
      group: group,
      groupLabel: groupLabel,
      starred: starredSet.has(key),
      lastActive: dir.updatedAt.length > 0 ? dir.updatedAt : '通讯录',
      attachments: [],
      threads: []
    });
    byEmail.set(key, item);
  }

  for (let i = 0; i < emails.length; i++) {
    const mail: EmailItem = emails[i];
    const key: string = mail.emailAddress.trim().toLowerCase();
    if (key.length === 0 || key.indexOf('@') < 0) {
      continue;
    }
    let existing: ContactItem | undefined = byEmail.get(key);
    if (existing === undefined) {
      const displayName: string = mail.sender.indexOf('→') >= 0 ? mail.emailAddress : mail.sender;
      existing = new ContactItem({
        id: `contact-${key}`,
        name: displayName.length > 0 ? displayName : mail.emailAddress,
        role: mail.domain,
        emailAddress: mail.emailAddress.trim(),
        initials: computeInitials(displayName, mail.emailAddress),
        group: 'team',
        groupLabel: '往来联系人',
        starred: starredSet.has(key),
        lastActive: mail.timeLabel,
        attachments: [],
        threads: []
      });
      byEmail.set(key, existing);
    }

    if (existing.threads.length < 12) {
      existing.threads.push(new ContactThreadItem(mail.subject, mail.timeLabel, mail.preview, mail.id));
    }

    const atts: MailAttachment[] = mail.allAttachments;
    for (let j = 0; j < atts.length; j++) {
      const att: MailAttachment = atts[j];
      const direction: string = mail.folder === 'sent' ? '我发送' : '对方发送';
      existing.attachments.push(
        new ContactAttachmentItem(att.name, att.sizeText, mail.timeLabel, direction, att.isImage, mail.id, att.id)
      );
    }
  }

  const contacts: ContactItem[] = [];
  byEmail.forEach((value: ContactItem) => {
    contacts.push(value);
  });
  contacts.sort((a: ContactItem, b: ContactItem): number => {
    if (a.starred !== b.starred) {
      return a.starred ? -1 : 1;
    }
    if (a.threads.length !== b.threads.length) {
      return b.threads.length - a.threads.length;
    }
    return a.name.localeCompare(b.name);
  });
  return contacts;
}

export function mapWorkspaceSnapshot(snapshot: WorkspaceSnapshotDto, appVersion: string): MappedWorkspace {
  const emails: EmailItem[] = [];
  for (let i = 0; i < snapshot.emails.length; i++) {
    emails.push(mapEmailFromDto(snapshot.emails[i]));
  }

  const accounts: AccountItem[] = [];
  let defaultEmail: string = snapshot.profile.primaryEmail;
  for (let i = 0; i < snapshot.accounts.length; i++) {
    const acc: AccountItem = mapAccountFromDto(snapshot.accounts[i]);
    if (acc.isDefault && acc.emailAddress.length > 0) {
      defaultEmail = acc.emailAddress;
    }
    accounts.push(acc);
  }

  const labels: LabelItem[] = [];
  for (let i = 0; i < snapshot.labels.length; i++) {
    labels.push(mapLabelFromDto(snapshot.labels[i]));
  }

  const filters: FilterRuleItem[] = [];
  for (let i = 0; i < snapshot.filters.length; i++) {
    filters.push(mapFilterFromDto(snapshot.filters[i]));
  }

  const llmProfiles: LlmProfileItem[] = [];
  for (let i = 0; i < snapshot.llmProfiles.length; i++) {
    llmProfiles.push(mapLlmFromDto(snapshot.llmProfiles[i]));
  }

  const drafts: DraftItem[] = [];
  for (let i = 0; i < snapshot.drafts.length; i++) {
    drafts.push(mapDraftFromDto(snapshot.drafts[i], defaultEmail));
  }

  const profile = new UserProfileModel();
  profile.displayName = snapshot.profile.name.length > 0 ? snapshot.profile.name : '我的邮箱';
  profile.initial = snapshot.profile.initial.length > 0
    ? snapshot.profile.initial
    : computeInitials(profile.displayName, defaultEmail);
  profile.primaryEmail = defaultEmail;
  profile.signature = snapshot.profile.signature;
  profile.undoSeconds = snapshot.profile.undoSeconds;
  profile.minimalReading = snapshot.profile.minimalReading;
  profile.enableShortcuts = snapshot.profile.enableShortcuts;
  profile.conversationThreading = snapshot.profile.conversationThreading;

  const settings = new SystemSettingsModel();
  const s: SystemSettingsStateDto = snapshot.systemSettings;
  settings.vacationResponder = s.vacationResponder;
  settings.autoForward = s.autoForward;
  settings.minimizeToTray = s.minimizeToTray;
  settings.desktopNotifications = s.desktopNotifications;
  settings.quietNightMode = snapshot.profile.quietNightMode;
  settings.syncFrequency = s.syncFrequency.length > 0 ? s.syncFrequency : '每 5 分钟';
  settings.defaultNotifyColor = s.defaultNotifyColor.length > 0 ? s.defaultNotifyColor : 'terracotta';
  settings.defaultNotifyStyle = s.defaultNotifyStyle.length > 0 ? s.defaultNotifyStyle : 'letterpress';
  settings.blocklist = s.blocklist.slice(0);
  settings.blocklistCount = s.blocklist.length;
  settings.cacheBytes = s.cacheBytes;
  settings.dbSizeBytes = s.dbSizeBytes;
  settings.cacheText = s.cacheText.length > 0
    ? s.cacheText
    : `附件缓存 ${formatBytesReadable(s.cacheBytes)} · 数据库 ${formatBytesReadable(s.dbSizeBytes)}`;
  settings.cacheBytesText = formatBytesReadable(s.cacheBytes + s.dbSizeBytes);
  settings.translationEngine = s.translationEngine.length > 0 ? s.translationEngine : 'ai';
  settings.translationTargetLang = s.translationTargetLang.length > 0 ? s.translationTargetLang : 'auto';
  settings.autoCheckUpdates = s.autoCheckUpdates;
  settings.skippedUpdateVersion = s.skippedUpdateVersion;
  settings.updateMirrorUrl = s.updateMirrorUrl;
  settings.appVersion = appVersion;

  const contacts: ContactItem[] = buildContactsFromSnapshot(
    emails,
    snapshot.directoryContacts,
    snapshot.starredContacts
  );

  const mapped: MappedWorkspace = {
    emails: emails,
    accounts: accounts,
    labels: labels,
    filters: filters,
    llmProfiles: llmProfiles,
    drafts: drafts,
    contacts: contacts,
    profile: profile,
    settings: settings
  };
  return mapped;
}

export function buildUserProfileDto(profile: UserProfileModel, quietNightMode: boolean): UserProfileDto {
  const dto: UserProfileDto = {
    name: profile.displayName,
    initial: profile.initial,
    primaryEmail: profile.primaryEmail,
    signature: profile.signature,
    undoSeconds: profile.undoSeconds,
    minimalReading: profile.minimalReading,
    enableShortcuts: profile.enableShortcuts,
    quietNightMode: quietNightMode,
    conversationThreading: profile.conversationThreading
  };
  return dto;
}

export function buildSystemSettingsDto(settings: SystemSettingsModel): SystemSettingsStateDto {
  const dto: SystemSettingsStateDto = {
    vacationResponder: settings.vacationResponder,
    autoForward: settings.autoForward,
    blocklist: settings.blocklist.slice(0),
    syncFrequency: settings.syncFrequency,
    cacheText: settings.cacheText,
    minimizeToTray: settings.minimizeToTray,
    desktopNotifications: settings.desktopNotifications,
    cacheBytes: settings.cacheBytes,
    dbSizeBytes: settings.dbSizeBytes,
    translationEngine: settings.translationEngine,
    translationTargetLang: settings.translationTargetLang,
    autoCheckUpdates: settings.autoCheckUpdates,
    skippedUpdateVersion: settings.skippedUpdateVersion,
    updateMirrorUrl: settings.updateMirrorUrl,
    defaultNotifyColor: settings.defaultNotifyColor,
    defaultNotifyStyle: settings.defaultNotifyStyle
  };
  return dto;
}

export function buildDraftDto(
  id: string,
  recipients: string[],
  cc: string,
  subject: string,
  body: string,
  attachment: MailAttachment | null
): DraftItemDto {
  const attachments: EmailAttachmentDto[] = attachment !== null ? [mapAttachmentToDto(attachment)] : [];
  const dto: DraftItemDto = {
    id: id.length > 0 ? id : `draft-${Date.now()}`,
    recipients: recipients.slice(0),
    cc: cc,
    subject: subject,
    body: body,
    bodyHtml: null,
    attachments: attachments,
    inlineImages: [],
    inReplyTo: null,
    references: [],
    updatedAt: ''
  };
  return dto;
}

export function buildSendEmailPayloadDto(
  accountId: string | null,
  recipients: string[],
  cc: string,
  subject: string,
  body: string,
  attachment: MailAttachment | null,
  inReplyTo: string | null,
  references?: string[]
): SendEmailPayloadDto {
  const attachments: EmailAttachmentDto[] = attachment !== null ? [mapAttachmentToDto(attachment)] : [];
  const mergedRefs: string[] = [];
  if (references !== undefined) {
    for (let i = 0; i < references.length; i++) {
      const ref: string = references[i].trim();
      if (ref.length > 0 && mergedRefs.indexOf(ref) < 0) {
        mergedRefs.push(ref);
      }
    }
  }
  const cleanInReplyTo: string | null = inReplyTo !== null && inReplyTo.trim().length > 0
    ? inReplyTo.trim()
    : null;
  if (cleanInReplyTo !== null && mergedRefs.indexOf(cleanInReplyTo) < 0) {
    mergedRefs.push(cleanInReplyTo);
  }

  const dto: SendEmailPayloadDto = {
    accountId: accountId,
    recipients: recipients.slice(0),
    cc: cc,
    subject: subject,
    body: body,
    bodyHtml: null,
    attachments: attachments,
    inlineImages: [],
    inReplyTo: cleanInReplyTo,
    references: mergedRefs
  };
  return dto;
}
