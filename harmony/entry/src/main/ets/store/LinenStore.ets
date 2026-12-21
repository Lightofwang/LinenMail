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

  @Trace emails: EmailItem[] = buildSeedEmails();
  @Trace contacts: ContactItem[] = buildSeedContacts();
  @Trace accounts: AccountItem[] = buildSeedAccounts();
  @Trace labels: LabelItem[] = buildSeedLabels();
  @Trace filters: FilterRuleItem[] = buildSeedFilters();
  @Trace llmProfiles: LlmProfileItem[] = buildSeedLlmProfiles();
  @Trace drafts: DraftItem[] = [];
  @Trace profile: UserProfileModel = new UserProfileModel();
  @Trace settings: SystemSettingsModel = new SystemSettingsModel();
  @Trace activeAccountId: string = 'all';
  @Trace activeFolder: string = 'inbox';
  @Trace composePrefill: ComposePrefill = new ComposePrefill();
  @Trace syncing: boolean = false;
  @Trace lastSyncLabel: string = '刚刚同步';
  @Trace selectedContactId: string = '';

  private constructor() {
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
    return this.settings.blocklistCount;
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
        result = result.filter((item: EmailItem): boolean => item.attachment !== null);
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

  labelCount(tag: string): number {
    return this.emails.filter((item: EmailItem): boolean => item.tag === tag).length;
  }

  toggleStar(emailId: string): void {
    const item = this.getEmailById(emailId);
    if (item !== null) {
      item.starred = !item.starred;
    }
  }

  toggleContactStar(contactId: string): void {
    const item = this.getContactById(contactId);
    if (item !== null) {
      item.starred = !item.starred;
    }
  }

  setUnread(emailId: string, unread: boolean): void {
    const item = this.getEmailById(emailId);
    if (item !== null) {
      item.unread = unread;
    }
  }

  markRead(emailId: string): void {
    this.setUnread(emailId, false);
  }

  moveEmail(emailId: string, folder: string): void {
    const item = this.getEmailById(emailId);
    if (item !== null) {
      item.folder = folder;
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
    this.emails = this.emails.filter((item: EmailItem): boolean => item.id !== emailId);
  }

  emptyTrash(): number {
    const before = this.emails.length;
    this.emails = this.emails.filter((item: EmailItem): boolean => item.folder !== 'trash');
    return before - this.emails.length;
  }

  applyTag(emailId: string, tag: string): void {
    const item = this.getEmailById(emailId);
    if (item !== null) {
      item.tag = tag;
    }
  }

  getTaggableLabels(): LabelItem[] {
    return this.labels;
  }

  setAccount(accountId: string): void {
    this.activeAccountId = accountId;
  }

  setFolder(folder: string): void {
    this.activeFolder = folder;
  }

  beginSync(): void {
    this.syncing = true;
  }

  finishSync(): void {
    this.syncing = false;
    this.lastSyncLabel = '刚刚同步';
  }

  prepareNewCompose(): void {
    this.composePrefill.reset();
    const defaultAccount = this.accounts.find((item: AccountItem): boolean => item.isDefault);
    if (defaultAccount !== undefined) {
      this.composePrefill.accountId = defaultAccount.id;
    }
  }

  prepareReply(email: EmailItem): void {
    this.composePrefill.reset();
    this.composePrefill.accountId = email.accountId;
    this.composePrefill.recipients = [email.emailAddress];
    this.composePrefill.inReplyToId = email.id;
    const subject = email.subject;
    this.composePrefill.subject = subject.indexOf('回复：') === 0 ? subject : `回复：${subject}`;
    this.composePrefill.body = `\n\n—— 原邮件 ——\n${email.sender} 写道：\n${email.paragraphs.join('\n')}`;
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
    if (existing !== null) {
      existing.recipients = recipients;
      existing.cc = cc;
      existing.subject = subject;
      existing.body = body;
      existing.attachment = attachment;
      existing.updatedAt = '刚刚保存';
      return existing;
    }
    const draft = new DraftItem(`draft-${Date.now()}`, recipients, cc, subject, body, attachment, '刚刚保存', accountEmail);
    this.drafts = [draft].concat(this.drafts);
    return draft;
  }

  deleteDraft(draftId: string): void {
    this.drafts = this.drafts.filter((item: DraftItem): boolean => item.id !== draftId);
  }

  sendEmail(recipients: string[], cc: string, subject: string, body: string,
    attachment: MailAttachment | null): void {
    const defaultAccount = this.accounts.find((item: AccountItem): boolean => item.isDefault);
    const accountId = defaultAccount !== undefined ? defaultAccount.id : 'acc-1';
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

  setDefaultAccount(accountId: string): void {
    for (const account of this.accounts) {
      account.isDefault = account.id === accountId;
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

  toggleFilter(filterId: string): void {
    const rule = this.filters.find((item: FilterRuleItem): boolean => item.id === filterId);
    if (rule !== undefined) {
      rule.enabled = !rule.enabled;
    }
  }

  setActiveLlm(profileId: string): void {
    for (const profile of this.llmProfiles) {
      profile.active = profile.id === profileId;
    }
  }

  clearCache(): void {
    this.settings.cacheText = '已缓存 0 个附件（0 MB） · SQLite 数据库 4.2 MB';
    this.settings.cacheBytesText = '4.2 MB';
  }
}
