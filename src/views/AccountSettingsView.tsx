import React, { useEffect, useRef, useState } from 'react';
import { DesktopSubpageHeader } from '../components/DesktopSubpageHeader';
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
import {
  applySignatureMarkdownAction,
  getAccountSignatureRaw,
  normalizeSignatureAccountKey,
  renderSignatureToReactNodes,
  SignatureMarkdownAction,
} from '../utils/signatureMarkdown';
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

function evaluateDesktopPassphraseStrength(pass: string): {
  level: 0 | 1 | 2 | 3;
  label: string;
  textClass: string;
  barClass: string;
} {
  if (!pass) {
    return {
      level: 0,
      label: '至少 6 位口令',
      textClass: 'text-light-on-surface-variant',
      barClass: 'bg-light-outline-variant/40',
    };
  }
  const len = Array.from(pass).length;
  if (len < BACKUP_MIN_PASSPHRASE_CHARS) {
    return {
      level: 1,
      label: '口令过短',
      textClass: 'text-light-error',
      barClass: 'bg-light-error',
    };
  }
  let kinds = 0;
  if (/[a-z]/.test(pass)) kinds += 1;
  if (/[A-Z]/.test(pass)) kinds += 1;
  if (/\d/.test(pass)) kinds += 1;
  if (/[^A-Za-z0-9]/.test(pass)) kinds += 1;
  if (len >= 12 && kinds >= 3) {
    return {
      level: 3,
      label: '强口令',
      textClass: 'text-light-secondary',
      barClass: 'bg-light-secondary',
    };
  }
  if (len >= 8 && kinds >= 2) {
    return {
      level: 2,
      label: '中等强度',
      textClass: 'text-amber-700',
      barClass: 'bg-amber-500',
    };
  }
  return {
    level: 1,
    label: '建议增加长度与字符种类',
    textClass: 'text-light-primary',
    barClass: 'bg-light-primary',
  };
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

  // Per-account signature editor state
  const [selectedSignatureScope, setSelectedSignatureScope] = useState<string>('default');
  const signatureTextareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (selectedSignatureScope === 'default') return;
    const exists = accounts.some(
      (acc) => normalizeSignatureAccountKey(acc.email) === selectedSignatureScope
    );
    if (!exists) {
      setSelectedSignatureScope('default');
    }
  }, [accounts, selectedSignatureScope]);

  // Add Account Modal
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [showDesktopAdvancedMail, setShowDesktopAdvancedMail] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);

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
    setShowNewPass(false);
    setShowDesktopAdvancedMail(false);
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

      {/* Desktop >= md Layout (Stitch Unified Warm-Paper Shell — Zero Text Pills) */}
      <div className="hidden md:flex md:flex-col flex-1 min-h-0 w-full overflow-hidden bg-light-surface">
        {/* Seamless Warm-Paper Top Bar (shared across desktop subpages, pixel-aligned with AppHeader) */}
        <DesktopSubpageHeader
          activeRoute="account"
          profile={profile}
          onBackToInbox={onBackToInbox}
          onNavigate={onNavigate}
        />

        {/* Main 2-Column Account & Sync Center (Left 220px Warm-Paper Directory + Centered 780px White Card Stream) */}
        <div className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-clip linen-scroll">
          <main className="w-full max-w-[1140px] mx-auto min-w-0 flex items-start gap-8 px-6 py-6 pb-12">
            {/* Left 220px Single-Layer Warm-Paper Directory */}
            <aside className="w-[220px] shrink-0 sticky top-6 flex flex-col gap-4">
              {/* Compact Identity Block */}
              <div className="px-2 flex flex-col gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-full bg-light-primary-container text-light-on-primary-container flex items-center justify-center font-headline text-title-lg shrink-0 select-none">
                    {profile.initial}
                  </div>
                  <div className="flex flex-col min-w-0 flex-1">
                    <h2 className="font-headline text-title-md font-semibold text-light-on-surface truncate">
                      {profile.name}
                    </h2>
                    <p className="font-mono text-[11px] text-light-on-surface-variant truncate">
                      {defaultAccount?.email || profile.primaryEmail}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setNameDraft(profile.name);
                    setInitialDraft(profile.initial);
                    setProfileModalOpen(true);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg bg-light-surface-container-low/90 border border-light-outline-variant/35 text-light-on-surface hover:bg-light-surface-container font-label text-label-sm transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    edit
                  </span>
                  <span>编辑个人资料</span>
                </button>
              </div>

              <div className="h-px bg-light-outline-variant/30 mx-2" aria-hidden="true" />

              {/* Single-Layer Anchor Navigation */}
              <nav aria-label="账户与同步目录" className="flex flex-col gap-1">
                <span className="px-3 pb-1 font-label text-[11px] font-semibold tracking-wider text-light-on-surface-variant/80">
                  账户与跨端同步
                </span>
                {[
                  { id: 'accounts-section', icon: 'alternate_email', label: '关联邮箱账户' },
                  { id: 'contacts-sync-section', icon: 'contacts', label: '通讯录同步与导入' },
                  { id: 'backup-sync-section', icon: 'encrypted', label: '跨端加密备份' },
                  { id: 'signature-section', icon: 'draw', label: '发信落款签名' },
                  { id: 'security-section', icon: 'shield', label: '本地安全与数据' },
                ].map((item) => {
                  const active = activeNav === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => scrollToSection(item.id)}
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-lg font-label text-label-md transition-colors duration-state-change text-left cursor-pointer ${
                        active
                          ? 'bg-light-surface-container-low text-light-primary font-semibold'
                          : 'text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low/65'
                      }`}
                    >
                      <span
                        className={`material-symbols-outlined text-[18px] shrink-0 ${
                          active ? 'text-light-primary material-symbols-filled' : ''
                        }`}
                        aria-hidden="true"
                      >
                        {item.icon}
                      </span>
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}

                <div className="h-px bg-light-outline-variant/30 my-2 mx-2" aria-hidden="true" />

                <button
                  type="button"
                  onClick={() => onNavigate('onboarding')}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg font-label text-label-md text-light-primary hover:bg-light-surface-container-low/75 transition-colors duration-state-change text-left cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px] shrink-0" aria-hidden="true">
                    cable
                  </span>
                  <span className="truncate">邮箱初始化连接向导</span>
                </button>
              </nav>
            </aside>

            {/* Right Centered Max-780px Pure White 16px Card Stream */}
            <div className="flex-1 min-w-0">
              <div className="w-full max-w-[780px] mx-auto flex flex-col gap-5 pb-10">
                {/* Card 1: Connected Email Accounts */}
                <section
                  id="accounts-section"
                  className="bg-light-surface-container-lowest rounded-2xl border border-light-outline-variant/30 shadow-[0_6px_24px_-10px_rgba(35,25,20,0.06)] p-6 flex flex-col gap-4 scroll-mt-6 min-w-0"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex flex-col gap-1 min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h2 className="font-headline text-title-lg font-semibold text-light-on-surface">
                          关联邮箱账户
                        </h2>
                        <span className="px-2 py-0.5 rounded-md bg-light-surface-container-low font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                          {accounts.length} 个账户
                        </span>
                      </div>
                      <p className="font-body text-body-sm text-light-on-surface-variant">
                        在一个收件箱内统一收发多个个人或企业邮箱地址的往来信件。
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label="添加关联邮箱"
                      title="添加关联邮箱"
                      onClick={() => {
                        setShowDesktopAdvancedMail(false);
                        setAccountModalOpen(true);
                      }}
                      className="w-8 h-8 rounded-lg bg-light-surface-container-low text-light-primary hover:bg-light-surface-container inline-flex items-center justify-center transition-colors duration-state-change shrink-0 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                        add
                      </span>
                    </button>
                  </div>

                  <ul className="flex flex-col divide-y divide-light-outline-variant/25 rounded-xl border border-light-outline-variant/25 bg-light-surface-container-low/35 overflow-hidden min-w-0">
                    {accounts.map((acc) => (
                      <li
                        key={acc.id}
                        className="flex items-center justify-between gap-4 px-4 py-3.5 hover:bg-light-surface-container-low/60 transition-colors min-w-0"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <span
                            className={`w-9 h-9 rounded-full flex items-center justify-center font-label text-label-md shrink-0 ${
                              acc.isDefault
                                ? 'bg-light-primary text-light-on-primary'
                                : 'bg-light-surface-container-highest text-light-on-surface'
                            }`}
                          >
                            {acc.badgeChar}
                          </span>
                          <div className="flex flex-col min-w-0 flex-1">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-2 h-2 rounded-full bg-light-secondary shrink-0"
                                title="已连接"
                                aria-hidden="true"
                              />
                              <span className="font-title text-title-sm font-semibold text-light-on-surface truncate">
                                {acc.email}
                              </span>
                              {acc.isDefault && (
                                <span className="px-1.5 py-0.5 rounded-md bg-light-secondary-container/75 text-light-on-secondary-container font-label text-[11px] font-medium shrink-0">
                                  默认
                                </span>
                              )}
                            </div>
                            <span className="font-body text-label-sm text-light-on-surface-variant truncate mt-0.5">
                              {acc.description}
                              {acc.imapHost ? ` · ${acc.imapHost}:${acc.imapPort || 993}` : ''}
                              {acc.lastSyncAt ? ` · 上次同步 ${acc.lastSyncAt}` : ''}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {!acc.isDefault && (
                            <>
                              <button
                                type="button"
                                onClick={() => onSetDefaultAccount(acc.id)}
                                className="px-2.5 py-1.5 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant/35 text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container font-label text-label-sm transition-colors duration-state-change whitespace-nowrap cursor-pointer"
                              >
                                设为默认
                              </button>
                              <button
                                type="button"
                                aria-label={`移除账户 ${acc.email}`}
                                title={`移除账户 ${acc.email}`}
                                onClick={() => void onDeleteAccount(acc.id)}
                                className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-error-container hover:text-light-on-error-container transition-colors cursor-pointer shrink-0"
                              >
                                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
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

                {/* Card 2: Contacts Directory Sync & Import */}
                <section
                  id="contacts-sync-section"
                  className="bg-light-surface-container-lowest rounded-2xl border border-light-outline-variant/30 shadow-[0_6px_24px_-10px_rgba(35,25,20,0.06)] p-6 flex flex-col gap-4 scroll-mt-6 min-w-0"
                >
                  <div className="flex flex-col gap-1 min-w-0">
                    <h2 className="font-headline text-title-lg font-semibold text-light-on-surface">
                      通讯录同步与导入
                    </h2>
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      同步企业邮箱或云端 CardDAV 通讯录，或导入本地 VCF / CSV 联系人文件，自动支持写信收件人中文与拼音首字母联想。
                    </p>
                  </div>

                  <div className="bg-light-surface-container-low/70 border border-light-outline-variant/25 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="material-symbols-outlined text-[18px] text-light-primary shrink-0" aria-hidden="true">
                        contacts
                      </span>
                      <span className="font-label text-label-md text-light-on-surface tabular-nums">
                        已导入 / 同步通讯录：{directoryContactCount} 位联系人
                      </span>
                    </div>
                    <span className="font-mono text-label-sm text-light-on-surface-variant tabular-nums">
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
                      className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        sync
                      </span>
                      <span>同步企业通讯录</span>
                    </button>

                    <button
                      type="button"
                      disabled={importingFile}
                      onClick={() => void handleImportFileClick()}
                      className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer disabled:opacity-60"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        upload_file
                      </span>
                      <span>{importingFile ? '导入中...' : '导入 VCF / CSV'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onNavigate('contacts')}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-lg font-label text-label-md text-light-primary hover:bg-light-surface-container-low transition-colors duration-state-change whitespace-nowrap cursor-pointer ml-auto"
                    >
                      <span>查看联系人 →</span>
                    </button>
                  </div>

                  {contactSyncToast && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="px-3.5 py-2.5 rounded-xl bg-light-secondary-container/70 text-light-on-secondary-container font-label text-label-sm"
                    >
                      {contactSyncToast}
                    </div>
                  )}
                </section>

                {/* Card 3: Cross-Device Encrypted Config Backup (.linenbackup) */}
                <section
                  id="backup-sync-section"
                  className="bg-light-surface-container-lowest rounded-2xl border border-light-outline-variant/30 shadow-[0_6px_24px_-10px_rgba(35,25,20,0.06)] p-6 flex flex-col gap-4 scroll-mt-6 min-w-0"
                >
                  <div className="flex flex-col gap-1 min-w-0">
                    <h2 className="font-headline text-title-lg font-semibold text-light-on-surface">
                      跨端加密配置备份
                    </h2>
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      在桌面端与 Android / 鸿蒙移动端之间零云端中转迁移全部账号授权码、AI 模型、标签、规则与通讯录。
                    </p>
                  </div>

                  {/* Teal AES-256-GCM Info Card + 6px Stat Badges */}
                  <div className="rounded-xl bg-light-secondary-container/45 border border-light-secondary/20 p-4 flex flex-col gap-3">
                    <div className="flex items-start gap-3">
                      <div className="w-9 h-9 rounded-lg bg-light-surface-container-lowest/90 text-light-secondary flex items-center justify-center shrink-0">
                        <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                          encrypted
                        </span>
                      </div>
                      <div className="flex flex-col gap-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-title text-title-sm font-semibold text-light-on-secondary-container">
                            AES-256-GCM 本地端到端加密信封
                          </span>
                          <span className="px-1.5 py-0.5 rounded-md bg-light-surface-container-lowest/85 font-mono text-[11px] text-light-secondary">
                            .linenbackup
                          </span>
                        </div>
                        <p className="font-body text-label-sm text-light-on-secondary-container/85 leading-relaxed">
                          使用你自定义的独立口令通过 PBKDF2-HMAC-SHA256 派生密钥加密，不包含历史邮件正文与附件，换机恢复后同步即可自动拉取邮件。
                        </p>
                      </div>
                    </div>

                    {/* 6px Micro Stat Badges */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="px-2 py-0.5 rounded-md bg-light-surface-container-lowest/85 border border-light-secondary/15 font-mono text-[11px] text-light-on-secondary-container tabular-nums">
                        {accounts.length} 邮箱
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-light-surface-container-lowest/85 border border-light-secondary/15 font-mono text-[11px] text-light-on-secondary-container tabular-nums">
                        {llmProfilesCount} AI 模型
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-light-surface-container-lowest/85 border border-light-secondary/15 font-mono text-[11px] text-light-on-secondary-container tabular-nums">
                        {labelsCount} 标签
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-light-surface-container-lowest/85 border border-light-secondary/15 font-mono text-[11px] text-light-on-secondary-container tabular-nums">
                        {filterRulesCount} 规则
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-light-surface-container-lowest/85 border border-light-secondary/15 font-mono text-[11px] text-light-on-secondary-container tabular-nums">
                        {directoryContactCount} 联系人
                      </span>
                    </div>
                  </div>

                  {/* 12px Primary & Secondary Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleOpenBackupExport}
                      className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        download
                      </span>
                      <span>导出加密备份</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenBackupRestore}
                      className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        upload
                      </span>
                      <span>从备份恢复配置</span>
                    </button>
                  </div>

                  {!isNativeClient && (
                    <p className="font-body text-label-sm text-light-on-surface-variant">
                      当前为网页预览模式，配置加密导出与恢复仅在素笺桌面端或 Android 客户端中可用。
                    </p>
                  )}
                </section>

                {/* Card 4: Default & Per-Account Email Signature */}
                {(() => {
                  const activeSigAccount =
                    selectedSignatureScope === 'default'
                      ? null
                      : accounts.find(
                          (acc) => normalizeSignatureAccountKey(acc.email) === selectedSignatureScope
                        ) || null;
                  const currentRawSignature = activeSigAccount
                    ? getAccountSignatureRaw(profile, activeSigAccount)
                    : profile.signature || '';
                  const isAccountUsingDefaultFallback =
                    Boolean(activeSigAccount) && currentRawSignature.trim().length === 0;
                  const effectivePreviewText = isAccountUsingDefaultFallback
                    ? profile.signature || ''
                    : currentRawSignature;

                  const updateActiveSignature = (nextValue: string) => {
                    if (!activeSigAccount) {
                      onUpdateProfile({ signature: nextValue });
                      return;
                    }
                    const emailKey = normalizeSignatureAccountKey(activeSigAccount.email);
                    const nextMap: Record<string, string> = {
                      ...(profile.accountSignatures || {}),
                    };
                    if (activeSigAccount.id && activeSigAccount.id !== emailKey) {
                      delete nextMap[activeSigAccount.id];
                    }
                    for (const key of Object.keys(nextMap)) {
                      if (key !== emailKey && key.trim().toLowerCase() === emailKey) {
                        delete nextMap[key];
                      }
                    }
                    if (nextValue.length === 0) {
                      delete nextMap[emailKey];
                    } else {
                      nextMap[emailKey] = nextValue;
                    }
                    onUpdateProfile({ accountSignatures: nextMap });
                  };

                  const handleQuickSyntax = (action: SignatureMarkdownAction) => {
                    const res = applySignatureMarkdownAction(
                      signatureTextareaRef.current,
                      currentRawSignature,
                      action
                    );
                    updateActiveSignature(res.nextValue);
                    window.requestAnimationFrame(() => {
                      const el = signatureTextareaRef.current;
                      if (!el) return;
                      el.focus();
                      try {
                        el.setSelectionRange(res.selectionStart, res.selectionEnd);
                      } catch {
                        // Ignore selection range errors
                      }
                    });
                  };

                  return (
                    <section
                      id="signature-section"
                      className="bg-light-surface-container-lowest rounded-2xl border border-light-outline-variant/30 shadow-[0_6px_24px_-10px_rgba(35,25,20,0.06)] p-6 flex flex-col gap-3.5 scroll-mt-6 min-w-0"
                    >
                      <div className="flex flex-col gap-1">
                        <h2 className="font-headline text-title-lg font-semibold text-light-on-surface">
                          发信落款签名
                        </h2>
                        <p className="font-body text-body-sm text-light-on-surface-variant">
                          支持为每个邮箱账户设置专属落款（留空自动沿用全局默认），支持轻量 Markdown 排版，修改后实时保存。
                        </p>
                      </div>

                      {/* Scope Switcher Bar (Global Default + Connected Accounts) */}
                      <div
                        role="tablist"
                        aria-label="选择签名作用域"
                        className="flex flex-wrap items-center gap-1.5"
                      >
                        <button
                          type="button"
                          role="tab"
                          aria-selected={selectedSignatureScope === 'default'}
                          onClick={() => setSelectedSignatureScope('default')}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-label text-label-sm transition-colors cursor-pointer ${
                            selectedSignatureScope === 'default'
                              ? 'bg-light-primary text-light-on-primary font-semibold'
                              : 'bg-light-surface-container-low text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface'
                          }`}
                        >
                          <span>全局默认</span>
                        </button>
                        {accounts.map((acc) => {
                          const emailKey = normalizeSignatureAccountKey(acc.email);
                          const isSelected = selectedSignatureScope === emailKey;
                          const hasOverride = getAccountSignatureRaw(profile, acc).trim().length > 0;
                          return (
                            <button
                              key={acc.id}
                              type="button"
                              role="tab"
                              aria-selected={isSelected}
                              title={acc.email}
                              onClick={() => setSelectedSignatureScope(emailKey)}
                              className={`inline-flex items-center gap-1.5 max-w-[240px] px-3 py-1.5 rounded-lg font-label text-label-sm transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-light-primary text-light-on-primary font-semibold'
                                  : 'bg-light-surface-container-low text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface'
                              }`}
                            >
                              <span className="truncate">{acc.email}</span>
                              {hasOverride && (
                                <span
                                  aria-label="已配置专属签名"
                                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                    isSelected ? 'bg-light-on-primary' : 'bg-light-secondary'
                                  }`}
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {/* Account Override Status & Quick Actions */}
                      {activeSigAccount && (
                        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-light-surface-container-low/70 border border-light-outline-variant/25">
                          <span className="font-body text-label-sm text-light-on-surface-variant">
                            {isAccountUsingDefaultFallback
                              ? '当前留空，发信时自动使用全局默认签名'
                              : `已为 ${activeSigAccount.email} 启用专属签名`}
                          </span>
                          {isAccountUsingDefaultFallback ? (
                            profile.signature.trim().length > 0 && (
                              <button
                                type="button"
                                onClick={() => updateActiveSignature(profile.signature)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant/35 hover:border-light-primary/50 text-light-primary font-label text-label-sm transition-colors cursor-pointer"
                              >
                                <span
                                  className="material-symbols-outlined text-[15px]! shrink-0"
                                  aria-hidden="true"
                                >
                                  content_copy
                                </span>
                                <span>复制默认签名作为模板</span>
                              </button>
                            )
                          ) : (
                            <button
                              type="button"
                              onClick={() => updateActiveSignature('')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant/35 hover:border-light-error/50 text-light-on-surface-variant hover:text-light-error font-label text-label-sm transition-colors cursor-pointer"
                            >
                              <span
                                className="material-symbols-outlined text-[15px]! shrink-0"
                                aria-hidden="true"
                              >
                                restart_alt
                              </span>
                              <span>恢复跟随默认</span>
                            </button>
                          )}
                        </div>
                      )}

                      {/* Quick Markdown Toolbar & Textarea */}
                      <div className="flex flex-col gap-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleQuickSyntax('bold')}
                              title="加粗 (**文字**)"
                              aria-label="插入加粗语法"
                              className="inline-flex items-center justify-center h-7 min-w-[28px] px-2 rounded-lg bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface font-bold text-[12px] transition-colors cursor-pointer"
                            >
                              B
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQuickSyntax('italic')}
                              title="斜体 (*文字*)"
                              aria-label="插入斜体语法"
                              className="inline-flex items-center justify-center h-7 min-w-[28px] px-2 rounded-lg bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface italic font-serif text-[13px] transition-colors cursor-pointer"
                            >
                              I
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQuickSyntax('link')}
                              title="插入链接 ([文字](https://))"
                              aria-label="插入链接语法"
                              className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface transition-colors cursor-pointer"
                            >
                              <span
                                className="material-symbols-outlined text-[16px]! shrink-0"
                                aria-hidden="true"
                              >
                                link
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQuickSyntax('hr')}
                              title="插入分割线 (---)"
                              aria-label="插入分割线语法"
                              className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface transition-colors cursor-pointer"
                            >
                              <span
                                className="material-symbols-outlined text-[16px]! shrink-0"
                                aria-hidden="true"
                              >
                                horizontal_rule
                              </span>
                            </button>
                          </div>
                          <span className="font-body text-[11.5px] text-light-on-surface-variant/80">
                            支持 **加粗**、*斜体*、[文字](链接)、--- 分割线
                          </span>
                        </div>

                        <textarea
                          ref={signatureTextareaRef}
                          rows={4}
                          aria-label={
                            activeSigAccount
                              ? `${activeSigAccount.email} 专属签名内容`
                              : '全局默认签名内容'
                          }
                          value={currentRawSignature}
                          onChange={(e) => updateActiveSignature(e.target.value)}
                          placeholder={
                            activeSigAccount
                              ? '留空将自动使用全局默认签名；输入内容即可启用该账户专属落款…'
                              : '例如：\n**林墨** · *产品设计*\n---\n[官网](https://example.com)'
                          }
                          className="w-full px-3.5 py-2.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant/35 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant/65 focus:ring-1 focus:ring-light-primary focus:border-light-primary focus:outline-none resize-none leading-relaxed"
                        />
                      </div>

                      {/* Real-time Warm-Paper Signature Preview */}
                      <div className="flex flex-col gap-1.5">
                        <span className="font-label text-[11.5px] text-light-on-surface-variant/85">
                          {isAccountUsingDefaultFallback
                            ? '当前预览：跟随全局默认签名'
                            : '实时落款预览'}
                        </span>
                        <div className="rounded-xl bg-light-surface-container-low/55 border border-light-outline-variant/25 border-l-[3px] border-l-light-primary/55 px-3.5 py-2.5 font-body text-body-sm text-light-on-surface-variant min-h-[48px]">
                          {effectivePreviewText.trim() ? (
                            renderSignatureToReactNodes(effectivePreviewText)
                          ) : (
                            <span className="italic text-light-on-surface-variant/65">
                              暂无落款内容
                            </span>
                          )}
                        </div>
                      </div>
                    </section>
                  );
                })()}

                {/* Card 5: Local Security & Data Directory */}
                <section
                  id="security-section"
                  className="bg-light-surface-container-lowest rounded-2xl border border-light-outline-variant/30 shadow-[0_6px_24px_-10px_rgba(35,25,20,0.06)] p-6 flex flex-col gap-3.5 scroll-mt-6 min-w-0"
                >
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="font-headline text-title-lg font-semibold text-light-on-surface">
                      本地安全与数据存储
                    </h2>
                    <span className="px-2 py-0.5 rounded-md bg-light-surface-container-low font-mono text-[11px] text-light-secondary">
                      {isDesktopNative
                        ? portableMode
                          ? '桌面便携模式'
                          : '本地 SQLite 加密'
                        : isMobileNative
                          ? '移动端本地加密'
                          : '网页预览模式'}
                    </span>
                  </div>

                  <div className="rounded-xl bg-light-surface-container-low/65 border border-light-outline-variant/25 px-4 py-3 flex flex-col gap-1.5">
                    <p className="font-body text-body-sm text-light-on-surface break-all">
                      {isMobileNative
                        ? '运行环境：素笺 Android 客户端（本地 SQLite 加密存储）'
                        : isNativeClient
                          ? `运行环境：素笺桌面客户端（Tauri v2 + SQLite${portableMode ? ' 便携模式' : ''}）`
                          : '运行环境：网页预览模式（安装桌面端或移动端客户端后自动启用本地 SQLite 与加密存储）'}
                    </p>
                    {isNativeClient && dataDir && (
                      <p className="font-mono text-label-sm text-light-on-surface-variant break-all">
                        数据目录：{dataDir}
                      </p>
                    )}
                  </div>

                  <p className="font-body text-label-sm text-light-on-surface-variant leading-relaxed">
                    隐私保护说明：你的邮箱授权码、API Key 与 CardDAV 凭据仅在本地 SQLite 中通过设备主密钥加密存储，零云端中转；导出备份时由你自定义的独立口令通过 PBKDF2-HMAC-SHA256 与 AES-256-GCM 二次加密。
                  </p>
                </section>
              </div>
            </div>
          </main>
        </div>
      </div>

      {/* Edit Profile — Full-Screen Subpage on Mobile APP, Centered Modal on Desktop */}
      <ResponsiveFormSheet
        open={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
        title="编辑个人资料"
        titleId="profile-modal-title"
        subtitle="更新发件人显示名称与个人头像首字，将同步应用至所有发出信件。"
        maxWidthClass="md:max-w-[460px]"
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <button
              type="button"
              onClick={() => setProfileModalOpen(false)}
              className="hidden md:inline-flex items-center justify-center h-10 px-4 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleSaveProfileModal}
              className="w-full md:w-auto inline-flex items-center justify-center h-10 px-5 rounded-xl bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md transition-colors duration-state-change cursor-pointer"
            >
              保存资料
            </button>
          </div>
        }
      >
        <div className="flex flex-col gap-3.5">
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-md text-light-on-surface-variant">
              显示名称
            </span>
            <input
              type="text"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-light-surface-container-low border border-light-outline-variant/35 font-body text-body-md text-light-on-surface focus:ring-1 focus:ring-light-primary focus:border-light-primary focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-md text-light-on-surface-variant">
              头像标识首字
            </span>
            <input
              type="text"
              maxLength={2}
              value={initialDraft}
              onChange={(e) => setInitialDraft(e.target.value)}
              className="w-24 px-3.5 py-2.5 rounded-lg bg-light-surface-container-low border border-light-outline-variant/35 font-headline text-title-md text-light-on-surface text-center focus:ring-1 focus:ring-light-primary focus:border-light-primary focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-md text-light-on-surface-variant">
              默认发件账户
            </span>
            <input
              type="text"
              value={defaultAccount?.email || profile.primaryEmail}
              readOnly
              className="w-full px-3.5 py-2.5 rounded-lg bg-light-surface-container-low/60 border border-light-outline-variant/25 font-mono text-mono-sm text-light-on-surface-variant focus:outline-none"
            />
          </label>
        </div>
      </ResponsiveFormSheet>

      {/* Add Connected Account — Full-Screen Subpage on Mobile APP, Centered Modal on Desktop (Screen 10) */}
      <ResponsiveFormSheet
        open={accountModalOpen}
        onClose={handleCloseAccountModal}
        title="添加关联邮箱账户"
        titleId="account-modal-title"
        subtitle="选择常用邮箱服务商并输入客户端授权码，统一在一个收件箱内收发与管理。"
        maxWidthClass="md:max-w-[600px]"
        footer={
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 w-full">
            <button
              type="button"
              disabled={testingConn}
              onClick={() => void handleTestAccountModal()}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                bolt
              </span>
              <span>{testingConn ? '正在测试连接...' : '测试连接'}</span>
            </button>

            <div className="flex items-center gap-2 sm:ml-auto">
              <button
                type="button"
                onClick={handleCloseAccountModal}
                className="hidden md:inline-flex items-center justify-center h-10 px-4 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={savingAccount}
                onClick={() => void handleSaveAccountModal()}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 h-10 px-5 rounded-xl bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  check
                </span>
                <span>{savingAccount ? '正在保存...' : '保存并连接账户'}</span>
              </button>
            </div>
          </div>
        }
      >
        {/* 2×3 Provider Card Grid */}
        <div className="flex flex-col gap-2">
          <span className="font-label text-label-md text-light-on-surface-variant">
            选择邮箱服务商
          </span>
          <div
            className="grid grid-cols-2 sm:grid-cols-3 gap-2"
            role="radiogroup"
            aria-label="常用邮箱服务商"
          >
            {MOBILE_PROVIDER_PRESETS.map((preset) => {
              const active = mobileProviderId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    handleSelectMobileProviderPreset(preset);
                    if (preset.id === 'custom') {
                      setShowDesktopAdvancedMail(true);
                    }
                  }}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left transition-all duration-state-change cursor-pointer ${
                    active
                      ? 'bg-light-surface-container-low border-light-primary text-light-primary shadow-[0_2px_8px_-2px_rgba(144,63,0,0.12)]'
                      : 'bg-light-surface-container-lowest border-light-outline-variant/35 text-light-on-surface hover:bg-light-surface-container-low/65'
                  }`}
                >
                  <span
                    className={`w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0 ${
                      active
                        ? 'bg-light-primary/12 text-light-primary'
                        : 'bg-light-surface-container-low text-light-on-surface-variant'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      {preset.icon}
                    </span>
                  </span>
                  <div className="flex flex-col min-w-0 flex-1">
                    <span className={`font-label text-label-md truncate ${active ? 'font-semibold' : ''}`}>
                      {preset.label}
                    </span>
                    <span className="font-mono text-[10px] text-light-on-surface-variant truncate">
                      {preset.id === 'custom' ? 'IMAP / SMTP' : preset.imapHost}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
          {(() => {
            const activePresetMeta = MOBILE_PROVIDER_PRESETS.find((p) => p.id === mobileProviderId);
            if (!activePresetMeta) return null;
            return (
              <p className="px-3 py-2 rounded-lg bg-light-surface-container-low/65 font-body text-label-sm text-light-on-surface-variant leading-relaxed">
                {activePresetMeta.hint}
              </p>
            );
          })()}
        </div>

        {/* Account Credential Fields */}
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-on-surface-variant">
                邮箱地址
              </span>
              <input
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="例如：name@qq.com 或 name@163.com"
                className="w-full px-3.5 py-2.5 rounded-lg bg-light-surface-container-low border border-light-outline-variant/35 font-mono text-mono-sm text-light-on-surface focus:ring-1 focus:ring-light-primary focus:border-light-primary focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-on-surface-variant">
                账户备注名称
              </span>
              <input
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="例如：个人主邮 / 项目组邮箱"
                className="w-full px-3.5 py-2.5 rounded-lg bg-light-surface-container-low border border-light-outline-variant/35 font-body text-body-md text-light-on-surface focus:ring-1 focus:ring-light-primary focus:border-light-primary focus:outline-none"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-md text-light-on-surface-variant">
              授权码 / IMAP 密码
            </span>
            <div className="relative flex items-center">
              <input
                type={showNewPass ? 'text' : 'password'}
                value={newPass}
                onChange={(e) => setNewPass(e.target.value)}
                autoComplete="off"
                placeholder="输入邮箱客户端授权码或应用专用密码"
                className="w-full pl-3.5 pr-11 py-2.5 rounded-lg bg-light-surface-container-low border border-light-outline-variant/35 font-body text-body-md text-light-on-surface focus:ring-1 focus:ring-light-primary focus:border-light-primary focus:outline-none"
              />
              <button
                type="button"
                aria-label="显示或隐藏授权码"
                onClick={() => setShowNewPass((prev) => !prev)}
                className="absolute right-1.5 w-8 h-8 rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  {showNewPass ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>
          </label>

          {/* Collapsible IMAP / SMTP Advanced Configuration */}
          <div className="rounded-xl bg-light-surface-container-low/60 border border-light-outline-variant/30 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowDesktopAdvancedMail((prev) => !prev)}
              aria-expanded={showDesktopAdvancedMail || mobileProviderId === 'custom'}
              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-light-surface-container-low transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="material-symbols-outlined text-[17px] text-light-on-surface-variant shrink-0" aria-hidden="true">
                  dns
                </span>
                <span className="font-label text-label-md text-light-on-surface shrink-0">
                  高级服务器配置 (IMAP / SMTP)
                </span>
                <span className="font-mono text-[11px] text-light-on-surface-variant truncate hidden sm:inline">
                  {imapHost}:{imapPort} · {smtpHost}:{smtpPort}
                </span>
              </div>
              <span
                className={`material-symbols-outlined text-[18px] text-light-on-surface-variant transition-transform duration-200 shrink-0 ${
                  showDesktopAdvancedMail || mobileProviderId === 'custom' ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              >
                expand_more
              </span>
            </button>

            {(showDesktopAdvancedMail || mobileProviderId === 'custom') && (
              <div className="px-3.5 pb-3.5 pt-2 border-t border-light-outline-variant/25 grid grid-cols-12 gap-2.5">
                <label className="col-span-8 flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant">
                    IMAP 服务器
                  </span>
                  <input
                    type="text"
                    value={imapHost}
                    onChange={(e) => setImapHost(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant/35 font-mono text-mono-sm text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
                  />
                </label>
                <label className="col-span-4 flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant">
                    IMAP 端口
                  </span>
                  <input
                    type="text"
                    value={imapPort}
                    onChange={(e) => setImapPort(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant/35 font-mono text-mono-sm tabular-nums text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
                  />
                </label>
                <label className="col-span-8 flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant">
                    SMTP 服务器
                  </span>
                  <input
                    type="text"
                    value={smtpHost}
                    onChange={(e) => setSmtpHost(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant/35 font-mono text-mono-sm text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
                  />
                </label>
                <label className="col-span-4 flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant">
                    SMTP 端口
                  </span>
                  <input
                    type="text"
                    value={smtpPort}
                    onChange={(e) => setSmtpPort(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant/35 font-mono text-mono-sm tabular-nums text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
                  />
                </label>
              </div>
            )}
          </div>

          {testResult && (
            <div
              className={`px-3.5 py-2.5 rounded-xl font-label text-label-sm ${
                testResult.success
                  ? 'bg-light-secondary-container/60 text-light-on-secondary-container'
                  : 'bg-light-error-container/75 text-light-on-error-container'
              }`}
            >
              {testResult.message}
            </div>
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
        maxWidthClass="md:max-w-[540px]"
        footer={
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 w-full">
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
                className="hidden md:inline-flex items-center justify-center h-10 px-4 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors cursor-pointer"
              >
                关闭
              </button>
              <button
                type="submit"
                form="carddav-sync-form"
                disabled={syncingCardDav}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 h-10 px-5 rounded-xl bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md transition-colors cursor-pointer disabled:opacity-60"
              >
                <span
                  className={`material-symbols-outlined text-[18px] ${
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
        {/* Provider Presets — 8px Light Selection Chips */}
        <div className="flex flex-wrap gap-1.5">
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
                className={`px-3 py-1.5 rounded-lg font-label text-label-sm transition-colors duration-state-change cursor-pointer border ${
                  active
                    ? 'bg-light-surface-container-low border-light-primary text-light-primary font-semibold'
                    : 'bg-light-surface-container-lowest border-light-outline-variant/35 text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface'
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
              className="w-full px-3.5 py-2.5 rounded-lg bg-light-surface-container-low border border-light-outline-variant/40 font-mono text-mono-sm text-light-on-surface focus:outline-none focus:ring-1 focus:ring-light-primary focus:border-light-primary"
            />
            <span className="font-body text-body-sm text-light-on-surface-variant">
              {activePreset.hint}
            </span>
          </div>

          <label className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-light-surface-container-low/70 border border-light-outline-variant/25 cursor-pointer">
            <input
              type="checkbox"
              checked={useDefaultAccount}
              onChange={(e) => setUseDefaultAccount(e.target.checked)}
              className="rounded border-light-outline-variant accent-light-primary shrink-0"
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
                  className="px-3 py-2 rounded-lg bg-light-surface-container-low border border-light-outline-variant/40 font-body text-body-sm text-light-on-surface focus:outline-none focus:ring-1 focus:ring-light-primary"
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
                  className="px-3 py-2 rounded-lg bg-light-surface-container-low border border-light-outline-variant/40 font-body text-body-sm text-light-on-surface focus:outline-none focus:ring-1 focus:ring-light-primary"
                />
              </div>
            </div>
          )}

          {lastSyncInfo && (
            <p className="font-mono text-mono-sm text-light-on-surface-variant">{lastSyncInfo}</p>
          )}

          {cardDavError && (
            <div className="px-3.5 py-2.5 rounded-xl bg-light-error-container text-light-on-error-container font-body text-body-sm">
              {cardDavError}
            </div>
          )}

          {cardDavSuccess && (
            <div className="px-3.5 py-2.5 rounded-xl bg-light-secondary-container text-light-on-secondary-container font-body text-body-sm">
              {cardDavSuccess}
            </div>
          )}
        </form>
      </ResponsiveFormSheet>

      {/* Export Encrypted Config Backup Sheet (Screen 11 — Export) */}
      <ResponsiveFormSheet
        open={backupExportOpen}
        onClose={handleCloseBackupExport}
        title="跨端加密配置备份"
        titleId="backup-export-modal-title"
        badge={
          <span className="px-2 py-0.5 rounded-md bg-light-secondary-container/65 font-mono text-[11px] text-light-on-secondary-container">
            AES-256-GCM
          </span>
        }
        subtitle="使用独立口令加密所有邮箱账号、AI 模型、筛选规则、标签与通讯录，生成跨设备可恢复的 .linenbackup 备份。"
        maxWidthClass="md:max-w-[580px]"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2 w-full">
            <button
              type="button"
              onClick={handleCloseBackupExport}
              className="hidden md:inline-flex items-center justify-center h-10 px-4 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change cursor-pointer"
            >
              {exportResult ? '完成' : '取消'}
            </button>
            {isDesktopNative && (
              <button
                type="button"
                disabled={exportingBackup || !isNativeClient}
                onClick={() => void handleExportBackupText()}
                className="inline-flex items-center justify-center h-10 px-4 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change disabled:opacity-50 cursor-pointer linen-touch-compact"
              >
                改用复制加密文本
              </button>
            )}
            <button
              type="submit"
              form="backup-export-form"
              disabled={exportingBackup || !isNativeClient}
              className="w-full md:w-auto inline-flex items-center justify-center gap-1.5 h-10 px-5 rounded-xl bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md transition-colors duration-state-change disabled:opacity-60 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                download
              </span>
              <span>
                {exportingBackup
                  ? '正在加密打包...'
                  : isDesktopNative
                    ? '加密并保存备份文件'
                    : '生成加密备份'}
              </span>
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
          {/* Mode Switcher — Native Segmented Control */}
          <div
            className="grid grid-cols-2 items-center gap-0.5 p-[3px] rounded-[10px] bg-[#F5E5DD]"
            role="tablist"
            aria-label="加密备份操作模式"
          >
            <button
              type="button"
              role="tab"
              aria-selected={true}
              className="py-1.5 px-3 rounded-lg bg-light-surface-container-lowest text-light-primary font-label text-label-md font-semibold shadow-[0_1px_3px_rgba(35,25,20,0.08)] transition-all cursor-pointer"
            >
              导出加密备份
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={false}
              onClick={() => {
                handleCloseBackupExport();
                handleOpenBackupRestore();
              }}
              className="py-1.5 px-3 rounded-lg text-light-on-surface-variant hover:text-light-on-surface font-label text-label-md transition-all cursor-pointer"
            >
              从备份恢复配置
            </button>
          </div>

          {/* Teal AES-256-GCM Info Card + 6px Stat Badges */}
          <div className="rounded-xl bg-light-secondary-container/45 border border-light-secondary/20 p-3.5 flex flex-col gap-2.5">
            <div className="flex items-start gap-2.5">
              <span className="material-symbols-outlined text-[20px] text-light-secondary shrink-0 mt-0.5" aria-hidden="true">
                encrypted
              </span>
              <p className="font-body text-body-sm text-light-on-secondary-container leading-relaxed">
                将使用 PBKDF2-HMAC-SHA256 与 AES-256-GCM 在本地打包以下配置。素笺不会上传或保存口令，请妥善牢记。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="px-2 py-0.5 rounded-md bg-light-surface-container-lowest/85 border border-light-secondary/15 font-mono text-[11px] text-light-on-secondary-container tabular-nums">
                {accounts.length} 邮箱
              </span>
              <span className="px-2 py-0.5 rounded-md bg-light-surface-container-lowest/85 border border-light-secondary/15 font-mono text-[11px] text-light-on-secondary-container tabular-nums">
                {llmProfilesCount} AI 模型
              </span>
              <span className="px-2 py-0.5 rounded-md bg-light-surface-container-lowest/85 border border-light-secondary/15 font-mono text-[11px] text-light-on-secondary-container tabular-nums">
                {labelsCount} 标签
              </span>
              <span className="px-2 py-0.5 rounded-md bg-light-surface-container-lowest/85 border border-light-secondary/15 font-mono text-[11px] text-light-on-secondary-container tabular-nums">
                {filterRulesCount} 规则
              </span>
              <span className="px-2 py-0.5 rounded-md bg-light-surface-container-lowest/85 border border-light-secondary/15 font-mono text-[11px] text-light-on-secondary-container tabular-nums">
                {directoryContactCount} 联系人
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-on-surface">
                设置备份加密口令（至少 {BACKUP_MIN_PASSPHRASE_CHARS} 位）
              </span>
              <div className="relative flex items-center">
                <input
                  type={showExportPass ? 'text' : 'password'}
                  value={exportPass}
                  onChange={(e) => {
                    setExportPass(e.target.value);
                    setExportError(null);
                  }}
                  autoComplete="new-password"
                  placeholder="建议使用字母、数字或短语组合"
                  className="w-full pl-3.5 pr-11 py-2.5 rounded-lg bg-light-surface-container-low border border-light-outline-variant/40 font-body text-body-md text-light-on-surface focus:outline-none focus:ring-1 focus:ring-light-primary focus:border-light-primary"
                />
                <button
                  type="button"
                  aria-label={showExportPass ? '隐藏加密口令' : '显示加密口令'}
                  onClick={() => setShowExportPass((prev) => !prev)}
                  className="absolute right-1.5 w-8 h-8 rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    {showExportPass ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>

              {/* Live Passphrase Strength Bar */}
              {(() => {
                const strength = evaluateDesktopPassphraseStrength(exportPass);
                return (
                  <div className="flex items-center gap-2 pt-0.5">
                    <div className="grid grid-cols-3 gap-1 flex-1" aria-hidden="true">
                      {[1, 2, 3].map((step) => (
                        <span
                          key={step}
                          className={`h-1.5 rounded-md transition-colors ${
                            strength.level >= step
                              ? strength.barClass
                              : 'bg-light-outline-variant/30'
                          }`}
                        />
                      ))}
                    </div>
                    <span className={`font-label text-[11px] shrink-0 ${strength.textClass}`}>
                      {strength.label}
                    </span>
                  </div>
                );
              })()}
            </label>

            <label className="flex flex-col gap-1.5">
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
                className="w-full px-3.5 py-2.5 rounded-lg bg-light-surface-container-low border border-light-outline-variant/40 font-body text-body-md text-light-on-surface focus:outline-none focus:ring-1 focus:ring-light-primary focus:border-light-primary"
              />
            </label>
          </div>

          {!isNativeClient && (
            <div className="px-3.5 py-2.5 rounded-xl bg-light-surface-container-low text-light-on-surface-variant font-body text-body-sm">
              配置加密备份与恢复仅在素笺桌面端或 Android 客户端中可用。
            </div>
          )}

          {exportError && (
            <div className="px-3.5 py-2.5 rounded-xl bg-light-error-container text-light-on-error-container font-body text-body-sm">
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
                      className="inline-flex items-center justify-center h-9 px-3.5 rounded-xl bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md transition-colors cursor-pointer linen-touch-compact"
                    >
                      {copiedBackupText ? '已复制加密备份文本' : '复制加密备份文本'}
                    </button>
                    <button
                      type="button"
                      disabled={savingBackupFile}
                      onClick={() => void handleSaveBackupFile()}
                      className="inline-flex items-center justify-center h-9 px-3.5 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/50 text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors disabled:opacity-55 cursor-pointer linen-touch-compact"
                    >
                      {savingBackupFile ? '正在保存...' : '保存 .linenbackup 文件'}
                    </button>
                    {hasAndroidBackupBridge && (
                      <button
                        type="button"
                        disabled={sharingBackupFile}
                        onClick={() => void handleShareBackupFile()}
                        className="inline-flex items-center justify-center h-9 px-3.5 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/50 text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors disabled:opacity-55 cursor-pointer linen-touch-compact"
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

      {/* Restore Encrypted Config Backup Sheet (Screen 11 — Restore) */}
      <ResponsiveFormSheet
        open={backupRestoreOpen}
        onClose={handleCloseBackupRestore}
        title="跨端加密配置备份"
        titleId="backup-restore-modal-title"
        badge={
          <span className="px-2 py-0.5 rounded-md bg-light-secondary-container/65 font-mono text-[11px] text-light-on-secondary-container">
            AES-256-GCM
          </span>
        }
        subtitle="选择或粘贴 .linenbackup 加密备份并输入口令，所有凭据将自动使用本机设备密钥重新加密保存。"
        maxWidthClass="md:max-w-[580px]"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2 w-full">
            {restoreSummary ? (
              <>
                <button
                  type="button"
                  onClick={handleCloseBackupRestore}
                  className="inline-flex items-center justify-center h-10 px-4 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors cursor-pointer"
                >
                  留在设置页
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleCloseBackupRestore();
                    onBackToInbox();
                  }}
                  className="w-full md:w-auto inline-flex items-center justify-center h-10 px-5 rounded-xl bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md transition-colors cursor-pointer"
                >
                  返回收件箱
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleCloseBackupRestore}
                  className="hidden md:inline-flex items-center justify-center h-10 px-4 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors cursor-pointer"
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
                  className="w-full md:w-auto inline-flex items-center justify-center gap-1.5 h-10 px-5 rounded-xl bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md transition-colors disabled:opacity-55 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    upload
                  </span>
                  <span>{restoringBackup ? '正在验证并恢复...' : '验证口令并恢复配置'}</span>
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
            {/* Mode Switcher — Native Segmented Control */}
            <div
              className="grid grid-cols-2 items-center gap-0.5 p-[3px] rounded-[10px] bg-[#F5E5DD]"
              role="tablist"
              aria-label="加密备份操作模式"
            >
              <button
                type="button"
                role="tab"
                aria-selected={false}
                onClick={() => {
                  handleCloseBackupRestore();
                  handleOpenBackupExport();
                }}
                className="py-1.5 px-3 rounded-lg text-light-on-surface-variant hover:text-light-on-surface font-label text-label-md transition-all cursor-pointer"
              >
                导出加密备份
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={true}
                className="py-1.5 px-3 rounded-lg bg-light-surface-container-lowest text-light-primary font-label text-label-md font-semibold shadow-[0_1px_3px_rgba(35,25,20,0.08)] transition-all cursor-pointer"
              >
                从备份恢复配置
              </button>
            </div>

            {/* Source switcher tabs — Native Segmented Control */}
            <div
              className="grid grid-cols-2 items-center gap-0.5 p-[3px] rounded-[10px] bg-light-surface-container-low border border-light-outline-variant/25"
              role="tablist"
              aria-label="备份来源"
            >
              <button
                type="button"
                role="tab"
                aria-selected={restoreSourceTab === 'file'}
                onClick={() => {
                  setRestoreSourceTab('file');
                  setRestoreError(null);
                }}
                className={`py-1.5 px-3 rounded-lg font-label text-label-md transition-all cursor-pointer linen-touch-compact ${
                  restoreSourceTab === 'file'
                    ? 'bg-light-surface-container-lowest text-light-on-surface shadow-[0_1px_3px_rgba(35,25,20,0.08)] font-semibold'
                    : 'text-light-on-surface-variant hover:text-light-on-surface'
                }`}
              >
                选择备份文件
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={restoreSourceTab === 'paste'}
                onClick={() => {
                  setRestoreSourceTab('paste');
                  setRestoreError(null);
                }}
                className={`py-1.5 px-3 rounded-lg font-label text-label-md transition-all cursor-pointer linen-touch-compact ${
                  restoreSourceTab === 'paste'
                    ? 'bg-light-surface-container-lowest text-light-on-surface shadow-[0_1px_3px_rgba(35,25,20,0.08)] font-semibold'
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
                  <span className="material-symbols-outlined text-[20px] text-light-primary shrink-0" aria-hidden="true">
                    description
                  </span>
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
                      className="px-2 py-1 rounded-lg text-label-sm font-label text-light-on-secondary-container/85 hover:bg-light-surface-container-lowest/60 shrink-0 cursor-pointer linen-touch-compact"
                    >
                      清除
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <textarea
                  rows={4}
                  value={restoreContent}
                  onChange={(e) => handleRestorePasteChange(e.target.value)}
                  placeholder='请粘贴完整的 .linenbackup 加密文本（以 {"app":"LinenMail",...} 开头）'
                  className="w-full px-3.5 py-2.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 font-mono text-label-sm text-light-on-surface focus:outline-none focus:ring-1 focus:ring-light-primary focus:border-light-primary resize-y"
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
                      ? 'bg-light-surface-container-low border-light-primary text-light-on-surface shadow-[0_2px_8px_-2px_rgba(144,63,0,0.1)]'
                      : 'bg-light-surface-container-lowest border-light-outline-variant/35 text-light-on-surface-variant hover:bg-light-surface-container-low/65'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-label-md font-semibold text-light-on-surface">
                      智能合并（推荐）
                    </span>
                    <span
                      className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${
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
                      ? 'bg-light-surface-container-low border-light-primary text-light-on-surface shadow-[0_2px_8px_-2px_rgba(144,63,0,0.1)]'
                      : 'bg-light-surface-container-lowest border-light-outline-variant/35 text-light-on-surface-variant hover:bg-light-surface-container-low/65'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-label-md font-semibold text-light-on-surface">
                      覆盖旧配置
                    </span>
                    <span
                      className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${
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
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-on-surface">
                备份解密口令
              </span>
              <div className="relative flex items-center">
                <input
                  type={showRestorePass ? 'text' : 'password'}
                  value={restorePass}
                  onChange={(e) => {
                    setRestorePass(e.target.value);
                    setRestoreError(null);
                  }}
                  autoComplete="current-password"
                  placeholder="请输入导出此备份时设置的加密口令"
                  className="w-full pl-3.5 pr-11 py-2.5 rounded-lg bg-light-surface-container-low border border-light-outline-variant/40 font-body text-body-md text-light-on-surface focus:outline-none focus:ring-1 focus:ring-light-primary focus:border-light-primary"
                />
                <button
                  type="button"
                  aria-label={showRestorePass ? '隐藏解密口令' : '显示解密口令'}
                  onClick={() => setShowRestorePass((prev) => !prev)}
                  className="absolute right-1.5 w-8 h-8 rounded-lg inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    {showRestorePass ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
            </label>

            {!isNativeClient && (
              <div className="px-3.5 py-2.5 rounded-xl bg-light-surface-container-low text-light-on-surface-variant font-body text-body-sm">
                配置恢复仅在素笺桌面端或 Android 客户端中可用。
              </div>
            )}

            {restoreError && (
              <div className="px-3.5 py-2.5 rounded-xl bg-light-error-container text-light-on-error-container font-body text-body-sm">
                {restoreError}
              </div>
            )}
          </form>
        )}
      </ResponsiveFormSheet>
    </div>
  );
};
