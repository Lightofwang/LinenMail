// Auto-aligned TypeScript declarations for crates/linenmail-ohos (Rust N-API).
// All async Rust #[napi] exports return Promises and use camelCase JSON payloads.

// 1. Engine Lifecycle & Status
export const initEngine: (filesDir: string) => Promise<void>;
export const getEngineStatus: () => Promise<string>;
export const isInQuietHours: (quietNightMode: boolean) => boolean;

// 2. Workspace Snapshot & Search
export const getWorkspaceSnapshot: () => Promise<string>;
export const searchEmails: (
  query: string,
  accountId?: string | null,
  limit?: number | null
) => Promise<string>;

// 3. Account Connection & CRUD
export const testAccountConnection: (inputJson: string) => Promise<string>;
export const saveAccount: (inputJson: string) => Promise<string>;
export const setDefaultAccount: (accountId: string) => Promise<void>;
export const deleteAccount: (accountId: string) => Promise<void>;

// 4. Encrypted .linenbackup Cross-Device Backup & Restore
export const inspectEncryptedBackup: (content: string) => Promise<string>;
export const exportEncryptedBackupText: (
  passphrase: string,
  appVersion?: string | null
) => Promise<string>;
export const importEncryptedBackupText: (
  content: string,
  passphrase: string,
  mode: string
) => Promise<string>;

// 5. IMAP Sync, Folders & History Pagination
export const syncAllAccounts: () => Promise<string>;
export const syncAccount: (accountId: string) => Promise<string>;
export const loadOlderEmails: (
  batchSize?: number | null,
  folderKey?: string | null,
  accountId?: string | null
) => Promise<string>;
export const refreshImapFolders: () => Promise<string>;
export const syncImapFolder: (folderId: string) => Promise<number>;
export const createImapFolder: (
  folderName: string,
  accountId?: string | null
) => Promise<string>;
export const renameImapFolder: (folderId: string, newName: string) => Promise<string>;
export const deleteImapFolder: (folderId: string) => Promise<void>;
export const moveEmailToFolder: (emailId: string, targetFolderKey: string) => Promise<void>;

// 6. Send, Drafts, Scheduled Queue & Message Operations
export const sendEmail: (payloadJson: string) => Promise<string>;
export const scheduleEmail: (itemJson: string) => Promise<string>;
export const cancelScheduledEmail: (id: string) => Promise<void>;
export const dispatchDueScheduledEmails: () => Promise<string>;
export const saveDraft: (draftJson: string) => Promise<string>;
export const deleteDraft: (id: string) => Promise<void>;
export const updateEmailFlags: (
  emailId: string,
  unread?: boolean | null,
  starred?: boolean | null,
  archived?: boolean | null,
  tag?: string | null
) => Promise<void>;
export const markEmailReadAndSync: (emailId: string) => Promise<void>;
export const deleteEmail: (emailId: string) => Promise<boolean>;
export const permanentDeleteEmail: (emailId: string) => Promise<void>;
export const emptyTrash: (accountId?: string | null) => Promise<number>;
export const markFolderAllRead: (
  folderKey: string,
  accountId?: string | null
) => Promise<number>;
export const batchOperateEmails: (
  emailIds: string[],
  action: string,
  value?: string | null
) => Promise<number>;
export const fetchEmailHtml: (emailId: string) => Promise<string | null>;

// 7. Attachments & Local Cache
export const getAttachmentBase64: (
  attachmentId: string,
  fallbackName?: string | null
) => Promise<string>;
export const getCacheStats: () => Promise<string>;
export const clearAttachmentCache: () => Promise<string>;

// 8. Filter Rules, Smart Folders & Personal Labels
export const saveFilterRule: (ruleJson: string, applyExisting: boolean) => Promise<number>;
export const runFilterRule: (id: string) => Promise<number>;
export const toggleFilterRule: (id: string) => Promise<void>;
export const deleteFilterRule: (id: string) => Promise<void>;
export const saveSmartFolder: (folderJson: string) => Promise<void>;
export const toggleSmartFolder: (id: string) => Promise<void>;
export const deleteSmartFolder: (id: string) => Promise<void>;
export const saveLabel: (id: string, name: string, dotClass: string) => Promise<void>;
export const deleteLabel: (id: string) => Promise<void>;

// 9. AI LLM Profiles, Chat & Translation / Summary Cache
export const saveLlmProfile: (profileJson: string) => Promise<void>;
export const activateLlmProfile: (id: string) => Promise<void>;
export const deleteLlmProfile: (id: string) => Promise<string | null>;
export const invokeLlmChat: (reqJson: string) => Promise<string>;
export const getEmailTranslation: (
  emailId: string,
  targetLang?: string | null,
  engineName?: string | null
) => Promise<string | null>;
export const saveEmailTranslation: (recordJson: string) => Promise<void>;
export const getEmailSummary: (cacheKey: string) => Promise<string | null>;
export const saveEmailSummary: (recordJson: string) => Promise<void>;

// 10. User Profile, System Settings & Contacts / CardDAV
export const saveUserProfile: (profileJson: string) => Promise<void>;
export const saveSystemSettings: (settingsJson: string) => Promise<void>;
export const toggleContactStar: (email: string) => Promise<string>;
export const getCarddavConfig: () => Promise<string>;
export const syncCarddavContacts: (inputJson: string) => Promise<string>;
export const importContactsText: (content: string, fileName: string) => Promise<string>;
