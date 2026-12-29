import { common } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import {
  AccountItem,
  ComposePrefill,
  ContactItem,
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
  buildSeedAccounts,
  buildSeedContacts,
  buildSeedEmails,
  buildSeedFilters,
  buildSeedLabels,
  buildSeedLlmProfiles
} from '../data/LinenSeedData';
import {
  AccountConfigInputDto,
  AttachmentBase64Dto,
  BackupEnvelopeMetaDto,
  BackupExportResultDto,
  BackupImportSummaryDto,
  CacheStatsDto,
  CardDavConfigInputDto,
  CardDavConfigStateDto,
  ContactSyncResultDto,
  DraftItemDto,
  EmailSummaryRecordDto,
  EmailTranslationRecordDto,
  EngineStatusDto,
  FilterRuleItemDto,
  ImapFolderItemDto,
  LlmChatMessageDto,
  LlmChatRequestDto,
  LlmProfileDto,
  LoadOlderResultDto,
  SendEmailPayloadDto,
  SyncOutcomeDto,
  TestConnectionInputDto,
  TestConnectionResultDto,
  WorkspaceSnapshotDto
} from '../service/LinenNativeDtos';
import { extractErrorMessage, LinenNativeBridge } from '../service/LinenNativeBridge';
import {
  buildEmailThreads,
  EmailThreadGroup,
  findThreadForEmail
} from '../common/EmailThreading';
import {
  buildDraftDto,
  buildSendEmailPayloadDto,
  buildSystemSettingsDto,
  buildUserProfileDto,
  mapAccountFromDto,
  mapDraftFromDto,
  mapEmailFromDto,
  mapWorkspaceSnapshot,
  MappedWorkspace
} from '../service/LinenDtoMapper';
import { formatBytesReadable } from '../service/LinenFileService';
import { LinenNotificationService } from '../service/LinenNotificationService';
import { searchContactsForCompose } from '../common/ContactSearch';

const LOG_DOMAIN: number = 0x4C4D;
const LOG_TAG: string = 'LinenStore';

interface ParsedSummaryPayload {
  conclusion?: string;
  actionItems?: string[];
  deadline?: string | null;
}

export interface ReplyAllTargets {
  to: string[];
  cc: string[];
  totalCount: number;
  isMultiParty: boolean;
}

function stripReasoningTags(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, '')
    .trim();
}

function computeContentHash(text: string): string {
  let hash: number = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return `${hash.toString(16)}-${text.length}`;
}

function parseStructuredSummary(rawReply: string): ParsedSummaryPayload {
  const cleaned: string = stripReasoningTags(rawReply);
  const fencedMatch: RegExpMatchArray | null = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate: string = fencedMatch !== null && fencedMatch.length > 1 ? fencedMatch[1].trim() : cleaned;
  const startIdx: number = candidate.indexOf('{');
  const endIdx: number = candidate.lastIndexOf('}');
  if (startIdx >= 0 && endIdx > startIdx) {
    try {
      const parsed: ParsedSummaryPayload = JSON.parse(candidate.substring(startIdx, endIdx + 1)) as ParsedSummaryPayload;
      if (parsed.conclusion !== undefined && parsed.conclusion.trim().length > 0) {
        return parsed;
      }
    } catch (_err) {
      // Fall back to plain-text conclusion below
    }
  }
  const fallback: ParsedSummaryPayload = {
    conclusion: cleaned,
    actionItems: [],
    deadline: null
  };
  return fallback;
}

function formatSummaryDisplay(
  providerLabel: string,
  conclusion: string,
  actionItems: string[],
  deadline: string | null | undefined
): string {
  const parts: string[] = [`【AI 摘要 · ${providerLabel}】`, conclusion.trim()];
  if (actionItems.length > 0) {
    parts.push(`待办事项：\n• ${actionItems.join('\n• ')}`);
  }
  if (deadline !== undefined && deadline !== null && deadline.trim().length > 0) {
    parts.push(`截止时间：${deadline.trim()}`);
  }
  return parts.join('\n\n');
}

export class FolderSummary {
  inbox: number = 0;
  unread: number = 0;
  sent: number = 0;
  archive: number = 0;
  trash: number = 0;
  junk: number = 0;

  constructor(items: EmailItem[]) {
    for (const item of items) {
      if (item.folder === 'inbox') {
        this.inbox += 1;
        if (item.unread) {
          this.unread += 1;
        }
      } else if (item.folder === 'sent') {
        this.sent += 1;
      } else if (item.folder === 'archive') {
        this.archive += 1;
      } else if (item.folder === 'trash') {
        this.trash += 1;
      } else if (item.folder === 'junk') {
        this.junk += 1;
      }
    }
  }
}

@ObservedV2
export class LinenStore {
  private static sharedInstance: LinenStore | null = null;

  static shared(): LinenStore {
    if (LinenStore.sharedInstance === null) {
      LinenStore.sharedInstance = new LinenStore();
    }
    return LinenStore.sharedInstance;
  }

  private abilityContext: common.UIAbilityContext | null = null;
  private lastSilentSyncMs: number = 0;
  private lastFilesDir: string = '';

  @Trace bootstrapping: boolean = true;
  @Trace bootstrapFailed: boolean = false;
  @Trace nativeReady: boolean = false;
  @Trace engineMode: string = 'initializing';
  @Trace engineVersion: string = '1.0.0';
  @Trace dataDir: string = '';
  @Trace lastError: string = '';

  // Start empty to prevent flashing fake seed accounts/emails on real-device cold start.
  @Trace emails: EmailItem[] = [];
  @Trace contacts: ContactItem[] = [];
  @Trace accounts: AccountItem[] = [];
  @Trace labels: LabelItem[] = [];
  @Trace filters: FilterRuleItem[] = [];
  @Trace llmProfiles: LlmProfileItem[] = [];
  @Trace drafts: DraftItem[] = [];
  @Trace imapFolders: ImapFolderItemDto[] = [];
  @Trace profile: UserProfileModel = new UserProfileModel();
  @Trace settings: SystemSettingsModel = new SystemSettingsModel();
  @Trace activeAccountId: string = 'all';
  @Trace activeFolder: string = 'inbox';
  @Trace composePrefill: ComposePrefill = new ComposePrefill();
  @Trace syncing: boolean = false;
  @Trace loadingOlder: boolean = false;
  @Trace loadingAllOlder: boolean = false;
  @Trace loadAllFetched: number = 0;
  @Trace loadAllRemaining: number = -1;
  @Trace olderStateVersion: number = 0;
  @Trace lastSyncLabel: string = '尚未同步';
  @Trace selectedContactId: string = '';
  @Trace topSafeAreaVp: number = 38;
  @Trace bottomSafeAreaVp: number = 22;
  @Trace hideBottomDock: boolean = false;
  @Trace customFoldersCollapsed: boolean = false;
  private hasMoreOlderMap: Map<string, boolean> = new Map<string, boolean>();
  private remainingOlderMap: Map<string, number> = new Map<string, number>();
  private cancelLoadAllFlag: boolean = false;

  private constructor() {
    this.profile.displayName = '我的邮箱';
    this.profile.initial = '我';
    this.profile.primaryEmail = '';
    this.profile.signature = '';
    this.settings.blocklist = [];
    this.settings.blocklistCount = 0;
    this.settings.cacheText = '正在读取本地存储状态...';
    this.settings.cacheBytesText = '0 KB';
  }

  setAbilityContext(ctx: common.UIAbilityContext): void {
    this.abilityContext = ctx;
  }

  getAbilityContext(): common.UIAbilityContext | null {
    return this.abilityContext;
  }

  updateTopSafeArea(topVp: number): void {
    if (topVp > 0) {
      this.topSafeAreaVp = Math.ceil(topVp);
    }
  }

  updateBottomSafeArea(bottomVp: number): void {
    if (bottomVp > 0) {
      this.bottomSafeAreaVp = Math.ceil(bottomVp);
    }
  }

  updateSafeArea(topVp: number, bottomVp: number): void {
    this.updateTopSafeArea(topVp);
    this.updateBottomSafeArea(bottomVp);
  }

  setHideBottomDock(hidden: boolean): void {
    this.hideBottomDock = hidden;
  }

  toggleCustomFoldersCollapsed(): void {
    this.customFoldersCollapsed = !this.customFoldersCollapsed;
  }

  loadPreviewSeedData(): void {
    this.emails = buildSeedEmails();
    this.contacts = buildSeedContacts();
    this.accounts = buildSeedAccounts();
    this.labels = buildSeedLabels();
    this.filters = buildSeedFilters();
    this.llmProfiles = buildSeedLlmProfiles();
    this.drafts = [];
    this.profile = new UserProfileModel();
    this.settings = new SystemSettingsModel();
    this.lastSyncLabel = '示例预览';
  }

  async bootstrapNative(filesDir: string): Promise<boolean> {
    this.lastFilesDir = filesDir;
    this.bootstrapping = true;
    this.bootstrapFailed = false;
    this.lastError = '';

    if (!LinenNativeBridge.isNativeAvailable()) {
      this.nativeReady = false;
      this.engineMode = 'preview';
      this.loadPreviewSeedData();
      this.bootstrapping = false;
      hilog.info(LOG_DOMAIN, LOG_TAG, 'liblinenmail_ohos.so not present; running in seed preview mode');
      return false;
    }

    try {
      await LinenNativeBridge.initEngine(filesDir);
      const status: EngineStatusDto = await LinenNativeBridge.getEngineStatus();
      this.engineVersion = status.version.length > 0 ? status.version : '1.0.0';
      this.dataDir = status.dataDir ?? filesDir;
      this.nativeReady = true;
      this.engineMode = 'native';
      this.lastError = '';
      await this.reloadWorkspace();
      this.bootstrapping = false;
      return true;
    } catch (err) {
      const msg: string = extractErrorMessage(err as Object, '初始化 Rust 本地数据库引擎失败');
      this.lastError = msg;
      this.nativeReady = false;
      this.bootstrapFailed = true;
      this.engineMode = 'error';
      this.bootstrapping = false;
      hilog.error(LOG_DOMAIN, LOG_TAG, 'bootstrapNative failed: %{public}s', msg);
      return false;
    }
  }

  async retryBootstrapNative(): Promise<boolean> {
    const dir: string = this.lastFilesDir.length > 0
      ? this.lastFilesDir
      : (this.abilityContext !== null ? this.abilityContext.filesDir : '');
    if (dir.length === 0) {
      this.lastError = '未能获取应用沙盒 filesDir 路径';
      return false;
    }
    return await this.bootstrapNative(dir);
  }

  async reloadWorkspace(): Promise<void> {
    if (!this.nativeReady) {
      return;
    }
    const snapshot: WorkspaceSnapshotDto = await LinenNativeBridge.getWorkspaceSnapshot();
    const mapped: MappedWorkspace = mapWorkspaceSnapshot(snapshot, this.engineVersion);
    this.emails = mapped.emails;
    this.accounts = mapped.accounts;
    this.labels = mapped.labels;
    this.filters = mapped.filters;
    this.llmProfiles = mapped.llmProfiles;
    this.drafts = mapped.drafts;
    this.contacts = mapped.contacts;
    this.profile = mapped.profile;
    this.settings = mapped.settings;
    this.imapFolders = snapshot.imapFolders ?? [];
    this.dataDir = snapshot.dataDir;

    if (this.activeAccountId !== 'all' && this.getAccountById(this.activeAccountId) === null) {
      this.activeAccountId = 'all';
    }
  }

  get unreadCount(): number {
    return this.emails.filter((item: EmailItem): boolean => item.folder === 'inbox' && item.unread).length;
  }

  get inboxTotal(): number {
    return this.getFolderEmails('inbox').length;
  }

  get folderSummary(): FolderSummary {
    return new FolderSummary(this.emails);
  }

  get activeAccount(): AccountItem | null {
    if (this.activeAccountId === 'all') {
      return null;
    }
    return this.getAccountById(this.activeAccountId);
  }

  get activeFolderTitle(): string {
    return this.folderTitle(this.activeFolder);
  }

  get accountLabel(): string {
    const account = this.activeAccount;
    if (account === null) {
      return `全部邮箱 · ${this.accounts.length}个账户`;
    }
    return account.emailAddress;
  }

  get blockedCount(): number {
    return this.settings.blocklist.length;
  }

  folderTitle(folder: string): string {
    if (folder === 'inbox') {
      return '收件箱';
    }
    if (folder === 'sent') {
      return '已发送';
    }
    if (folder === 'archive') {
      return '归档';
    }
    if (folder === 'trash') {
      return '回收站';
    }
    if (folder === 'junk') {
      return '垃圾邮件';
    }
    for (let i = 0; i < this.imapFolders.length; i++) {
      if (this.imapFolders[i].folderKey === folder) {
        return this.imapFolders[i].displayName;
      }
    }
    return folder;
  }

  folderIcon(folder: string): string {
    if (folder === 'inbox') {
      return 'inbox';
    }
    if (folder === 'sent') {
      return 'send';
    }
    if (folder === 'archive') {
      return 'archive';
    }
    if (folder === 'trash') {
      return 'trash';
    }
    if (folder === 'junk') {
      return 'shield';
    }
    return 'folder';
  }

  getAccountById(accountId: string): AccountItem | null {
    const found = this.accounts.find((item: AccountItem): boolean => item.id === accountId);
    return found ?? null;
  }

  getEmailById(emailId: string): EmailItem | null {
    const found = this.emails.find((item: EmailItem): boolean => item.id === emailId);
    return found ?? null;
  }

  getEmailByIdOrEmpty(emailId: string): EmailItem {
    const found = this.emails.find((item: EmailItem): boolean => item.id === emailId);
    if (found !== undefined) {
      return found;
    }
    return new EmailItem({
      id: '',
      accountId: '',
      sender: '',
      emailAddress: '',
      initials: '',
      subject: '',
      preview: '',
      timeLabel: '',
      fullTime: '',
      paragraphs: [],
      signoff: ''
    });
  }

  accountEmailOf(accountId: string): string {
    const account = this.getAccountById(accountId);
    return account !== null ? account.emailAddress : '未绑定账户';
  }

  getContactById(contactId: string): ContactItem | null {
    const found = this.contacts.find((item: ContactItem): boolean => item.id === contactId);
    return found ?? null;
  }

  getContactByIdOrEmpty(contactId: string): ContactItem {
    const found = this.contacts.find((item: ContactItem): boolean => item.id === contactId);
    if (found !== undefined) {
      return found;
    }
    return new ContactItem({
      id: '',
      name: '',
      role: '',
      emailAddress: '',
      initials: '',
      group: 'team',
      groupLabel: '',
      lastActive: '',
      attachments: [],
      threads: []
    });
  }

  getDraftById(draftId: string): DraftItem | null {
    const found = this.drafts.find((item: DraftItem): boolean => item.id === draftId);
    return found ?? null;
  }

  accountUnread(accountId: string): number {
    return this.emails.filter((item: EmailItem): boolean =>
      item.folder === 'inbox' && item.unread && (accountId === 'all' || item.accountId === accountId)).length;
  }

  getFolderEmails(folder: string): EmailItem[] {
    return this.emails.filter((item: EmailItem): boolean =>
      item.folder === folder && (this.activeAccountId === 'all' || item.accountId === this.activeAccountId));
  }

  getVisibleEmails(folder: string, inboxFilter: string, query: string): EmailItem[] {
    const term = query.trim().toLowerCase();
    let result: EmailItem[] = this.getFolderEmails(folder);
    if (folder === 'inbox') {
      if (inboxFilter === 'unread') {
        result = result.filter((item: EmailItem): boolean => item.unread);
      } else if (inboxFilter === 'starred') {
        result = result.filter((item: EmailItem): boolean => item.starred);
      } else if (inboxFilter === 'attachment') {
        result = result.filter((item: EmailItem): boolean => item.attachment !== null || item.attachments.length > 0);
      }
    }
    if (term.length > 0) {
      result = result.filter((item: EmailItem): boolean => this.matchesQuery(item, term));
    }
    return result;
  }

  matchesQuery(item: EmailItem, term: string): boolean {
    if (item.subject.toLowerCase().indexOf(term) >= 0) {
      return true;
    }
    if (item.sender.toLowerCase().indexOf(term) >= 0) {
      return true;
    }
    if (item.emailAddress.toLowerCase().indexOf(term) >= 0) {
      return true;
    }
    if (item.preview.toLowerCase().indexOf(term) >= 0) {
      return true;
    }
    if (item.tag.toLowerCase().indexOf(term) >= 0) {
      return true;
    }
    for (const paragraph of item.paragraphs) {
      if (paragraph.toLowerCase().indexOf(term) >= 0) {
        return true;
      }
    }
    if (item.attachment !== null && item.attachment.name.toLowerCase().indexOf(term) >= 0) {
      return true;
    }
    return false;
  }

  searchAll(query: string): EmailItem[] {
    const term = query.trim().toLowerCase();
    if (term.length === 0) {
      return [];
    }
    return this.emails.filter((item: EmailItem): boolean =>
      (this.activeAccountId === 'all' || item.accountId === this.activeAccountId) && this.matchesQuery(item, term));
  }

  getOwnEmailsLower(): Set<string> {
    const own: Set<string> = new Set<string>();
    for (let i: number = 0; i < this.accounts.length; i++) {
      const addr: string = this.accounts[i].emailAddress.trim().toLowerCase();
      if (addr.length > 0) {
        own.add(addr);
      }
    }
    const primary: string = this.profile.primaryEmail.trim().toLowerCase();
    if (primary.length > 0) {
      own.add(primary);
    }
    return own;
  }

  getSentFolderKeys(): Set<string> {
    const keys: Set<string> = new Set<string>();
    keys.add('sent');
    for (let i: number = 0; i < this.imapFolders.length; i++) {
      if (this.imapFolders[i].kind === 'sent') {
        keys.add(this.imapFolders[i].folderKey);
      }
    }
    return keys;
  }

  getExcludedThreadFolderKeys(): Set<string> {
    const excluded: Set<string> = new Set<string>();
    excluded.add('trash');
    excluded.add('junk');
    for (let i: number = 0; i < this.imapFolders.length; i++) {
      const kind: string = this.imapFolders[i].kind;
      if (kind === 'trash' || kind === 'junk') {
        excluded.add(this.imapFolders[i].folderKey);
      }
    }
    return excluded;
  }

  isTrashOrJunkFolder(folderKey: string): boolean {
    return this.getExcludedThreadFolderKeys().has(folderKey);
  }

  getScopedAllEmails(): EmailItem[] {
    const excluded: Set<string> = this.getExcludedThreadFolderKeys();
    const scoped: EmailItem[] = [];
    for (let i: number = 0; i < this.emails.length; i++) {
      const item: EmailItem = this.emails[i];
      if (excluded.has(item.folder)) {
        continue;
      }
      if (this.activeAccountId !== 'all' && item.accountId !== this.activeAccountId) {
        continue;
      }
      scoped.push(item);
    }
    return scoped;
  }

  getVisibleThreads(visibleEmails: EmailItem[]): EmailThreadGroup[] {
    return buildEmailThreads(
      visibleEmails,
      this.getScopedAllEmails(),
      this.getOwnEmailsLower(),
      this.getSentFolderKeys()
    );
  }

  getThreadForEmail(emailId: string): EmailThreadGroup | null {
    return findThreadForEmail(
      emailId,
      this.getScopedAllEmails(),
      this.getOwnEmailsLower(),
      this.getSentFolderKeys()
    );
  }

  labelCount(tag: string): number {
    return this.emails.filter((item: EmailItem): boolean => item.tag === tag).length;
  }

  // ---------------------------------------------------------------------------
  // Sync & IMAP Operations
  // ---------------------------------------------------------------------------

  beginSync(): void {
    this.syncing = true;
  }

  finishSync(): void {
    this.syncing = false;
    this.lastSyncLabel = '刚刚同步';
  }

  async syncAllNative(silent?: boolean): Promise<string> {
    if (this.syncing) {
      return '正在同步中...';
    }
    const isSilent: boolean = silent ?? false;
    const now: number = Date.now();
    if (isSilent && now - this.lastSilentSyncMs < 20000) {
      return '';
    }

    if (!this.nativeReady) {
      return '预览模式 · 本地示例数据已是最新';
    }

    if (this.accounts.length === 0) {
      return '请先添加邮箱账户后再同步';
    }

    this.syncing = true;
    if (isSilent) {
      this.lastSilentSyncMs = now;
    }
    try {
      const outcome: SyncOutcomeDto = this.activeAccountId !== 'all'
        ? await LinenNativeBridge.syncAccount(this.activeAccountId)
        : await LinenNativeBridge.syncAllAccounts();
      await this.reloadWorkspace();
      this.lastSyncLabel = outcome.summary.syncedAt.length > 0 ? outcome.summary.syncedAt : '刚刚同步';
      await LinenNotificationService.notifySyncOutcome(outcome);

      if (outcome.summary.errors.length > 0) {
        this.lastError = outcome.summary.errors[0];
        return `同步部分失败：${outcome.summary.errors[0]}`;
      }
      if (outcome.summary.fetchedCount > 0) {
        this.resetHasMoreOlderCache();
        return `同步完成 · 新增 ${outcome.summary.fetchedCount} 封邮件`;
      }
      return '同步完成 · 收件箱已是最新';
    } catch (err) {
      const msg: string = extractErrorMessage(err as Object, '同步邮件失败');
      this.lastError = msg;
      return `同步失败：${msg}`;
    } finally {
      this.syncing = false;
    }
  }

  resetHasMoreOlderCache(): void {
    this.hasMoreOlderMap.clear();
    this.remainingOlderMap.clear();
    this.olderStateVersion += 1;
  }

  hasMoreOlderFor(folderKey: string, accountId: string): boolean {
    const versionGuard: number = this.olderStateVersion;
    if (versionGuard < 0) {
      return true;
    }
    const cacheKey: string = `${accountId}:${folderKey}`;
    const cached: boolean | undefined = this.hasMoreOlderMap.get(cacheKey);
    return cached !== undefined ? cached : true;
  }

  remainingOlderFor(folderKey: string, accountId: string): number {
    const versionGuard: number = this.olderStateVersion;
    if (versionGuard < 0) {
      return -1;
    }
    const cacheKey: string = `${accountId}:${folderKey}`;
    const cached: number | undefined = this.remainingOlderMap.get(cacheKey);
    return cached !== undefined ? cached : -1;
  }

  stopLoadAllOlder(): void {
    this.cancelLoadAllFlag = true;
  }

  canLoadOlderFor(folderKey: string): boolean {
    if (!this.nativeReady || this.accounts.length === 0) {
      return false;
    }
    if (folderKey === 'inbox' || folderKey.indexOf('imap:') === 0) {
      return true;
    }
    if (folderKey === 'sent' || folderKey === 'trash' || folderKey === 'junk' || folderKey === 'archive') {
      return this.imapFolders.some((f: ImapFolderItemDto): boolean =>
        f.kind === folderKey && (this.activeAccountId === 'all' || f.accountId === this.activeAccountId));
    }
    return false;
  }

  async loadOlderEmailsNative(folderKey: string, accountId: string): Promise<string> {
    if (this.loadingOlder || this.loadingAllOlder || this.syncing) {
      return '正在同步或加载中...';
    }
    if (!this.nativeReady) {
      return '预览模式 · 本地示例数据已是最新';
    }
    if (this.accounts.length === 0) {
      return '请先添加邮箱账户';
    }
    const cacheKey: string = `${accountId}:${folderKey}`;
    const localCountBefore: number = this.getFolderEmails(folderKey).length;
    this.loadingOlder = true;
    try {
      const res: LoadOlderResultDto = await LinenNativeBridge.loadOlderEmails(
        100,
        folderKey === 'inbox' ? undefined : folderKey,
        accountId === 'all' ? undefined : accountId
      );
      if (typeof res.remainingCount === 'number') {
        this.remainingOlderMap.set(cacheKey, res.remainingCount);
      } else if (!res.hasMore) {
        this.remainingOlderMap.set(cacheKey, 0);
      }
      if (res.fetchedCount > 0) {
        await this.reloadWorkspace();
      }
      if (res.errors.length > 0) {
        this.hasMoreOlderMap.set(cacheKey, true);
        this.olderStateVersion += 1;
        this.lastError = res.errors[0];
        if (res.fetchedCount > 0) {
          return `已极速加载 ${res.fetchedCount} 封，部分账户提醒：${res.errors[0]}`;
        }
        return `历史拉取提醒：${res.errors[0]}`;
      }
      this.hasMoreOlderMap.set(cacheKey, res.hasMore);
      if (!res.hasMore) {
        this.remainingOlderMap.set(cacheKey, 0);
      }
      this.olderStateVersion += 1;
      if (res.fetchedCount > 0) {
        const remText: string =
          typeof res.remainingCount === 'number' && res.remainingCount > 0
            ? `（剩余约 ${res.remainingCount} 封）`
            : '';
        return `已极速加载 ${res.fetchedCount} 封更早邮件${remText}`;
      }
      if (!res.hasMore && localCountBefore <= 35) {
        return '服务端已无更多可见历史邮件（若仍有更早邮件，请检查邮箱网页端 IMAP 收取范围设置）';
      }
      return '已加载全部历史邮件';
    } catch (err) {
      this.hasMoreOlderMap.set(cacheKey, true);
      this.olderStateVersion += 1;
      const msg: string = extractErrorMessage(err as Object, '网络或服务器超时');
      this.lastError = msg;
      return `加载更早邮件失败：${msg}`;
    } finally {
      this.loadingOlder = false;
    }
  }

  async loadAllOlderEmailsNative(folderKey: string, accountId: string): Promise<string> {
    if (this.loadingOlder || this.loadingAllOlder || this.syncing) {
      return '正在同步或加载中...';
    }
    if (!this.nativeReady) {
      return '预览模式 · 本地示例数据已是最新';
    }
    if (this.accounts.length === 0) {
      return '请先添加邮箱账户';
    }
    const cacheKey: string = `${accountId}:${folderKey}`;
    this.cancelLoadAllFlag = false;
    this.loadingAllOlder = true;
    this.loadAllFetched = 0;
    this.loadAllRemaining = this.remainingOlderFor(folderKey, accountId);

    let totalFetched: number = 0;
    let encounteredError: string = '';

    try {
      while (!this.cancelLoadAllFlag) {
        const res: LoadOlderResultDto = await LinenNativeBridge.loadOlderEmails(
          100,
          folderKey === 'inbox' ? undefined : folderKey,
          accountId === 'all' ? undefined : accountId
        );
        totalFetched += res.fetchedCount;
        this.loadAllFetched = totalFetched;

        if (typeof res.remainingCount === 'number') {
          this.remainingOlderMap.set(cacheKey, res.remainingCount);
          this.loadAllRemaining = res.remainingCount;
        } else if (!res.hasMore) {
          this.remainingOlderMap.set(cacheKey, 0);
          this.loadAllRemaining = 0;
        }

        if (res.fetchedCount > 0) {
          await this.reloadWorkspace();
        }

        if (res.errors.length > 0) {
          this.hasMoreOlderMap.set(cacheKey, true);
          this.olderStateVersion += 1;
          encounteredError = res.errors[0];
          this.lastError = res.errors[0];
          break;
        }

        this.hasMoreOlderMap.set(cacheKey, res.hasMore);
        if (!res.hasMore) {
          this.remainingOlderMap.set(cacheKey, 0);
          this.loadAllRemaining = 0;
        }
        this.olderStateVersion += 1;

        if (!res.hasMore || res.fetchedCount === 0) {
          break;
        }

        await new Promise<void>((resolve: () => void) => {
          setTimeout(() => {
            resolve();
          }, 60);
        });
      }
    } catch (err) {
      this.hasMoreOlderMap.set(cacheKey, true);
      this.olderStateVersion += 1;
      encounteredError = extractErrorMessage(err as Object, '网络或服务器超时');
      this.lastError = encounteredError;
    } finally {
      this.loadingAllOlder = false;
      this.loadAllFetched = 0;
      this.loadAllRemaining = -1;
    }

    if (encounteredError.length > 0) {
      return totalFetched > 0
        ? `已加载 ${totalFetched} 封，部分账户提醒：${encounteredError}`
        : `历史拉取提醒：${encounteredError}`;
    }
    if (this.cancelLoadAllFlag) {
      return totalFetched > 0
        ? `已停止加载，本次新增 ${totalFetched} 封历史邮件`
        : '已停止加载历史邮件';
    }
    if (totalFetched > 0) {
      return `已加载全部历史邮件（本次新增 ${totalFetched} 封）`;
    }
    return '已加载全部历史邮件';
  }

  async refreshFoldersNative(): Promise<string> {
    if (!this.nativeReady) {
      return '预览模式 · 文件夹已是最新';
    }
    this.syncing = true;
    try {
      const folders: ImapFolderItemDto[] = await LinenNativeBridge.refreshImapFolders();
      this.imapFolders = folders;
      return `已同步 ${folders.length} 个云端文件夹`;
    } catch (err) {
      return `刷新文件夹失败：${extractErrorMessage(err as Object, '未知错误')}`;
    } finally {
      this.syncing = false;
    }
  }

  async createImapFolderNative(folderName: string): Promise<string> {
    const clean: string = folderName.trim();
    if (clean.length === 0) {
      return '请输入文件夹名称';
    }
    if (!this.nativeReady) {
      return '当前为预览模式，编译 Rust 原生库后将同步创建 IMAP 文件夹';
    }
    const targetAccount: string | undefined = this.activeAccountId !== 'all' ? this.activeAccountId : undefined;
    const created: ImapFolderItemDto = await LinenNativeBridge.createImapFolder(clean, targetAccount);
    this.imapFolders = this.imapFolders.concat([created]);
    return `已创建文件夹「${created.displayName}」`;
  }

  // ---------------------------------------------------------------------------
  // Email Mutations (Optimistic UI + Rust Persistence & Full Rollbacks)
  // ---------------------------------------------------------------------------

  toggleStar(emailId: string): void {
    const item = this.getEmailById(emailId);
    if (item === null) {
      return;
    }
    const nextStarred: boolean = !item.starred;
    item.starred = nextStarred;
    if (this.nativeReady) {
      LinenNativeBridge.updateEmailFlags(emailId, null, nextStarred, null, null).catch((err: Object) => {
        item.starred = !nextStarred;
        hilog.error(LOG_DOMAIN, LOG_TAG, 'toggleStar persist failed: %{public}s', String(err));
      });
    }
  }

  toggleContactStar(contactId: string): void {
    const item = this.getContactById(contactId);
    if (item === null) {
      return;
    }
    const nextStarred: boolean = !item.starred;
    item.starred = nextStarred;
    if (this.nativeReady) {
      LinenNativeBridge.toggleContactStar(item.emailAddress).catch((err: Object) => {
        item.starred = !nextStarred;
        hilog.error(LOG_DOMAIN, LOG_TAG, 'toggleContactStar failed: %{public}s', String(err));
      });
    }
  }

  setUnread(emailId: string, unread: boolean): void {
    const item = this.getEmailById(emailId);
    if (item === null) {
      return;
    }
    const prev: boolean = item.unread;
    item.unread = unread;
    if (this.nativeReady) {
      const task: Promise<void> = !unread
        ? LinenNativeBridge.markEmailReadAndSync(emailId)
        : LinenNativeBridge.updateEmailFlags(emailId, true, null, null, null);
      task.catch((err: Object) => {
        item.unread = prev;
        hilog.error(LOG_DOMAIN, LOG_TAG, 'setUnread persist failed: %{public}s', String(err));
      });
    }
  }

  markRead(emailId: string): void {
    const item = this.getEmailById(emailId);
    if (item !== null && item.unread) {
      this.setUnread(emailId, false);
    }
  }

  markEmailsReadBatch(emailIds: string[]): void {
    for (let i: number = 0; i < emailIds.length; i++) {
      const id: string = emailIds[i];
      const item: EmailItem | null = this.getEmailById(id);
      if (item !== null && item.unread) {
        this.setUnread(id, false);
      }
    }
  }

  moveEmail(emailId: string, folder: string): void {
    const item = this.getEmailById(emailId);
    if (item === null) {
      return;
    }
    const prevFolder: string = item.folder;
    const prevArchived: boolean = item.archived;
    item.folder = folder;
    if (folder === 'archive') {
      item.archived = true;
    } else if (folder === 'inbox') {
      item.archived = false;
    }

    if (this.nativeReady) {
      if (folder === 'archive') {
        LinenNativeBridge.updateEmailFlags(emailId, null, null, true, null).catch((err: Object) => {
          item.folder = prevFolder;
          item.archived = prevArchived;
          hilog.error(LOG_DOMAIN, LOG_TAG, 'archive persist failed: %{public}s', String(err));
        });
      } else if (folder === 'trash') {
        LinenNativeBridge.deleteEmail(emailId).catch((err: Object) => {
          item.folder = prevFolder;
          item.archived = prevArchived;
          hilog.error(LOG_DOMAIN, LOG_TAG, 'trash persist failed: %{public}s', String(err));
        });
      } else {
        LinenNativeBridge.moveEmailToFolder(emailId, folder).catch((err: Object) => {
          item.folder = prevFolder;
          item.archived = prevArchived;
          hilog.error(LOG_DOMAIN, LOG_TAG, 'moveEmail persist failed: %{public}s', String(err));
        });
      }
    }
  }

  archiveEmail(emailId: string): void {
    this.moveEmail(emailId, 'archive');
  }

  trashEmail(emailId: string): void {
    this.moveEmail(emailId, 'trash');
  }

  restoreEmail(emailId: string): void {
    this.moveEmail(emailId, 'inbox');
  }

  deleteForever(emailId: string): void {
    const prev: EmailItem[] = this.emails;
    this.emails = this.emails.filter((item: EmailItem): boolean => item.id !== emailId);
    if (this.nativeReady) {
      LinenNativeBridge.permanentDeleteEmail(emailId).catch((err: Object) => {
        this.emails = prev;
        hilog.error(LOG_DOMAIN, LOG_TAG, 'permanentDeleteEmail failed: %{public}s', String(err));
      });
    }
  }

  emptyTrash(): number {
    const prev: EmailItem[] = this.emails;
    const scopeAccountId: string = this.activeAccountId;
    this.emails = this.emails.filter((item: EmailItem): boolean => {
      if (item.folder !== 'trash') {
        return true;
      }
      if (scopeAccountId !== 'all' && item.accountId !== scopeAccountId) {
        return true;
      }
      return false;
    });
    const removed: number = prev.length - this.emails.length;
    if (this.nativeReady) {
      const accountId: string | undefined = scopeAccountId !== 'all' ? scopeAccountId : undefined;
      LinenNativeBridge.emptyTrash(accountId).catch((err: Object) => {
        this.emails = prev;
        hilog.error(LOG_DOMAIN, LOG_TAG, 'emptyTrash failed and rolled back: %{public}s', String(err));
      });
    }
    return removed;
  }

  private getFolderKeysByKind(kind: string): Set<string> {
    const keys: Set<string> = new Set<string>();
    keys.add(kind);
    for (let i: number = 0; i < this.imapFolders.length; i++) {
      if (this.imapFolders[i].kind === kind) {
        keys.add(this.imapFolders[i].folderKey);
      }
    }
    return keys;
  }

  private formatBatchResultNotice(
    action: string,
    count: number,
    value?: string | null,
    targetLabel?: string,
    allInTrash: boolean = false
  ): string {
    if (action === 'mark_read') {
      return `已将 ${count} 封邮件标为已读`;
    }
    if (action === 'mark_unread') {
      return `已将 ${count} 封邮件标为未读`;
    }
    if (action === 'archive') {
      return `已归档 ${count} 封邮件`;
    }
    if (action === 'set_tag') {
      const cleanTag: string = (value ?? '').trim();
      return cleanTag.length > 0
        ? `已为 ${count} 封邮件添加标签「${cleanTag}」`
        : `已清除 ${count} 封邮件的标签`;
    }
    if (action === 'move_folder') {
      const dest: string = targetLabel !== undefined && targetLabel.length > 0
        ? targetLabel
        : ((value ?? '').trim().length > 0 ? (value ?? '').trim() : '目标文件夹');
      return `已将 ${count} 封邮件移入「${dest}」`;
    }
    if (action === 'delete') {
      return allInTrash
        ? `已彻底删除 ${count} 封邮件`
        : `已将 ${count} 封邮件移入回收站`;
    }
    return `已完成 ${count} 封邮件的批量操作`;
  }

  async markFolderAllReadNative(
    folderKey: string,
    accountId: string,
    folderLabel: string
  ): Promise<string> {
    const cleanFolder: string = folderKey.trim();
    if (cleanFolder.length === 0 || cleanFolder === 'drafts') {
      return '';
    }
    const label: string = folderLabel.trim().length > 0 ? folderLabel.trim() : this.folderTitle(cleanFolder);
    const scopedAll: boolean = accountId === 'all' || accountId.trim().length === 0;
    const kindKeys: Set<string> =
      cleanFolder === 'archive' || cleanFolder === 'sent' || cleanFolder === 'trash' || cleanFolder === 'junk'
        ? this.getFolderKeysByKind(cleanFolder)
        : new Set<string>();

    for (let i: number = 0; i < this.emails.length; i++) {
      const item: EmailItem = this.emails[i];
      if (!item.unread) {
        continue;
      }
      if (!scopedAll && item.accountId !== accountId) {
        continue;
      }
      let matched: boolean = false;
      if (cleanFolder === 'inbox') {
        matched = item.folder === 'inbox' && !item.archived;
      } else if (cleanFolder === 'archive') {
        matched = item.archived || item.folder === 'archive' || kindKeys.has(item.folder);
      } else if (cleanFolder === 'sent' || cleanFolder === 'trash' || cleanFolder === 'junk') {
        matched = item.folder === cleanFolder || kindKeys.has(item.folder);
      } else {
        matched = item.folder === cleanFolder;
      }
      if (matched) {
        item.unread = false;
      }
    }

    const updatedFolders: ImapFolderItemDto[] = [];
    for (let i: number = 0; i < this.imapFolders.length; i++) {
      const f: ImapFolderItemDto = this.imapFolders[i];
      const matchesAccount: boolean = scopedAll || f.accountId === accountId;
      let matchesFolder: boolean = false;
      if (cleanFolder === 'inbox') {
        matchesFolder = f.kind === 'inbox' || f.folderKey.toLowerCase() === 'inbox';
      } else if (cleanFolder === 'archive' || cleanFolder === 'sent' || cleanFolder === 'trash' || cleanFolder === 'junk') {
        matchesFolder = f.kind === cleanFolder;
      } else {
        matchesFolder = f.folderKey === cleanFolder;
      }
      if (matchesAccount && matchesFolder && f.unreadCount > 0) {
        const cloned: ImapFolderItemDto = {
          id: f.id,
          accountId: f.accountId,
          accountEmail: f.accountEmail,
          rawName: f.rawName,
          displayName: f.displayName,
          folderKey: f.folderKey,
          delimiter: f.delimiter,
          kind: f.kind,
          lastUid: f.lastUid,
          syncedAt: f.syncedAt,
          emailCount: f.emailCount,
          unreadCount: 0
        };
        updatedFolders.push(cloned);
      } else {
        updatedFolders.push(f);
      }
    }
    this.imapFolders = updatedFolders;

    if (this.nativeReady) {
      try {
        await LinenNativeBridge.markFolderAllRead(
          cleanFolder,
          scopedAll ? undefined : accountId
        );
        await this.reloadWorkspace();
      } catch (err) {
        const msg: string = extractErrorMessage(err as Object, '全部标为已读失败');
        hilog.error(LOG_DOMAIN, LOG_TAG, 'markFolderAllReadNative failed: %{public}s', msg);
        try {
          await this.reloadWorkspace();
        } catch (_reloadErr) {
          // ignore reload failure
        }
        return `全部标为已读失败：${msg}`;
      }
    }
    return `已将「${label}」全部标为已读`;
  }

  async batchOperateEmailsNative(
    emailIds: string[],
    action: string,
    value?: string | null,
    targetLabel?: string
  ): Promise<string> {
    const uniqueIds: string[] = [];
    const seen: Set<string> = new Set<string>();
    for (let i: number = 0; i < emailIds.length; i++) {
      const id: string = emailIds[i].trim();
      if (id.length > 0 && !seen.has(id)) {
        seen.add(id);
        uniqueIds.push(id);
      }
    }
    if (uniqueIds.length === 0) {
      return '';
    }

    const trashKeys: Set<string> = this.getFolderKeysByKind('trash');
    let matchedCount: number = 0;
    let inTrashCount: number = 0;
    for (let i: number = 0; i < this.emails.length; i++) {
      const item: EmailItem = this.emails[i];
      if (!seen.has(item.id)) {
        continue;
      }
      matchedCount += 1;
      if (trashKeys.has(item.folder)) {
        inTrashCount += 1;
      }
    }
    const allInTrash: boolean = action === 'delete' && matchedCount > 0 && inTrashCount === matchedCount;

    if (action === 'mark_read') {
      for (let i: number = 0; i < this.emails.length; i++) {
        if (seen.has(this.emails[i].id)) {
          this.emails[i].unread = false;
        }
      }
    } else if (action === 'mark_unread') {
      for (let i: number = 0; i < this.emails.length; i++) {
        if (seen.has(this.emails[i].id)) {
          this.emails[i].unread = true;
        }
      }
    } else if (action === 'archive') {
      for (let i: number = 0; i < this.emails.length; i++) {
        if (seen.has(this.emails[i].id)) {
          this.emails[i].archived = true;
          this.emails[i].folder = 'archive';
        }
      }
    } else if (action === 'set_tag') {
      const nextTag: string = (value ?? '').trim();
      for (let i: number = 0; i < this.emails.length; i++) {
        if (seen.has(this.emails[i].id)) {
          this.emails[i].tag = nextTag;
        }
      }
    } else if (action === 'move_folder') {
      const rawTarget: string = (value ?? '').trim();
      const nextFolder: string = rawTarget.length > 0 ? rawTarget : 'inbox';
      for (let i: number = 0; i < this.emails.length; i++) {
        if (seen.has(this.emails[i].id)) {
          this.emails[i].folder = nextFolder;
          this.emails[i].archived = nextFolder === 'archive';
        }
      }
    } else if (action === 'delete') {
      const nextEmails: EmailItem[] = [];
      for (let i: number = 0; i < this.emails.length; i++) {
        const item: EmailItem = this.emails[i];
        if (!seen.has(item.id)) {
          nextEmails.push(item);
          continue;
        }
        if (trashKeys.has(item.folder)) {
          continue;
        }
        item.folder = 'trash';
        item.archived = false;
        nextEmails.push(item);
      }
      this.emails = nextEmails;
    }

    if (this.nativeReady) {
      try {
        const affected: number = await LinenNativeBridge.batchOperateEmails(
          uniqueIds,
          action,
          value ?? null
        );
        await this.reloadWorkspace();
        return this.formatBatchResultNotice(
          action,
          affected > 0 ? affected : uniqueIds.length,
          value,
          targetLabel,
          allInTrash
        );
      } catch (err) {
        const msg: string = extractErrorMessage(err as Object, '批量操作失败');
        hilog.error(LOG_DOMAIN, LOG_TAG, 'batchOperateEmailsNative failed: %{public}s', msg);
        try {
          await this.reloadWorkspace();
        } catch (_reloadErr) {
          // ignore reload failure
        }
        return `批量操作失败：${msg}`;
      }
    }
    return this.formatBatchResultNotice(action, uniqueIds.length, value, targetLabel, allInTrash);
  }

  applyTag(emailId: string, tag: string): void {
    const item = this.getEmailById(emailId);
    if (item === null) {
      return;
    }
    const prev: string = item.tag;
    item.tag = tag;
    if (this.nativeReady) {
      LinenNativeBridge.updateEmailFlags(emailId, null, null, null, tag).catch((err: Object) => {
        item.tag = prev;
        hilog.error(LOG_DOMAIN, LOG_TAG, 'applyTag failed: %{public}s', String(err));
      });
    }
  }

  async fetchEmailHtmlNative(emailId: string): Promise<string> {
    const item = this.getEmailById(emailId);
    if (item !== null && item.bodyHtml.length > 0) {
      return item.bodyHtml;
    }
    if (!this.nativeReady) {
      return '';
    }
    const needsFullHydration: boolean = item !== null && item.paragraphs.length === 0;
    try {
      const fetched: string | null = await LinenNativeBridge.fetchEmailHtml(emailId);
      if (needsFullHydration) {
        await this.reloadWorkspace();
        const refreshed = this.getEmailById(emailId);
        if (refreshed !== null && refreshed.bodyHtml.length > 0) {
          return refreshed.bodyHtml;
        }
        return fetched ?? '';
      }
      if (fetched !== null && fetched.length > 0 && item !== null) {
        item.bodyHtml = fetched;
        return fetched;
      }
    } catch (err) {
      hilog.warn(LOG_DOMAIN, LOG_TAG, 'fetchEmailHtml skipped: %{public}s', String(err));
    }
    return '';
  }

  async downloadAttachmentBase64Native(attachmentId: string, fallbackName: string): Promise<AttachmentBase64Dto> {
    return await LinenNativeBridge.getAttachmentBase64(attachmentId, fallbackName);
  }

  getTaggableLabels(): LabelItem[] {
    return this.labels;
  }

  setAccount(accountId: string): void {
    if (this.activeAccountId !== accountId) {
      this.stopLoadAllOlder();
    }
    this.activeAccountId = accountId;
  }

  setFolder(folder: string): void {
    if (this.activeFolder !== folder) {
      this.stopLoadAllOlder();
    }
    this.activeFolder = folder;
  }

  // ---------------------------------------------------------------------------
  // Compose, Drafts & SMTP Send
  // ---------------------------------------------------------------------------

  searchRecipientSuggestions(query: string, excludeEmails: string[], limit: number = 6): ContactItem[] {
    return searchContactsForCompose(this.contacts, this.emails, query, excludeEmails, limit);
  }

  resolveComposeSenderEmail(accountId: string): string {
    const trimmed: string = accountId.trim();
    if (trimmed.length > 0 && trimmed !== 'all') {
      const matched = this.accounts.find((item: AccountItem): boolean => item.id === trimmed);
      if (matched !== undefined) {
        return matched.emailAddress;
      }
    }
    const defaultAccount = this.accounts.find((item: AccountItem): boolean => item.isDefault);
    if (defaultAccount !== undefined) {
      return defaultAccount.emailAddress;
    }
    if (this.accounts.length > 0) {
      return this.accounts[0].emailAddress;
    }
    return this.profile.primaryEmail;
  }

  prepareNewCompose(): void {
    this.composePrefill.reset();
    const defaultAccount = this.accounts.find((item: AccountItem): boolean => item.isDefault);
    if (defaultAccount !== undefined) {
      this.composePrefill.accountId = defaultAccount.id;
    }
  }

  private extractEmailsFromHeader(raw: string): string[] {
    if (raw.trim().length === 0) {
      return [];
    }
    const normalized: string = raw.replace(/[;，；]/g, ',');
    const parts: string[] = normalized.split(',');
    const result: string[] = [];
    for (let i: number = 0; i < parts.length; i++) {
      let token: string = parts[i].trim();
      if (token.length === 0) {
        continue;
      }
      const ltIdx: number = token.indexOf('<');
      const gtIdx: number = token.indexOf('>');
      if (ltIdx >= 0 && gtIdx > ltIdx) {
        token = token.substring(ltIdx + 1, gtIdx).trim();
      }
      if (token.indexOf('@') > 0 && result.indexOf(token) < 0) {
        result.push(token);
      }
    }
    return result;
  }

  private getOwnEmailLowerList(): string[] {
    const list: string[] = [];
    for (let i: number = 0; i < this.accounts.length; i++) {
      const addr: string = this.accounts[i].emailAddress.trim().toLowerCase();
      if (addr.length > 0 && list.indexOf(addr) < 0) {
        list.push(addr);
      }
    }
    const primary: string = this.profile.primaryEmail.trim().toLowerCase();
    if (primary.length > 0 && list.indexOf(primary) < 0) {
      list.push(primary);
    }
    return list;
  }

  resolveReplyAllTargets(email: EmailItem): ReplyAllTargets {
    const ownLower: string[] = this.getOwnEmailLowerList();
    const senderEmails: string[] = this.extractEmailsFromHeader(email.emailAddress);
    const toHeaderEmails: string[] = this.extractEmailsFromHeader(email.to);
    const ccHeaderEmails: string[] = this.extractEmailsFromHeader(email.cc);

    const toList: string[] = [];
    const ccList: string[] = [];
    const seenLower: string[] = [];

    const isSentFolder: boolean = email.folder === 'sent';
    if (isSentFolder) {
      for (let i: number = 0; i < toHeaderEmails.length; i++) {
        const addr: string = toHeaderEmails[i];
        const lower: string = addr.toLowerCase();
        if (ownLower.indexOf(lower) < 0 && seenLower.indexOf(lower) < 0) {
          seenLower.push(lower);
          toList.push(addr);
        }
      }
      if (toList.length === 0) {
        for (let i: number = 0; i < senderEmails.length; i++) {
          const addr: string = senderEmails[i];
          const lower: string = addr.toLowerCase();
          if (seenLower.indexOf(lower) < 0) {
            seenLower.push(lower);
            toList.push(addr);
          }
        }
      }
    } else {
      for (let i: number = 0; i < senderEmails.length; i++) {
        const addr: string = senderEmails[i];
        const lower: string = addr.toLowerCase();
        if (ownLower.indexOf(lower) < 0 && seenLower.indexOf(lower) < 0) {
          seenLower.push(lower);
          toList.push(addr);
        }
      }
      if (toList.length === 0 && senderEmails.length > 0) {
        const fallback: string = senderEmails[0];
        seenLower.push(fallback.toLowerCase());
        toList.push(fallback);
      }
    }

    for (let i: number = 0; i < toHeaderEmails.length; i++) {
      const addr: string = toHeaderEmails[i];
      const lower: string = addr.toLowerCase();
      if (ownLower.indexOf(lower) < 0 && seenLower.indexOf(lower) < 0) {
        seenLower.push(lower);
        ccList.push(addr);
      }
    }
    for (let i: number = 0; i < ccHeaderEmails.length; i++) {
      const addr: string = ccHeaderEmails[i];
      const lower: string = addr.toLowerCase();
      if (ownLower.indexOf(lower) < 0 && seenLower.indexOf(lower) < 0) {
        seenLower.push(lower);
        ccList.push(addr);
      }
    }

    const totalCount: number = toList.length + ccList.length;
    const targets: ReplyAllTargets = {
      to: toList,
      cc: ccList,
      totalCount: totalCount,
      isMultiParty: totalCount > 1
    };
    return targets;
  }

  prepareReply(email: EmailItem, draftBody?: string): void {
    this.composePrefill.reset();
    this.composePrefill.accountId = email.accountId;
    this.composePrefill.recipients = [email.emailAddress];
    // Strictly use RFC 5322 Message-ID; never substitute internal SQLite primary key.
    this.composePrefill.inReplyToId = email.messageId.trim();
    const refs: string[] = [];
    for (let i = 0; i < email.references.length; i++) {
      const r: string = email.references[i].trim();
      if (r.length > 0 && refs.indexOf(r) < 0) {
        refs.push(r);
      }
    }
    if (this.composePrefill.inReplyToId.length > 0 && refs.indexOf(this.composePrefill.inReplyToId) < 0) {
      refs.push(this.composePrefill.inReplyToId);
    }
    this.composePrefill.references = refs;
    const subject = email.subject;
    this.composePrefill.subject = subject.indexOf('回复：') === 0 ? subject : `回复：${subject}`;
    const lead: string = draftBody !== undefined && draftBody.trim().length > 0 ? draftBody.trim() : '';
    const quote: string = `\n\n—— 原邮件 ——\n${email.sender} 写道：\n${email.paragraphs.join('\n')}`;
    this.composePrefill.body = lead.length > 0 ? `${lead}${quote}` : quote;
  }

  prepareReplyAll(email: EmailItem, draftBody?: string): void {
    this.composePrefill.reset();
    const targets: ReplyAllTargets = this.resolveReplyAllTargets(email);
    this.composePrefill.accountId = email.accountId;
    this.composePrefill.recipients = targets.to.length > 0 ? targets.to.slice(0) : [email.emailAddress];
    this.composePrefill.cc = targets.cc.join(', ');
    // Strictly use RFC 5322 Message-ID; never substitute internal SQLite primary key.
    this.composePrefill.inReplyToId = email.messageId.trim();
    const refs: string[] = [];
    for (let i: number = 0; i < email.references.length; i++) {
      const r: string = email.references[i].trim();
      if (r.length > 0 && refs.indexOf(r) < 0) {
        refs.push(r);
      }
    }
    if (this.composePrefill.inReplyToId.length > 0 && refs.indexOf(this.composePrefill.inReplyToId) < 0) {
      refs.push(this.composePrefill.inReplyToId);
    }
    this.composePrefill.references = refs;
    const subject: string = email.subject;
    this.composePrefill.subject = subject.indexOf('回复：') === 0 ? subject : `回复：${subject}`;
    const lead: string = draftBody !== undefined && draftBody.trim().length > 0 ? draftBody.trim() : '';
    const quote: string = `\n\n—— 原邮件 ——\n${email.sender} 写道：\n${email.paragraphs.join('\n')}`;
    this.composePrefill.body = lead.length > 0 ? `${lead}${quote}` : quote;
  }

  async sendQuickReplyNative(
    email: EmailItem,
    replyBody: string,
    replyAll: boolean = false
  ): Promise<string> {
    const targets: ReplyAllTargets = this.resolveReplyAllTargets(email);
    const useReplyAll: boolean = replyAll && targets.isMultiParty;
    const recipients: string[] = useReplyAll
      ? (targets.to.length > 0 ? targets.to.slice(0) : [email.emailAddress])
      : [email.emailAddress];
    const ccText: string = useReplyAll ? targets.cc.join(', ') : '';
    const subject: string = email.subject.indexOf('回复：') === 0 ? email.subject : `回复：${email.subject}`;
    const inReplyTo: string = email.messageId.trim();
    const refs: string[] = [];
    for (let i: number = 0; i < email.references.length; i++) {
      const r: string = email.references[i].trim();
      if (r.length > 0 && refs.indexOf(r) < 0) {
        refs.push(r);
      }
    }
    if (inReplyTo.length > 0 && refs.indexOf(inReplyTo) < 0) {
      refs.push(inReplyTo);
    }
    return await this.sendEmailNative(
      recipients,
      ccText,
      subject,
      replyBody,
      null,
      inReplyTo.length > 0 ? inReplyTo : undefined,
      refs,
      email.accountId
    );
  }

  prepareForward(email: EmailItem): void {
    this.composePrefill.reset();
    this.composePrefill.accountId = email.accountId;
    this.composePrefill.subject = `转发：${email.subject}`;
    this.composePrefill.body = `\n\n—— 转发邮件 ——\n发件人：${email.sender} <${email.emailAddress}>\n时间：${email.fullTime}\n\n${email.paragraphs.join('\n')}\n\n${email.signoff}`;
    this.composePrefill.attachment = email.attachment;
  }

  prepareDraft(draft: DraftItem): void {
    this.composePrefill.reset();
    this.composePrefill.draftId = draft.id;
    this.composePrefill.accountId = '';
    this.composePrefill.recipients = draft.recipients.slice(0);
    this.composePrefill.cc = draft.cc;
    this.composePrefill.subject = draft.subject;
    this.composePrefill.body = draft.body;
    this.composePrefill.attachment = draft.attachment;
  }

  saveDraft(recipients: string[], cc: string, subject: string, body: string,
    attachment: MailAttachment | null, draftId: string): DraftItem {
    const existing = draftId.length > 0 ? this.getDraftById(draftId) : null;
    const defaultAccount = this.accounts.find((item: AccountItem): boolean => item.isDefault);
    const accountEmail = defaultAccount !== undefined ? defaultAccount.emailAddress : this.profile.primaryEmail;
    let targetDraft: DraftItem;
    if (existing !== null) {
      existing.recipients = recipients;
      existing.cc = cc;
      existing.subject = subject;
      existing.body = body;
      existing.attachment = attachment;
      existing.updatedAt = '刚刚保存';
      targetDraft = existing;
    } else {
      targetDraft = new DraftItem(`draft-${Date.now()}`, recipients, cc, subject, body, attachment, '刚刚保存', accountEmail);
      this.drafts = [targetDraft].concat(this.drafts);
    }

    if (this.nativeReady) {
      const dto: DraftItemDto = buildDraftDto(targetDraft.id, recipients, cc, subject, body, attachment);
      LinenNativeBridge.saveDraft(dto).then((saved: DraftItemDto) => {
        const mapped: DraftItem = mapDraftFromDto(saved, accountEmail);
        this.drafts = this.drafts.map((d: DraftItem): DraftItem => (d.id === targetDraft.id ? mapped : d));
      }).catch((err: Object) => {
        hilog.error(LOG_DOMAIN, LOG_TAG, 'saveDraft persist failed: %{public}s', String(err));
      });
    }
    return targetDraft;
  }

  deleteDraft(draftId: string): void {
    const prev: DraftItem[] = this.drafts;
    this.drafts = this.drafts.filter((item: DraftItem): boolean => item.id !== draftId);
    if (this.nativeReady) {
      LinenNativeBridge.deleteDraft(draftId).catch((err: Object) => {
        this.drafts = prev;
        hilog.error(LOG_DOMAIN, LOG_TAG, 'deleteDraft persist failed: %{public}s', String(err));
      });
    }
  }

  sendEmail(recipients: string[], cc: string, subject: string, body: string,
    attachment: MailAttachment | null, overrideAccountId?: string): void {
    const trimmedOverride: string = overrideAccountId !== undefined ? overrideAccountId.trim() : '';
    const defaultAccount = this.accounts.find((item: AccountItem): boolean => item.isDefault);
    const accountId: string = trimmedOverride.length > 0
      ? trimmedOverride
      : (this.composePrefill.accountId.length > 0
        ? this.composePrefill.accountId
        : (defaultAccount !== undefined ? defaultAccount.id : 'acc-1'));
    const recipientText = recipients.length > 0 ? recipients.join(', ') : '(无收件人)';
    const sent = new EmailItem({
      id: `mail-sent-${Date.now()}`,
      accountId: accountId,
      sender: `我 → ${recipientText}`,
      emailAddress: recipients.length > 0 ? recipients[0] : '',
      initials: '我',
      subject: subject.length > 0 ? subject : '(无主题)',
      preview: body.length > 30 ? `${body.substring(0, 30)}...` : body,
      timeLabel: '刚刚',
      fullTime: '刚刚发送',
      unread: false,
      starred: false,
      folder: 'sent',
      tag: '',
      attachment: attachment,
      paragraphs: body.split('\n'),
      signoff: this.profile.signature,
      to: recipientText,
      cc: cc
    });
    this.emails = [sent].concat(this.emails);
  }

  async sendEmailNative(
    recipients: string[],
    cc: string,
    subject: string,
    body: string,
    attachment: MailAttachment | null,
    inReplyTo?: string,
    references?: string[],
    overrideAccountId?: string
  ): Promise<string> {
    if (!this.nativeReady) {
      this.sendEmail(recipients, cc, subject, body, attachment, overrideAccountId);
      return '邮件已写入已发送箱（预览模式）';
    }

    const trimmedOverride: string = overrideAccountId !== undefined ? overrideAccountId.trim() : '';
    const defaultAccount = this.accounts.find((item: AccountItem): boolean => item.isDefault);
    const accountId: string | null = trimmedOverride.length > 0
      ? trimmedOverride
      : (this.composePrefill.accountId.length > 0
        ? this.composePrefill.accountId
        : (defaultAccount !== undefined ? defaultAccount.id : null));
    const payload: SendEmailPayloadDto = buildSendEmailPayloadDto(
      accountId,
      recipients,
      cc,
      subject,
      body,
      attachment,
      inReplyTo ?? null,
      references
    );
    const sentDto = await LinenNativeBridge.sendEmail(payload);
    const mapped: EmailItem = mapEmailFromDto(sentDto);
    this.emails = [mapped].concat(this.emails);
    return '邮件已通过 SMTP 加密发出';
  }

  // ---------------------------------------------------------------------------
  // Account Management (with Failure Rollbacks)
  // ---------------------------------------------------------------------------

  async testAccountConnectionNative(input: TestConnectionInputDto): Promise<TestConnectionResultDto> {
    if (!this.nativeReady) {
      const previewResult: TestConnectionResultDto = {
        success: true,
        imapOk: true,
        smtpOk: true,
        latencyMs: 142,
        message: 'IMAP 握手成功 · SMTP 握手成功（预览模式，编译 Rust 核心后执行真实 TLS 校验）'
      };
      return previewResult;
    }
    return await LinenNativeBridge.testAccountConnection(input);
  }

  async saveAccountNative(input: AccountConfigInputDto): Promise<AccountItem> {
    if (!this.nativeReady) {
      return this.addAccount(input.email, input.provider, input.imapHost, input.smtpHost, input.smtpPort);
    }
    const savedDto = await LinenNativeBridge.saveAccount(input);
    await this.reloadWorkspace();
    return mapAccountFromDto(savedDto);
  }

  setDefaultAccount(accountId: string): void {
    const prevDefaults: Map<string, boolean> = new Map<string, boolean>();
    for (const account of this.accounts) {
      prevDefaults.set(account.id, account.isDefault);
      account.isDefault = account.id === accountId;
    }
    if (this.nativeReady) {
      LinenNativeBridge.setDefaultAccount(accountId).catch((err: Object) => {
        for (const account of this.accounts) {
          const oldVal: boolean | undefined = prevDefaults.get(account.id);
          if (oldVal !== undefined) {
            account.isDefault = oldVal;
          }
        }
        hilog.error(LOG_DOMAIN, LOG_TAG, 'setDefaultAccount failed and rolled back: %{public}s', String(err));
      });
    }
  }

  async deleteAccountNative(accountId: string): Promise<void> {
    const prev: AccountItem[] = this.accounts;
    this.accounts = this.accounts.filter((acc: AccountItem): boolean => acc.id !== accountId);
    if (this.nativeReady) {
      try {
        await LinenNativeBridge.deleteAccount(accountId);
        await this.reloadWorkspace();
      } catch (err) {
        this.accounts = prev;
        throw err instanceof Error ? err : new Error(extractErrorMessage(err as Object, '删除邮箱账户失败'));
      }
    }
  }

  addAccount(emailAddress: string, provider: string, imapHost: string, smtpHost: string,
    smtpPort: number): AccountItem {
    const at = emailAddress.indexOf('@');
    const badge = at > 0 ? emailAddress.substring(0, 1).toUpperCase() : '邮';
    const account = new AccountItem({
      id: `acc-${Date.now()}`,
      emailAddress: emailAddress,
      badgeChar: badge,
      description: `${provider} · IMAP/SMTP 已连接`,
      isDefault: this.accounts.length === 0,
      provider: provider,
      imapHost: imapHost,
      imapPort: 993,
      smtpHost: smtpHost,
      smtpPort: smtpPort
    });
    this.accounts = this.accounts.concat([account]);
    return account;
  }

  // ---------------------------------------------------------------------------
  // Encrypted .linenbackup & Contacts / CardDAV
  // ---------------------------------------------------------------------------

  async exportEncryptedBackupNative(passphrase: string): Promise<BackupExportResultDto> {
    return await LinenNativeBridge.exportEncryptedBackupText(passphrase, this.engineVersion);
  }

  async inspectEncryptedBackupNative(content: string): Promise<BackupEnvelopeMetaDto> {
    return await LinenNativeBridge.inspectEncryptedBackup(content);
  }

  async importEncryptedBackupNative(
    content: string,
    passphrase: string,
    mode: string
  ): Promise<BackupImportSummaryDto> {
    const summary: BackupImportSummaryDto = await LinenNativeBridge.importEncryptedBackupText(
      content,
      passphrase,
      mode
    );
    await this.reloadWorkspace();
    return summary;
  }

  async importContactsTextNative(content: string, fileName: string): Promise<ContactSyncResultDto> {
    const result: ContactSyncResultDto = await LinenNativeBridge.importContactsText(content, fileName);
    await this.reloadWorkspace();
    return result;
  }

  async getCardDavConfigNative(): Promise<CardDavConfigStateDto | null> {
    if (!this.nativeReady) {
      return null;
    }
    return await LinenNativeBridge.getCarddavConfig();
  }

  async syncCardDavNative(input: CardDavConfigInputDto): Promise<ContactSyncResultDto> {
    const result: ContactSyncResultDto = await LinenNativeBridge.syncCarddavContacts(input);
    await this.reloadWorkspace();
    return result;
  }

  // ---------------------------------------------------------------------------
  // AI LLM Capabilities (API Keys Stay Strictly Inside Rust Memory)
  // ---------------------------------------------------------------------------

  private activeLlmProfile(): LlmProfileItem | null {
    const active = this.llmProfiles.find((p: LlmProfileItem): boolean => p.active);
    if (active !== undefined) {
      return active;
    }
    return this.llmProfiles.length > 0 ? this.llmProfiles[0] : null;
  }

  async translateEmailNative(email: EmailItem, forceRefresh: boolean = false): Promise<string> {
    if (!this.nativeReady) {
      return `【AI 译文 · 预览模式】\n${email.paragraphs.join('\n')}`;
    }
    const targetLang: string = this.settings.translationTargetLang;
    if (!forceRefresh) {
      const cached: EmailTranslationRecordDto | null = await LinenNativeBridge.getEmailTranslation(
        email.id,
        targetLang,
        'ai'
      );
      if (cached !== null && cached.paragraphs.length > 0) {
        return `【${cached.providerLabel} · 已缓存】\n${cached.subject}\n\n${cached.paragraphs.join('\n\n')}`;
      }
    }

    const activeProfile: LlmProfileItem | null = this.activeLlmProfile();
    if (activeProfile === null) {
      throw new Error('请先在「系统设置 → AI 大模型配置」中启用一个大模型');
    }

    const langHint: string = targetLang === 'en'
      ? 'English'
      : (targetLang === 'ja' ? '日本語' : (targetLang === 'zh' ? '简体中文' : '若原文为外文则译为简体中文，若原文为中文则译为自然流畅的 English'));
    const sysMsg: LlmChatMessageDto = {
      role: 'system',
      content: `你是素笺邮件的内置专业翻译助手。请将用户邮件的主题与正文忠实、自然地翻译为目标语言（${langHint}），保留段落换行，不要输出多余解释。`
    };
    const userMsg: LlmChatMessageDto = {
      role: 'user',
      content: `主题：${email.subject}\n\n正文：\n${email.paragraphs.join('\n')}`
    };
    const req: LlmChatRequestDto = {
      profileId: activeProfile.id,
      baseUrl: null,
      apiKey: null,
      model: null,
      temperature: 0.2,
      apiFormat: null,
      messages: [sysMsg, userMsg]
    };

    const rawReply: string = await LinenNativeBridge.invokeLlmChat(req);
    const reply: string = stripReasoningTags(rawReply);
    const lines: string[] = reply.split('\n').filter((line: string): boolean => line.trim().length > 0);
    const record: EmailTranslationRecordDto = {
      emailId: email.id,
      targetLang: targetLang,
      engine: 'ai',
      subject: email.subject,
      paragraphs: lines.length > 0 ? lines : [reply],
      providerLabel: activeProfile.profileName,
      updatedAt: ''
    };
    await LinenNativeBridge.saveEmailTranslation(record);
    return `【${activeProfile.profileName}】\n${reply}`;
  }

  async summarizeEmailNative(email: EmailItem, forceRefresh: boolean = false): Promise<string> {
    if (!this.nativeReady) {
      return `核心结论：${email.subject}\n发件人：${email.sender}（预览模式）`;
    }
    const cacheKey: string = `single:${email.id}`;
    const expectedHash: string = computeContentHash(`${email.subject}\n${email.bodyText}`);
    if (!forceRefresh) {
      const cached: EmailSummaryRecordDto | null = await LinenNativeBridge.getEmailSummary(cacheKey);
      if (cached !== null && cached.conclusion.length > 0 && cached.contentHash === expectedHash) {
        return formatSummaryDisplay(cached.providerLabel, cached.conclusion, cached.actionItems, cached.deadline);
      }
    }

    const activeProfile: LlmProfileItem | null = this.activeLlmProfile();
    if (activeProfile === null) {
      throw new Error('请先在「系统设置 → AI 大模型配置」中启用一个大模型');
    }

    const sysMsg: LlmChatMessageDto = {
      role: 'system',
      content: '你是素笺邮件摘要助手。请仅返回严格 JSON（不要附加解释文字），字段为：{"conclusion":"1-2句核心结论","actionItems":["待办项1"],"deadline":"截止时间或null"}。'
    };
    const userMsg: LlmChatMessageDto = {
      role: 'user',
      content: `发件人：${email.sender}\n主题：${email.subject}\n正文：\n${email.paragraphs.join('\n')}`
    };
    const req: LlmChatRequestDto = {
      profileId: activeProfile.id,
      baseUrl: null,
      apiKey: null,
      model: null,
      temperature: 0.2,
      apiFormat: null,
      messages: [sysMsg, userMsg]
    };

    const rawReply: string = await LinenNativeBridge.invokeLlmChat(req);
    const parsed: ParsedSummaryPayload = parseStructuredSummary(rawReply);
    const conclusion: string = (parsed.conclusion ?? '').trim();
    const actionItems: string[] = parsed.actionItems ?? [];
    const deadline: string | null = parsed.deadline !== undefined && parsed.deadline !== null && parsed.deadline.trim().length > 0
      ? parsed.deadline.trim()
      : null;

    const record: EmailSummaryRecordDto = {
      cacheKey: cacheKey,
      emailId: email.id,
      scope: 'single',
      contentHash: expectedHash,
      conclusion: conclusion,
      actionItems: actionItems,
      deadline: deadline,
      providerLabel: activeProfile.profileName,
      updatedAt: ''
    };
    await LinenNativeBridge.saveEmailSummary(record);
    return formatSummaryDisplay(activeProfile.profileName, conclusion, actionItems, deadline);
  }

  async polishDraftNative(bodyText: string): Promise<string> {
    if (!this.nativeReady) {
      return `${bodyText}\n\n（预览模式：编译并加载 Rust 原生库后将调用已启用的大模型执行真实措辞润色。）`;
    }
    const activeProfile: LlmProfileItem | null = this.activeLlmProfile();
    if (activeProfile === null) {
      throw new Error('请先在「系统设置 → AI 大模型配置」中启用一个大模型');
    }
    const sysMsg: LlmChatMessageDto = {
      role: 'system',
      content: '你是素笺邮件润色助手。在不改变原意的前提下，优化邮件措辞使其礼貌、清晰、精炼。只输出润色后的邮件正文。'
    };
    const userMsg: LlmChatMessageDto = {
      role: 'user',
      content: bodyText
    };
    const req: LlmChatRequestDto = {
      profileId: activeProfile.id,
      baseUrl: null,
      apiKey: null,
      model: null,
      temperature: 0.4,
      apiFormat: null,
      messages: [sysMsg, userMsg]
    };
    const rawReply: string = await LinenNativeBridge.invokeLlmChat(req);
    return stripReasoningTags(rawReply);
  }

  // ---------------------------------------------------------------------------
  // Rules, Labels, LLM Profiles, Preferences & Cache (with Failure Rollbacks)
  // ---------------------------------------------------------------------------

  toggleFilter(filterId: string): void {
    const rule = this.filters.find((item: FilterRuleItem): boolean => item.id === filterId);
    if (rule !== undefined) {
      rule.enabled = !rule.enabled;
      if (this.nativeReady) {
        LinenNativeBridge.toggleFilterRule(filterId).catch((err: Object) => {
          rule.enabled = !rule.enabled;
          hilog.error(LOG_DOMAIN, LOG_TAG, 'toggleFilterRule failed: %{public}s', String(err));
        });
      }
    }
  }

  async runFilterRuleNative(filterId: string): Promise<number> {
    if (!this.nativeReady) {
      return 0;
    }
    const hits: number = await LinenNativeBridge.runFilterRule(filterId);
    await this.reloadWorkspace();
    return hits;
  }

  async saveFilterRuleNative(rule: FilterRuleItemDto, applyExisting: boolean): Promise<number> {
    if (!this.nativeReady) {
      const localRule = new FilterRuleItem(
        rule.id.length > 0 ? rule.id : `rule-${Date.now()}`,
        rule.name,
        rule.condition,
        rule.action,
        0,
        rule.enabled,
        rule.logic ?? 'AND',
        rule.actionTag ?? '',
        rule.notifyEnabled !== false,
        rule.notifyColor ?? '',
        rule.notifyStyle ?? ''
      );
      this.filters = [localRule].concat(this.filters.filter((f: FilterRuleItem): boolean => f.id !== localRule.id));
      return 0;
    }
    const hits: number = await LinenNativeBridge.saveFilterRule(rule, applyExisting);
    await this.reloadWorkspace();
    return hits;
  }

  deleteFilterRule(filterId: string): void {
    const prev: FilterRuleItem[] = this.filters;
    this.filters = this.filters.filter((item: FilterRuleItem): boolean => item.id !== filterId);
    if (this.nativeReady) {
      LinenNativeBridge.deleteFilterRule(filterId).catch((err: Object) => {
        this.filters = prev;
        hilog.error(LOG_DOMAIN, LOG_TAG, 'deleteFilterRule failed and rolled back: %{public}s', String(err));
      });
    }
  }

  async saveLabelNative(id: string, name: string, colorHex: string, dotClass: string): Promise<void> {
    const cleanId: string = id.length > 0 ? id : `lbl-${Date.now()}`;
    if (!this.nativeReady) {
      const existing = this.labels.find((l: LabelItem): boolean => l.id === cleanId);
      if (existing !== undefined) {
        existing.labelName = name;
        existing.color = colorHex;
        existing.dotClass = dotClass;
      } else {
        this.labels = this.labels.concat([new LabelItem(cleanId, name, 0, colorHex, dotClass)]);
      }
      return;
    }
    await LinenNativeBridge.saveLabel(cleanId, name, dotClass);
    await this.reloadWorkspace();
  }

  deleteLabel(labelId: string): void {
    const prev: LabelItem[] = this.labels;
    this.labels = this.labels.filter((item: LabelItem): boolean => item.id !== labelId);
    if (this.nativeReady) {
      LinenNativeBridge.deleteLabel(labelId).catch((err: Object) => {
        this.labels = prev;
        hilog.error(LOG_DOMAIN, LOG_TAG, 'deleteLabel failed and rolled back: %{public}s', String(err));
      });
    }
  }

  async saveLlmProfileNative(profile: LlmProfileDto): Promise<void> {
    if (!this.nativeReady) {
      const localItem = new LlmProfileItem({
        id: profile.id.length > 0 ? profile.id : `llm-${Date.now()}`,
        profileName: profile.name,
        baseUrl: profile.baseUrl,
        model: profile.model,
        apiFormat: profile.apiFormat ?? 'openai',
        active: profile.active,
        enableTranslate: profile.enableTranslate !== false,
        enablePolish: profile.enablePolish !== false,
        hasApiKey: profile.apiKey.length > 0 || profile.hasApiKey,
        temperature: profile.temperature
      });
      if (localItem.active) {
        for (const p of this.llmProfiles) {
          p.active = false;
        }
      }
      this.llmProfiles = [localItem].concat(this.llmProfiles.filter((p: LlmProfileItem): boolean => p.id !== localItem.id));
      return;
    }
    await LinenNativeBridge.saveLlmProfile(profile);
    await this.reloadWorkspace();
  }

  setActiveLlm(profileId: string): void {
    const prevActives: Map<string, boolean> = new Map<string, boolean>();
    for (const profile of this.llmProfiles) {
      prevActives.set(profile.id, profile.active);
      profile.active = profile.id === profileId;
    }
    if (this.nativeReady) {
      LinenNativeBridge.activateLlmProfile(profileId).catch((err: Object) => {
        for (const profile of this.llmProfiles) {
          const oldVal: boolean | undefined = prevActives.get(profile.id);
          if (oldVal !== undefined) {
            profile.active = oldVal;
          }
        }
        hilog.error(LOG_DOMAIN, LOG_TAG, 'activateLlmProfile failed and rolled back: %{public}s', String(err));
      });
    }
  }

  deleteLlmProfile(profileId: string): void {
    const prev: LlmProfileItem[] = this.llmProfiles;
    this.llmProfiles = this.llmProfiles.filter((p: LlmProfileItem): boolean => p.id !== profileId);
    if (this.nativeReady) {
      LinenNativeBridge.deleteLlmProfile(profileId).then(() => {
        this.reloadWorkspace();
      }).catch((err: Object) => {
        this.llmProfiles = prev;
        hilog.error(LOG_DOMAIN, LOG_TAG, 'deleteLlmProfile failed and rolled back: %{public}s', String(err));
      });
    }
  }

  persistProfile(): void {
    if (!this.nativeReady) {
      return;
    }
    const dto = buildUserProfileDto(this.profile, this.settings.quietNightMode);
    LinenNativeBridge.saveUserProfile(dto).catch((err: Object) => {
      hilog.error(LOG_DOMAIN, LOG_TAG, 'saveUserProfile failed: %{public}s', String(err));
    });
  }

  persistSettings(): void {
    this.settings.blocklistCount = this.settings.blocklist.length;
    if (!this.nativeReady) {
      return;
    }
    const dto = buildSystemSettingsDto(this.settings);
    LinenNativeBridge.saveSystemSettings(dto).catch((err: Object) => {
      hilog.error(LOG_DOMAIN, LOG_TAG, 'saveSystemSettings failed: %{public}s', String(err));
    });
  }

  clearCache(): void {
    this.clearCacheNative().catch((err: Object) => {
      hilog.error(LOG_DOMAIN, LOG_TAG, 'clearCache failed: %{public}s', String(err));
    });
  }

  async clearCacheNative(): Promise<string> {
    if (!this.nativeReady) {
      this.settings.cacheText = '已缓存 0 个附件（0 KB） · 预览模式';
      this.settings.cacheBytesText = '0 KB';
      return '本地缓存已清理';
    }
    const stats: CacheStatsDto = await LinenNativeBridge.clearAttachmentCache();
    this.settings.cacheBytes = stats.cacheBytes;
    this.settings.dbSizeBytes = stats.dbSizeBytes;
    this.settings.cacheText = stats.cacheText;
    this.settings.cacheBytesText = formatBytesReadable(stats.cacheBytes + stats.dbSizeBytes);
    return stats.cacheText;
  }
}
