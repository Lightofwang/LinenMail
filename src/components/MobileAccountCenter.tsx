import React, { useMemo, useRef, useState } from 'react';
import { CARDDAV_PRESETS } from '../services/mailService';
import {
  AppRoute,
  BackupExportResult,
  BackupImportMode,
  BackupImportSummary,
  ConnectedAccount,
  TestConnectionResult,
  UserProfile,
} from '../types/mail';
import {
  applySignatureMarkdownAction,
  getAccountSignatureRaw,
  normalizeSignatureAccountKey,
  renderSignatureToPlainText,
  renderSignatureToReactNodes,
  SignatureMarkdownAction,
} from '../utils/signatureMarkdown';

export type MobileAccountSubPage =
  | 'overview'
  | 'export'
  | 'restore'
  | 'addAccount'
  | 'contacts'
  | 'signature'
  | 'security';

export interface MobileProviderPreset {
  id: string;
  label: string;
  shortLabel: string;
  icon: string;
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
  hint: string;
}

export const MOBILE_PROVIDER_PRESETS: MobileProviderPreset[] = [
  {
    id: 'qq',
    label: 'QQ 邮箱',
    shortLabel: 'QQ 邮箱',
    icon: 'mark_email_read',
    imapHost: 'imap.qq.com',
    imapPort: 993,
    smtpHost: 'smtp.qq.com',
    smtpPort: 465,
    hint: '需在 QQ 邮箱「设置 → 账户」中开启 IMAP/SMTP 服务并获取 16 位授权码',
  },
  {
    id: 'netease163',
    label: '网易 163',
    shortLabel: '网易 163',
    icon: 'mail',
    imapHost: 'imap.163.com',
    imapPort: 993,
    smtpHost: 'smtp.163.com',
    smtpPort: 465,
    hint: '需在 163 邮箱「设置 → POP3/SMTP/IMAP」中开启服务并生成客户端授权密码',
  },
  {
    id: 'gmail',
    label: 'Gmail',
    shortLabel: 'Gmail',
    icon: 'alternate_email',
    imapHost: 'imap.gmail.com',
    imapPort: 993,
    smtpHost: 'smtp.gmail.com',
    smtpPort: 465,
    hint: '需开启 Google 两步验证后生成 16 位「应用专用密码」',
  },
  {
    id: 'outlook',
    label: 'Outlook / 365',
    shortLabel: 'Outlook',
    icon: 'business',
    imapHost: 'outlook.office365.com',
    imapPort: 993,
    smtpHost: 'smtp.office365.com',
    smtpPort: 587,
    hint: '支持 STARTTLS (587) 安全认证发信',
  },
  {
    id: 'exmail',
    label: '腾讯企业邮',
    shortLabel: '腾讯企业邮',
    icon: 'domain',
    imapHost: 'imap.exmail.qq.com',
    imapPort: 993,
    smtpHost: 'smtp.exmail.qq.com',
    smtpPort: 465,
    hint: '使用企业邮箱账号与客户端专用密码连接（IMAP 993 / SMTP 465）',
  },
  {
    id: 'custom',
    label: '自定义 IMAP',
    shortLabel: '自定义',
    icon: 'dns',
    imapHost: 'imap.exmail.qq.com',
    imapPort: 993,
    smtpHost: 'smtp.exmail.qq.com',
    smtpPort: 465,
    hint: '自由填写企业邮或自建邮局的 IMAP / SMTP 服务器地址与 SSL 端口',
  },
];

function evaluatePassphraseStrength(pass: string): {
  level: 0 | 1 | 2 | 3;
  label: string;
  colorClass: string;
  barColorClass: string;
} {
  if (!pass) {
    return {
      level: 0,
      label: '至少 6 位口令',
      colorClass: 'text-light-on-surface-variant',
      barColorClass: 'bg-light-outline-variant/40',
    };
  }
  const len = Array.from(pass).length;
  if (len < 6) {
    return {
      level: 1,
      label: '口令过短',
      colorClass: 'text-light-error',
      barColorClass: 'bg-light-error',
    };
  }
  let classes = 0;
  if (/[a-z]/.test(pass)) classes += 1;
  if (/[A-Z]/.test(pass)) classes += 1;
  if (/[0-9]/.test(pass)) classes += 1;
  if (/[^a-zA-Z0-9]/.test(pass)) classes += 1;

  if (len >= 10 && classes >= 3) {
    return {
      level: 3,
      label: '强',
      colorClass: 'text-light-secondary',
      barColorClass: 'bg-light-secondary',
    };
  }
  if (len >= 8 && classes >= 2) {
    return {
      level: 2,
      label: '中',
      colorClass: 'text-amber-700',
      barColorClass: 'bg-amber-600',
    };
  }
  return {
    level: 1,
    label: '弱',
    colorClass: 'text-light-primary',
    barColorClass: 'bg-light-primary',
  };
}

interface MobileAccountCenterProps {
  profile: UserProfile;
  accounts: ConnectedAccount[];
  dataDir?: string;
  portableMode?: boolean;
  directoryContactCount: number;
  llmProfilesCount: number;
  filterRulesCount: number;
  labelsCount: number;
  hasTopBanner: boolean;
  isNativeClient: boolean;
  hasAndroidBackupBridge: boolean;
  subPage: MobileAccountSubPage;
  onChangeSubPage: (next: MobileAccountSubPage) => void;
  onUpdateProfile: (next: Partial<UserProfile>) => void;
  onSetDefaultAccount: (id: string) => void;
  onDeleteAccount: (id: string) => Promise<void>;
  onNavigate: (route: AppRoute) => void;
  // Profile bottom sheet
  profileSheetOpen: boolean;
  onOpenProfileSheet: () => void;
  onCloseProfileSheet: () => void;
  nameDraft: string;
  initialDraft: string;
  onChangeNameDraft: (v: string) => void;
  onChangeInitialDraft: (v: string) => void;
  onSaveProfile: () => void;
  // Screen 14: Add Account
  selectedProviderId: string;
  onSelectProviderPreset: (preset: MobileProviderPreset) => void;
  newEmail: string;
  newLabel: string;
  newPass: string;
  imapHost: string;
  imapPort: string;
  smtpHost: string;
  smtpPort: string;
  testingConn: boolean;
  testResult: TestConnectionResult | null;
  savingAccount: boolean;
  onChangeNewEmail: (v: string) => void;
  onChangeNewLabel: (v: string) => void;
  onChangeNewPass: (v: string) => void;
  onChangeImapHost: (v: string) => void;
  onChangeImapPort: (v: string) => void;
  onChangeSmtpHost: (v: string) => void;
  onChangeSmtpPort: (v: string) => void;
  onTestConnection: () => void;
  onSaveAccount: () => Promise<void>;
  onCloseAddAccount: () => void;
  // Screen 10: Export Backup
  exportPass: string;
  exportPassConfirm: string;
  showExportPass: boolean;
  exportingBackup: boolean;
  savingBackupFile: boolean;
  sharingBackupFile: boolean;
  exportError: string | null;
  exportActionFeedback: string | null;
  exportResult: BackupExportResult | null;
  copiedBackupText: boolean;
  onChangeExportPass: (v: string) => void;
  onChangeExportPassConfirm: (v: string) => void;
  onToggleShowExportPass: () => void;
  onExportBackupFile: () => Promise<void>;
  onExportBackupClipboard: () => Promise<void>;
  onShareBackupFile: () => Promise<void>;
  onCloseExport: () => void;
  // Screen 15: Restore Backup
  restoreSourceTab: 'file' | 'paste';
  restoreFileName: string;
  restoreContent: string;
  restoreMeta: { createdAt: string; appVersion: string } | null;
  restoreMode: BackupImportMode;
  restorePass: string;
  showRestorePass: boolean;
  pickingBackupFile: boolean;
  restoringBackup: boolean;
  restoreError: string | null;
  restoreSummary: BackupImportSummary | null;
  formatBackupTimestamp: (raw?: string) => string;
  onChangeRestoreSourceTab: (tab: 'file' | 'paste') => void;
  onPickBackupFile: () => void;
  onChangeRestorePaste: (v: string) => void;
  onChangeRestoreMode: (mode: BackupImportMode) => void;
  onChangeRestorePass: (v: string) => void;
  onToggleShowRestorePass: () => void;
  onSubmitRestore: () => Promise<void>;
  onCloseRestore: () => void;
  // Contacts sync (CardDAV + VCF/CSV)
  selectedCardDavPresetId: string;
  cardDavServerUrl: string;
  cardDavUseDefaultAccount: boolean;
  cardDavUsername: string;
  cardDavPassword: string;
  cardDavHasStoredPassword: boolean;
  cardDavLastSyncInfo: string | null;
  syncingCardDav: boolean;
  importingFile: boolean;
  cardDavError: string | null;
  cardDavSuccess: string | null;
  contactSyncToast: string | null;
  defaultAccountEmail: string;
  onSelectCardDavPreset: (id: string) => void;
  onChangeCardDavServerUrl: (v: string) => void;
  onChangeCardDavUseDefaultAccount: (v: boolean) => void;
  onChangeCardDavUsername: (v: string) => void;
  onChangeCardDavPassword: (v: string) => void;
  onSubmitCardDavSync: () => Promise<void>;
  onTriggerContactsFileImport: () => void;
}

export const MobileAccountCenter: React.FC<MobileAccountCenterProps> = ({
  profile,
  accounts,
  dataDir,
  portableMode,
  directoryContactCount,
  llmProfilesCount,
  filterRulesCount,
  labelsCount,
  hasTopBanner,
  isNativeClient,
  hasAndroidBackupBridge,
  subPage,
  onChangeSubPage,
  onUpdateProfile,
  onSetDefaultAccount,
  onDeleteAccount,
  onNavigate,
  profileSheetOpen,
  onOpenProfileSheet,
  onCloseProfileSheet,
  nameDraft,
  initialDraft,
  onChangeNameDraft,
  onChangeInitialDraft,
  onSaveProfile,
  selectedProviderId,
  onSelectProviderPreset,
  newEmail,
  newLabel,
  newPass,
  imapHost,
  imapPort,
  smtpHost,
  smtpPort,
  testingConn,
  testResult,
  savingAccount,
  onChangeNewEmail,
  onChangeNewLabel,
  onChangeNewPass,
  onChangeImapHost,
  onChangeImapPort,
  onChangeSmtpHost,
  onChangeSmtpPort,
  onTestConnection,
  onSaveAccount,
  onCloseAddAccount,
  exportPass,
  exportPassConfirm,
  showExportPass,
  exportingBackup,
  savingBackupFile,
  sharingBackupFile,
  exportError,
  exportActionFeedback,
  exportResult,
  copiedBackupText,
  onChangeExportPass,
  onChangeExportPassConfirm,
  onToggleShowExportPass,
  onExportBackupFile,
  onExportBackupClipboard,
  onShareBackupFile,
  onCloseExport,
  restoreSourceTab,
  restoreFileName,
  restoreContent,
  restoreMeta,
  restoreMode,
  restorePass,
  showRestorePass,
  pickingBackupFile,
  restoringBackup,
  restoreError,
  restoreSummary,
  formatBackupTimestamp,
  onChangeRestoreSourceTab,
  onPickBackupFile,
  onChangeRestorePaste,
  onChangeRestoreMode,
  onChangeRestorePass,
  onToggleShowRestorePass,
  onSubmitRestore,
  onCloseRestore,
  selectedCardDavPresetId,
  cardDavServerUrl,
  cardDavUseDefaultAccount,
  cardDavUsername,
  cardDavPassword,
  cardDavHasStoredPassword,
  cardDavLastSyncInfo,
  syncingCardDav,
  importingFile,
  cardDavError,
  cardDavSuccess,
  contactSyncToast,
  defaultAccountEmail,
  onSelectCardDavPreset,
  onChangeCardDavServerUrl,
  onChangeCardDavUseDefaultAccount,
  onChangeCardDavUsername,
  onChangeCardDavPassword,
  onSubmitCardDavSync,
  onTriggerContactsFileImport,
}) => {
  const [advancedServerOpen, setAdvancedServerOpen] = useState(false);
  const [showAddAccountPass, setShowAddAccountPass] = useState(false);
  const [signatureScope, setSignatureScope] = useState<string>('default');
  const [signatureDraft, setSignatureDraft] = useState(profile.signature);
  const [accountSigDrafts, setAccountSigDrafts] = useState<Record<string, string>>(
    () => ({ ...(profile.accountSignatures || {}) })
  );
  const mobileSigTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [signatureSavedNotice, setSignatureSavedNotice] = useState(false);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState<ConnectedAccount | null>(null);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const topSafePadding = hasTopBanner
    ? 'pt-1'
    : 'pt-[calc(0.25rem+env(safe-area-inset-top,0px))]';

  const passStrength = useMemo(() => evaluatePassphraseStrength(exportPass), [exportPass]);
  const activeMobilePreset = useMemo(
    () =>
      MOBILE_PROVIDER_PRESETS.find((p) => p.id === selectedProviderId) ||
      MOBILE_PROVIDER_PRESETS[0],
    [selectedProviderId]
  );

  const signatureSummary = useMemo(() => {
    const plainDefault = renderSignatureToPlainText(profile.signature || '');
    const firstLine = plainDefault
      .split('\n')
      .map((s) => s.trim())
      .find(Boolean);
    const overrideCount = accounts.filter(
      (acc) => getAccountSignatureRaw(profile, acc).trim().length > 0
    ).length;
    if (!firstLine) {
      return overrideCount > 0 ? `${overrideCount} 个账户专属签名` : '未设置';
    }
    const shortLine = firstLine.length > 14 ? `${firstLine.slice(0, 14)}…` : firstLine;
    return overrideCount > 0 ? `${shortLine} · +${overrideCount}` : shortLine;
  }, [profile, accounts]);

  const handleOpenSignaturePage = () => {
    const normalizedMap: Record<string, string> = {};
    for (const acc of accounts) {
      const emailKey = normalizeSignatureAccountKey(acc.email);
      const raw = getAccountSignatureRaw(profile, acc);
      if (emailKey && raw.trim().length > 0) {
        normalizedMap[emailKey] = raw;
      }
    }
    setSignatureScope('default');
    setSignatureDraft(profile.signature || '');
    setAccountSigDrafts(normalizedMap);
    setSignatureSavedNotice(false);
    onChangeSubPage('signature');
  };

  const commitMobileSignatures = () => {
    const cleanedMap: Record<string, string> = {};
    for (const [k, v] of Object.entries(accountSigDrafts)) {
      const normKey = k.trim().toLowerCase();
      if (normKey && v.trim().length > 0) {
        cleanedMap[normKey] = v;
      }
    }
    onUpdateProfile({
      signature: signatureDraft,
      accountSignatures: cleanedMap,
    });
  };

  const handleConfirmDeleteAccount = async () => {
    if (!confirmDeleteAccount || deletingAccount) return;
    setDeletingAccount(true);
    try {
      await onDeleteAccount(confirmDeleteAccount.id);
      setConfirmDeleteAccount(null);
    } finally {
      setDeletingAccount(false);
    }
  };

  // =========================================================================
  // L2 · Screen 10: 导出加密配置 (.linenbackup) — Full-width 12px Button Benchmark
  // =========================================================================
  if (subPage === 'export') {
    const isBusy = exportingBackup || savingBackupFile || sharingBackupFile;
    return (
      <div className="md:hidden flex-1 min-h-0 flex flex-col bg-light-surface overflow-hidden">
        <div className={`shrink-0 bg-light-surface ${topSafePadding}`}>
          <header className="h-11 px-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onCloseExport}
              className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-light-on-surface active:bg-light-surface-container-low cursor-pointer linen-touch-compact"
              aria-label="返回"
            >
              <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
                arrow_back
              </span>
            </button>
            <h1 className="font-headline text-[16px] font-semibold text-light-on-surface truncate">
              导出加密配置
            </h1>
            <span className="w-9 h-9 shrink-0" aria-hidden="true" />
          </header>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-clip linen-scroll px-4 pt-2 pb-6 space-y-4">
          {/* Teal Soft AES-256-GCM Info Card + 6px Count Micro-Badges */}
          <section className="rounded-2xl bg-[#E4F0EE]/85 border border-light-secondary/20 p-4 space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-light-surface-container-lowest/90 text-light-secondary flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  verified_user
                </span>
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h2 className="font-label text-[14px] font-semibold text-light-on-surface">
                    本地端到端加密备份
                  </h2>
                  <span className="px-1.5 py-0.5 rounded-[6px] bg-light-surface-container-lowest/90 text-light-secondary font-label text-[10.5px] font-medium">
                    AES-256-GCM
                  </span>
                </div>
                <p className="mt-1 font-body text-[12px] leading-relaxed text-light-on-surface-variant">
                  使用您设定的口令通过 Argon2id + AES-256-GCM 在本地加密导出。不经过任何云端服务器，跨端导入即可秒级同步邮箱授权与偏好配置。
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-0.5">
              <span className="px-2 py-0.5 rounded-[6px] bg-light-surface-container-lowest/90 text-light-on-surface font-label text-[11px] font-medium">
                {accounts.length} 邮箱
              </span>
              <span className="px-2 py-0.5 rounded-[6px] bg-light-surface-container-lowest/90 text-light-on-surface font-label text-[11px] font-medium">
                {llmProfilesCount} AI 模型
              </span>
              <span className="px-2 py-0.5 rounded-[6px] bg-light-surface-container-lowest/90 text-light-on-surface font-label text-[11px] font-medium">
                {filterRulesCount} 规则
              </span>
              <span className="px-2 py-0.5 rounded-[6px] bg-light-surface-container-lowest/90 text-light-on-surface font-label text-[11px] font-medium">
                {labelsCount} 标签
              </span>
            </div>
          </section>

          {/* Grouped White Card: Passphrase + Strength Bar + Confirm */}
          <section className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/30 p-4 space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="mobile-export-pass"
                  className="font-label text-[13px] font-medium text-light-on-surface"
                >
                  设置加密口令
                </label>
                <span className={`font-label text-[11px] font-medium ${passStrength.colorClass}`}>
                  {passStrength.label}
                </span>
              </div>
              <div className="relative">
                <input
                  id="mobile-export-pass"
                  type={showExportPass ? 'text' : 'password'}
                  value={exportPass}
                  onChange={(e) => onChangeExportPass(e.target.value)}
                  autoComplete="new-password"
                  placeholder="请输入至少 6 位加密口令"
                  className="w-full h-11 px-3.5 pr-14 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 font-body text-[14px] text-light-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary/60"
                />
                <button
                  type="button"
                  onClick={onToggleShowExportPass}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded-md font-label text-[12px] text-light-on-surface-variant active:bg-light-surface-container cursor-pointer linen-touch-compact"
                >
                  {showExportPass ? '隐藏' : '显示'}
                </button>
              </div>
              {/* Real-time 3-segment strength bar */}
              <div className="grid grid-cols-3 gap-1.5 pt-1" aria-hidden="true">
                {[1, 2, 3].map((step) => (
                  <span
                    key={step}
                    className={`h-1 rounded-[4px] transition-colors ${
                      passStrength.level >= step
                        ? passStrength.barColorClass
                        : 'bg-light-outline-variant/30'
                    }`}
                  />
                ))}
              </div>
            </div>

            <div className="h-[0.5px] bg-light-outline-variant/25" />

            <div className="space-y-1.5">
              <label
                htmlFor="mobile-export-pass-confirm"
                className="block font-label text-[13px] font-medium text-light-on-surface"
              >
                确认加密口令
              </label>
              <input
                id="mobile-export-pass-confirm"
                type={showExportPass ? 'text' : 'password'}
                value={exportPassConfirm}
                onChange={(e) => onChangeExportPassConfirm(e.target.value)}
                autoComplete="new-password"
                placeholder="请再次输入口令以确认"
                className="w-full h-11 px-3.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 font-body text-[14px] text-light-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary/60"
              />
            </div>

            <p className="font-body text-[11.5px] leading-relaxed text-light-on-surface-variant">
              口令仅在当前设备用于本地加密，导出完成或关闭页面后立即清零，无法找回，请妥善保管。
            </p>
          </section>

          {!isNativeClient && (
            <div className="rounded-xl bg-light-surface-container-low px-3.5 py-2.5 font-body text-[12px] text-light-on-surface-variant">
              加密配置导出仅在素笺桌面端或 Android / 鸿蒙客户端中可用。
            </div>
          )}

          {exportError && (
            <div className="rounded-xl bg-light-error-container px-3.5 py-2.5 font-body text-[12.5px] text-light-on-error-container">
              {exportError}
            </div>
          )}

          {(exportActionFeedback || copiedBackupText) && (
            <div className="rounded-xl bg-[#E4F0EE] border border-light-secondary/25 px-3.5 py-2.5 space-y-2">
              <div className="flex items-start gap-2 text-light-secondary">
                <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5" aria-hidden="true">
                  check_circle
                </span>
                <p className="font-body text-[12.5px] text-light-on-surface leading-relaxed">
                  {copiedBackupText
                    ? '加密备份文本已复制到剪贴板，可在目标设备的「恢复加密配置 → 粘贴加密文本」中直接导入。'
                    : exportActionFeedback}
                </p>
              </div>
              {hasAndroidBackupBridge && exportResult && (
                <button
                  type="button"
                  disabled={sharingBackupFile}
                  onClick={() => void onShareBackupFile()}
                  className="w-full h-10 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/50 text-light-on-surface font-label text-[13px] font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
                    share
                  </span>
                  <span>{sharingBackupFile ? '正在调起系统分享...' : '通过系统分享发送备份文件'}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Bottom Elevated Dual 12px Rectangular Buttons */}
        <div className="shrink-0 bg-light-surface/95 backdrop-blur-md border-t border-light-outline-variant/25 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+14px)] space-y-2.5">
          <button
            type="button"
            disabled={!isNativeClient || isBusy}
            onClick={() => void onExportBackupFile()}
            className="w-full h-12 rounded-xl bg-light-primary text-light-on-primary font-label text-[14.5px] font-semibold flex items-center justify-center gap-2 shadow-xs active:opacity-90 disabled:opacity-45 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
              download
            </span>
            <span>
              {exportingBackup || savingBackupFile
                ? '正在加密并导出...'
                : '导出 .linenbackup 文件'}
            </span>
          </button>

          <button
            type="button"
            disabled={!isNativeClient || isBusy}
            onClick={() => void onExportBackupClipboard()}
            className="w-full h-12 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 text-light-on-surface font-label text-[14px] font-medium flex items-center justify-center gap-2 active:bg-light-surface-container-low disabled:opacity-45 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              {copiedBackupText ? 'check' : 'content_copy'}
            </span>
            <span>
              {copiedBackupText ? '已复制加密文本到剪贴板' : '复制加密文本到剪贴板'}
            </span>
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // L2 · Screen 14: 添加邮箱账户 (2×3 12px Preset Grid + Dual 12px Buttons)
  // =========================================================================
  if (subPage === 'addAccount') {
    const canSubmit = newEmail.trim().length > 0 && !savingAccount;
    const canTest = newEmail.trim().length > 0 && newPass.trim().length > 0 && !testingConn;
    return (
      <div className="md:hidden flex-1 min-h-0 flex flex-col bg-light-surface overflow-hidden">
        <div className={`shrink-0 bg-light-surface ${topSafePadding}`}>
          <header className="h-11 px-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setShowAddAccountPass(false);
                setAdvancedServerOpen(false);
                onCloseAddAccount();
              }}
              className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-light-on-surface active:bg-light-surface-container-low cursor-pointer linen-touch-compact"
              aria-label="返回"
            >
              <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
                arrow_back
              </span>
            </button>
            <h1 className="font-headline text-[16px] font-semibold text-light-on-surface truncate">
              添加邮箱账户
            </h1>
            <span className="w-9 h-9 shrink-0" aria-hidden="true" />
          </header>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-clip linen-scroll px-4 pt-2 pb-6 space-y-4">
          {/* 2×3 Provider Preset Grid (12px Light White Cards, Selected Terracotta Border + #FFF1EB Soft Warm Bg) */}
          <section className="space-y-2">
            <h2 className="px-1 font-label text-[12px] font-medium text-light-on-surface-variant">
              选择邮箱服务商
            </h2>
            <div className="grid grid-cols-3 gap-2">
              {MOBILE_PROVIDER_PRESETS.map((preset) => {
                const isSelected = preset.id === selectedProviderId;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      onSelectProviderPreset(preset);
                      if (preset.id === 'custom') {
                        setAdvancedServerOpen(true);
                      }
                    }}
                    className={`rounded-xl px-2 py-3 border flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-light-primary bg-[#FFF1EB] text-light-primary'
                        : 'border-light-outline-variant/35 bg-light-surface-container-lowest text-light-on-surface active:bg-light-surface-container-low'
                    }`}
                  >
                    <span
                      className={`material-symbols-outlined text-[20px] ${
                        isSelected ? 'text-light-primary' : 'text-light-on-surface-variant'
                      }`}
                      aria-hidden="true"
                    >
                      {preset.icon}
                    </span>
                    <span className="font-label text-[12px] font-medium truncate max-w-full">
                      {preset.shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="px-1 font-body text-[11.5px] leading-relaxed text-light-on-surface-variant">
              {activeMobilePreset.hint}
            </p>
          </section>

          {/* Grouped White Card: Email + Label + Auth Code */}
          <section className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/30 p-4 space-y-3.5">
            <div className="space-y-1.5">
              <label
                htmlFor="mobile-add-email"
                className="block font-label text-[12.5px] font-medium text-light-on-surface"
              >
                邮箱地址
              </label>
              <input
                id="mobile-add-email"
                type="email"
                value={newEmail}
                onChange={(e) => onChangeNewEmail(e.target.value)}
                placeholder="name@example.com"
                autoComplete="email"
                className="w-full h-11 px-3.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 font-body text-[14px] text-light-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary/60"
              />
            </div>

            <div className="h-[0.5px] bg-light-outline-variant/25" />

            <div className="space-y-1.5">
              <label
                htmlFor="mobile-add-authcode"
                className="block font-label text-[12.5px] font-medium text-light-on-surface"
              >
                授权码 / 应用专用密码
              </label>
              <div className="relative">
                <input
                  id="mobile-add-authcode"
                  type={showAddAccountPass ? 'text' : 'password'}
                  value={newPass}
                  onChange={(e) => onChangeNewPass(e.target.value)}
                  placeholder="输入 16 位 IMAP/SMTP 授权码"
                  autoComplete="new-password"
                  className="w-full h-11 px-3.5 pr-14 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 font-body text-[14px] text-light-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary/60"
                />
                <button
                  type="button"
                  onClick={() => setShowAddAccountPass((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded-md font-label text-[12px] text-light-on-surface-variant cursor-pointer linen-touch-compact"
                >
                  {showAddAccountPass ? '隐藏' : '显示'}
                </button>
              </div>
              <p className="font-body text-[11px] text-light-on-surface-variant">
                授权码仅加密保存于本机凭据库，绝不明文回显或上传至第三方服务器。
              </p>
            </div>

            <div className="h-[0.5px] bg-light-outline-variant/25" />

            <div className="space-y-1.5">
              <label
                htmlFor="mobile-add-label"
                className="block font-label text-[12.5px] font-medium text-light-on-surface"
              >
                账户备注名（选填）
              </label>
              <input
                id="mobile-add-label"
                type="text"
                value={newLabel}
                onChange={(e) => onChangeNewLabel(e.target.value)}
                placeholder={`默认显示「${activeMobilePreset.label}」`}
                className="w-full h-11 px-3.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 font-body text-[14px] text-light-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary/60"
              />
            </div>
          </section>

          {/* Collapsible IMAP / SMTP Server Advanced Config Card */}
          <section className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/30 overflow-hidden">
            <button
              type="button"
              onClick={() => setAdvancedServerOpen((prev) => !prev)}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-2 text-left active:bg-light-surface-container-low cursor-pointer"
            >
              <div className="min-w-0">
                <p className="font-label text-[13.5px] font-medium text-light-on-surface">
                  IMAP / SMTP 服务器高级配置
                </p>
                <p className="font-body text-[11.5px] text-light-on-surface-variant truncate mt-0.5">
                  {imapHost}:{imapPort} · {smtpHost}:{smtpPort}
                </p>
              </div>
              <span
                className={`material-symbols-outlined text-[20px] text-light-on-surface-variant transition-transform ${
                  advancedServerOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              >
                expand_more
              </span>
            </button>

            {advancedServerOpen && (
              <div className="px-4 pb-4 pt-1 border-t border-light-outline-variant/25 space-y-3">
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2 space-y-1">
                    <label className="block font-label text-[11.5px] text-light-on-surface-variant">
                      IMAP 服务器
                    </label>
                    <input
                      type="text"
                      value={imapHost}
                      onChange={(e) => onChangeImapHost(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 font-body text-[13px] text-light-on-surface"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block font-label text-[11.5px] text-light-on-surface-variant">
                      SSL 端口
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={imapPort}
                      onChange={(e) => onChangeImapPort(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 font-body text-[13px] text-light-on-surface"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2 space-y-1">
                    <label className="block font-label text-[11.5px] text-light-on-surface-variant">
                      SMTP 服务器
                    </label>
                    <input
                      type="text"
                      value={smtpHost}
                      onChange={(e) => onChangeSmtpHost(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 font-body text-[13px] text-light-on-surface"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block font-label text-[11.5px] text-light-on-surface-variant">
                      发信端口
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={smtpPort}
                      onChange={(e) => onChangeSmtpPort(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 font-body text-[13px] text-light-on-surface"
                    />
                  </div>
                </div>
              </div>
            )}
          </section>

          {testResult && (
            <div
              className={`rounded-xl px-3.5 py-2.5 flex items-start gap-2 text-[12.5px] font-body ${
                testResult.success
                  ? 'bg-[#E4F0EE] border border-light-secondary/25 text-light-on-surface'
                  : 'bg-light-error-container text-light-on-error-container'
              }`}
            >
              <span
                className={`material-symbols-outlined text-[18px] shrink-0 mt-0.5 ${
                  testResult.success ? 'text-light-secondary' : 'text-light-error'
                }`}
                aria-hidden="true"
              >
                {testResult.success ? 'check_circle' : 'error'}
              </span>
              <span className="leading-relaxed">{testResult.message}</span>
            </div>
          )}
        </div>

        {/* Bottom Elevated Dual 12px Rectangular Buttons */}
        <div className="shrink-0 bg-light-surface/95 backdrop-blur-md border-t border-light-outline-variant/25 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+14px)] grid grid-cols-5 gap-2.5">
          <button
            type="button"
            disabled={!canTest}
            onClick={onTestConnection}
            className="col-span-2 h-12 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/60 text-light-on-surface font-label text-[13.5px] font-medium flex items-center justify-center gap-1.5 active:bg-light-surface-container-low disabled:opacity-45 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[17px]" aria-hidden="true">
              network_check
            </span>
            <span>{testingConn ? '测试中...' : '测试连接'}</span>
          </button>

          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => {
              setShowAddAccountPass(false);
              void onSaveAccount();
            }}
            className="col-span-3 h-12 rounded-xl bg-light-primary text-light-on-primary font-label text-[14px] font-semibold flex items-center justify-center gap-1.5 shadow-xs active:opacity-90 disabled:opacity-45 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              add_link
            </span>
            <span>{savingAccount ? '正在连接...' : '保存并连接账户'}</span>
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // L2 · Screen 15: 恢复加密配置 (Segmented Control + 16px Dashed Card + Radio)
  // =========================================================================
  if (subPage === 'restore') {
    const canRestore = isNativeClient && !restoringBackup && Boolean(restoreContent.trim()) && Boolean(restorePass);
    return (
      <div className="md:hidden flex-1 min-h-0 flex flex-col bg-light-surface overflow-hidden">
        <div className={`shrink-0 bg-light-surface ${topSafePadding}`}>
          <header className="h-11 px-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onCloseRestore}
              className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-light-on-surface active:bg-light-surface-container-low cursor-pointer linen-touch-compact"
              aria-label="返回"
            >
              <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
                arrow_back
              </span>
            </button>
            <h1 className="font-headline text-[16px] font-semibold text-light-on-surface truncate">
              恢复加密配置
            </h1>
            <span className="w-9 h-9 shrink-0" aria-hidden="true" />
          </header>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-clip linen-scroll px-4 pt-2 pb-6 space-y-4">
          {/* Top Native Segmented Control (10px #F5E5DD track + 8px white shadowed thumb) */}
          <div
            role="tablist"
            aria-label="恢复来源"
            className="grid grid-cols-2 gap-1 p-1 rounded-[10px] bg-[#F5E5DD]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={restoreSourceTab === 'file'}
              onClick={() => onChangeRestoreSourceTab('file')}
              className={`h-9 rounded-lg font-label text-[13px] transition-all cursor-pointer linen-touch-compact ${
                restoreSourceTab === 'file'
                  ? 'bg-light-surface-container-lowest text-light-on-surface font-semibold shadow-[0_1px_4px_rgba(45,34,29,0.08)]'
                  : 'text-light-on-surface-variant font-medium'
              }`}
            >
              从文件导入
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={restoreSourceTab === 'paste'}
              onClick={() => onChangeRestoreSourceTab('paste')}
              className={`h-9 rounded-lg font-label text-[13px] transition-all cursor-pointer linen-touch-compact ${
                restoreSourceTab === 'paste'
                  ? 'bg-light-surface-container-lowest text-light-on-surface font-semibold shadow-[0_1px_4px_rgba(45,34,29,0.08)]'
                  : 'text-light-on-surface-variant font-medium'
              }`}
            >
              粘贴加密文本
            </button>
          </div>

          {/* Source Content Area */}
          {restoreSourceTab === 'file' ? (
            <button
              type="button"
              disabled={pickingBackupFile || restoringBackup}
              onClick={onPickBackupFile}
              className="w-full rounded-2xl border-[1.5px] border-dashed border-light-outline-variant/85 bg-[#FFF9F6] px-4 py-6 flex flex-col items-center justify-center text-center gap-2 active:bg-[#FFF1EB] transition-colors cursor-pointer disabled:opacity-60"
            >
              <div className="w-11 h-11 rounded-xl bg-[#FFF1EB] text-light-primary flex items-center justify-center">
                <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
                  {restoreFileName ? 'description' : 'upload_file'}
                </span>
              </div>
              {restoreFileName ? (
                <>
                  <p className="font-label text-[13.5px] font-semibold text-light-on-surface break-all max-w-full">
                    {restoreFileName}
                  </p>
                  <div className="flex items-center justify-center gap-1.5 flex-wrap">
                    <span className="px-2 py-0.5 rounded-[6px] bg-[#E4F0EE] text-light-secondary font-label text-[11px] font-medium">
                      导出于 {formatBackupTimestamp(restoreMeta?.createdAt)}
                    </span>
                    {restoreMeta?.appVersion && (
                      <span className="px-2 py-0.5 rounded-[6px] bg-light-surface-container-low text-light-on-surface-variant font-label text-[11px]">
                        v{restoreMeta.appVersion}
                      </span>
                    )}
                  </div>
                  <span className="font-label text-[11.5px] text-light-primary mt-0.5">
                    轻触更换备份文件
                  </span>
                </>
              ) : (
                <>
                  <p className="font-label text-[14px] font-semibold text-light-on-surface">
                    {pickingBackupFile ? '正在打开系统文件选择器...' : '选择 .linenbackup 备份文件'}
                  </p>
                  <p className="font-body text-[12px] text-light-on-surface-variant">
                    支持桌面端、Android 与鸿蒙导出的跨端加密配置包
                  </p>
                </>
              )}
            </button>
          ) : (
            <section className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/30 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-label text-[13px] font-medium text-light-on-surface">
                  粘贴 .linenbackup 加密文本
                </span>
                {restoreMeta && (
                  <span className="px-2 py-0.5 rounded-[6px] bg-[#E4F0EE] text-light-secondary font-label text-[10.5px] font-medium">
                    已识别 · {formatBackupTimestamp(restoreMeta.createdAt)}
                  </span>
                )}
              </div>
              <textarea
                rows={5}
                value={restoreContent}
                onChange={(e) => onChangeRestorePaste(e.target.value)}
                placeholder={'粘贴完整的 {"app":"LinenMail","format":"linenmail-backup-v1",...} 文本'}
                className="w-full p-3 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 font-mono text-[12px] leading-relaxed text-light-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary/60 resize-none"
              />
            </section>
          )}

          {/* Restore Mode Radio Grouped White Card */}
          <section className="space-y-2">
            <h2 className="px-1 font-label text-[12px] font-medium text-light-on-surface-variant">
              恢复方式
            </h2>
            <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/30 divide-y divide-light-outline-variant/25 overflow-hidden">
              <button
                type="button"
                onClick={() => onChangeRestoreMode('merge')}
                className="w-full px-4 py-3.5 flex items-start gap-3 text-left active:bg-light-surface-container-low cursor-pointer"
              >
                <span
                  className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                    restoreMode === 'merge' ? 'border-light-primary' : 'border-light-outline-variant'
                  }`}
                >
                  {restoreMode === 'merge' && (
                    <span className="w-2 h-2 rounded-full bg-light-primary" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="font-label text-[14px] font-medium text-light-on-surface">
                      智能合并
                    </span>
                    <span className="px-1.5 py-0.5 rounded-[6px] bg-[#FFF1EB] text-light-primary font-label text-[10.5px] font-medium">
                      推荐
                    </span>
                  </div>
                  <p className="mt-0.5 font-body text-[12px] text-light-on-surface-variant leading-relaxed">
                    保留本机现有账户、规则与标签，仅补充导入备份中的新增项目。
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onChangeRestoreMode('replace')}
                className="w-full px-4 py-3.5 flex items-start gap-3 text-left active:bg-light-surface-container-low cursor-pointer"
              >
                <span
                  className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                    restoreMode === 'replace' ? 'border-light-primary' : 'border-light-outline-variant'
                  }`}
                >
                  {restoreMode === 'replace' && (
                    <span className="w-2 h-2 rounded-full bg-light-primary" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <span className="font-label text-[14px] font-medium text-light-on-surface">
                    清空旧配置覆盖
                  </span>
                  <p className="mt-0.5 font-body text-[12px] text-light-on-surface-variant leading-relaxed">
                    用备份中的邮箱、AI 模型、规则与标签完整覆盖当前配置（不删除历史邮件缓存）。
                  </p>
                </div>
              </button>
            </div>
          </section>

          {/* Decryption Passphrase Card */}
          <section className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/30 p-4 space-y-2">
            <label
              htmlFor="mobile-restore-pass"
              className="block font-label text-[13px] font-medium text-light-on-surface"
            >
              备份解密口令
            </label>
            <div className="relative">
              <input
                id="mobile-restore-pass"
                type={showRestorePass ? 'text' : 'password'}
                value={restorePass}
                onChange={(e) => onChangeRestorePass(e.target.value)}
                autoComplete="current-password"
                placeholder="请输入导出此备份时设置的口令"
                className="w-full h-11 px-3.5 pr-14 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 font-body text-[14px] text-light-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary/60"
              />
              <button
                type="button"
                onClick={onToggleShowRestorePass}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded-md font-label text-[12px] text-light-on-surface-variant cursor-pointer linen-touch-compact"
              >
                {showRestorePass ? '隐藏' : '显示'}
              </button>
            </div>
          </section>

          {!isNativeClient && (
            <div className="rounded-xl bg-light-surface-container-low px-3.5 py-2.5 font-body text-[12px] text-light-on-surface-variant">
              加密配置恢复仅在素笺桌面端或 Android / 鸿蒙客户端中可用。
            </div>
          )}

          {restoreError && (
            <div className="rounded-xl bg-light-error-container px-3.5 py-2.5 font-body text-[12.5px] text-light-on-error-container">
              {restoreError}
            </div>
          )}

          {restoreSummary && (
            <div className="rounded-2xl bg-[#E4F0EE] border border-light-secondary/25 p-4 space-y-2">
              <div className="flex items-center gap-2 text-light-secondary">
                <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
                  check_circle
                </span>
                <h3 className="font-label text-[14px] font-semibold text-light-on-surface">
                  配置恢复完成
                </h3>
              </div>
              <p className="font-body text-[12.5px] text-light-on-surface-variant leading-relaxed">
                已导入 {restoreSummary.accountsCount} 个邮箱账户、{restoreSummary.llmProfilesCount} 个 AI 模型、{restoreSummary.filterRulesCount} 条过滤规则、{restoreSummary.labelsCount} 个个人标签。
              </p>
            </div>
          )}
        </div>

        {/* Bottom Elevated Full-Width 12px Primary Button */}
        <div className="shrink-0 bg-light-surface/95 backdrop-blur-md border-t border-light-outline-variant/25 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+14px)]">
          <button
            type="button"
            disabled={!canRestore}
            onClick={() => void onSubmitRestore()}
            className="w-full h-12 rounded-xl bg-light-primary text-light-on-primary font-label text-[14.5px] font-semibold flex items-center justify-center gap-2 shadow-xs active:opacity-90 disabled:opacity-45 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
              lock_open
            </span>
            <span>{restoringBackup ? '正在解密并恢复...' : '解密并恢复配置'}</span>
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // L2 · 通讯录同步与导入 (CardDAV / VCF / CSV)
  // =========================================================================
  if (subPage === 'contacts') {
    const activeCardDavPreset =
      CARDDAV_PRESETS.find((p) => p.id === selectedCardDavPresetId) || CARDDAV_PRESETS[0];

    return (
      <div className="md:hidden flex-1 min-h-0 flex flex-col bg-light-surface overflow-hidden">
        <div className={`shrink-0 bg-light-surface ${topSafePadding}`}>
          <header className="h-11 px-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onChangeSubPage('overview')}
              className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-light-on-surface active:bg-light-surface-container-low cursor-pointer linen-touch-compact"
              aria-label="返回"
            >
              <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
                arrow_back
              </span>
            </button>
            <h1 className="font-headline text-[16px] font-semibold text-light-on-surface truncate">
              通讯录同步与导入
            </h1>
            <button
              type="button"
              onClick={() => onNavigate('contacts')}
              className="px-2 py-1 rounded-lg font-label text-[13px] font-medium text-light-primary active:bg-[#FFF1EB] cursor-pointer linen-touch-compact"
            >
              通讯录
            </button>
          </header>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-clip linen-scroll px-4 pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+28px)] space-y-4">
          {/* Local Import Card */}
          <section className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/30 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-label text-[14px] font-semibold text-light-on-surface">
                  导入本地通讯录文件
                </h2>
                <p className="font-body text-[12px] text-light-on-surface-variant mt-0.5">
                  当前已索引 {directoryContactCount} 位联系人，支持 vCard (.vcf) 与 CSV
                </p>
              </div>
              <span className="px-2 py-0.5 rounded-[6px] bg-light-surface-container-low text-light-on-surface-variant font-label text-[11px]">
                VCF / CSV
              </span>
            </div>

            <button
              type="button"
              disabled={importingFile}
              onClick={onTriggerContactsFileImport}
              className="w-full h-11 rounded-xl bg-light-surface-container-low border border-light-outline-variant/50 text-light-on-surface font-label text-[13.5px] font-medium flex items-center justify-center gap-1.5 active:bg-light-surface-container cursor-pointer disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                upload_file
              </span>
              <span>{importingFile ? '正在解析联系人...' : '选择 .vcf / .csv 文件导入'}</span>
            </button>

            {contactSyncToast && (
              <div className="rounded-xl bg-[#E4F0EE] px-3 py-2 font-body text-[12px] text-light-on-surface">
                {contactSyncToast}
              </div>
            )}
          </section>

          {/* CardDAV Cloud Sync Form */}
          <section className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/30 p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-label text-[14px] font-semibold text-light-on-surface">
                CardDAV 企业通讯录同步
              </h2>
              {cardDavLastSyncInfo && (
                <span className="px-2 py-0.5 rounded-[6px] bg-[#E4F0EE] text-light-secondary font-label text-[10.5px]">
                  已同步
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              {CARDDAV_PRESETS.map((preset) => {
                const active = preset.id === selectedCardDavPresetId;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onSelectCardDavPreset(preset.id)}
                    className={`px-3 py-2 rounded-lg border text-left font-label text-[12px] transition-colors cursor-pointer linen-touch-compact ${
                      active
                        ? 'border-light-primary bg-[#FFF1EB] text-light-primary font-semibold'
                        : 'border-light-outline-variant/40 bg-light-surface-container-low/60 text-light-on-surface'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <p className="font-body text-[11.5px] text-light-on-surface-variant leading-relaxed">
              {activeCardDavPreset.hint}
            </p>

            <div className="space-y-1.5">
              <label className="block font-label text-[12px] text-light-on-surface-variant">
                CardDAV 服务器地址
              </label>
              <input
                type="url"
                value={cardDavServerUrl}
                onChange={(e) => onChangeCardDavServerUrl(e.target.value)}
                placeholder="https://dav.exmail.qq.com"
                className="w-full h-11 px-3.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 font-body text-[13.5px] text-light-on-surface"
              />
            </div>

            <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
              <div className="min-w-0">
                <p className="font-label text-[13px] font-medium text-light-on-surface">
                  复用默认邮箱凭据
                </p>
                <p className="font-body text-[11.5px] text-light-on-surface-variant truncate">
                  {defaultAccountEmail}
                </p>
              </div>
              <input
                type="checkbox"
                checked={cardDavUseDefaultAccount}
                onChange={(e) => onChangeCardDavUseDefaultAccount(e.target.checked)}
                className="w-4 h-4 accent-light-primary shrink-0"
              />
            </label>

            {!cardDavUseDefaultAccount && (
              <div className="space-y-3 pt-1">
                <input
                  type="text"
                  value={cardDavUsername}
                  onChange={(e) => onChangeCardDavUsername(e.target.value)}
                  placeholder="CardDAV 账号 / 邮箱"
                  className="w-full h-11 px-3.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 font-body text-[13.5px] text-light-on-surface"
                />
                <input
                  type="password"
                  value={cardDavPassword}
                  onChange={(e) => onChangeCardDavPassword(e.target.value)}
                  placeholder={
                    cardDavHasStoredPassword ? '已保存密码（留空则沿用）' : '输入 CardDAV 授权码或密码'
                  }
                  className="w-full h-11 px-3.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 font-body text-[13.5px] text-light-on-surface"
                />
              </div>
            )}

            {cardDavError && (
              <div className="rounded-xl bg-light-error-container px-3 py-2 font-body text-[12px] text-light-on-error-container">
                {cardDavError}
              </div>
            )}

            {cardDavSuccess && (
              <div className="rounded-xl bg-[#E4F0EE] px-3 py-2 font-body text-[12px] text-light-on-surface">
                {cardDavSuccess}
              </div>
            )}

            <button
              type="button"
              disabled={syncingCardDav || !cardDavServerUrl.trim()}
              onClick={() => void onSubmitCardDavSync()}
              className="w-full h-12 rounded-xl bg-light-primary text-light-on-primary font-label text-[14px] font-semibold flex items-center justify-center gap-1.5 active:opacity-90 disabled:opacity-45 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                sync
              </span>
              <span>{syncingCardDav ? '正在拉取通讯录...' : '立即同步 CardDAV 通讯录'}</span>
            </button>
          </section>
        </div>
      </div>
    );
  }

  // =========================================================================
  // L2 · 发信落款签名
  // =========================================================================
  if (subPage === 'signature') {
    const activeMobileSigAccount =
      signatureScope === 'default'
        ? null
        : accounts.find((acc) => normalizeSignatureAccountKey(acc.email) === signatureScope) ||
          null;
    const activeEmailKey = activeMobileSigAccount
      ? normalizeSignatureAccountKey(activeMobileSigAccount.email)
      : '';
    const currentMobileSigValue = activeMobileSigAccount
      ? accountSigDrafts[activeEmailKey] ?? ''
      : signatureDraft;
    const isMobileAccountFallback =
      Boolean(activeMobileSigAccount) && currentMobileSigValue.trim().length === 0;
    const mobilePreviewText = isMobileAccountFallback ? signatureDraft : currentMobileSigValue;

    const updateMobileActiveSig = (nextVal: string) => {
      setSignatureSavedNotice(false);
      if (!activeMobileSigAccount) {
        setSignatureDraft(nextVal);
        return;
      }
      setAccountSigDrafts((prev) => {
        const next = { ...prev };
        if (nextVal.length === 0) {
          delete next[activeEmailKey];
        } else {
          next[activeEmailKey] = nextVal;
        }
        return next;
      });
    };

    const handleMobileQuickSyntax = (action: SignatureMarkdownAction) => {
      const res = applySignatureMarkdownAction(
        mobileSigTextareaRef.current,
        currentMobileSigValue,
        action
      );
      updateMobileActiveSig(res.nextValue);
      window.requestAnimationFrame(() => {
        const el = mobileSigTextareaRef.current;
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
      <div className="md:hidden flex-1 min-h-0 flex flex-col bg-light-surface overflow-hidden">
        <div className={`shrink-0 bg-light-surface ${topSafePadding}`}>
          <header className="h-11 px-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onChangeSubPage('overview')}
              className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-light-on-surface active:bg-light-surface-container-low cursor-pointer linen-touch-compact"
              aria-label="返回"
            >
              <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
                arrow_back
              </span>
            </button>
            <h1 className="font-headline text-[16px] font-semibold text-light-on-surface truncate">
              发信落款签名
            </h1>
            <button
              type="button"
              onClick={() => {
                commitMobileSignatures();
                setSignatureSavedNotice(true);
              }}
              className="px-2 py-1 rounded-lg font-label text-[13.5px] font-semibold text-light-primary active:bg-[#FFF1EB] cursor-pointer linen-touch-compact"
            >
              保存
            </button>
          </header>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-2 pb-6 space-y-3.5">
          {/* Scope Switcher */}
          <div
            role="tablist"
            aria-label="选择签名作用域"
            className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={signatureScope === 'default'}
              onClick={() => setSignatureScope('default')}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-label text-[12.5px] transition-colors cursor-pointer ${
                signatureScope === 'default'
                  ? 'bg-light-primary text-light-on-primary font-semibold'
                  : 'bg-light-surface-container-lowest border border-light-outline-variant/30 text-light-on-surface-variant'
              }`}
            >
              <span>全局默认</span>
            </button>
            {accounts.map((acc) => {
              const emailKey = normalizeSignatureAccountKey(acc.email);
              const isSelected = signatureScope === emailKey;
              const hasOverride = (accountSigDrafts[emailKey] || '').trim().length > 0;
              return (
                <button
                  key={acc.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setSignatureScope(emailKey)}
                  className={`shrink-0 inline-flex items-center gap-1.5 max-w-[200px] px-3 py-1.5 rounded-lg font-label text-[12.5px] transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-light-primary text-light-on-primary font-semibold'
                      : 'bg-light-surface-container-lowest border border-light-outline-variant/30 text-light-on-surface-variant'
                  }`}
                >
                  <span className="truncate">{acc.email}</span>
                  {hasOverride && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        isSelected ? 'bg-light-on-primary' : 'bg-light-secondary'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>

          <section className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/30 p-4 space-y-3">
            <p className="font-body text-[12px] text-light-on-surface-variant leading-relaxed">
              {activeMobileSigAccount
                ? isMobileAccountFallback
                  ? '当前留空，发信时自动使用全局默认签名。'
                  : `已为 ${activeMobileSigAccount.email} 配置专属落款。`
                : '撰写新邮件、回复或转发时，素笺将自动附带此处配置的落款签名；支持 **加粗**、*斜体*、[文字](链接)、--- 分割线。'}
            </p>

            {activeMobileSigAccount && (
              <div className="flex items-center justify-end gap-2">
                {isMobileAccountFallback ? (
                  signatureDraft.trim().length > 0 && (
                    <button
                      type="button"
                      onClick={() => updateMobileActiveSig(signatureDraft)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-light-surface-container-low text-light-primary font-label text-[12px] cursor-pointer"
                    >
                      <span>复制默认签名作为模板</span>
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={() => updateMobileActiveSig('')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-light-surface-container-low text-light-on-surface-variant active:text-light-error font-label text-[12px] cursor-pointer"
                  >
                    <span>恢复跟随默认</span>
                  </button>
                )}
              </div>
            )}

            {/* Mobile Quick Markdown Toolbar */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleMobileQuickSyntax('bold')}
                aria-label="插入加粗语法"
                className="inline-flex items-center justify-center h-8 min-w-[32px] px-2.5 rounded-lg bg-light-surface-container-low active:bg-light-surface-container text-light-on-surface font-bold text-[12.5px] cursor-pointer linen-touch-compact"
              >
                B
              </button>
              <button
                type="button"
                onClick={() => handleMobileQuickSyntax('italic')}
                aria-label="插入斜体语法"
                className="inline-flex items-center justify-center h-8 min-w-[32px] px-2.5 rounded-lg bg-light-surface-container-low active:bg-light-surface-container text-light-on-surface italic font-serif text-[13.5px] cursor-pointer linen-touch-compact"
              >
                I
              </button>
              <button
                type="button"
                onClick={() => handleMobileQuickSyntax('link')}
                aria-label="插入链接语法"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-light-surface-container-low active:bg-light-surface-container text-light-on-surface cursor-pointer linen-touch-compact"
              >
                <span className="material-symbols-outlined text-[17px]! shrink-0" aria-hidden="true">
                  link
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleMobileQuickSyntax('hr')}
                aria-label="插入分割线语法"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-light-surface-container-low active:bg-light-surface-container text-light-on-surface cursor-pointer linen-touch-compact"
              >
                <span className="material-symbols-outlined text-[17px]! shrink-0" aria-hidden="true">
                  horizontal_rule
                </span>
              </button>
            </div>

            <textarea
              ref={mobileSigTextareaRef}
              rows={5}
              value={currentMobileSigValue}
              onChange={(e) => updateMobileActiveSig(e.target.value)}
              placeholder={
                activeMobileSigAccount
                  ? '留空将自动使用全局默认签名…'
                  : '例如：\n**林墨** · *产品设计*\n---\n[官网](https://example.com)'
              }
              className="w-full p-3.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 font-body text-[14px] leading-relaxed text-light-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary/60 resize-none"
            />

            {/* Live Warm-Paper Preview */}
            <div className="space-y-1.5">
              <span className="font-label text-[11.5px] text-light-on-surface-variant/85">
                {isMobileAccountFallback ? '当前预览：跟随全局默认签名' : '实时落款预览'}
              </span>
              <div className="rounded-xl bg-light-surface-container-low/60 border border-light-outline-variant/25 border-l-[3px] border-l-light-primary/55 px-3.5 py-2.5 font-body text-[13px] text-light-on-surface-variant min-h-[46px]">
                {mobilePreviewText.trim() ? (
                  renderSignatureToReactNodes(mobilePreviewText)
                ) : (
                  <span className="italic text-light-on-surface-variant/65">暂无落款内容</span>
                )}
              </div>
            </div>

            {signatureSavedNotice && (
              <p className="font-label text-[12px] text-light-secondary flex items-center gap-1">
                <span className="material-symbols-outlined text-[15px]! shrink-0" aria-hidden="true">
                  check_circle
                </span>
                <span>签名已保存并即时生效</span>
              </p>
            )}
          </section>
        </div>

        <div className="shrink-0 bg-light-surface/95 backdrop-blur-md border-t border-light-outline-variant/25 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+14px)]">
          <button
            type="button"
            onClick={() => {
              commitMobileSignatures();
              onChangeSubPage('overview');
            }}
            className="w-full h-12 rounded-xl bg-light-primary text-light-on-primary font-label text-[14.5px] font-semibold cursor-pointer active:opacity-90"
          >
            保存落款签名
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // L2 · 本地安全与数据说明
  // =========================================================================
  if (subPage === 'security') {
    return (
      <div className="md:hidden flex-1 min-h-0 flex flex-col bg-light-surface overflow-hidden">
        <div className={`shrink-0 bg-light-surface ${topSafePadding}`}>
          <header className="h-11 px-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onChangeSubPage('overview')}
              className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-light-on-surface active:bg-light-surface-container-low cursor-pointer linen-touch-compact"
              aria-label="返回"
            >
              <span className="material-symbols-outlined text-[21px]" aria-hidden="true">
                arrow_back
              </span>
            </button>
            <h1 className="font-headline text-[16px] font-semibold text-light-on-surface truncate">
              本地安全与数据说明
            </h1>
            <span className="w-9 h-9 shrink-0" aria-hidden="true" />
          </header>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+28px)] space-y-4">
          <section className="rounded-2xl bg-[#E4F0EE]/85 border border-light-secondary/20 p-4 flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-light-surface-container-lowest/90 text-light-secondary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                shield_lock
              </span>
            </div>
            <div>
              <h2 className="font-label text-[14px] font-semibold text-light-on-surface">
                零云端中转 · 本地优先架构
              </h2>
              <p className="mt-1 font-body text-[12px] leading-relaxed text-light-on-surface-variant">
                您的所有邮件正文、附件缓存、邮箱授权码与 AI API Key 仅保存于本机应用沙盒，由素笺直连邮箱服务商与您指定的模型端点。
              </p>
            </div>
          </section>

          <section className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/30 divide-y divide-light-outline-variant/25">
            <div className="px-4 py-3.5 flex items-center justify-between gap-3">
              <span className="font-label text-[13.5px] text-light-on-surface">配置备份加密算法</span>
              <span className="px-2 py-0.5 rounded-[6px] bg-[#E4F0EE] text-light-secondary font-label text-[11px] font-medium">
                Argon2id + AES-256-GCM
              </span>
            </div>
            <div className="px-4 py-3.5 flex items-center justify-between gap-3">
              <span className="font-label text-[13.5px] text-light-on-surface">本机存储模式</span>
              <span className="font-body text-[13px] text-light-on-surface-variant">
                {portableMode ? '绿色便携模式' : '应用加密沙盒'}
              </span>
            </div>
            <div className="px-4 py-3.5 space-y-1">
              <span className="block font-label text-[13.5px] text-light-on-surface">数据目录</span>
              <span className="block font-mono text-[11.5px] text-light-on-surface-variant break-all">
                {dataDir || '应用沙盒受保护存储区'}
              </span>
            </div>
          </section>
        </div>
      </div>
    );
  }

  // =========================================================================
  // L1 · Screen 06: 账户与跨端同步中心 (Retains Floating Bottom Dock)
  // =========================================================================
  return (
    <div className="md:hidden flex-1 min-h-0 flex flex-col bg-light-surface overflow-hidden">
      {/* 44px Top Header: Left Title + Right 32x32 Circular #FFF1EB + Icon Button */}
      <div className={`shrink-0 bg-light-surface ${topSafePadding}`}>
        <header className="h-11 px-4 flex items-center justify-between gap-2">
          <h1 className="font-headline text-[19px] font-bold tracking-tight text-light-on-surface truncate">
            账户与同步
          </h1>
          <button
            type="button"
            onClick={() => onChangeSubPage('addAccount')}
            className="w-8 h-8 rounded-full bg-[#FFF1EB] text-light-primary inline-flex items-center justify-center active:opacity-80 cursor-pointer linen-touch-compact shrink-0"
            aria-label="添加邮箱账户"
          >
            <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
              add
            </span>
          </button>
        </header>
      </div>

      {/* Main Scroll Area with Bottom Clearance for Floating Dock */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-clip linen-scroll px-4 pt-2 pb-[120px] space-y-4">
        {/* Profile Header Card (16px Rounded White Card) */}
        <section className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/30 px-4 py-3.5 flex items-center gap-3.5 shadow-[0_2px_12px_-4px_rgba(45,34,29,0.05)]">
          <div className="w-12 h-12 rounded-full bg-[#FFF1EB] border border-light-primary/20 text-light-primary font-headline text-[18px] font-bold flex items-center justify-center shrink-0">
            {profile.initial || profile.name.charAt(0) || '素'}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="font-headline text-[15.5px] font-semibold text-light-on-surface truncate">
              {profile.name}
            </h2>
            <p className="font-body text-[12.5px] text-light-on-surface-variant truncate mt-0.5">
              {defaultAccountEmail}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenProfileSheet}
            className="px-2.5 py-1.5 rounded-lg bg-light-surface-container-low text-light-on-surface font-label text-[12px] font-medium active:bg-light-surface-container cursor-pointer linen-touch-compact shrink-0"
          >
            编辑
          </button>
        </section>

        {/* Grouped Card 1 · 已关联邮箱账户 */}
        <section className="space-y-1.5">
          <div className="px-1 flex items-center justify-between">
            <h3 className="font-label text-[12px] font-medium text-light-on-surface-variant">
              已关联邮箱账户
            </h3>
            <span className="font-label text-[11px] text-light-on-surface-variant">
              {accounts.length} 个账户
            </span>
          </div>

          <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/30 divide-y divide-light-outline-variant/25 overflow-hidden">
            {accounts.length === 0 ? (
              <button
                type="button"
                onClick={() => onChangeSubPage('addAccount')}
                className="w-full px-4 py-4 flex items-center justify-between gap-3 text-left active:bg-light-surface-container-low cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-8 h-8 rounded-xl bg-[#FFF1EB] text-light-primary flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      add
                    </span>
                  </span>
                  <div className="min-w-0">
                    <p className="font-label text-[14px] font-medium text-light-on-surface">
                      连接您的第一个邮箱
                    </p>
                    <p className="font-body text-[12px] text-light-on-surface-variant">
                      支持 QQ / 163 / Gmail / Outlook / 企业邮箱
                    </p>
                  </div>
                </div>
                <span className="material-symbols-outlined text-[19px] text-light-on-surface-variant/70" aria-hidden="true">
                  chevron_right
                </span>
              </button>
            ) : (
              accounts.map((acc) => (
                <div key={acc.id} className="px-4 py-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <span
                        className="mt-1.5 w-2 h-2 rounded-full bg-emerald-600 shrink-0"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-label text-[14px] font-semibold text-light-on-surface truncate max-w-full">
                            {acc.email}
                          </span>
                          {acc.isDefault && (
                            <span className="px-1.5 py-0.5 rounded-[6px] bg-[#FFF1EB] text-light-primary font-label text-[10.5px] font-medium shrink-0">
                              默认
                            </span>
                          )}
                        </div>
                        <p className="font-body text-[11.5px] text-light-on-surface-variant truncate mt-0.5">
                          {acc.description || acc.provider || '邮箱账户'}
                          {acc.imapHost ? ` · ${acc.imapHost}` : ''}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pl-4">
                    {!acc.isDefault && (
                      <button
                        type="button"
                        onClick={() => onSetDefaultAccount(acc.id)}
                        className="px-2.5 py-1 rounded-lg bg-light-surface-container-low text-light-on-surface font-label text-[11.5px] font-medium active:bg-light-surface-container cursor-pointer linen-touch-compact"
                      >
                        设为默认
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteAccount(acc)}
                      className="px-2.5 py-1 rounded-lg bg-light-error-container/55 text-light-error font-label text-[11.5px] font-medium active:bg-light-error-container cursor-pointer linen-touch-compact"
                    >
                      移除
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Grouped Card 2 · 跨端加密同步 */}
        <section className="space-y-1.5">
          <h3 className="px-1 font-label text-[12px] font-medium text-light-on-surface-variant">
            跨端加密同步
          </h3>
          <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/30 divide-y divide-light-outline-variant/25 overflow-hidden">
            <button
              type="button"
              onClick={() => onChangeSubPage('export')}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left active:bg-light-surface-container-low cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-[#E4F0EE] text-light-secondary flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    encrypted
                  </span>
                </span>
                <div className="min-w-0">
                  <p className="font-label text-[14px] font-medium text-light-on-surface truncate">
                    导出加密配置 (.linenbackup)
                  </p>
                  <p className="font-body text-[11.5px] text-light-on-surface-variant truncate mt-0.5">
                    打包邮箱授权、AI 模型与规则至新设备
                  </p>
                </div>
              </div>
              <span className="material-symbols-outlined text-[19px] text-light-on-surface-variant/70 shrink-0" aria-hidden="true">
                chevron_right
              </span>
            </button>

            <button
              type="button"
              onClick={() => onChangeSubPage('restore')}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left active:bg-light-surface-container-low cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-[#FFF1EB] text-light-primary flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    settings_backup_restore
                  </span>
                </span>
                <div className="min-w-0">
                  <p className="font-label text-[14px] font-medium text-light-on-surface truncate">
                    恢复加密配置
                  </p>
                  <p className="font-body text-[11.5px] text-light-on-surface-variant truncate mt-0.5">
                    从 .linenbackup 文件或剪贴板一键还原
                  </p>
                </div>
              </div>
              <span className="material-symbols-outlined text-[19px] text-light-on-surface-variant/70 shrink-0" aria-hidden="true">
                chevron_right
              </span>
            </button>
          </div>
        </section>

        {/* Grouped Card 3 · 通讯录与发信偏好 */}
        <section className="space-y-1.5">
          <h3 className="px-1 font-label text-[12px] font-medium text-light-on-surface-variant">
            通讯录与发信偏好
          </h3>
          <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/30 divide-y divide-light-outline-variant/25 overflow-hidden">
            <button
              type="button"
              onClick={() => onChangeSubPage('contacts')}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left active:bg-light-surface-container-low cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="material-symbols-outlined text-[19px] text-light-on-surface-variant shrink-0" aria-hidden="true">
                  contacts
                </span>
                <span className="font-label text-[14px] font-medium text-light-on-surface truncate">
                  通讯录同步与导入 (CardDAV / VCF)
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <span className="font-body text-[12px] text-light-on-surface-variant">
                  {directoryContactCount} 位
                </span>
                <span className="material-symbols-outlined text-[19px] text-light-on-surface-variant/70" aria-hidden="true">
                  chevron_right
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={handleOpenSignaturePage}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left active:bg-light-surface-container-low cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="material-symbols-outlined text-[19px] text-light-on-surface-variant shrink-0" aria-hidden="true">
                  draw
                </span>
                <span className="font-label text-[14px] font-medium text-light-on-surface truncate">
                  发信落款签名
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0 max-w-[42%]">
                <span className="font-body text-[12px] text-light-on-surface-variant truncate">
                  {signatureSummary}
                </span>
                <span className="material-symbols-outlined text-[19px] text-light-on-surface-variant/70 shrink-0" aria-hidden="true">
                  chevron_right
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onChangeSubPage('security')}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left active:bg-light-surface-container-low cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="material-symbols-outlined text-[19px] text-light-on-surface-variant shrink-0" aria-hidden="true">
                  verified_user
                </span>
                <span className="font-label text-[14px] font-medium text-light-on-surface truncate">
                  本地安全与数据说明
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <span className="px-1.5 py-0.5 rounded-[6px] bg-[#E4F0EE] text-light-secondary font-label text-[10.5px] font-medium">
                  AES-256
                </span>
                <span className="material-symbols-outlined text-[19px] text-light-on-surface-variant/70" aria-hidden="true">
                  chevron_right
                </span>
              </div>
            </button>
          </div>
        </section>
      </div>

      {/* Bottom Sheet: Edit Profile (24px top radius, complete safe-area avoidance) */}
      {profileSheetOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[1px] flex items-end justify-center"
          onClick={onCloseProfileSheet}
        >
          <div
            className="w-full rounded-t-[24px] bg-light-surface-container-lowest px-5 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+18px)] space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-9 h-1 rounded-full bg-light-outline-variant/50 mx-auto" />
            <h2 className="font-headline text-[16.5px] font-semibold text-light-on-surface text-center">
              编辑个人档案
            </h2>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="block font-label text-[12.5px] text-light-on-surface-variant">
                  发信显示昵称
                </label>
                <input
                  type="text"
                  value={nameDraft}
                  onChange={(e) => onChangeNameDraft(e.target.value)}
                  placeholder="例如：林墨"
                  className="w-full h-11 px-3.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 font-body text-[14px] text-light-on-surface"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-label text-[12.5px] text-light-on-surface-variant">
                  头像单字印章
                </label>
                <input
                  type="text"
                  maxLength={2}
                  value={initialDraft}
                  onChange={(e) => onChangeInitialDraft(e.target.value)}
                  placeholder="素"
                  className="w-full h-11 px-3.5 rounded-xl bg-light-surface-container-low border border-light-outline-variant/40 font-body text-[14px] text-light-on-surface"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={onCloseProfileSheet}
                className="h-11 rounded-xl bg-light-surface-container-low text-light-on-surface font-label text-[14px] font-medium cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={onSaveProfile}
                className="h-11 rounded-xl bg-light-primary text-light-on-primary font-label text-[14px] font-semibold cursor-pointer"
              >
                保存档案
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Sheet: Confirm Delete Account */}
      {confirmDeleteAccount && (
        <div
          className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[1px] flex items-end justify-center"
          onClick={() => !deletingAccount && setConfirmDeleteAccount(null)}
        >
          <div
            className="w-full rounded-t-[24px] bg-light-surface-container-lowest px-5 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+18px)] space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-9 h-1 rounded-full bg-light-outline-variant/50 mx-auto" />
            <div className="space-y-1.5 text-center">
              <h2 className="font-headline text-[16.5px] font-semibold text-light-on-surface">
                移除邮箱账户
              </h2>
              <p className="font-body text-[13px] text-light-on-surface-variant leading-relaxed">
                确定移除 <span className="font-semibold text-light-on-surface">{confirmDeleteAccount.email}</span> 吗？本机保存的该账户授权码将被清除，邮箱服务器上的邮件不受影响。
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => setConfirmDeleteAccount(null)}
                className="h-11 rounded-xl bg-light-surface-container-low text-light-on-surface font-label text-[14px] font-medium cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => void handleConfirmDeleteAccount()}
                className="h-11 rounded-xl bg-light-error text-white font-label text-[14px] font-semibold cursor-pointer disabled:opacity-50"
              >
                {deletingAccount ? '正在移除...' : '确认移除'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
