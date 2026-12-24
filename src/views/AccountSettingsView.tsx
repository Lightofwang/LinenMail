import React, { useEffect, useRef, useState } from 'react';
import {
  MOBILE_PROVIDER_PRESETS,
  MobileAccountCenter,
  MobileAccountSubPage,
  MobileProviderPreset,
} from '../components/MobileAccountCenter';
import { ResponsiveFormSheet } from '../components/ResponsiveFormSheet';
import {
  AndroidBackupBridgeLaunchError,
  CARDDAV_PRESETS,
  EMAIL_PROVIDER_PRESETS,
  mailService,
} from '../services/mailService';
import {
  AccountConfigInput,
  AppRoute,
  BackupExportResult,
  BackupImportMode,
  BackupImportSummary,
  CardDavConfigInput,
  CardDavConfigState,
  ConnectedAccount,
  ContactSyncResult,
  DirectoryContact,
  TestConnectionResult,
  UserProfile,
} from '../types/mail';
import { parseClientContactsFile } from '../utils/pinyinSearch';
import { useMobileBackHandler } from '../utils/mobileBackHandler';

const BACKUP_MAX_RAW_BYTES = 16 * 1024 * 1024;
const BACKUP_MIN_PASSPHRASE_CHARS = 6;

interface ClientBackupEnvelopeInspectResult {
  ok: boolean;
  createdAt?: string;
  appVersion?: string;
  error?: string;
}

function inspectClientBackupEnvelope(raw: string): ClientBackupEnvelopeInspectResult {
  const byteLen = new Blob([raw]).size;
  if (byteLen > BACKUP_MAX_RAW_BYTES) {
    return { ok: false, error: '备份文件体积超过 16 MB 上限，已拒绝解析' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: '备份内容为空' };
  }
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.app !== 'LinenMail' ||
      parsed.format !== 'linenmail-backup-v1' ||
      typeof parsed.ciphertext !== 'string' ||
      !parsed.ciphertext.trim()
    ) {
      return {
        ok: false,
        error: '不是有效的素笺配置备份文件（需要包含 linenmail-backup-v1 加密信封）',
      };
    }
    return {
      ok: true,
      createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : '',
      appVersion: typeof parsed.appVersion === 'string' ? parsed.appVersion : '',
    };
  } catch {
    return { ok: false, error: '内容不是有效的 JSON 格式，请检查是否完整复制了 .linenbackup 文本' };
  }
}

function formatBackupTimestamp(raw?: string): string {
  if (!raw) return '未知时间';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

interface AccountSettingsViewProps {
  profile: UserProfile;
  accounts: ConnectedAccount[];
  dataDir?: string;
  portableMode?: boolean;
  directoryContactCount?: number;
  llmProfilesCount?: number;
  filterRulesCount?: number;
  labelsCount?: number;
  initialSection?: string | null;
  onInitialSectionConsumed?: () => void;
  hasTopBanner?: boolean;
  onMobileSubPageChange?: (inSubPage: boolean) => void;
  onBackToInbox: () => void;
  onUpdateProfile: (next: Partial<UserProfile>) => void;
  onAddAccount: (input: AccountConfigInput) => Promise<void>;
  onDeleteAccount: (id: string) => Promise<void>;
  onSetDefaultAccount: (id: string) => void;
  onSyncCardDav: (input: CardDavConfigInput) => Promise<ContactSyncResult>;
  onImportContactsDesktop: () => Promise<ContactSyncResult | null>;
  onImportContactsText?: (content: string, fileName: string) => Promise<ContactSyncResult | null>;
  onImportContactsLocalFallback: (imported: DirectoryContact[], fileName: string) => void;
  onRefreshWorkspace?: () => Promise<void>;
  onNavigate: (route: AppRoute) => void;
}

const PROVIDER_KEYS = ['qq', 'netease163', 'gmail', 'outlook', 'custom'] as const;
type ProviderKey = (typeof PROVIDER_KEYS)[number];

export const AccountSettingsView: React.FC<AccountSettingsViewProps> = ({
  profile,
  accounts,
  dataDir,
  portableMode,
  directoryContactCount = 0,
  llmProfilesCount = 0,
  filterRulesCount = 0,
  labelsCount = 0,
  initialSection,
  onInitialSectionConsumed,
  hasTopBanner = false,
  onMobileSubPageChange,
  onBackToInbox,
  onUpdateProfile,
  onAddAccount,
  onDeleteAccount,
  onSetDefaultAccount,
  onSyncCardDav,
  onImportContactsDesktop,
  onImportContactsText,
  onImportContactsLocalFallback,
  onRefreshWorkspace,
  onNavigate,
}) => {
  const [activeNav, setActiveNav] = useState(initialSection || 'accounts-section');
  const [mobileSubPage, setMobileSubPage] = useState<MobileAccountSubPage>('overview');
  const [mobileProviderId, setMobileProviderId] = useState<string>('qq');
  const [savingAccount, setSavingAccount] = useState(false);
  const [contactSyncToast, setContactSyncToast] = useState<string | null>(null);

  // Edit Profile Modal
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState(profile.name);
  const [initialDraft, setInitialDraft] = useState(profile.initial);

  // Add Account Modal
  const [accountModalOpen, setAccountModalOpen] = useState(false);

  // CardDAV Sync Modal state
  const [cardDavOpen, setCardDavOpen] = useState(false);
  const [selectedPresetId, setSelectedPresetId] = useState('exmail_qq');
  const [serverUrl, setServerUrl] = useState('https://dav.exmail.qq.com');
  const [useDefaultAccount, setUseDefaultAccount] = useState(true);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [hasStoredPassword, setHasStoredPassword] = useState(false);
  const [lastSyncInfo, setLastSyncInfo] = useState<string | null>(null);
  const [syncingCardDav, setSyncingCardDav] = useState(false);
  const [cardDavError, setCardDavError] = useState<string | null>(null);
  const [cardDavSuccess, setCardDavSuccess] = useState<string | null>(null);
  const [importingFile, setImportingFile] = useState(false);

  // Encrypted Config Backup & Restore state
  const [backupExportOpen, setBackupExportOpen] = useState(false);
  const [exportPass, setExportPass] = useState('');
  const [exportPassConfirm, setExportPassConfirm] = useState('');
  const [showExportPass, setShowExportPass] = useState(false);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportResult, setExportResult] = useState<BackupExportResult | null>(null);
  const [copiedBackupText, setCopiedBackupText] = useState(false);
  const [savingBackupFile, setSavingBackupFile] = useState(false);
  const [sharingBackupFile, setSharingBackupFile] = useState(false);
  const [exportActionFeedback, setExportActionFeedback] = useState<string | null>(null);

  const [backupRestoreOpen, setBackupRestoreOpen] = useState(false);
  const [restoreSourceTab, setRestoreSourceTab] = useState<'file' | 'paste'>('file');
  const [restoreFileName, setRestoreFileName] = useState('');
  const [restoreContent, setRestoreContent] = useState('');
  const [restoreMeta, setRestoreMeta] = useState<{ createdAt: string; appVersion: string } | null>(
    null
  );
  const [restoreMode, setRestoreMode] = useState<BackupImportMode>('merge');
  const [restorePass, setRestorePass] = useState('');
  const [showRestorePass, setShowRestorePass] = useState(false);
  const [pickingBackupFile, setPickingBackupFile] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoreSummary, setRestoreSummary] = useState<BackupImportSummary | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const backupFileInputRef = useRef<HTMLInputElement>(null);
  const contactSyncToastTimerRef = useRef<number | null>(null);
  const copiedBackupTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);

  const isNativeClient = mailService.isDesktop();
  const isMobileNative = mailService.isMobileNative();
  const isDesktopNative = isNativeClient && !isMobileNative;
  const hasAndroidBackupBridge = mailService.hasAndroidBackupBridge();

  const handleCloseBackupExport = () => {
    mailService.cancelPendingAndroidBackupOps('save');
    mailService.cancelPendingAndroidBackupOps('share');
    setBackupExportOpen(false);
    setExportPass('');
    setExportPassConfirm('');
    setShowExportPass(false);
    setExportError(null);
    setExportResult(null);
    setCopiedBackupText(false);
    setSavingBackupFile(false);
    setSharingBackupFile(false);
    setExportActionFeedback(null);
  };

  const handleCloseBackupRestore = () => {
    mailService.cancelPendingAndroidBackupOps('pick');
    setBackupRestoreOpen(false);
    setRestoreSourceTab('file');
    setRestoreFileName('');
    setRestoreContent('');
    setRestoreMeta(null);
    setRestoreMode('merge');
    setRestorePass('');
    setShowRestorePass(false);
    setPickingBackupFile(false);
    setRestoreError(null);
    setRestoreSummary(null);
  };

  const handleCloseAccountModal = () => {
    setAccountModalOpen(false);
    setNewPass('');
    setTestResult(null);
  };

  const handleCloseMobileSubPage = () => {
    if (mobileSubPage === 'export') {
      handleCloseBackupExport();
    } else if (mobileSubPage === 'restore') {
      handleCloseBackupRestore();
    } else if (mobileSubPage === 'addAccount') {
      setNewPass('');
      setTestResult(null);
    }
    setMobileSubPage('overview');
  };

  const handleChangeMobileSubPage = (next: MobileAccountSubPage) => {
    if (next === 'export') {
      setExportPass('');
      setExportPassConfirm('');
      setShowExportPass(false);
      setExportError(null);
      setExportResult(null);
      setCopiedBackupText(false);
      setSavingBackupFile(false);
      setSharingBackupFile(false);
      setExportActionFeedback(null);
    } else if (next === 'restore') {
      setRestoreSourceTab('file');
      setRestoreFileName('');
      setRestoreContent('');
      setRestoreMeta(null);
      setRestoreMode('merge');
      setRestorePass('');
      setShowRestorePass(false);
      setRestoreError(null);
      setRestoreSummary(null);
    } else if (next === 'addAccount') {
      setNewPass('');
      setTestResult(null);
    } else if (next === 'overview') {
      handleCloseMobileSubPage();
      return;
    }
    setMobileSubPage(next);
  };

  useEffect(() => {
    onMobileSubPageChange?.(mobileSubPage !== 'overview');
  }, [mobileSubPage, onMobileSubPageChange]);

  useEffect(() => {
    return () => {
      onMobileSubPageChange?.(false);
    };
  }, [onMobileSubPageChange]);

  useMobileBackHandler(mobileSubPage !== 'overview', handleCloseMobileSubPage);
  useMobileBackHandler(profileModalOpen, () => setProfileModalOpen(false));
  useMobileBackHandler(accountModalOpen, handleCloseAccountModal);
  useMobileBackHandler(cardDavOpen, () => setCardDavOpen(false));
  useMobileBackHandler(backupExportOpen, handleCloseBackupExport);
  useMobileBackHandler(backupRestoreOpen, handleCloseBackupRestore);

  const [selectedProvider, setSelectedProvider] = useState<ProviderKey>('qq');
  const [newEmail, setNewEmail] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newPass, setNewPass] = useState('');
  const [imapHost, setImapHost] = useState(EMAIL_PROVIDER_PRESETS.qq.imapHost);
  const [imapPort, setImapPort] = useState(String(EMAIL_PROVIDER_PRESETS.qq.imapPort));
  const [smtpHost, setSmtpHost] = useState(EMAIL_PROVIDER_PRESETS.qq.smtpHost);
  const [smtpPort, setSmtpPort] = useState(String(EMAIL_PROVIDER_PRESETS.qq.smtpPort));
  const [testingConn, setTestingConn] = useState(false);
  const [testResult, setTestResult] = useState<TestConnectionResult | null>(null);

  const defaultAccount = accounts.find((a) => a.isDefault) || accounts[0];
  const defaultAccountEmail = defaultAccount?.email || profile.primaryEmail;
  const activePreset =
    CARDDAV_PRESETS.find((p) => p.id === selectedPresetId) || CARDDAV_PRESETS[0];

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      mailService.cancelPendingAndroidBackupOps('all');
      if (contactSyncToastTimerRef.current !== null) {
        window.clearTimeout(contactSyncToastTimerRef.current);
        contactSyncToastTimerRef.current = null;
      }
      if (copiedBackupTimerRef.current !== null) {
        window.clearTimeout(copiedBackupTimerRef.current);
        copiedBackupTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!initialSection) return;
    setActiveNav(initialSection);
    if (initialSection === 'contacts-sync-section') {
      setMobileSubPage('contacts');
    } else if (initialSection === 'backup-sync-section') {
      setMobileSubPage('export');
    }
    const frame = window.requestAnimationFrame(() => {
      const el = document.getElementById(initialSection);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      onInitialSectionConsumed?.();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [initialSection, onInitialSectionConsumed]);

  const applyCardDavConfig = (cfg: CardDavConfigState) => {
    if (cfg.serverUrl) {
      setServerUrl(cfg.serverUrl);
      const matched = CARDDAV_PRESETS.find((p) => p.serverUrl === cfg.serverUrl);
      setSelectedPresetId(matched ? matched.id : 'custom');
    }
    setUsername(cfg.username || '');
    setUseDefaultAccount(cfg.useDefaultAccount);
    setHasStoredPassword(cfg.hasPassword);
    if (cfg.lastSyncAt) {
      setLastSyncInfo(`上次同步：${cfg.lastSyncAt}（${cfg.lastSyncCount} 位联系人）`);
    }
  };

  useEffect(() => {
    let active = true;
    void mailService
      .getCardDavConfig()
      .then((cfg: CardDavConfigState | null) => {
        if (!active || !cfg) return;
        applyCardDavConfig(cfg);
      })
      .catch(() => {
        // Ignore silent CardDAV config read errors on mount
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!cardDavOpen) return;
    let active = true;
    void mailService
      .getCardDavConfig()
      .then((cfg: CardDavConfigState | null) => {
        if (!active || !cfg) return;
        applyCardDavConfig(cfg);
      })
      .catch(() => {
        // Ignore silent CardDAV config refresh errors
      });
    return () => {
      active = false;
    };
  }, [cardDavOpen]);

  const showContactSyncToast = (msg: string) => {
    if (!isMountedRef.current) return;
    if (contactSyncToastTimerRef.current !== null) {
      window.clearTimeout(contactSyncToastTimerRef.current);
      contactSyncToastTimerRef.current = null;
    }
    setContactSyncToast(msg);
    contactSyncToastTimerRef.current = window.setTimeout(() => {
      setContactSyncToast(null);
      contactSyncToastTimerRef.current = null;
    }, 4000);
  };

  const handleCardDavSyncSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (syncingCardDav) return;
    setCardDavError(null);
    setCardDavSuccess(null);
    setSyncingCardDav(true);
    const submittedPassword = password.trim();
    try {
      const res = await onSyncCardDav({
        serverUrl: serverUrl.trim(),
        username: username.trim(),
        password: submittedPassword,
        useDefaultAccount,
      });
      if (!isMountedRef.current) return;
      setCardDavSuccess(res.message);
      setLastSyncInfo(`刚刚同步 ${res.importedCount} 位 · 通讯录共 ${res.totalDirectoryCount} 人`);
      if (submittedPassword) {
        setHasStoredPassword(true);
      }
      setPassword('');
      showContactSyncToast(res.message);
    } catch (err) {
      if (!isMountedRef.current) return;
      setCardDavError(String(err));
    } finally {
      if (isMountedRef.current) {
        setSyncingCardDav(false);
      }
    }
  };

  const handleImportFileClick = async () => {
    if (importingFile) return;
    if (mailService.isDesktop() && !mailService.isMobileNative()) {
      setImportingFile(true);
      try {
        const res = await onImportContactsDesktop();
        if (!isMountedRef.current) return;
        if (res) {
          showContactSyncToast(res.message);
        }
      } catch (err) {
        if (!isMountedRef.current) return;
        showContactSyncToast(`导入失败：${String(err)}`);
      } finally {
        if (isMountedRef.current) {
          setImportingFile(false);
        }
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleBrowserFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (!isMountedRef.current) return;
      const text = typeof reader.result === 'string' ? reader.result : '';
      if (mailService.isMobileNative() && onImportContactsText) {
        setImportingFile(true);
        try {
          const res = await onImportContactsText(text, file.name);
          if (!isMountedRef.current) return;
          if (res) showContactSyncToast(res.message);
        } catch (err) {
          if (!isMountedRef.current) return;
          showContactSyncToast(`导入失败：${String(err)}`);
        } finally {
          if (isMountedRef.current) {
            setImportingFile(false);
          }
        }
        return;
      }
      const parsed = parseClientContactsFile(text, file.name);
      if (parsed.length === 0) {
        showContactSyncToast('未解析到有效联系人邮箱，请检查 VCF/CSV 格式');
      } else {
        onImportContactsLocalFallback(parsed, file.name);
        showContactSyncToast(`已从「${file.name}」导入 ${parsed.length} 位联系人`);
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const validateExportPassphraseInputs = (): string | null => {
    if (exportPass.length < BACKUP_MIN_PASSPHRASE_CHARS) {
      return `备份加密口令至少需要 ${BACKUP_MIN_PASSPHRASE_CHARS} 位字符`;
    }
    if (exportPass !== exportPassConfirm) {
      return '两次输入的备份口令不一致，请重新确认';
    }
    return null;
  };

  const handleOpenBackupExport = () => {
    setExportPass('');
    setExportPassConfirm('');
    setShowExportPass(false);
    setExportError(null);
    setExportResult(null);
    setCopiedBackupText(false);
    setSavingBackupFile(false);
    setSharingBackupFile(false);
    setExportActionFeedback(null);
    setBackupExportOpen(true);
  };

  const handleOpenBackupRestore = () => {
    setRestoreSourceTab('file');
    setRestoreFileName('');
    setRestoreContent('');
    setRestoreMeta(null);
    setRestoreMode('merge');
    setRestorePass('');
    setShowRestorePass(false);
    setRestoreError(null);
    setRestoreSummary(null);
    setBackupRestoreOpen(true);
  };

  const handleExportBackupDesktop = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (exportingBackup) return;
    const validationErr = validateExportPassphraseInputs();
    if (validationErr) {
      setExportError(validationErr);
      return;
    }
    setExportError(null);
    setExportResult(null);
    setExportingBackup(true);
    try {
      const res = await mailService.exportEncryptedBackupDesktop(exportPass);
      if (!isMountedRef.current) return;
      if (res) {
        setExportResult(res);
        setExportPass('');
        setExportPassConfirm('');
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setExportError(String(err));
    } finally {
      if (isMountedRef.current) {
        setExportingBackup(false);
      }
    }
  };

  const handleExportBackupText = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (exportingBackup) return;
    const validationErr = validateExportPassphraseInputs();
    if (validationErr) {
      setExportError(validationErr);
      return;
    }
    setExportError(null);
    setExportResult(null);
    setCopiedBackupText(false);
    setExportActionFeedback(null);
    setExportingBackup(true);
    try {
      const res = await mailService.exportEncryptedBackupText(exportPass);
      if (!isMountedRef.current) return;
      setExportResult(res);
      setExportPass('');
      setExportPassConfirm('');
    } catch (err) {
      if (!isMountedRef.current) return;
      setExportError(String(err));
    } finally {
      if (isMountedRef.current) {
        setExportingBackup(false);
      }
    }
  };

  const handleCopyBackupText = async () => {
    const text = exportResult?.content;
    if (!text) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', 'true');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      if (!isMountedRef.current) return;
      setCopiedBackupText(true);
      if (copiedBackupTimerRef.current !== null) {
        window.clearTimeout(copiedBackupTimerRef.current);
      }
      copiedBackupTimerRef.current = window.setTimeout(() => {
        if (isMountedRef.current) {
          setCopiedBackupText(false);
        }
      }, 2800);
    } catch {
      if (!isMountedRef.current) return;
      setExportError('复制到剪贴板失败，请改用保存 .linenbackup 文件');
    }
  };

  const handleDownloadBackupBlob = () => {
    if (!exportResult?.content) return;
    const blob = new Blob([exportResult.content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = exportResult.fileName || 'linenmail-backup.linenbackup';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleSaveBackupFile = async () => {
    if (!exportResult?.content || savingBackupFile) return;
    setExportError(null);
    setExportActionFeedback(null);
    const targetName = exportResult.fileName || 'linenmail-backup.linenbackup';
    if (hasAndroidBackupBridge) {
      setSavingBackupFile(true);
      try {
        const res = await mailService.saveEncryptedBackupAndroid(targetName, exportResult.content);
        if (!isMountedRef.current) return;
        if (!res) {
          handleDownloadBackupBlob();
          return;
        }
        if (res.status === 'saved') {
          setExportActionFeedback(`已保存备份文件：${res.fileName || targetName}`);
        } else if (res.status === 'cancelled') {
          setExportActionFeedback('已取消保存，可再次点击保存或改用系统分享');
        } else {
          setExportError(res.message || '保存备份文件失败，请改用「系统分享备份文件」或复制加密文本');
        }
      } catch (err) {
        if (!isMountedRef.current) return;
        setExportError(err instanceof Error ? err.message : String(err));
      } finally {
        if (isMountedRef.current) {
          setSavingBackupFile(false);
        }
      }
      return;
    }
    handleDownloadBackupBlob();
  };

  const handleShareBackupFile = async () => {
    if (!exportResult?.content || sharingBackupFile) return;
    setExportError(null);
    setExportActionFeedback(null);
    const targetName = exportResult.fileName || 'linenmail-backup.linenbackup';
    setSharingBackupFile(true);
    try {
      const res = await mailService.shareEncryptedBackupAndroid(targetName, exportResult.content);
      if (!isMountedRef.current) return;
      if (!res) {
        setExportError('当前环境不支持系统分享，请改用保存文件或复制加密文本');
        return;
      }
      if (res.status === 'launched') {
        setExportActionFeedback('已调起系统分享面板，可发送至微信、QQ 或鸿蒙中转站');
      } else {
        setExportError(res.message || '调起系统分享失败，请改用保存文件或复制加密文本');
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setExportError(err instanceof Error ? err.message : String(err));
    } finally {
      if (isMountedRef.current) {
        setSharingBackupFile(false);
      }
    }
  };

  const copyTextWithFallback = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', 'true');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      return true;
    } catch {
      return false;
    }
  };

  const triggerBlobDownload = (content: string, fileName: string) => {
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName || 'linenmail-backup.linenbackup';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleMobileExportFile = async () => {
    if (exportingBackup || savingBackupFile) return;
    const validationErr = validateExportPassphraseInputs();
    if (validationErr) {
      setExportError(validationErr);
      return;
    }
    setExportError(null);
    setExportActionFeedback(null);
    setCopiedBackupText(false);
    setExportingBackup(true);
    const currentPass = exportPass;
    try {
      if (isDesktopNative) {
        const res = await mailService.exportEncryptedBackupDesktop(currentPass);
        if (!isMountedRef.current) return;
        if (res) {
          setExportResult(res);
          setExportPass('');
          setExportPassConfirm('');
          setShowExportPass(false);
          setExportActionFeedback(`已保存备份文件：${res.fileName}`);
        }
        return;
      }

      const res = await mailService.exportEncryptedBackupText(currentPass);
      if (!isMountedRef.current) return;
      const content = res.content || '';
      if (!content) {
        throw new Error('加密备份内容为空');
      }
      setExportResult(res);
      setExportPass('');
      setExportPassConfirm('');
      setShowExportPass(false);

      const targetName = res.fileName || 'linenmail-backup.linenbackup';
      if (hasAndroidBackupBridge) {
        setSavingBackupFile(true);
        try {
          const saveRes = await mailService.saveEncryptedBackupAndroid(targetName, content);
          if (!isMountedRef.current) return;
          if (!saveRes) {
            triggerBlobDownload(content, targetName);
            setExportActionFeedback(`已生成并导出：${targetName}`);
          } else if (saveRes.status === 'saved') {
            setExportActionFeedback(`已保存备份文件：${saveRes.fileName || targetName}`);
          } else if (saveRes.status === 'cancelled') {
            setExportActionFeedback('已取消文件保存，可直接点击下方按钮通过系统分享发送');
          } else {
            setExportError(
              saveRes.message || '保存备份文件失败，请改用系统分享或复制加密文本'
            );
          }
        } finally {
          if (isMountedRef.current) {
            setSavingBackupFile(false);
          }
        }
      } else {
        triggerBlobDownload(content, targetName);
        setExportActionFeedback(`已下载备份文件：${targetName}`);
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setExportError(err instanceof Error ? err.message : String(err));
    } finally {
      if (isMountedRef.current) {
        setExportingBackup(false);
      }
    }
  };

  const handleMobileExportClipboard = async () => {
    if (exportingBackup) return;
    const validationErr = validateExportPassphraseInputs();
    if (validationErr) {
      setExportError(validationErr);
      return;
    }
    setExportError(null);
    setExportActionFeedback(null);
    setCopiedBackupText(false);
    setExportingBackup(true);
    const currentPass = exportPass;
    try {
      const res = await mailService.exportEncryptedBackupText(currentPass);
      if (!isMountedRef.current) return;
      const content = res.content || '';
      if (!content) {
        throw new Error('加密备份内容为空');
      }
      setExportResult(res);
      setExportPass('');
      setExportPassConfirm('');
      setShowExportPass(false);

      const copied = await copyTextWithFallback(content);
      if (!isMountedRef.current) return;
      if (copied) {
        setCopiedBackupText(true);
        if (copiedBackupTimerRef.current !== null) {
          window.clearTimeout(copiedBackupTimerRef.current);
        }
        copiedBackupTimerRef.current = window.setTimeout(() => {
          if (isMountedRef.current) {
            setCopiedBackupText(false);
          }
        }, 3600);
      } else {
        setExportError('复制到剪贴板失败，请改用导出 .linenbackup 文件');
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setExportError(err instanceof Error ? err.message : String(err));
    } finally {
      if (isMountedRef.current) {
        setExportingBackup(false);
      }
    }
  };

  const handlePickBackupFileClick = async () => {
    if (pickingBackupFile || restoringBackup) return;
    setRestoreError(null);

    // Tier 1: Android / HarmonyOS ZhuoYiTong native SAF bridge
    if (hasAndroidBackupBridge) {
      setPickingBackupFile(true);
      let shouldFallbackToWebInput = false;
      try {
        const picked = await mailService.pickEncryptedBackupAndroid();
        if (!isMountedRef.current) return;
        if (picked === null) {
          shouldFallbackToWebInput = true;
        } else if ('cancelled' in picked) {
          return;
        } else {
          const check = inspectClientBackupEnvelope(picked.content);
          if (!check.ok) {
            setRestoreFileName('');
            setRestoreContent('');
            setRestoreMeta(null);
            setRestoreError(check.error || '备份文件格式无效');
            return;
          }
          setRestoreFileName(picked.fileName);
          setRestoreContent(picked.content);
          setRestoreMeta({
            createdAt: check.createdAt || picked.createdAt || '',
            appVersion: check.appVersion || picked.appVersion || '',
          });
          setRestoreSummary(null);
        }
      } catch (err) {
        if (!isMountedRef.current) return;
        if (err instanceof AndroidBackupBridgeLaunchError) {
          shouldFallbackToWebInput = true;
        } else {
          setRestoreError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (isMountedRef.current) {
          setPickingBackupFile(false);
        }
      }
      if (shouldFallbackToWebInput) {
        backupFileInputRef.current?.click();
      }
      return;
    }

    // Tier 2: Desktop native file dialog
    if (isDesktopNative) {
      setPickingBackupFile(true);
      let shouldFallbackToWebInput = false;
      try {
        const picked = await mailService.pickEncryptedBackupDesktop();
        if (!isMountedRef.current) return;
        if (picked) {
          setRestoreFileName(picked.fileName);
          setRestoreContent(picked.content);
          setRestoreMeta({
            createdAt: picked.createdAt,
            appVersion: picked.appVersion,
          });
          setRestoreSummary(null);
        }
      } catch (err) {
        if (!isMountedRef.current) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('MOBILE_USE_NATIVE_PICKER')) {
          shouldFallbackToWebInput = true;
        } else {
          setRestoreError(msg);
        }
      } finally {
        if (isMountedRef.current) {
          setPickingBackupFile(false);
        }
      }
      if (shouldFallbackToWebInput) {
        backupFileInputRef.current?.click();
      }
      return;
    }

    // Tier 3: Browser / WebView fallback input
    backupFileInputRef.current?.click();
  };

  const handleBrowserBackupFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoreError(null);
    if (file.size > BACKUP_MAX_RAW_BYTES) {
      setRestoreError('备份文件体积超过 16 MB 上限，已拒绝读取');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (!isMountedRef.current) return;
      const text = typeof reader.result === 'string' ? reader.result : '';
      const check = inspectClientBackupEnvelope(text);
      if (!check.ok) {
        setRestoreFileName('');
        setRestoreContent('');
        setRestoreMeta(null);
        setRestoreError(check.error || '备份文件格式无效');
        return;
      }
      setRestoreFileName(file.name);
      setRestoreContent(text);
      setRestoreMeta({
        createdAt: check.createdAt || '',
        appVersion: check.appVersion || '',
      });
      setRestoreSummary(null);
    };
    reader.onerror = () => {
      if (!isMountedRef.current) return;
      setRestoreError('读取所选备份文件失败，请重试');
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleRestorePasteChange = (nextText: string) => {
    setRestoreContent(nextText);
    setRestoreFileName('');
    setRestoreError(null);
    setRestoreSummary(null);
    if (!nextText.trim()) {
      setRestoreMeta(null);
      return;
    }
    const check = inspectClientBackupEnvelope(nextText);
    if (check.ok) {
      setRestoreMeta({
        createdAt: check.createdAt || '',
        appVersion: check.appVersion || '',
      });
    } else {
      setRestoreMeta(null);
    }
  };

  const handleSubmitRestoreBackup = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (restoringBackup) return;
    const raw = restoreContent.trim();
    if (!raw) {
      setRestoreError(
        restoreSourceTab === 'file' ? '请先选择一个 .linenbackup 备份文件' : '请先粘贴加密备份文本'
      );
      return;
    }
    const check = inspectClientBackupEnvelope(raw);
    if (!check.ok) {
      setRestoreError(check.error || '备份格式无效');
      return;
    }
    if (!restorePass) {
      setRestoreError('请输入备份加密口令');
      return;
    }

    setRestoreError(null);
    setRestoringBackup(true);
    try {
      const summary = await mailService.importEncryptedBackupText(raw, restorePass, restoreMode);
      if (!isMountedRef.current) return;
      // Clear sensitive passphrase & ciphertext immediately after successful restore
      setRestorePass('');
      setShowRestorePass(false);
      setRestoreContent('');
      setRestoreFileName('');
      setRestoreMeta(null);
      setRestoreSummary(summary);
      if (onRefreshWorkspace) {
        await onRefreshWorkspace();
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setRestoreError(String(err));
    } finally {
      if (isMountedRef.current) {
        setRestoringBackup(false);
      }
    }
  };

  const handleSelectProvider = (key: ProviderKey) => {
    setSelectedProvider(key);
    const p = EMAIL_PROVIDER_PRESETS[key];
    setImapHost(p.imapHost);
    setImapPort(String(p.imapPort));
    setSmtpHost(p.smtpHost);
    setSmtpPort(String(p.smtpPort));
    setTestResult(null);
  };

  const handleTestAccountModal = async () => {
    setTestingConn(true);
    setTestResult(null);
    try {
      const res = await mailService.testAccountConnection({
        email: newEmail.trim(),
        authCode: newPass.trim(),
        imapHost: imapHost.trim(),
        imapPort: Number(imapPort) || 993,
        smtpHost: smtpHost.trim(),
        smtpPort: Number(smtpPort) || 465,
      });
      setTestResult(res);
    } catch (e) {
      setTestResult({
        success: false,
        imapOk: false,
        smtpOk: false,
        latencyMs: 0,
        message: String(e),
      });
    } finally {
      setTestingConn(false);
    }
  };

  const handleSaveProfileModal = () => {
    onUpdateProfile({
      name: nameDraft.trim() || profile.name,
      initial: initialDraft.trim() || profile.initial,
    });
    setProfileModalOpen(false);
  };

  const handleSelectMobileProviderPreset = (preset: MobileProviderPreset) => {
    setMobileProviderId(preset.id);
    if (
      preset.id === 'qq' ||
      preset.id === 'netease163' ||
      preset.id === 'gmail' ||
      preset.id === 'outlook' ||
      preset.id === 'custom'
    ) {
      setSelectedProvider(preset.id);
    } else {
      setSelectedProvider('custom');
    }
    setImapHost(preset.imapHost);
    setImapPort(String(preset.imapPort));
    setSmtpHost(preset.smtpHost);
    setSmtpPort(String(preset.smtpPort));
    setTestResult(null);
  };

  const handleSaveAccountModal = async () => {
    const email = newEmail.trim();
    if (email) {
      setSavingAccount(true);
      try {
        const mobilePreset =
          MOBILE_PROVIDER_PRESETS.find((p) => p.id === mobileProviderId) ||
          EMAIL_PROVIDER_PRESETS[selectedProvider];
        const label = newLabel.trim() || mobilePreset.label;
        await onAddAccount({
          email,
          badgeChar: label.charAt(0) || '邮',
          label,
          provider: mobilePreset.label,
          imapHost: imapHost.trim(),
          imapPort: Number(imapPort) || 993,
          smtpHost: smtpHost.trim(),
          smtpPort: Number(smtpPort) || 465,
          authCode: newPass.trim(),
          isDefault: accounts.length === 0,
        });
        setNewEmail('');
        setNewLabel('');
        setNewPass('');
        setTestResult(null);
        setMobileSubPage('overview');
      } finally {
        if (isMountedRef.current) {
          setSavingAccount(false);
        }
      }
    }
    setAccountModalOpen(false);
  };

  const scrollToSection = (id: string) => {
    setActiveNav(id);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="h-full min-h-0 w-full overflow-hidden bg-light-surface flex flex-col">
      <input
        ref={fileInputRef}
        type="file"
        accept={isMobileNative ? undefined : '.vcf,.csv,text/vcard,text/csv'}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={handleBrowserFilePick}
      />

      <input
        ref={backupFileInputRef}
        type="file"
        accept={isMobileNative ? undefined : '.linenbackup,.json,application/json,text/plain'}
        onChange={handleBrowserBackupFilePick}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
      />

      <MobileAccountCenter
        profile={profile}
        accounts={accounts}
        dataDir={dataDir}
        portableMode={portableMode}
        directoryContactCount={directoryContactCount}
        llmProfilesCount={llmProfilesCount}
        filterRulesCount={filterRulesCount}
        labelsCount={labelsCount}
        hasTopBanner={hasTopBanner}
        isNativeClient={isNativeClient}
        hasAndroidBackupBridge={hasAndroidBackupBridge}
        subPage={mobileSubPage}
        onChangeSubPage={handleChangeMobileSubPage}
        onUpdateProfile={onUpdateProfile}
        onSetDefaultAccount={onSetDefaultAccount}
        onDeleteAccount={onDeleteAccount}
        onNavigate={onNavigate}
        profileSheetOpen={profileModalOpen}
        onOpenProfileSheet={() => {
          setNameDraft(profile.name);
          setInitialDraft(profile.initial);
          setProfileModalOpen(true);
        }}
        onCloseProfileSheet={() => setProfileModalOpen(false)}
        nameDraft={nameDraft}
        initialDraft={initialDraft}
        onChangeNameDraft={setNameDraft}
        onChangeInitialDraft={setInitialDraft}
        onSaveProfile={handleSaveProfileModal}
        selectedProviderId={mobileProviderId}
        onSelectProviderPreset={handleSelectMobileProviderPreset}
        newEmail={newEmail}
        newLabel={newLabel}
        newPass={newPass}
        imapHost={imapHost}
        imapPort={imapPort}
        smtpHost={smtpHost}
        smtpPort={smtpPort}
        testingConn={testingConn}
        testResult={testResult}
        savingAccount={savingAccount}
        onChangeNewEmail={setNewEmail}
        onChangeNewLabel={setNewLabel}
        onChangeNewPass={setNewPass}
        onChangeImapHost={setImapHost}
        onChangeImapPort={setImapPort}
        onChangeSmtpHost={setSmtpHost}
        onChangeSmtpPort={setSmtpPort}
        onTestConnection={() => void handleTestAccountModal()}
        onSaveAccount={handleSaveAccountModal}
        onCloseAddAccount={handleCloseMobileSubPage}
        exportPass={exportPass}
        exportPassConfirm={exportPassConfirm}
        showExportPass={showExportPass}
        exportingBackup={exportingBackup}
        savingBackupFile={savingBackupFile}
        sharingBackupFile={sharingBackupFile}
        exportError={exportError}
        exportActionFeedback={exportActionFeedback}
        exportResult={exportResult}
        copiedBackupText={copiedBackupText}
        onChangeExportPass={(v) => {
          setExportPass(v);
          setExportError(null);
        }}
        onChangeExportPassConfirm={(v) => {
          setExportPassConfirm(v);
          setExportError(null);
        }}
        onToggleShowExportPass={() => setShowExportPass((prev) => !prev)}
        onExportBackupFile={handleMobileExportFile}
        onExportBackupClipboard={handleMobileExportClipboard}
        onShareBackupFile={handleShareBackupFile}
        onCloseExport={handleCloseMobileSubPage}
        restoreSourceTab={restoreSourceTab}
        restoreFileName={restoreFileName}
        restoreContent={restoreContent}
        restoreMeta={restoreMeta}
        restoreMode={restoreMode}
        restorePass={restorePass}
        showRestorePass={showRestorePass}
        pickingBackupFile={pickingBackupFile}
        restoringBackup={restoringBackup}
        restoreError={restoreError}
        restoreSummary={restoreSummary}
        formatBackupTimestamp={formatBackupTimestamp}
        onChangeRestoreSourceTab={(tab) => {
          setRestoreSourceTab(tab);
          setRestoreError(null);
        }}
        onPickBackupFile={() => void handlePickBackupFileClick()}
        onChangeRestorePaste={handleRestorePasteChange}
        onChangeRestoreMode={setRestoreMode}
        onChangeRestorePass={(v) => {
          setRestorePass(v);
          setRestoreError(null);
        }}
        onToggleShowRestorePass={() => setShowRestorePass((prev) => !prev)}
        onSubmitRestore={() => handleSubmitRestoreBackup()}
        onCloseRestore={handleCloseMobileSubPage}
        selectedCardDavPresetId={selectedPresetId}
        cardDavServerUrl={serverUrl}
        cardDavUseDefaultAccount={useDefaultAccount}
        cardDavUsername={username}
        cardDavPassword={password}
        cardDavHasStoredPassword={hasStoredPassword}
        cardDavLastSyncInfo={lastSyncInfo}
        syncingCardDav={syncingCardDav}
        importingFile={importingFile}
        cardDavError={cardDavError}
        cardDavSuccess={cardDavSuccess}
        contactSyncToast={contactSyncToast}
        defaultAccountEmail={defaultAccountEmail}
        onSelectCardDavPreset={(id) => {
          setSelectedPresetId(id);
          const matched = CARDDAV_PRESETS.find((p) => p.id === id);
          if (matched && matched.serverUrl) {
            setServerUrl(matched.serverUrl);
          }
          setCardDavError(null);
        }}
        onChangeCardDavServerUrl={setServerUrl}
        onChangeCardDavUseDefaultAccount={setUseDefaultAccount}
        onChangeCardDavUsername={setUsername}
        onChangeCardDavPassword={setPassword}
        onSubmitCardDavSync={async () => {
          const fakeEvent = { preventDefault: () => {} } as React.FormEvent;
          await handleCardDavSyncSubmit(fakeEvent);
        }}
        onTriggerContactsFileImport={() => void handleImportFileClick()}
      />

      {/* Desktop >= md Layout (100% Untouched Zero Regression) */}
      <div className="hidden md:flex md:flex-col flex-1 min-h-0 w-full overflow-hidden">
      {/* Fixed Contextual Header Banner */}
      <div className="shrink-0 z-20 w-full bg-light-surface">
        <div
          className={`w-full max-w-[1720px] mx-auto px-3 ${
            hasTopBanner ? 'pt-1' : 'pt-[calc(0.25rem+env(safe-area-inset-top,0px))]'
          } pb-1 md:px-6 md:pt-3 md:pb-3`}
        >
          <header className="w-full min-w-0 h-11 md:h-auto px-0.5 md:bg-light-surface-container-lowest md:rounded-xl md:px-gutter-lg md:py-gutter-md md:shadow-[0_8px_28px_-6px_rgba(35,25,20,0.06)] flex items-center justify-between gap-2 md:gap-gutter-lg">
        <div className="flex items-center gap-2 md:gap-gutter-md min-w-0">
          <button
            type="button"
            onClick={onBackToInbox}
            className="hidden md:inline-flex items-center gap-gutter-xs min-h-[40px] px-3 md:px-gutter-md py-gutter-xs rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary shrink-0 whitespace-nowrap cursor-pointer"
          >
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">
              arrow_back
            </span>
            <span>返回收件箱</span>
          </button>

          <span className="hidden md:block h-5 w-px bg-light-outline-variant/50 shrink-0" aria-hidden="true" />

          <span
            className="md:hidden material-symbols-outlined text-[20px] text-light-primary material-symbols-filled shrink-0"
            aria-hidden="true"
          >
            manage_accounts
          </span>

          <h1 className="font-headline text-title-lg text-light-on-surface truncate">
            账户与管理
          </h1>
        </div>

        <div className="flex items-center gap-2 md:gap-gutter-md shrink-0">
          <span className="inline-flex items-center gap-1 font-label text-label-sm sm:text-label-md text-light-on-surface-variant whitespace-nowrap">
            <span className="material-symbols-outlined text-body-md text-light-secondary" aria-hidden="true">
              check_circle
            </span>
            <span>更改自动生效</span>
          </span>
          <button
            type="button"
            onClick={() => onNavigate('system-settings')}
            className="hidden md:inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer"
          >
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">
              tune
            </span>
            <span>系统设置</span>
          </button>
        </div>
          </header>
        </div>
      </div>

      {/* Main 2-Column Account & Preferences Layout (Independent Scroll Area) */}
      <div className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-clip linen-scroll">
        <main className="w-full max-w-[1720px] mx-auto min-w-0 grid grid-cols-12 gap-4 md:gap-gutter-xl items-start px-3 pt-2 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] md:px-6 md:pt-3 md:pb-8">
          {/* Left Column: Identity Block & Section Anchor Nav */}
          <aside className="col-span-12 lg:col-span-4 min-w-0 flex flex-col gap-4 md:gap-gutter-lg lg:sticky lg:top-3">
          {/* Identity Card */}
          <section
            aria-label="个人资料卡片"
            className="bg-light-surface-container-lowest rounded-xl p-5 sm:p-gutter-xl shadow-[0_12px_36px_-8px_rgba(35,25,20,0.07)] flex flex-col items-center text-center gap-gutter-md min-w-0"
          >
            <div className="w-20 h-20 rounded-full bg-light-primary-container text-light-on-primary-container flex items-center justify-center">
              <span className="font-headline text-display-lg-mobile">{profile.initial}</span>
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <h2 className="font-headline text-headline-md text-light-on-surface">{profile.name}</h2>
              <p className="font-mono text-mono-sm text-light-on-surface-variant">
                {defaultAccount?.email || profile.primaryEmail}
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setNameDraft(profile.name);
                setInitialDraft(profile.initial);
                setProfileModalOpen(true);
              }}
              className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface transition-colors duration-state-change hover:bg-light-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                edit
              </span>
              <span className="font-label text-label-lg">编辑个人资料</span>
            </button>
          </section>

          {/* Section Navigation */}
          <nav
            aria-label="设置分组导航"
            className="bg-light-surface-container-lowest/80 rounded-xl p-gutter-md flex flex-col gap-gutter-xs"
          >
            {[
              { id: 'accounts-section', icon: 'alternate_email', label: '关联邮箱账户' },
              { id: 'contacts-sync-section', icon: 'contacts', label: '通讯录同步与导入' },
              { id: 'signature-section', icon: 'draw', label: '默认邮件签名' },
              { id: 'security-section', icon: 'shield', label: '安全与设备管理' },
            ].map((item) => {
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => scrollToSection(item.id)}
                  className={`flex items-center gap-gutter-sm px-gutter-md py-gutter-sm rounded-lg font-label text-label-lg transition-colors duration-state-change text-left cursor-pointer ${
                    active
                      ? 'bg-light-surface-container-low text-light-on-surface'
                      : 'text-light-on-surface-variant hover:bg-light-surface-container-low'
                  }`}
                >
                  <span
                    className={`material-symbols-outlined text-title-md ${
                      active ? 'text-light-primary' : ''
                    }`}
                    aria-hidden="true"
                  >
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </button>
              );
            })}

            <div className="h-px bg-light-surface-container-high my-gutter-xs" aria-hidden="true" />

            <button
              type="button"
              onClick={() => onNavigate('onboarding')}
              className="flex items-center gap-gutter-sm px-gutter-md py-gutter-sm rounded-lg font-label text-label-md text-light-primary hover:bg-light-surface-container-low transition-colors duration-state-change text-left cursor-pointer"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                cable
              </span>
              <span>打开邮箱初始化连接向导</span>
            </button>
          </nav>
        </aside>

        {/* Right Column: Grouped Settings Sections */}
        <div className="col-span-12 lg:col-span-8 min-w-0 flex flex-col gap-4 md:gap-gutter-lg">
          {/* Section 1: Connected Email Accounts */}
          <section
            id="accounts-section"
            className="bg-light-surface-container-lowest rounded-xl p-4 sm:p-gutter-xl shadow-[0_12px_36px_-8px_rgba(35,25,20,0.07)] flex flex-col gap-gutter-md scroll-mt-3 min-w-0"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col gap-gutter-xs min-w-0 flex-1">
                <h2 className="font-headline text-headline-md text-light-on-surface">
                  关联邮箱账户
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  在一个收件箱内统一收发多个邮箱地址的往来信件。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAccountModalOpen(true)}
                className="inline-flex items-center justify-center gap-gutter-xs min-h-[40px] px-4 py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container transition-colors duration-state-change shrink-0 whitespace-nowrap cursor-pointer"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  add
                </span>
                <span className="font-label text-label-md sm:text-label-lg">添加关联邮箱</span>
              </button>
            </div>

            <ul className="flex flex-col gap-gutter-sm min-w-0">
              {accounts.map((acc) => (
                <li
                  key={acc.id}
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3.5 sm:p-gutter-md rounded-lg bg-light-surface-container-low min-w-0"
                >
                  <div className="flex items-center gap-3 sm:gap-gutter-md min-w-0 flex-1">
                    <span
                      className={`w-10 h-10 rounded-full flex items-center justify-center font-label text-label-md shrink-0 ${
                        acc.isDefault
                          ? 'bg-light-primary text-light-on-primary'
                          : 'bg-light-surface-container-highest text-light-on-surface'
                      }`}
                    >
                      {acc.badgeChar}
                    </span>
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="font-title text-title-md text-light-on-surface truncate">
                        {acc.email}
                      </span>
                      <span className="font-body text-body-sm text-light-on-surface-variant break-words">
                        {acc.description}
                        {acc.imapHost ? ` · ${acc.imapHost}:${acc.imapPort || 993}` : ''}
                        {acc.lastSyncAt ? ` · 上次同步 ${acc.lastSyncAt}` : ''}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-gutter-xs shrink-0 self-end sm:self-auto">
                    {acc.isDefault ? (
                      <span className="px-3 py-1 rounded-full bg-light-secondary-container text-light-on-secondary-container font-label text-label-md whitespace-nowrap">
                        默认发信
                      </span>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onSetDefaultAccount(acc.id)}
                          className="font-label text-label-md text-light-on-surface-variant hover:text-light-on-surface px-3 py-1.5 rounded-full bg-light-surface-container-lowest/80 sm:bg-transparent hover:bg-light-surface-container transition-colors duration-state-change whitespace-nowrap cursor-pointer"
                        >
                          设为默认
                        </button>
                        <button
                          type="button"
                          aria-label={`移除账户 ${acc.email}`}
                          onClick={() => void onDeleteAccount(acc.id)}
                          className="w-9 h-9 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-error-container hover:text-light-on-error-container transition-colors cursor-pointer shrink-0"
                        >
                          <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                            delete_outline
                          </span>
                        </button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>

          {/* Section 2: Contacts Directory Sync & Import */}
          <section
            id="contacts-sync-section"
            className="bg-light-surface-container-lowest rounded-xl p-4 sm:p-gutter-xl shadow-[0_12px_36px_-8px_rgba(35,25,20,0.07)] flex flex-col gap-gutter-md scroll-mt-3 min-w-0"
          >
            <div className="flex flex-col gap-gutter-xs min-w-0">
              <h2 className="font-headline text-headline-md text-light-on-surface">
                通讯录同步与导入
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                同步企业邮箱 / 云端 CardDAV 通讯录，或导入本地 VCF / CSV 联系人文件，同步后自动展示在「联系人」标签与写信收件人补全中。
              </p>
            </div>

            <div className="bg-light-surface-container-low rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="material-symbols-outlined text-title-md text-light-primary shrink-0" aria-hidden="true">
                  contacts
                </span>
                <span className="font-label text-label-md text-light-on-surface tabular-nums">
                  已导入 / 同步通讯录：{directoryContactCount} 位联系人
                </span>
              </div>
              <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                {lastSyncInfo || '尚未通过 CardDAV 同步'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setCardDavError(null);
                  setCardDavSuccess(null);
                  setCardDavOpen(true);
                }}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-gutter-sm rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer"
              >
                <span className="material-symbols-outlined text-title-sm" aria-hidden="true">
                  sync
                </span>
                <span>同步企业通讯录</span>
              </button>

              <button
                type="button"
                disabled={importingFile}
                onClick={() => void handleImportFileClick()}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-title-sm" aria-hidden="true">
                  upload_file
                </span>
                <span>{importingFile ? '导入中...' : '导入 VCF / CSV'}</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('contacts')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full font-label text-label-md text-light-primary hover:bg-light-surface-container-low transition-colors duration-state-change whitespace-nowrap cursor-pointer"
              >
                <span>查看联系人 →</span>
              </button>
            </div>

            {contactSyncToast && (
              <div
                role="status"
                aria-live="polite"
                className="px-3.5 py-2 rounded-lg bg-light-secondary-container/80 text-light-on-secondary-container font-label text-label-sm"
              >
                {contactSyncToast}
              </div>
            )}
          </section>

          {/* Section 3: Default Email Signature */}
          <section
            id="signature-section"
            className="bg-light-surface-container-lowest rounded-xl p-4 sm:p-gutter-xl shadow-[0_12px_36px_-8px_rgba(35,25,20,0.07)] flex flex-col gap-gutter-md scroll-mt-3 min-w-0"
          >
            <div className="flex flex-col gap-gutter-xs">
              <h2 className="font-headline text-headline-md text-light-on-surface">
                默认邮件签名
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                自定义撰写新邮件与回复时自动附带的默认落款。
              </p>
            </div>

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-light-on-surface-variant">
                签名内容
              </span>
              <textarea
                rows={3}
                value={profile.signature}
                onChange={(e) => onUpdateProfile({ signature: e.target.value })}
                className="w-full px-gutter-md py-gutter-sm rounded-lg bg-light-surface-container-low border-0 font-body text-body-md text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none resize-none"
              />
            </label>
          </section>

          {/* Section 4: Security & Encrypted Config Backup */}
          <section
            id="security-section"
            className="bg-light-surface-container-lowest rounded-xl p-4 sm:p-gutter-xl shadow-[0_12px_36px_-8px_rgba(35,25,20,0.07)] flex flex-col gap-gutter-md scroll-mt-3 min-w-0"
          >
            <div className="flex flex-wrap items-center justify-between gap-gutter-md">
              <div className="flex flex-col gap-gutter-xs min-w-0 flex-1">
                <h2 className="font-headline text-headline-md text-light-on-surface">
                  安全与设备管理
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant break-all">
                  {isMobileNative
                    ? '运行环境：素笺 Android 客户端（本地 SQLite 加密存储）'
                    : isNativeClient
                      ? `运行环境：素笺本地客户端（Tauri v2 + SQLite${portableMode ? ' 便携模式' : ''}）${dataDir ? ` · 数据目录：${dataDir}` : ''}`
                      : '运行环境：网页预览模式（安装桌面端或移动端客户端后自动启用本地 SQLite 与加密存储）'}
                </p>
              </div>
            </div>

            <div className="h-px bg-light-surface-container-high" aria-hidden="true" />

            {/* Encrypted Config Backup & Restore Card */}
            <div className="rounded-xl bg-light-surface-container-low/75 border border-light-outline-variant/25 p-4 flex flex-col gap-3">
              <div className="flex flex-col gap-1 min-w-0">
                <div className="flex items-center gap-2">
                  <svg
                    className="w-4.5 h-4.5 text-light-primary shrink-0"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                  <h3 className="font-title text-title-sm font-semibold text-light-on-surface">
                    配置一键加密备份与恢复
                  </h3>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant leading-relaxed">
                  一键加密导出所有邮箱账号与授权码、AI 模型与 API Key、CardDAV 通讯录配置、标签、筛选规则、联系人与偏好设置，跨设备（桌面端 ↔ Android）换机时可一键迁移恢复。不包含历史邮件正文与附件，恢复后同步即可自动拉取邮件。
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                <button
                  type="button"
                  onClick={handleOpenBackupExport}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer linen-touch-compact"
                >
                  <svg
                    className="w-4 h-4 shrink-0"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                  <span>导出加密备份</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenBackupRestore}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-light-surface-container-lowest border border-light-outline-variant/50 text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer linen-touch-compact"
                >
                  <svg
                    className="w-4 h-4 shrink-0"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="17 8 12 3 7 8" />
                    <line x1="12" y1="3" x2="12" y2="15" />
                  </svg>
                  <span>从备份恢复配置</span>
                </button>
              </div>

              {!isNativeClient && (
                <p className="font-body text-label-sm text-light-on-surface-variant/85">
                  当前为网页预览模式，配置加密导出与恢复仅在素笺桌面端或 Android 客户端中可用。
                </p>
              )}
            </div>

            {/* Restrained local encryption privacy statement */}
            <p className="font-body text-label-sm text-light-on-surface-variant leading-relaxed">
              隐私保护说明：你的邮箱授权码、API Key 与 CardDAV 凭据仅在本地 SQLite 中通过设备主密钥加密存储，零云端中转；导出备份时由你自定义的独立口令通过 PBKDF2-HMAC-SHA256 与 AES-256-GCM 二次加密。
            </p>
          </section>
        </div>
      </main>
      </div>

      {/* Edit Profile — Full-Screen Subpage on Mobile APP, Centered Modal on Desktop */}
      <ResponsiveFormSheet
        open={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
        title="编辑个人资料"
        titleId="profile-modal-title"
        subtitle="更新发件人显示名称与个人头像首字，将同步应用至所有发出信件。"
        maxWidthClass="md:max-w-xl"
        footer={
          <div className="flex items-center justify-end gap-gutter-sm">
            <button
              type="button"
              onClick={() => setProfileModalOpen(false)}
              className="hidden md:inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-lg transition-colors duration-state-change cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleSaveProfileModal}
              className="w-full md:w-auto inline-flex items-center justify-center px-gutter-lg py-gutter-sm rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg transition-colors duration-state-change cursor-pointer"
            >
              保存资料
            </button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-variant">
              显示名称
            </span>
            <input
              type="text"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              className="w-full px-gutter-md py-gutter-sm rounded-lg bg-light-surface-container-low border-0 font-body text-body-md text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-variant">
              头像标识首字
            </span>
            <input
              type="text"
              maxLength={2}
              value={initialDraft}
              onChange={(e) => setInitialDraft(e.target.value)}
              className="w-24 px-gutter-md py-gutter-sm rounded-lg bg-light-surface-container-low border-0 font-headline text-title-md text-light-on-surface text-center focus:ring-1 focus:ring-light-primary focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-variant">
              默认发件账户
            </span>
            <input
              type="text"
              value={defaultAccount?.email || profile.primaryEmail}
              readOnly
              className="w-full px-gutter-md py-gutter-sm rounded-lg bg-light-surface-container-low/60 border-0 font-mono text-mono-sm text-light-on-surface-variant focus:outline-none"
            />
          </label>
        </div>
      </ResponsiveFormSheet>

      {/* Add Connected Account — Full-Screen Subpage on Mobile APP, Centered Modal on Desktop */}
      <ResponsiveFormSheet
        open={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
        title="添加关联邮箱"
        titleId="account-modal-title"
        subtitle="连接常用个人或工作邮箱，统一在一个收件箱内收发与管理。"
        maxWidthClass="md:max-w-2xl"
        footer={
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <button
              type="button"
              disabled={testingConn}
              onClick={() => void handleTestAccountModal()}
              className="w-full sm:w-auto inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              {testingConn ? '正在测试连接...' : '测试 IMAP/SMTP 连接'}
            </button>

            <div className="flex items-center gap-gutter-sm sm:ml-auto">
              <button
                type="button"
                onClick={() => setAccountModalOpen(false)}
                className="hidden md:inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-lg transition-colors duration-state-change whitespace-nowrap cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleSaveAccountModal()}
                className="w-full sm:w-auto inline-flex items-center justify-center px-gutter-lg py-gutter-sm rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg transition-colors duration-state-change whitespace-nowrap cursor-pointer"
              >
                加密保存并关联
              </button>
            </div>
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="常用邮箱服务商">
          {PROVIDER_KEYS.map((key) => {
            const p = EMAIL_PROVIDER_PRESETS[key];
            const active = selectedProvider === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => handleSelectProvider(key)}
                className={`px-3.5 py-2 sm:py-gutter-xs rounded-full font-label text-label-md transition-colors duration-state-change cursor-pointer ${
                  active
                    ? 'bg-light-secondary-container text-light-on-secondary-container'
                    : 'bg-light-surface-container-low text-light-on-surface-variant hover:bg-light-surface-container'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-gutter-sm">
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-light-on-surface-variant">
                邮箱地址
              </span>
              <input
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="例如：name@qq.com 或 name@163.com"
                className="w-full px-gutter-md py-gutter-sm rounded-lg bg-light-surface-container-low border-0 font-mono text-mono-sm text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-light-on-surface-variant">
                账户备注名称
              </span>
              <input
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="例如：个人主邮 / 项目组邮箱"
                className="w-full px-gutter-md py-gutter-sm rounded-lg bg-light-surface-container-low border-0 font-body text-body-md text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
              />
            </label>
          </div>

          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-variant">
              授权码 / IMAP 密码
            </span>
            <input
              type="password"
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              placeholder="输入邮箱客户端授权码或应用专用密码"
              className="w-full px-gutter-md py-gutter-sm rounded-lg bg-light-surface-container-low border-0 font-body text-body-md text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-12 gap-2.5 md:gap-gutter-sm bg-light-surface-container-low/70 rounded-xl p-3 md:p-gutter-md">
            <label className="col-span-8 flex flex-col gap-gutter-xs">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                IMAP 服务器
              </span>
              <input
                type="text"
                value={imapHost}
                onChange={(e) => setImapHost(e.target.value)}
                className="w-full px-gutter-sm py-2 sm:py-gutter-xs rounded-lg bg-light-surface-container-lowest border-0 font-mono text-mono-sm text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
              />
            </label>
            <label className="col-span-4 flex flex-col gap-gutter-xs">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                IMAP 端口
              </span>
              <input
                type="text"
                value={imapPort}
                onChange={(e) => setImapPort(e.target.value)}
                className="w-full px-gutter-sm py-2 sm:py-gutter-xs rounded-lg bg-light-surface-container-lowest border-0 font-mono text-mono-sm tabular-nums text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
              />
            </label>
            <label className="col-span-8 flex flex-col gap-gutter-xs">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                SMTP 服务器
              </span>
              <input
                type="text"
                value={smtpHost}
                onChange={(e) => setSmtpHost(e.target.value)}
                className="w-full px-gutter-sm py-2 sm:py-gutter-xs rounded-lg bg-light-surface-container-lowest border-0 font-mono text-mono-sm text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
              />
            </label>
            <label className="col-span-4 flex flex-col gap-gutter-xs">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                SMTP 端口
              </span>
              <input
                type="text"
                value={smtpPort}
                onChange={(e) => setSmtpPort(e.target.value)}
                className="w-full px-gutter-sm py-2 sm:py-gutter-xs rounded-lg bg-light-surface-container-lowest border-0 font-mono text-mono-sm tabular-nums text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
              />
            </label>
          </div>

          {testResult && (
            <p
              className={`font-label text-label-sm ${
                testResult.success ? 'text-light-secondary' : 'text-light-error'
              }`}
            >
              {testResult.message}
            </p>
          )}
        </div>
      </ResponsiveFormSheet>

      {/* CardDAV Enterprise Contacts Sync — Full-Screen Subpage on Mobile APP, Centered Modal on Desktop */}
      <ResponsiveFormSheet
        open={cardDavOpen}
        onClose={() => setCardDavOpen(false)}
        title="同步企业通讯录（CardDAV）"
        titleId="carddav-modal-title"
        subtitle="同步完成后，在写邮件收件人/抄送栏输入中文名或拼音首字母即可即时联想。"
        maxWidthClass="md:max-w-lg"
        footer={
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <button
              type="button"
              onClick={() => {
                setCardDavOpen(false);
                void handleImportFileClick();
              }}
              className="w-full sm:w-auto inline-flex items-center justify-center font-label text-label-md text-light-primary hover:underline cursor-pointer"
            >
              改为导入本地 VCF / CSV
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCardDavOpen(false)}
                className="hidden md:inline-flex items-center justify-center px-4 py-2 rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-md cursor-pointer"
              >
                关闭
              </button>
              <button
                type="submit"
                form="carddav-sync-form"
                disabled={syncingCardDav}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md cursor-pointer disabled:opacity-60"
              >
                <span
                  className={`material-symbols-outlined text-title-sm ${
                    syncingCardDav ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                >
                  sync
                </span>
                <span>{syncingCardDav ? '正在拉取...' : '立即同步'}</span>
              </button>
            </div>
          </div>
        }
      >
        {/* Provider Presets */}
        <div className="flex flex-wrap gap-2">
          {CARDDAV_PRESETS.map((preset) => {
            const active = selectedPresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setSelectedPresetId(preset.id);
                  if (preset.serverUrl) {
                    setServerUrl(preset.serverUrl);
                  }
                }}
                className={`px-3.5 py-2 sm:py-1.5 rounded-full font-label text-label-sm transition-colors duration-state-change cursor-pointer ${
                  active
                    ? 'bg-light-primary text-light-on-primary'
                    : 'bg-light-surface-container-low text-light-on-surface-variant hover:bg-light-surface-container'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <form id="carddav-sync-form" onSubmit={handleCardDavSyncSubmit} className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1">
            <label className="font-label text-label-md text-light-on-surface">
              CardDAV 服务器地址
            </label>
            <input
              type="url"
              required
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              placeholder="https://dav.exmail.qq.com"
              className="w-full px-3.5 py-2.5 rounded-lg bg-light-surface-container-low border border-light-outline-variant/40 font-mono text-mono-sm text-light-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary"
            />
            <span className="font-body text-body-sm text-light-on-surface-variant">
              {activePreset.hint}
            </span>
          </div>

          <label className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg bg-light-surface-container-low/70 cursor-pointer">
            <input
              type="checkbox"
              checked={useDefaultAccount}
              onChange={(e) => setUseDefaultAccount(e.target.checked)}
              className="rounded border-light-outline-variant text-light-primary focus:ring-light-primary shrink-0"
            />
            <span className="font-body text-body-sm text-light-on-surface">
              自动复用当前邮箱账号与授权码
              {defaultAccountEmail ? `（${defaultAccountEmail}）` : ''}
            </span>
          </label>

          {!useDefaultAccount && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label className="font-label text-label-sm text-light-on-surface">
                  邮箱 / 登录账号
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="name@company.com"
                  className="px-3 py-2 rounded-lg bg-light-surface-container-low border border-light-outline-variant/40 font-body text-body-sm text-light-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="font-label text-label-sm text-light-on-surface">
                  客户端专用密码 / 授权码
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={hasStoredPassword ? '已加密保存，留空则沿用' : '输入授权码'}
                  className="px-3 py-2 rounded-lg bg-light-surface-container-low border border-light-outline-variant/40 font-body text-body-sm text-light-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary"
                />
              </div>
            </div>
          )}

          {lastSyncInfo && (
            <p className="font-mono text-mono-sm text-light-on-surface-variant">{lastSyncInfo}</p>
          )}

          {cardDavError && (
            <div className="px-3.5 py-2.5 rounded-lg bg-light-error-container text-light-on-error-container font-body text-body-sm">
              {cardDavError}
            </div>
          )}

          {cardDavSuccess && (
            <div className="px-3.5 py-2.5 rounded-lg bg-light-secondary-container text-light-on-secondary-container font-body text-body-sm">
              {cardDavSuccess}
            </div>
          )}
        </form>
      </ResponsiveFormSheet>

      {/* Export Encrypted Config Backup Sheet */}
      <ResponsiveFormSheet
        open={backupExportOpen}
        onClose={handleCloseBackupExport}
        title="导出加密配置备份"
        titleId="backup-export-modal-title"
        subtitle="使用独立口令加密所有邮箱账号、AI 模型、筛选规则、标签与通讯录，生成跨设备可恢复的 .linenbackup 备份。"
        maxWidthClass="md:max-w-xl"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleCloseBackupExport}
              className="hidden md:inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-lg transition-colors duration-state-change cursor-pointer"
            >
              {exportResult ? '完成' : '取消'}
            </button>
            {isDesktopNative && (
              <button
                type="button"
                disabled={exportingBackup || !isNativeClient}
                onClick={() => void handleExportBackupText()}
                className="inline-flex items-center justify-center px-4 py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change disabled:opacity-50 cursor-pointer linen-touch-compact"
              >
                改用复制加密文本
              </button>
            )}
            <button
              type="submit"
              form="backup-export-form"
              disabled={exportingBackup || !isNativeClient}
              className="w-full md:w-auto inline-flex items-center justify-center px-gutter-lg py-gutter-sm rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg transition-colors duration-state-change disabled:opacity-60 cursor-pointer"
            >
              {exportingBackup
                ? '正在加密打包...'
                : isDesktopNative
                  ? '加密并保存备份文件'
                  : '生成加密备份'}
            </button>
          </div>
        }
      >
        <form
          id="backup-export-form"
          onSubmit={(e) => {
            if (isDesktopNative) {
              void handleExportBackupDesktop(e);
            } else {
              void handleExportBackupText(e);
            }
          }}
          className="flex flex-col gap-4"
        >
          <div className="rounded-xl bg-amber-50/90 border border-amber-300/60 px-3.5 py-2.5 flex items-start gap-2.5">
            <svg
              className="w-4 h-4 text-amber-700 shrink-0 mt-0.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
            <p className="font-body text-body-sm text-amber-950 leading-relaxed">
              请妥善牢记此加密口令。素笺不会上传或保存你的备份口令，一旦遗忘将无法解密找回备份内容。
            </p>
          </div>

          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface">
                设置备份加密口令（至少 {BACKUP_MIN_PASSPHRASE_CHARS} 位）
              </span>
              <div className="relative">
                <input
                  type={showExportPass ? 'text' : 'password'}
                  value={exportPass}
                  onChange={(e) => {
                    setExportPass(e.target.value);
                    setExportError(null);
                  }}
                  autoComplete="new-password"
                  placeholder="建议使用字母、数字或短语组合"
                  className="w-full px-3.5 py-2.5 pr-16 rounded-lg bg-light-surface-container-low border border-light-outline-variant/40 font-body text-body-md text-light-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary"
                />
                <button
                  type="button"
                  onClick={() => setShowExportPass((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded text-label-sm font-label text-light-on-surface-variant hover:text-light-on-surface cursor-pointer linen-touch-compact"
                >
                  {showExportPass ? '隐藏' : '显示'}
                </button>
              </div>
            </label>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface">
                再次确认加密口令
              </span>
              <input
                type={showExportPass ? 'text' : 'password'}
                value={exportPassConfirm}
                onChange={(e) => {
                  setExportPassConfirm(e.target.value);
                  setExportError(null);
                }}
                autoComplete="new-password"
                placeholder="请再次输入相同口令"
                className="w-full px-3.5 py-2.5 rounded-lg bg-light-surface-container-low border border-light-outline-variant/40 font-body text-body-md text-light-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary"
              />
            </label>
          </div>

          {!isNativeClient && (
            <div className="px-3.5 py-2.5 rounded-lg bg-light-surface-container-low text-light-on-surface-variant font-body text-body-sm">
              配置加密备份与恢复仅在素笺桌面端或 Android 客户端中可用。
            </div>
          )}

          {exportError && (
            <div className="px-3.5 py-2.5 rounded-lg bg-light-error-container text-light-on-error-container font-body text-body-sm">
              {exportError}
            </div>
          )}

          {exportResult && (
            <div className="rounded-xl bg-light-secondary-container/75 border border-light-secondary/20 p-3.5 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-label text-label-md font-semibold text-light-on-secondary-container">
                  加密备份已生成：{exportResult.fileName}
                </span>
                <span className="font-mono text-label-sm text-light-on-secondary-container/80">
                  {formatBackupTimestamp(exportResult.createdAt)}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-body text-label-sm text-light-on-secondary-container">
                <span>邮箱账号：{exportResult.counts.accountsCount} 个</span>
                <span>AI 模型：{exportResult.counts.llmProfilesCount} 个</span>
                <span>自定义标签：{exportResult.counts.labelsCount} 个</span>
                <span>筛选规则：{exportResult.counts.filterRulesCount} 条</span>
                {exportResult.counts.smartFoldersCount > 0 && (
                  <span>智能文件夹：{exportResult.counts.smartFoldersCount} 个</span>
                )}
                <span>通讯录联系人：{exportResult.counts.contactsCount} 位</span>
                <span>CardDAV：{exportResult.counts.hasCarddav ? '已包含' : '未配置'}</span>
                <span>
                  偏好设置：
                  {exportResult.counts.hasProfile || exportResult.counts.hasSettings
                    ? '已包含'
                    : '默认'}
                </span>
              </div>

              {exportResult.savedPath && (
                <div className="rounded-lg bg-light-surface-container-lowest/80 px-3 py-2 font-mono text-label-sm text-light-on-surface break-all">
                  保存路径：{exportResult.savedPath}
                </div>
              )}

              {exportResult.content && (
                <div className="flex flex-col gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyBackupText()}
                      className="inline-flex items-center justify-center px-3.5 py-1.5 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md transition-colors cursor-pointer linen-touch-compact"
                    >
                      {copiedBackupText ? '已复制加密备份文本' : '复制加密备份文本'}
                    </button>
                    <button
                      type="button"
                      disabled={savingBackupFile}
                      onClick={() => void handleSaveBackupFile()}
                      className="inline-flex items-center justify-center px-3.5 py-1.5 rounded-full bg-light-surface-container-lowest border border-light-outline-variant/50 text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors disabled:opacity-55 cursor-pointer linen-touch-compact"
                    >
                      {savingBackupFile ? '正在保存...' : '保存 .linenbackup 文件'}
                    </button>
                    {hasAndroidBackupBridge && (
                      <button
                        type="button"
                        disabled={sharingBackupFile}
                        onClick={() => void handleShareBackupFile()}
                        className="inline-flex items-center justify-center px-3.5 py-1.5 rounded-full bg-light-surface-container-lowest border border-light-outline-variant/50 text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors disabled:opacity-55 cursor-pointer linen-touch-compact"
                      >
                        {sharingBackupFile ? '正在调起分享...' : '系统分享备份文件'}
                      </button>
                    )}
                  </div>
                  {exportActionFeedback && (
                    <div className="rounded-lg bg-light-surface-container-lowest/85 px-3 py-2 font-body text-label-sm text-light-on-surface">
                      {exportActionFeedback}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </form>
      </ResponsiveFormSheet>

      {/* Restore Encrypted Config Backup Sheet */}
      <ResponsiveFormSheet
        open={backupRestoreOpen}
        onClose={handleCloseBackupRestore}
        title="从备份恢复配置"
        titleId="backup-restore-modal-title"
        subtitle="选择或粘贴 .linenbackup 加密备份并输入口令，所有凭据将自动使用本机设备密钥重新加密保存。"
        maxWidthClass="md:max-w-xl"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            {restoreSummary ? (
              <>
                <button
                  type="button"
                  onClick={handleCloseBackupRestore}
                  className="px-gutter-md py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-lg transition-colors cursor-pointer"
                >
                  留在设置页
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleCloseBackupRestore();
                    onBackToInbox();
                  }}
                  className="w-full md:w-auto inline-flex items-center justify-center px-gutter-lg py-gutter-sm rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg transition-colors cursor-pointer"
                >
                  返回收件箱
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleCloseBackupRestore}
                  className="hidden md:inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-lg transition-colors cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  form="backup-restore-form"
                  disabled={
                    restoringBackup ||
                    !isNativeClient ||
                    !restoreContent.trim() ||
                    !restorePass
                  }
                  className="w-full md:w-auto inline-flex items-center justify-center px-gutter-lg py-gutter-sm rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg transition-colors disabled:opacity-55 cursor-pointer"
                >
                  {restoringBackup ? '正在验证并恢复...' : '验证口令并恢复配置'}
                </button>
              </>
            )}
          </div>
        }
      >
        {restoreSummary ? (
          <div className="flex flex-col gap-4">
            <div className="rounded-xl bg-light-secondary-container/80 border border-light-secondary/25 p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-title text-title-sm font-semibold text-light-on-secondary-container">
                  配置恢复完成（{restoreSummary.mode === 'replace' ? '覆盖旧配置' : '智能合并'}）
                </span>
                <span className="font-mono text-label-sm text-light-on-secondary-container/80">
                  备份版本 v{restoreSummary.appVersion || '未知'} ·{' '}
                  {formatBackupTimestamp(restoreSummary.createdAt)}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-body text-body-sm text-light-on-secondary-container">
                <span>邮箱账号：{restoreSummary.accountsCount} 个</span>
                <span>AI 模型配置：{restoreSummary.llmProfilesCount} 个</span>
                <span>自定义标签：{restoreSummary.labelsCount} 个</span>
                <span>筛选规则：{restoreSummary.filterRulesCount} 条</span>
                {restoreSummary.smartFoldersCount > 0 && (
                  <span>智能文件夹：{restoreSummary.smartFoldersCount} 个</span>
                )}
                <span>通讯录联系人：{restoreSummary.contactsCount} 位</span>
                <span>CardDAV：{restoreSummary.hasCarddav ? '已恢复' : '未变更'}</span>
                <span>
                  个人资料与偏好：
                  {restoreSummary.restoredProfile || restoreSummary.restoredSettings
                    ? '已恢复'
                    : '保持不变'}
                </span>
              </div>

              <div className="rounded-lg bg-light-surface-container-lowest/85 px-3 py-2 font-body text-body-sm text-light-on-surface">
                已自动载入新配置，返回收件箱点击同步即可拉取最新邮件。
              </div>
            </div>
          </div>
        ) : (
          <form
            id="backup-restore-form"
            onSubmit={(e) => void handleSubmitRestoreBackup(e)}
            className="flex flex-col gap-4"
          >
            {/* Source switcher tabs */}
            <div className="flex items-center gap-2 p-1 rounded-xl bg-light-surface-container-low">
              <button
                type="button"
                onClick={() => {
                  setRestoreSourceTab('file');
                  setRestoreError(null);
                }}
                className={`flex-1 py-2 px-3 rounded-lg font-label text-label-md transition-colors cursor-pointer linen-touch-compact ${
                  restoreSourceTab === 'file'
                    ? 'bg-light-surface-container-lowest text-light-on-surface shadow-xs font-semibold'
                    : 'text-light-on-surface-variant hover:text-light-on-surface'
                }`}
              >
                选择备份文件
              </button>
              <button
                type="button"
                onClick={() => {
                  setRestoreSourceTab('paste');
                  setRestoreError(null);
                }}
                className={`flex-1 py-2 px-3 rounded-lg font-label text-label-md transition-colors cursor-pointer linen-touch-compact ${
                  restoreSourceTab === 'paste'
                    ? 'bg-light-surface-container-lowest text-light-on-surface shadow-xs font-semibold'
                    : 'text-light-on-surface-variant hover:text-light-on-surface'
                }`}
              >
                粘贴加密文本
              </button>
            </div>

            {restoreSourceTab === 'file' ? (
              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  disabled={pickingBackupFile || restoringBackup}
                  onClick={() => void handlePickBackupFileClick()}
                  className="w-full py-3.5 px-4 rounded-xl border border-dashed border-light-outline-variant/70 bg-light-surface-container-low/60 hover:bg-light-surface-container-low text-light-on-surface font-label text-label-md flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <svg
                    className="w-4.5 h-4.5 text-light-primary shrink-0"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                  </svg>
                  <span>
                    {pickingBackupFile
                      ? '正在读取文件...'
                      : restoreFileName
                        ? '重新选择 .linenbackup 备份文件'
                        : '选择 .linenbackup 备份文件'}
                  </span>
                </button>

                {restoreFileName && restoreMeta && (
                  <div className="rounded-xl bg-light-secondary-container/60 border border-light-secondary/20 px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="font-label text-label-md text-light-on-secondary-container truncate">
                        已校验：{restoreFileName}
                      </span>
                      <span className="font-mono text-label-sm text-light-on-secondary-container/80">
                        导出时间：{formatBackupTimestamp(restoreMeta.createdAt)} · 客户端版本 v
                        {restoreMeta.appVersion || '未知'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setRestoreFileName('');
                        setRestoreContent('');
                        setRestoreMeta(null);
                      }}
                      className="text-label-sm font-label text-light-on-secondary-container/80 hover:text-light-on-secondary-container shrink-0 cursor-pointer linen-touch-compact"
                    >
                      清除
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <textarea
                  rows={5}
                  value={restoreContent}
                  onChange={(e) => handleRestorePasteChange(e.target.value)}
                  placeholder='请粘贴完整的 .linenbackup 加密文本（以 {"app":"LinenMail",...} 开头）'
                  className="w-full px-3.5 py-2.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 font-mono text-label-sm text-light-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary resize-y"
                />
                {restoreContent.trim() && restoreMeta && (
                  <div className="rounded-lg bg-light-secondary-container/60 px-3 py-1.5 font-mono text-label-sm text-light-on-secondary-container">
                    信封格式有效 · 导出时间：{formatBackupTimestamp(restoreMeta.createdAt)} · 版本 v
                    {restoreMeta.appVersion || '未知'}
                  </div>
                )}
                {restoreContent.trim() && !restoreMeta && (
                  <div className="rounded-lg bg-amber-50 px-3 py-1.5 font-body text-label-sm text-amber-900">
                    {inspectClientBackupEnvelope(restoreContent).error || '备份文本格式不完整'}
                  </div>
                )}
              </div>
            )}

            {/* Merge vs Replace Strategy */}
            <div className="flex flex-col gap-2">
              <span className="font-label text-label-md text-light-on-surface">恢复策略</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setRestoreMode('merge')}
                  className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                    restoreMode === 'merge'
                      ? 'bg-light-primary-container/25 border-light-primary text-light-on-surface'
                      : 'bg-light-surface-container-low/60 border-light-outline-variant/40 text-light-on-surface-variant hover:bg-light-surface-container-low'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-label-md font-semibold text-light-on-surface">
                      智能合并（推荐）
                    </span>
                    <span
                      className={`w-3.5 h-3.5 rounded-full border-2 ${
                        restoreMode === 'merge'
                          ? 'border-light-primary bg-light-primary'
                          : 'border-light-outline-variant'
                      }`}
                    />
                  </div>
                  <p className="mt-1 font-body text-label-sm text-light-on-surface-variant leading-relaxed">
                    保留本机已有账号与同步进度，按邮箱更新或新增配置，合并规则与通讯录。
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setRestoreMode('replace')}
                  className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                    restoreMode === 'replace'
                      ? 'bg-light-primary-container/25 border-light-primary text-light-on-surface'
                      : 'bg-light-surface-container-low/60 border-light-outline-variant/40 text-light-on-surface-variant hover:bg-light-surface-container-low'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-label-md font-semibold text-light-on-surface">
                      覆盖旧配置
                    </span>
                    <span
                      className={`w-3.5 h-3.5 rounded-full border-2 ${
                        restoreMode === 'replace'
                          ? 'border-light-primary bg-light-primary'
                          : 'border-light-outline-variant'
                      }`}
                    />
                  </div>
                  <p className="mt-1 font-body text-label-sm text-light-on-surface-variant leading-relaxed">
                    用备份配置替换当前账号、AI 与规则，但绝不删除本地已缓存的历史邮件与附件。
                  </p>
                </button>
              </div>
            </div>

            {/* Passphrase input */}
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface">
                备份解密口令
              </span>
              <div className="relative">
                <input
                  type={showRestorePass ? 'text' : 'password'}
                  value={restorePass}
                  onChange={(e) => {
                    setRestorePass(e.target.value);
                    setRestoreError(null);
                  }}
                  autoComplete="current-password"
                  placeholder="请输入导出此备份时设置的加密口令"
                  className="w-full px-3.5 py-2.5 pr-16 rounded-lg bg-light-surface-container-low border border-light-outline-variant/40 font-body text-body-md text-light-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary"
                />
                <button
                  type="button"
                  onClick={() => setShowRestorePass((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded text-label-sm font-label text-light-on-surface-variant hover:text-light-on-surface cursor-pointer linen-touch-compact"
                >
                  {showRestorePass ? '隐藏' : '显示'}
                </button>
              </div>
            </label>

            {!isNativeClient && (
              <div className="px-3.5 py-2.5 rounded-lg bg-light-surface-container-low text-light-on-surface-variant font-body text-body-sm">
                配置恢复仅在素笺桌面端或 Android 客户端中可用。
              </div>
            )}

            {restoreError && (
              <div className="px-3.5 py-2.5 rounded-lg bg-light-error-container text-light-on-error-container font-body text-body-sm">
                {restoreError}
              </div>
            )}
          </form>
        )}
      </ResponsiveFormSheet>
      </div>
    </div>
  );
};
