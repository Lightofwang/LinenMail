import nativeLib from 'liblinenmail_ohos.so';
import { hilog } from '@kit.PerformanceAnalysisKit';
import {
  AccountConfigInputDto,
  AttachmentBase64Dto,
  BackupEnvelopeMetaDto,
  BackupExportResultDto,
  BackupImportSummaryDto,
  CacheStatsDto,
  CardDavConfigInputDto,
  CardDavConfigStateDto,
  ConnectedAccountDto,
  ContactSyncResultDto,
  DraftItemDto,
  EmailItemDto,
  EmailSummaryRecordDto,
  EmailTranslationRecordDto,
  EngineStatusDto,
  FilterRuleItemDto,
  ImapFolderItemDto,
  LlmChatRequestDto,
  LlmProfileDto,
  LoadOlderResultDto,
  ScheduledEmailItemDto,
  SendEmailPayloadDto,
  SmartFolderItemDto,
  SyncOutcomeDto,
  SystemSettingsStateDto,
  TestConnectionInputDto,
  TestConnectionResultDto,
  UserProfileDto,
  WorkspaceSnapshotDto
} from './LinenNativeDtos';

const LOG_DOMAIN: number = 0x4C4D;
const LOG_TAG: string = 'LinenNativeBridge';

export function extractErrorMessage(err: Object | string | null | undefined, fallback: string): string {
  if (err === null || err === undefined) {
    return fallback;
  }
  if (typeof err === 'string') {
    return err.length > 0 ? err : fallback;
  }
  if (err instanceof Error) {
    return err.message.length > 0 ? err.message : fallback;
  }
  const serialized = String(err);
  return serialized.length > 0 && serialized !== '[object Object]' ? serialized : fallback;
}

export class LinenNativeBridge {
  static isNativeAvailable(): boolean {
    try {
      return nativeLib !== undefined && nativeLib !== null && typeof nativeLib.initEngine === 'function';
    } catch (_err) {
      return false;
    }
  }

  private static ensureNative(): void {
    if (!LinenNativeBridge.isNativeAvailable()) {
      throw new Error('Rust 原生引擎 liblinenmail_ohos.so 未加载（当前为预览模式）');
    }
  }

  static async initEngine(filesDir: string): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.initEngine(filesDir);
    hilog.info(LOG_DOMAIN, LOG_TAG, 'Rust MailEngine initialized at sandbox filesDir');
  }

  static async getEngineStatus(): Promise<EngineStatusDto> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.getEngineStatus();
    return JSON.parse(raw) as EngineStatusDto;
  }

  static isInQuietHours(quietNightMode: boolean): boolean {
    if (!quietNightMode) {
      return false;
    }
    try {
      if (LinenNativeBridge.isNativeAvailable() && typeof nativeLib.isInQuietHours === 'function') {
        return nativeLib.isInQuietHours(quietNightMode);
      }
    } catch (_err) {
      // Fall back to local clock check below
    }
    const hour: number = new Date().getHours();
    return hour >= 21 || hour < 8;
  }

  static async getWorkspaceSnapshot(): Promise<WorkspaceSnapshotDto> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.getWorkspaceSnapshot();
    return JSON.parse(raw) as WorkspaceSnapshotDto;
  }

  static async searchEmails(query: string, accountId?: string, limit?: number): Promise<EmailItemDto[]> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.searchEmails(query, accountId ?? null, limit ?? null);
    return JSON.parse(raw) as EmailItemDto[];
  }

  static async testAccountConnection(input: TestConnectionInputDto): Promise<TestConnectionResultDto> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.testAccountConnection(JSON.stringify(input));
    return JSON.parse(raw) as TestConnectionResultDto;
  }

  static async saveAccount(input: AccountConfigInputDto): Promise<ConnectedAccountDto> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.saveAccount(JSON.stringify(input));
    return JSON.parse(raw) as ConnectedAccountDto;
  }

  static async setDefaultAccount(accountId: string): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.setDefaultAccount(accountId);
  }

  static async deleteAccount(accountId: string): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.deleteAccount(accountId);
  }

  static async inspectEncryptedBackup(content: string): Promise<BackupEnvelopeMetaDto> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.inspectEncryptedBackup(content);
    return JSON.parse(raw) as BackupEnvelopeMetaDto;
  }

  static async exportEncryptedBackupText(passphrase: string, appVersion?: string): Promise<BackupExportResultDto> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.exportEncryptedBackupText(passphrase, appVersion ?? null);
    return JSON.parse(raw) as BackupExportResultDto;
  }

  static async importEncryptedBackupText(
    content: string,
    passphrase: string,
    mode: string
  ): Promise<BackupImportSummaryDto> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.importEncryptedBackupText(content, passphrase, mode);
    return JSON.parse(raw) as BackupImportSummaryDto;
  }

  static async syncAllAccounts(): Promise<SyncOutcomeDto> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.syncAllAccounts();
    return JSON.parse(raw) as SyncOutcomeDto;
  }

  static async syncAccount(accountId: string): Promise<SyncOutcomeDto> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.syncAccount(accountId);
    return JSON.parse(raw) as SyncOutcomeDto;
  }

  static async loadOlderEmails(
    batchSize?: number,
    folderKey?: string,
    accountId?: string
  ): Promise<LoadOlderResultDto> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.loadOlderEmails(
      batchSize ?? null,
      folderKey ?? null,
      accountId ?? null
    );
    return JSON.parse(raw) as LoadOlderResultDto;
  }

  static async refreshImapFolders(): Promise<ImapFolderItemDto[]> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.refreshImapFolders();
    return JSON.parse(raw) as ImapFolderItemDto[];
  }

  static async syncImapFolder(folderId: string): Promise<number> {
    LinenNativeBridge.ensureNative();
    return await nativeLib.syncImapFolder(folderId);
  }

  static async createImapFolder(folderName: string, accountId?: string): Promise<ImapFolderItemDto> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.createImapFolder(folderName, accountId ?? null);
    return JSON.parse(raw) as ImapFolderItemDto;
  }

  static async moveEmailToFolder(emailId: string, targetFolderKey: string): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.moveEmailToFolder(emailId, targetFolderKey);
  }

  static async sendEmail(payload: SendEmailPayloadDto): Promise<EmailItemDto> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.sendEmail(JSON.stringify(payload));
    return JSON.parse(raw) as EmailItemDto;
  }

  static async scheduleEmail(item: ScheduledEmailItemDto): Promise<ScheduledEmailItemDto> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.scheduleEmail(JSON.stringify(item));
    return JSON.parse(raw) as ScheduledEmailItemDto;
  }

  static async cancelScheduledEmail(id: string): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.cancelScheduledEmail(id);
  }

  static async dispatchDueScheduledEmails(): Promise<string[]> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.dispatchDueScheduledEmails();
    return JSON.parse(raw) as string[];
  }

  static async saveDraft(draft: DraftItemDto): Promise<DraftItemDto> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.saveDraft(JSON.stringify(draft));
    return JSON.parse(raw) as DraftItemDto;
  }

  static async deleteDraft(id: string): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.deleteDraft(id);
  }

  static async updateEmailFlags(
    emailId: string,
    unread?: boolean | null,
    starred?: boolean | null,
    archived?: boolean | null,
    tag?: string | null
  ): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.updateEmailFlags(
      emailId,
      unread === undefined ? null : unread,
      starred === undefined ? null : starred,
      archived === undefined ? null : archived,
      tag === undefined ? null : tag
    );
  }

  static async markEmailReadAndSync(emailId: string): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.markEmailReadAndSync(emailId);
  }

  static async deleteEmail(emailId: string): Promise<boolean> {
    LinenNativeBridge.ensureNative();
    return await nativeLib.deleteEmail(emailId);
  }

  static async permanentDeleteEmail(emailId: string): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.permanentDeleteEmail(emailId);
  }

  static async emptyTrash(accountId?: string): Promise<number> {
    LinenNativeBridge.ensureNative();
    return await nativeLib.emptyTrash(accountId ?? null);
  }

  static async markFolderAllRead(folderKey: string, accountId?: string): Promise<number> {
    LinenNativeBridge.ensureNative();
    return await nativeLib.markFolderAllRead(folderKey, accountId ?? null);
  }

  static async batchOperateEmails(
    emailIds: string[],
    action: string,
    value?: string | null
  ): Promise<number> {
    LinenNativeBridge.ensureNative();
    return await nativeLib.batchOperateEmails(emailIds, action, value ?? null);
  }

  static async fetchEmailHtml(emailId: string): Promise<string | null> {
    LinenNativeBridge.ensureNative();
    return await nativeLib.fetchEmailHtml(emailId);
  }

  static async getAttachmentBase64(attachmentId: string, fallbackName?: string): Promise<AttachmentBase64Dto> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.getAttachmentBase64(attachmentId, fallbackName ?? null);
    return JSON.parse(raw) as AttachmentBase64Dto;
  }

  static async getCacheStats(): Promise<CacheStatsDto> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.getCacheStats();
    return JSON.parse(raw) as CacheStatsDto;
  }

  static async clearAttachmentCache(): Promise<CacheStatsDto> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.clearAttachmentCache();
    return JSON.parse(raw) as CacheStatsDto;
  }

  static async saveFilterRule(rule: FilterRuleItemDto, applyExisting: boolean): Promise<number> {
    LinenNativeBridge.ensureNative();
    return await nativeLib.saveFilterRule(JSON.stringify(rule), applyExisting);
  }

  static async runFilterRule(id: string): Promise<number> {
    LinenNativeBridge.ensureNative();
    return await nativeLib.runFilterRule(id);
  }

  static async toggleFilterRule(id: string): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.toggleFilterRule(id);
  }

  static async deleteFilterRule(id: string): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.deleteFilterRule(id);
  }

  static async saveSmartFolder(folder: SmartFolderItemDto): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.saveSmartFolder(JSON.stringify(folder));
  }

  static async toggleSmartFolder(id: string): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.toggleSmartFolder(id);
  }

  static async deleteSmartFolder(id: string): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.deleteSmartFolder(id);
  }

  static async saveLabel(id: string, name: string, dotClass: string): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.saveLabel(id, name, dotClass);
  }

  static async deleteLabel(id: string): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.deleteLabel(id);
  }

  static async saveLlmProfile(profile: LlmProfileDto): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.saveLlmProfile(JSON.stringify(profile));
  }

  static async activateLlmProfile(id: string): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.activateLlmProfile(id);
  }

  static async deleteLlmProfile(id: string): Promise<string | null> {
    LinenNativeBridge.ensureNative();
    return await nativeLib.deleteLlmProfile(id);
  }

  static async invokeLlmChat(req: LlmChatRequestDto): Promise<string> {
    LinenNativeBridge.ensureNative();
    return await nativeLib.invokeLlmChat(JSON.stringify(req));
  }

  static async getEmailTranslation(
    emailId: string,
    targetLang?: string,
    engineName?: string
  ): Promise<EmailTranslationRecordDto | null> {
    LinenNativeBridge.ensureNative();
    const raw: string | null = await nativeLib.getEmailTranslation(
      emailId,
      targetLang ?? null,
      engineName ?? null
    );
    if (raw === null || raw.length === 0) {
      return null;
    }
    return JSON.parse(raw) as EmailTranslationRecordDto;
  }

  static async saveEmailTranslation(record: EmailTranslationRecordDto): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.saveEmailTranslation(JSON.stringify(record));
  }

  static async getEmailSummary(cacheKey: string): Promise<EmailSummaryRecordDto | null> {
    LinenNativeBridge.ensureNative();
    const raw: string | null = await nativeLib.getEmailSummary(cacheKey);
    if (raw === null || raw.length === 0) {
      return null;
    }
    return JSON.parse(raw) as EmailSummaryRecordDto;
  }

  static async saveEmailSummary(record: EmailSummaryRecordDto): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.saveEmailSummary(JSON.stringify(record));
  }

  static async saveUserProfile(profile: UserProfileDto): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.saveUserProfile(JSON.stringify(profile));
  }

  static async saveSystemSettings(settings: SystemSettingsStateDto): Promise<void> {
    LinenNativeBridge.ensureNative();
    await nativeLib.saveSystemSettings(JSON.stringify(settings));
  }

  static async toggleContactStar(email: string): Promise<string[]> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.toggleContactStar(email);
    return JSON.parse(raw) as string[];
  }

  static async getCarddavConfig(): Promise<CardDavConfigStateDto> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.getCarddavConfig();
    return JSON.parse(raw) as CardDavConfigStateDto;
  }

  static async syncCarddavContacts(input: CardDavConfigInputDto): Promise<ContactSyncResultDto> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.syncCarddavContacts(JSON.stringify(input));
    return JSON.parse(raw) as ContactSyncResultDto;
  }

  static async importContactsText(content: string, fileName: string): Promise<ContactSyncResultDto> {
    LinenNativeBridge.ensureNative();
    const raw: string = await nativeLib.importContactsText(content, fileName);
    return JSON.parse(raw) as ContactSyncResultDto;
  }
}
