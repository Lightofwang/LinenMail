import {
  ConnectedAccount,
  ContactItem,
  DirectoryContact,
  DraftItem,
  EmailItem,
  FilterRuleItem,
  ImapFolderItem,
  LabelItem,
  LlmProfile,
  ScheduledEmailItem,
  SmartFolderItem,
  SystemSettingsState,
  UserProfile,
} from '../types/mail';

/**
 * 生产环境默认配置与空白工作区数据。
 * 严格不包含任何测试账号、示例邮件、虚拟联系人或外部测试头像。
 */

export const DEFAULT_USER_PROFILE: UserProfile = {
  name: '我的邮箱',
  initial: '我',
  primaryEmail: '',
  signature: '',
  undoSeconds: 5,
  minimalReading: true,
  enableShortcuts: true,
  quietNightMode: false,
  conversationThreading: false,
};

export const DEFAULT_SYSTEM_SETTINGS: SystemSettingsState = {
  vacationResponder: false,
  autoForward: false,
  blocklist: [],
  syncFrequency: '每 5 分钟',
  cacheText: '本地附件缓存当前占用 0 KB',
  minimizeToTray: true,
  desktopNotifications: true,
  defaultNotifyColor: 'terracotta',
  defaultNotifyStyle: 'letterpress',
};

export const DEFAULT_LLM_PROFILES: LlmProfile[] = [];

export interface WorkspacePersistedState {
  emails: EmailItem[];
  contacts: ContactItem[];
  smartFolders: SmartFolderItem[];
  labels: LabelItem[];
  filters: FilterRuleItem[];
  llmProfiles: LlmProfile[];
  accounts: ConnectedAccount[];
  profile: UserProfile;
  systemSettings: SystemSettingsState;
  drafts: DraftItem[];
  scheduledEmails: ScheduledEmailItem[];
  starredContacts: string[];
  directoryContacts: DirectoryContact[];
  imapFolders: ImapFolderItem[];
}

export function createEmptyWorkspaceState(): WorkspacePersistedState {
  return {
    emails: [],
    contacts: [],
    smartFolders: [],
    labels: [],
    filters: [],
    llmProfiles: [...DEFAULT_LLM_PROFILES],
    accounts: [],
    profile: { ...DEFAULT_USER_PROFILE },
    systemSettings: { ...DEFAULT_SYSTEM_SETTINGS, blocklist: [] },
    drafts: [],
    scheduledEmails: [],
    starredContacts: [],
    directoryContacts: [],
    imapFolders: [],
  };
}
