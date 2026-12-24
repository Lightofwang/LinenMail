import React from 'react';
import { ReleaseNotesMarkdown } from './ReleaseNotesMarkdown';
import { SwitchToggle } from './SwitchToggle';
import {
  AppVersionInfo,
  FilterCondition,
  FilterRuleItem,
  ImapFolderItem,
  LabelItem,
  LlmApiFormat,
  LlmProfile,
  SystemSettingsState,
  UpdateCheckResult,
  UpdateDownloadResult,
  UpdateProgressEvent,
  UserProfile,
} from '../types/mail';

export type MobileSettingsSubPage = 'overview' | 'filters' | 'labels' | 'llm' | 'about';

export interface MobileLlmPresetOption {
  key: string;
  label: string;
}

export interface MobileLabelColorOption {
  label: string;
  dotClass: string;
}

export interface MobileSystemSettingsProps {
  hasTopBanner: boolean;
  isMobileNative: boolean;
  subPage: MobileSettingsSubPage;
  onChangeSubPage: (next: MobileSettingsSubPage) => void;

  // Overview / Reading / Sync
  profile?: UserProfile;
  onUpdateProfile?: (next: Partial<UserProfile>) => void;
  effectiveQuietNightMode: boolean;
  systemSettings: SystemSettingsState;
  onUpdateSystemSettings: (next: Partial<SystemSettingsState>) => void;

  // Filters & Blocklist (Screen 07 & Screen 11)
  filters: FilterRuleItem[];
  filterSubTab: 'rules' | 'blocklist';
  onChangeFilterSubTab: (tab: 'rules' | 'blocklist') => void;
  blockInput: string;
  onBlockInputChange: (val: string) => void;
  onAddBlock: () => void;
  onRemoveBlock: (item: string) => void;
  ruleToast: string | null;
  runningRuleId: string | null;
  onToggleFilter: (id: string) => void;
  onRunRuleNow: (rule: FilterRuleItem) => void;
  onDeleteFilter: (id: string) => void;
  onOpenNewRule: () => void;
  onOpenEditRule: (rule: FilterRuleItem) => void;

  // L3 Rule Editor State
  ruleModalOpen: boolean;
  onCloseRuleModal: () => void;
  editingRuleId: string | null;
  ruleName: string;
  onRuleNameChange: (val: string) => void;
  logicMode: 'AND' | 'OR';
  onLogicModeChange: (val: 'AND' | 'OR') => void;
  conditions: FilterCondition[];
  onConditionsChange: (next: FilterCondition[]) => void;
  hasAttachmentCheck: boolean;
  onHasAttachmentCheckChange: (val: boolean) => void;
  actionTagCheck: boolean;
  onActionTagCheckChange: (val: boolean) => void;
  actionTagValue: string;
  onActionTagValueChange: (val: string) => void;
  selectableFolders: ImapFolderItem[];
  hasMultipleAccounts: boolean;
  actionFolderCheck: boolean;
  onActionFolderCheckChange: (val: boolean) => void;
  actionFolderKey: string;
  onActionFolderKeyChange: (val: string) => void;
  actionArchiveCheck: boolean;
  onActionArchiveCheckChange: (val: boolean) => void;
  actionReadCheck: boolean;
  onActionReadCheckChange: (val: boolean) => void;
  actionStarCheck: boolean;
  onActionStarCheckChange: (val: boolean) => void;
  notifyMuted: boolean;
  onNotifyMutedChange: (muted: boolean) => void;
  applyExistingCheck: boolean;
  onApplyExistingCheckChange: (val: boolean) => void;
  liveRuleSummary: string;
  liveMatchCount: number;
  ruleFormError: string | null;
  savingRule: boolean;
  onSaveRule: () => void;

  // Labels (Screen 09 + Bottom Sheet)
  labels: LabelItem[];
  labelColorOptions: readonly MobileLabelColorOption[];
  onOpenNewLabel: () => void;
  onOpenEditLabel: (lbl: LabelItem) => void;
  onDeleteLabel: (id: string) => void;
  onViewTagInInbox: (tag: string) => void;
  labelModalOpen: boolean;
  onCloseLabelModal: () => void;
  editingLabelId: string | null;
  labelNameInput: string;
  onLabelNameInputChange: (val: string) => void;
  labelColorInput: string;
  onLabelColorInputChange: (val: string) => void;
  labelFormError: string | null;
  savingLabel: boolean;
  onSaveLabel: () => void;

  // LLM Profiles (Screen 08 & Screen 12)
  llmProfiles: LlmProfile[];
  onActivateLlm: (id: string) => void;
  onOpenCreateLlm: () => void;
  onOpenEditLlm: (profile: LlmProfile) => void;
  confirmDeleteLlmId: string | null;
  deletingLlmId: string | null;
  onRequestDeleteLlm: (id: string | null) => void;
  onConfirmDeleteLlm: (id: string) => void;

  // L3 LLM Editor State
  llmModalOpen: boolean;
  onCloseLlmModal: () => void;
  editingLlmId: string | null;
  editingLlmHasApiKey: boolean;
  llmPresets: readonly MobileLlmPresetOption[];
  activePreset: string | null;
  onPresetClick: (key: string) => void;
  llmApiFormat: LlmApiFormat;
  onLlmApiFormatChange: (fmt: LlmApiFormat) => void;
  llmName: string;
  onLlmNameChange: (val: string) => void;
  llmUrl: string;
  onLlmUrlChange: (val: string) => void;
  llmKey: string;
  onLlmKeyChange: (val: string) => void;
  showKey: boolean;
  onToggleShowKey: () => void;
  llmModel: string;
  onLlmModelChange: (val: string) => void;
  llmTemp: string;
  onLlmTempChange: (val: string) => void;
  enableTranslate: boolean;
  onEnableTranslateChange: (val: boolean) => void;
  enablePolish: boolean;
  onEnablePolishChange: (val: boolean) => void;
  basePreview: string;
  endpointSuffixPreview: string;
  modelPreview: string;
  llmConnStatus: string;
  testingLlm: boolean;
  onTestLlm: () => void;
  onSaveLlmProfile: () => void;

  // About, Updates & Cache (Screen 13)
  versionInfo: AppVersionInfo | null;
  updateResult: UpdateCheckResult | null;
  formattedLastCheckTime: string;
  checkingUpdate: boolean;
  downloadingUpdate: boolean;
  installingUpdate: boolean;
  updateProgress: UpdateProgressEvent | null;
  downloadedPackage: UpdateDownloadResult | null;
  updateError: string | null;
  installNotice: string | null;
  mirrorUrlInput: string;
  onMirrorUrlInputChange: (val: string) => void;
  mirrorError: string | null;
  mirrorSavedToast: string | null;
  onSaveMirrorUrl: () => void;
  onResetMirrorUrl: () => void;
  onCheckForUpdates: () => void;
  onDownloadUpdate: () => void;
  onCancelDownload: () => void;
  onInstallUpdate: () => void;
  onOpenManualRelease: () => void;
  onOpenReleaseNoteLink: (url: string) => void;
  formatUpdateBytes: (bytes: number) => string;
  clearingCache: boolean;
  onClearCacheClick: () => void;
}

const TRANSLATION_LANG_OPTIONS = [
  { id: 'auto' as const, label: '自动识别' },
  { id: 'zh-CN' as const, label: '简体中文' },
  { id: 'en' as const, label: 'English' },
  { id: 'ja' as const, label: '日本語' },
];

const SYNC_FREQ_OPTIONS = ['实时推送', '每 5 分钟', '每 15 分钟', '手动'] as const;

const FILTER_FIELDS: FilterCondition['field'][] = ['发件人', '主题', '正文'];
const FILTER_OPS: FilterCondition['op'][] = ['包含', '不包含', '完全等于'];

export const MobileSystemSettings: React.FC<MobileSystemSettingsProps> = ({
  hasTopBanner,
  isMobileNative,
  subPage,
  onChangeSubPage,
  profile,
  onUpdateProfile,
  effectiveQuietNightMode,
  systemSettings,
  onUpdateSystemSettings,
  filters,
  filterSubTab,
  onChangeFilterSubTab,
  blockInput,
  onBlockInputChange,
  onAddBlock,
  onRemoveBlock,
  ruleToast,
  runningRuleId,
  onToggleFilter,
  onRunRuleNow,
  onDeleteFilter,
  onOpenNewRule,
  onOpenEditRule,
  ruleModalOpen,
  onCloseRuleModal,
  editingRuleId,
  ruleName,
  onRuleNameChange,
  logicMode,
  onLogicModeChange,
  conditions,
  onConditionsChange,
  hasAttachmentCheck,
  onHasAttachmentCheckChange,
  actionTagCheck,
  onActionTagCheckChange,
  actionTagValue,
  onActionTagValueChange,
  selectableFolders,
  hasMultipleAccounts,
  actionFolderCheck,
  onActionFolderCheckChange,
  actionFolderKey,
  onActionFolderKeyChange,
  actionArchiveCheck,
  onActionArchiveCheckChange,
  actionReadCheck,
  onActionReadCheckChange,
  actionStarCheck,
  onActionStarCheckChange,
  notifyMuted,
  onNotifyMutedChange,
  applyExistingCheck,
  onApplyExistingCheckChange,
  liveRuleSummary,
  liveMatchCount,
  ruleFormError,
  savingRule,
  onSaveRule,
  labels,
  labelColorOptions,
  onOpenNewLabel,
  onOpenEditLabel,
  onDeleteLabel,
  onViewTagInInbox,
  labelModalOpen,
  onCloseLabelModal,
  editingLabelId,
  labelNameInput,
  onLabelNameInputChange,
  labelColorInput,
  onLabelColorInputChange,
  labelFormError,
  savingLabel,
  onSaveLabel,
  llmProfiles,
  onActivateLlm,
  onOpenCreateLlm,
  onOpenEditLlm,
  confirmDeleteLlmId,
  deletingLlmId,
  onRequestDeleteLlm,
  onConfirmDeleteLlm,
  llmModalOpen,
  onCloseLlmModal,
  editingLlmId,
  editingLlmHasApiKey,
  llmPresets,
  activePreset,
  onPresetClick,
  llmApiFormat,
  onLlmApiFormatChange,
  llmName,
  onLlmNameChange,
  llmUrl,
  onLlmUrlChange,
  llmKey,
  onLlmKeyChange,
  showKey,
  onToggleShowKey,
  llmModel,
  onLlmModelChange,
  llmTemp,
  onLlmTempChange,
  enableTranslate,
  onEnableTranslateChange,
  enablePolish,
  onEnablePolishChange,
  basePreview,
  endpointSuffixPreview,
  modelPreview,
  llmConnStatus,
  testingLlm,
  onTestLlm,
  onSaveLlmProfile,
  versionInfo,
  updateResult,
  formattedLastCheckTime,
  checkingUpdate,
  downloadingUpdate,
  installingUpdate,
  updateProgress,
  downloadedPackage,
  updateError,
  installNotice,
  mirrorUrlInput,
  onMirrorUrlInputChange,
  mirrorError,
  mirrorSavedToast,
  onSaveMirrorUrl,
  onResetMirrorUrl,
  onCheckForUpdates,
  onDownloadUpdate,
  onCancelDownload,
  onInstallUpdate,
  onOpenManualRelease,
  onOpenReleaseNoteLink,
  formatUpdateBytes,
  clearingCache,
  onClearCacheClick,
}) => {
  const safeTopPad = hasTopBanner ? 'pt-1' : 'pt-[calc(0.25rem+env(safe-area-inset-top,0px))]';
  const activeLlm = llmProfiles.find((p) => p.active) || llmProfiles[0] || null;
  const currentVersionLabel = `v${versionInfo?.version || '1.0.0'}`;

  const handleUpdateCondition = (index: number, patch: Partial<FilterCondition>) => {
    const next = conditions.map((item, idx) => (idx === index ? { ...item, ...patch } : item));
    onConditionsChange(next);
  };

  const handleAddCondition = () => {
    onConditionsChange([...conditions, { field: '主题', op: '包含', value: '' }]);
  };

  const handleRemoveCondition = (index: number) => {
    if (conditions.length <= 1) return;
    onConditionsChange(conditions.filter((_, idx) => idx !== index));
  };

  // =========================================================================
  // L3 · Screen 11: Filter Rule Form (Full-Screen Page)
  // =========================================================================
  if (ruleModalOpen) {
    return (
      <div className="md:hidden h-full min-h-0 w-full flex flex-col bg-light-surface overflow-hidden">
        <div className={`shrink-0 w-full bg-light-surface ${safeTopPad} px-4 pb-1`}>
          <header className="h-11 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onCloseRuleModal}
              className="linen-touch-compact px-1 py-1.5 font-label text-[15px] text-light-on-surface-variant active:text-light-on-surface cursor-pointer"
            >
              取消
            </button>
            <h1 className="font-headline text-[16px] font-semibold text-light-on-surface truncate">
              {editingRuleId ? '编辑过滤规则' : '新建过滤规则'}
            </h1>
            <button
              type="button"
              disabled={savingRule}
              onClick={onSaveRule}
              className="linen-touch-compact px-1 py-1.5 font-label text-[15px] font-semibold text-light-primary disabled:opacity-50 cursor-pointer"
            >
              {savingRule ? '保存中' : '保存'}
            </button>
          </header>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto linen-scroll px-4 pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+20px)] flex flex-col gap-4">
          {/* Card 1: Rule Name */}
          <section className="flex flex-col gap-1.5">
            <span className="px-1 font-label text-[11.5px] font-medium text-light-on-surface-variant">
              规则名称
            </span>
            <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 p-3.5">
              <input
                type="text"
                value={ruleName}
                onChange={(e) => onRuleNameChange(e.target.value)}
                placeholder="例如：账单自动归类、项目日报静默"
                className="w-full px-3 py-2.5 rounded-xl bg-light-surface-container-low border-0 font-body text-[14px] text-light-on-surface placeholder:text-light-outline focus:outline-none focus:ring-1 focus:ring-light-primary"
              />
            </div>
          </section>

          {/* Card 2: Match Conditions */}
          <section className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between px-1">
              <span className="font-label text-[11.5px] font-medium text-light-on-surface-variant">
                匹配条件
              </span>
              <button
                type="button"
                onClick={handleAddCondition}
                className="linen-touch-compact inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-light-surface-container-low font-label text-[12px] text-light-primary cursor-pointer"
              >
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  add
                </span>
                <span>加一行条件</span>
              </button>
            </div>

            <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 p-3.5 flex flex-col gap-3">
              {/* Native Segmented Control: AND / OR */}
              <div
                role="group"
                aria-label="条件匹配逻辑"
                className="grid grid-cols-2 gap-1 p-[3px] rounded-[10px] bg-[#F5E5DD]"
              >
                {(
                  [
                    { id: 'AND' as const, label: '全部满足' },
                    { id: 'OR' as const, label: '任一满足' },
                  ]
                ).map((opt) => {
                  const active = logicMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onLogicModeChange(opt.id)}
                      className={`linen-touch-compact h-8 rounded-lg font-label text-[13px] transition-all cursor-pointer ${
                        active
                          ? 'bg-light-surface-container-lowest text-light-on-surface font-semibold shadow-[0_1px_3px_rgba(45,34,29,0.08)]'
                          : 'text-light-on-surface-variant'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col gap-2.5">
                {conditions.map((cond, idx) => (
                  <div
                    key={idx}
                    className="flex flex-col gap-2 p-2.5 rounded-xl bg-light-surface-container-low/70"
                  >
                    <div className="flex items-center gap-2">
                      <select
                        aria-label="匹配字段"
                        value={cond.field}
                        onChange={(e) =>
                          handleUpdateCondition(idx, {
                            field: e.target.value as FilterCondition['field'],
                          })
                        }
                        className="linen-touch-compact flex-1 h-9 px-2.5 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant/30 font-label text-[13px] text-light-on-surface focus:outline-none focus:ring-1 focus:ring-light-primary"
                      >
                        {FILTER_FIELDS.map((f) => (
                          <option key={f} value={f}>
                            {f}
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="匹配方式"
                        value={cond.op}
                        onChange={(e) =>
                          handleUpdateCondition(idx, {
                            op: e.target.value as FilterCondition['op'],
                          })
                        }
                        className="linen-touch-compact flex-1 h-9 px-2.5 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant/30 font-label text-[13px] text-light-on-surface focus:outline-none focus:ring-1 focus:ring-light-primary"
                      >
                        {FILTER_OPS.map((op) => (
                          <option key={op} value={op}>
                            {op}
                          </option>
                        ))}
                      </select>

                      {conditions.length > 1 && (
                        <button
                          type="button"
                          aria-label="移除该条件"
                          onClick={() => handleRemoveCondition(idx)}
                          className="linen-touch-compact w-9 h-9 rounded-lg bg-light-surface-container-lowest text-light-on-surface-variant inline-flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                            close
                          </span>
                        </button>
                      )}
                    </div>

                    <input
                      type="text"
                      value={cond.value}
                      onChange={(e) => handleUpdateCondition(idx, { value: e.target.value })}
                      placeholder="输入匹配关键词，如 billing@ 或 发票"
                      className="w-full px-3 py-2 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant/25 font-body text-[13.5px] text-light-on-surface placeholder:text-light-outline focus:outline-none focus:ring-1 focus:ring-light-primary"
                    />
                  </div>
                ))}
              </div>

              <div className="h-[0.5px] bg-light-outline-variant/35" aria-hidden="true" />

              <div className="flex items-center justify-between gap-3">
                <div className="flex flex-col min-w-0">
                  <span className="font-body text-[14px] text-light-on-surface">
                    仅对包含附件的邮件生效
                  </span>
                  <span className="font-body text-[12px] text-light-on-surface-variant">
                    可单独使用，或与其他关键词条件组合
                  </span>
                </div>
                <SwitchToggle
                  checked={hasAttachmentCheck}
                  onChange={onHasAttachmentCheckChange}
                  ariaLabel="仅对包含附件的邮件生效"
                />
              </div>
            </div>
          </section>

          {/* Card 3: Actions */}
          <section className="flex flex-col gap-1.5">
            <span className="px-1 font-label text-[11.5px] font-medium text-light-on-surface-variant">
              自动执行动作
            </span>
            <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 px-3.5 py-1 flex flex-col">
              {/* Tag Action */}
              <div className="py-3 flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-body text-[14px] text-light-on-surface">添加个人标签</span>
                  <SwitchToggle
                    checked={actionTagCheck}
                    onChange={onActionTagCheckChange}
                    ariaLabel="添加个人标签"
                  />
                </div>
                {actionTagCheck && (
                  <div className="flex flex-col gap-2">
                    <input
                      type="text"
                      value={actionTagValue}
                      onChange={(e) => onActionTagValueChange(e.target.value)}
                      placeholder="输入或点选下方已有标签"
                      className="w-full px-3 py-2 rounded-xl bg-light-surface-container-low border-0 font-body text-[13.5px] text-light-on-surface focus:outline-none focus:ring-1 focus:ring-light-primary"
                    />
                    {labels.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {labels.map((lbl) => {
                          const active = actionTagValue.trim() === lbl.name;
                          return (
                            <button
                              key={lbl.id}
                              type="button"
                              onClick={() => onActionTagValueChange(lbl.name)}
                              className={`linen-touch-compact inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-label text-[12px] cursor-pointer ${
                                active
                                  ? 'bg-light-primary/12 text-light-primary ring-1 ring-light-primary/40'
                                  : 'bg-light-surface-container-low text-light-on-surface-variant'
                              }`}
                            >
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${lbl.dotClass}`}
                                aria-hidden="true"
                              />
                              <span>{lbl.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {selectableFolders.length > 0 && (
                <>
                  <div className="h-[0.5px] bg-light-outline-variant/35" aria-hidden="true" />
                  <div className="py-3 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-body text-[14px] text-light-on-surface">
                        直接移入指定文件夹
                      </span>
                      <SwitchToggle
                        checked={actionFolderCheck}
                        onChange={(next) => {
                          onActionFolderCheckChange(next);
                          if (next) {
                            onActionArchiveCheckChange(false);
                            if (!actionFolderKey && selectableFolders[0]) {
                              onActionFolderKeyChange(selectableFolders[0].folderKey);
                            }
                          }
                        }}
                        ariaLabel="直接移入指定文件夹"
                      />
                    </div>
                    {actionFolderCheck && (
                      <select
                        aria-label="选择目标文件夹"
                        value={actionFolderKey}
                        onChange={(e) => onActionFolderKeyChange(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl bg-light-surface-container-low font-body text-[13.5px] text-light-on-surface focus:outline-none focus:ring-1 focus:ring-light-primary"
                      >
                        {selectableFolders.map((f) => (
                          <option key={f.id} value={f.folderKey}>
                            {hasMultipleAccounts ? `${f.displayName} (${f.accountEmail})` : f.displayName}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </>
              )}

              <div className="h-[0.5px] bg-light-outline-variant/35" aria-hidden="true" />
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="font-body text-[14px] text-light-on-surface">自动标记为已读</span>
                <SwitchToggle
                  checked={actionReadCheck}
                  onChange={onActionReadCheckChange}
                  ariaLabel="自动标记为已读"
                />
              </div>

              <div className="h-[0.5px] bg-light-outline-variant/35" aria-hidden="true" />
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="font-body text-[14px] text-light-on-surface">自动添加星标</span>
                <SwitchToggle
                  checked={actionStarCheck}
                  onChange={onActionStarCheckChange}
                  ariaLabel="自动添加星标"
                />
              </div>

              <div className="h-[0.5px] bg-light-outline-variant/35" aria-hidden="true" />
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="font-body text-[14px] text-light-on-surface">跳过收件箱直接归档</span>
                <SwitchToggle
                  checked={actionArchiveCheck}
                  onChange={(next) => {
                    onActionArchiveCheckChange(next);
                    if (next) onActionFolderCheckChange(false);
                  }}
                  ariaLabel="跳过收件箱直接归档"
                />
              </div>

              <div className="h-[0.5px] bg-light-outline-variant/35" aria-hidden="true" />
              <div className="py-3 flex items-center justify-between gap-3">
                <div className="flex flex-col min-w-0">
                  <span className="font-body text-[14px] text-light-on-surface">静默免打扰</span>
                  <span className="font-body text-[12px] text-light-on-surface-variant">
                    命中该规则的新邮件不触发系统通知
                  </span>
                </div>
                <SwitchToggle
                  checked={notifyMuted}
                  onChange={onNotifyMutedChange}
                  ariaLabel="静默免打扰"
                />
              </div>

              <div className="h-[0.5px] bg-light-outline-variant/35" aria-hidden="true" />
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="font-body text-[14px] text-light-on-surface">立即对历史邮件生效</span>
                <SwitchToggle
                  checked={applyExistingCheck}
                  onChange={onApplyExistingCheckChange}
                  ariaLabel="立即对历史邮件生效"
                />
              </div>
            </div>
          </section>

          {/* Live Summary */}
          <div className="rounded-xl bg-light-secondary-container/35 px-3.5 py-3 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-label text-[12px] font-medium text-light-secondary">规则预览</span>
              <span className="px-1.5 py-0.5 rounded-[6px] bg-light-secondary/12 font-mono text-[11px] text-light-secondary tabular-nums">
                预计命中 {liveMatchCount} 封
              </span>
            </div>
            <p className="font-body text-[12.5px] leading-relaxed text-light-on-surface">
              {liveRuleSummary}
            </p>
          </div>

          {ruleFormError && (
            <p role="alert" className="px-1 font-body text-[12.5px] text-light-error">
              {ruleFormError}
            </p>
          )}

          <button
            type="button"
            disabled={savingRule}
            onClick={onSaveRule}
            className="w-full h-12 rounded-xl bg-light-primary text-light-on-primary font-label text-[15px] font-medium active:opacity-90 disabled:opacity-60 cursor-pointer"
          >
            {savingRule ? '保存中...' : editingRuleId ? '保存修改' : '保存过滤规则'}
          </button>
        </div>
      </div>
    );
  }

  // =========================================================================
  // L3 · Screen 12: AI Model Form (Full-Screen Page)
  // =========================================================================
  if (llmModalOpen) {
    return (
      <div className="md:hidden h-full min-h-0 w-full flex flex-col bg-light-surface overflow-hidden">
        <div className={`shrink-0 w-full bg-light-surface ${safeTopPad} px-4 pb-1`}>
          <header className="h-11 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onCloseLlmModal}
              className="linen-touch-compact px-1 py-1.5 font-label text-[15px] text-light-on-surface-variant active:text-light-on-surface cursor-pointer"
            >
              取消
            </button>
            <h1 className="font-headline text-[16px] font-semibold text-light-on-surface truncate">
              {editingLlmId ? '编辑 AI 模型' : '添加 AI 模型'}
            </h1>
            <button
              type="button"
              onClick={onSaveLlmProfile}
              className="linen-touch-compact px-1 py-1.5 font-label text-[15px] font-semibold text-light-primary cursor-pointer"
            >
              保存
            </button>
          </header>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto linen-scroll px-4 pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+20px)] flex flex-col gap-4">
          {/* Quick Presets */}
          <section className="flex flex-col gap-1.5">
            <span className="px-1 font-label text-[11.5px] font-medium text-light-on-surface-variant">
              常用服务商模板
            </span>
            <div className="flex flex-wrap gap-1.5">
              {llmPresets.map((preset) => {
                const active = activePreset === preset.key;
                return (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() => onPresetClick(preset.key)}
                    className={`linen-touch-compact px-3 py-1.5 rounded-lg font-label text-[12.5px] transition-colors cursor-pointer ${
                      active
                        ? 'bg-light-secondary-container text-light-on-secondary-container font-medium'
                        : 'bg-light-surface-container-lowest border border-light-outline-variant/25 text-light-on-surface-variant'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Grouped Configuration White Card */}
          <section className="flex flex-col gap-1.5">
            <span className="px-1 font-label text-[11.5px] font-medium text-light-on-surface-variant">
              接口与模型参数
            </span>
            <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 p-3.5 flex flex-col gap-3">
              {/* Protocol Segmented Control */}
              <div className="flex flex-col gap-1.5">
                <span className="font-label text-[12px] text-light-on-surface-variant">接口协议格式</span>
                <div
                  role="group"
                  aria-label="接口协议格式"
                  className="grid grid-cols-2 gap-1 p-[3px] rounded-[10px] bg-[#F5E5DD]"
                >
                  {(
                    [
                      { id: 'openai' as const, label: 'OpenAI 兼容' },
                      { id: 'anthropic' as const, label: 'Claude 原生' },
                    ]
                  ).map((fmt) => {
                    const active = llmApiFormat === fmt.id;
                    return (
                      <button
                        key={fmt.id}
                        type="button"
                        onClick={() => onLlmApiFormatChange(fmt.id)}
                        className={`linen-touch-compact h-8 rounded-lg font-label text-[13px] transition-all cursor-pointer ${
                          active
                            ? 'bg-light-surface-container-lowest text-light-on-surface font-semibold shadow-[0_1px_3px_rgba(45,34,29,0.08)]'
                            : 'text-light-on-surface-variant'
                        }`}
                      >
                        {fmt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="h-[0.5px] bg-light-outline-variant/35" aria-hidden="true" />

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-[12px] text-light-on-surface-variant">配置名称</span>
                <input
                  type="text"
                  value={llmName}
                  onChange={(e) => onLlmNameChange(e.target.value)}
                  placeholder="例如：DeepSeek V3 / Claude 网关"
                  className="w-full px-3 py-2.5 rounded-xl bg-light-surface-container-low border-0 font-body text-[14px] text-light-on-surface focus:outline-none focus:ring-1 focus:ring-light-primary"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-[12px] text-light-on-surface-variant">
                  API Base URL
                </span>
                <input
                  type="url"
                  value={llmUrl}
                  onChange={(e) => onLlmUrlChange(e.target.value)}
                  placeholder={
                    llmApiFormat === 'anthropic'
                      ? 'https://api.anthropic.com/v1'
                      : 'https://api.openai.com/v1'
                  }
                  className="w-full px-3 py-2.5 rounded-xl bg-light-surface-container-low border-0 font-mono text-[13px] text-light-on-surface focus:outline-none focus:ring-1 focus:ring-light-primary"
                />
              </label>

              <div className="grid grid-cols-3 gap-2.5">
                <label className="col-span-2 flex flex-col gap-1.5">
                  <span className="font-label text-[12px] text-light-on-surface-variant">
                    模型名称 (Model)
                  </span>
                  <input
                    type="text"
                    value={llmModel}
                    onChange={(e) => onLlmModelChange(e.target.value)}
                    placeholder="gpt-4o-mini"
                    className="w-full px-3 py-2.5 rounded-xl bg-light-surface-container-low border-0 font-mono text-[13px] text-light-on-surface focus:outline-none focus:ring-1 focus:ring-light-primary"
                  />
                </label>

                <label className="col-span-1 flex flex-col gap-1.5">
                  <span className="font-label text-[12px] text-light-on-surface-variant">温度</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max={llmApiFormat === 'anthropic' ? '1' : '2'}
                    value={llmTemp}
                    onChange={(e) => onLlmTempChange(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-light-surface-container-low border-0 font-mono text-[13px] tabular-nums text-light-on-surface focus:outline-none focus:ring-1 focus:ring-light-primary"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-[12px] text-light-on-surface-variant">API Key</span>
                  {editingLlmId && editingLlmHasApiKey && (
                    <span className="px-1.5 py-0.5 rounded-[6px] bg-light-secondary-container/60 text-light-on-secondary-container font-label text-[10.5px]">
                      已加密保存 · 留空保持不变
                    </span>
                  )}
                </div>
                <div className="relative flex items-center">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={llmKey}
                    onChange={(e) => onLlmKeyChange(e.target.value)}
                    autoComplete="off"
                    placeholder={
                      editingLlmId && editingLlmHasApiKey
                        ? '输入新密钥将覆盖原密钥'
                        : llmApiFormat === 'anthropic'
                          ? '输入 sk-ant-... 密钥'
                          : '输入 sk-... 密钥'
                    }
                    className="w-full pl-3 pr-11 py-2.5 rounded-xl bg-light-surface-container-low border-0 font-mono text-[13px] text-light-on-surface focus:outline-none focus:ring-1 focus:ring-light-primary"
                  />
                  <button
                    type="button"
                    aria-label="显示或隐藏 API Key"
                    onClick={onToggleShowKey}
                    className="linen-touch-compact absolute right-1.5 w-8 h-8 rounded-lg inline-flex items-center justify-center text-light-on-surface-variant cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[19px]" aria-hidden="true">
                      {showKey ? 'visibility_off' : 'visibility'}
                    </span>
                  </button>
                </div>
              </label>
            </div>
          </section>

          {/* Capability Switches */}
          <section className="flex flex-col gap-1.5">
            <span className="px-1 font-label text-[11.5px] font-medium text-light-on-surface-variant">
              AI 能力授权
            </span>
            <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 px-3.5 py-1 flex flex-col">
              <div className="py-3 flex items-center justify-between gap-3">
                <div className="flex flex-col min-w-0">
                  <span className="font-body text-[14px] text-light-on-surface">收件箱邮件翻译</span>
                  <span className="font-body text-[12px] text-light-on-surface-variant">
                    阅读外文邮件时一键生成对照译文
                  </span>
                </div>
                <SwitchToggle
                  checked={enableTranslate}
                  onChange={onEnableTranslateChange}
                  ariaLabel="切换收件箱邮件翻译"
                />
              </div>

              <div className="h-[0.5px] bg-light-outline-variant/35" aria-hidden="true" />

              <div className="py-3 flex items-center justify-between gap-3">
                <div className="flex flex-col min-w-0">
                  <span className="font-body text-[14px] text-light-on-surface">写信一键润色美化</span>
                  <span className="font-body text-[12px] text-light-on-surface-variant">
                    自动优化商务措辞与段落结构
                  </span>
                </div>
                <SwitchToggle
                  checked={enablePolish}
                  onChange={onEnablePolishChange}
                  ariaLabel="切换写信一键润色美化"
                />
              </div>
            </div>
          </section>

          {/* Live Endpoint & Connection Status */}
          <div className="rounded-xl bg-light-surface-container-low/85 px-3.5 py-2.5 flex flex-col gap-1">
            <p className="font-mono text-[11.5px] text-light-on-surface-variant break-all">
              POST {basePreview}
              {endpointSuffixPreview} · {modelPreview}
            </p>
            {llmConnStatus !== '待验证' && (
              <p
                className={`font-label text-[12px] break-words ${
                  llmConnStatus.startsWith('连接失败') ? 'text-light-error' : 'text-light-secondary'
                }`}
              >
                {llmConnStatus}
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              disabled={testingLlm}
              onClick={onTestLlm}
              className="h-12 rounded-xl bg-light-surface-container-low text-light-on-surface font-label text-[14px] font-medium disabled:opacity-60 cursor-pointer"
            >
              {testingLlm ? '测试中...' : '测试连通性'}
            </button>
            <button
              type="button"
              onClick={onSaveLlmProfile}
              className="h-12 rounded-xl bg-light-primary text-light-on-primary font-label text-[14px] font-medium cursor-pointer"
            >
              {editingLlmId ? '保存修改' : '保存并启用'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // L2 · Screen 07: Filters & Blocklist
  // =========================================================================
  if (subPage === 'filters') {
    return (
      <div className="md:hidden h-full min-h-0 w-full flex flex-col bg-light-surface overflow-hidden">
        <div className={`shrink-0 w-full bg-light-surface ${safeTopPad} px-4 pb-1`}>
          <header className="h-11 flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label="返回系统设置"
              onClick={() => onChangeSubPage('overview')}
              className="linen-touch-compact w-9 h-9 -ml-1.5 rounded-lg inline-flex items-center justify-center text-light-on-surface active:bg-light-surface-container-low cursor-pointer"
            >
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                arrow_back
              </span>
            </button>
            <h1 className="font-headline text-[16.5px] font-semibold text-light-on-surface truncate">
              过滤与拦截
            </h1>
            <button
              type="button"
              aria-label="新建过滤规则"
              onClick={onOpenNewRule}
              className="linen-touch-compact w-8 h-8 rounded-full bg-[#FFF1EB] text-light-primary inline-flex items-center justify-center active:opacity-80 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                add
              </span>
            </button>
          </header>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto linen-scroll px-4 pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+20px)] flex flex-col gap-3.5">
          {/* Native Segmented Control */}
          <div
            role="tablist"
            aria-label="过滤与拦截切换"
            className="grid grid-cols-2 gap-1 p-[3px] rounded-[10px] bg-[#F5E5DD]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={filterSubTab === 'rules'}
              onClick={() => onChangeFilterSubTab('rules')}
              className={`linen-touch-compact h-8 rounded-lg font-label text-[13px] transition-all cursor-pointer ${
                filterSubTab === 'rules'
                  ? 'bg-light-surface-container-lowest text-light-on-surface font-semibold shadow-[0_1px_3px_rgba(45,34,29,0.08)]'
                  : 'text-light-on-surface-variant'
              }`}
            >
              自动过滤规则 ({filters.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filterSubTab === 'blocklist'}
              onClick={() => onChangeFilterSubTab('blocklist')}
              className={`linen-touch-compact h-8 rounded-lg font-label text-[13px] transition-all cursor-pointer ${
                filterSubTab === 'blocklist'
                  ? 'bg-light-surface-container-lowest text-light-on-surface font-semibold shadow-[0_1px_3px_rgba(45,34,29,0.08)]'
                  : 'text-light-on-surface-variant'
              }`}
            >
              黑名单管理 ({systemSettings.blocklist.length})
            </button>
          </div>

          {ruleToast && (
            <div className="rounded-xl bg-light-secondary-container/45 px-3.5 py-2.5 font-label text-[12.5px] text-light-secondary">
              {ruleToast}
            </div>
          )}

          {filterSubTab === 'rules' ? (
            filters.length === 0 ? (
              <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 p-6 flex flex-col items-center gap-3 text-center">
                <span
                  className="material-symbols-outlined text-[32px] text-light-outline"
                  aria-hidden="true"
                >
                  filter_alt
                </span>
                <div className="flex flex-col gap-1">
                  <span className="font-label text-[14.5px] font-medium text-light-on-surface">
                    暂无自动过滤规则
                  </span>
                  <span className="font-body text-[12.5px] text-light-on-surface-variant">
                    按发件人、主题或附件自动归类、打标签或静默免打扰
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onOpenNewRule}
                  className="mt-1 px-4 h-10 rounded-xl bg-light-primary text-light-on-primary font-label text-[13.5px] font-medium cursor-pointer"
                >
                  新建第一条规则
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {filters.map((rule) => (
                  <div
                    key={rule.id}
                    className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 p-3.5 flex flex-col gap-2.5"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-title text-[14.5px] font-medium text-light-on-surface truncate">
                            {rule.name}
                          </span>
                          <span className="px-1.5 py-0.5 rounded-[6px] bg-light-surface-container-low font-mono text-[10.5px] text-light-on-surface-variant tabular-nums shrink-0">
                            命中 {rule.hits}
                          </span>
                        </div>
                        <p className="font-body text-[12.5px] text-light-on-surface-variant line-clamp-2">
                          {rule.condition}
                        </p>
                      </div>
                      <SwitchToggle
                        checked={rule.enabled}
                        onChange={() => onToggleFilter(rule.id)}
                        ariaLabel={`切换规则 ${rule.name}`}
                      />
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {rule.actionTag && (
                        <span className="px-2 py-0.5 rounded-lg bg-light-surface-container-low font-label text-[11.5px] text-light-primary">
                          标签：{rule.actionTag}
                        </span>
                      )}
                      {rule.actionFolderName && (
                        <span className="px-2 py-0.5 rounded-lg bg-light-surface-container-low font-label text-[11.5px] text-light-secondary">
                          文件夹：{rule.actionFolderName}
                        </span>
                      )}
                      {rule.actionMarkRead && (
                        <span className="px-2 py-0.5 rounded-lg bg-light-surface-container-low font-label text-[11.5px] text-light-on-surface-variant">
                          标为已读
                        </span>
                      )}
                      {rule.actionStar && (
                        <span className="px-2 py-0.5 rounded-lg bg-light-surface-container-low font-label text-[11.5px] text-light-on-surface-variant">
                          加星
                        </span>
                      )}
                      {rule.actionArchive && (
                        <span className="px-2 py-0.5 rounded-lg bg-light-surface-container-low font-label text-[11.5px] text-light-on-surface-variant">
                          归档
                        </span>
                      )}
                      {rule.notifyEnabled === false && (
                        <span className="px-2 py-0.5 rounded-lg bg-light-surface-container-low font-label text-[11.5px] text-light-on-surface-variant">
                          静默免打扰
                        </span>
                      )}
                    </div>

                    <div className="h-[0.5px] bg-light-outline-variant/30" aria-hidden="true" />

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={runningRuleId === rule.id}
                        onClick={() => onRunRuleNow(rule)}
                        className="linen-touch-compact px-2.5 py-1.5 rounded-lg bg-light-surface-container-low text-light-secondary font-label text-[12px] cursor-pointer disabled:opacity-50"
                      >
                        {runningRuleId === rule.id ? '执行中...' : '立即生效'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenEditRule(rule)}
                        className="linen-touch-compact px-2.5 py-1.5 rounded-lg bg-light-surface-container-low text-light-on-surface font-label text-[12px] cursor-pointer"
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteFilter(rule.id)}
                        className="linen-touch-compact px-2.5 py-1.5 rounded-lg bg-light-error-container/35 text-light-error font-label text-[12px] cursor-pointer"
                      >
                        删除
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : (
            <div className="flex flex-col gap-3">
              {/* Blocklist Add Card */}
              <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 p-3.5 flex flex-col gap-2.5">
                <span className="font-body text-[12.5px] text-light-on-surface-variant">
                  来自黑名单邮箱或域名的来信将直接移入废纸篓，不触发通知。
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={blockInput}
                    onChange={(e) => onBlockInputChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        onAddBlock();
                      }
                    }}
                    placeholder="输入邮箱或域名，如 @spam.com"
                    className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-light-surface-container-low border-0 font-mono text-[13px] text-light-on-surface placeholder:text-light-outline focus:outline-none focus:ring-1 focus:ring-light-primary"
                  />
                  <button
                    type="button"
                    onClick={onAddBlock}
                    className="linen-touch-compact shrink-0 px-3.5 h-10 rounded-xl bg-light-primary text-light-on-primary font-label text-[13px] font-medium cursor-pointer"
                  >
                    拦截
                  </button>
                </div>
              </div>

              {/* Blocklist Items */}
              <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 overflow-hidden">
                {systemSettings.blocklist.length === 0 ? (
                  <div className="p-6 text-center font-body text-[13px] text-light-on-surface-variant">
                    暂无拦截名单
                  </div>
                ) : (
                  systemSettings.blocklist.map((entry, idx) => (
                    <div key={entry}>
                      {idx > 0 && (
                        <div className="mx-3.5 h-[0.5px] bg-light-outline-variant/35" aria-hidden="true" />
                      )}
                      <div className="px-3.5 py-3 flex items-center justify-between gap-2.5">
                        <span className="font-mono text-[13px] text-light-on-surface truncate">
                          {entry}
                        </span>
                        <button
                          type="button"
                          onClick={() => onRemoveBlock(entry)}
                          className="linen-touch-compact shrink-0 px-2.5 py-1 rounded-lg bg-light-surface-container-low text-light-error font-label text-[12px] cursor-pointer"
                        >
                          移除
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // L2 · Screen 08: AI Model Config
  // =========================================================================
  if (subPage === 'llm') {
    const activeLang = systemSettings.translationTargetLang || 'auto';
    return (
      <div className="md:hidden h-full min-h-0 w-full flex flex-col bg-light-surface overflow-hidden">
        <div className={`shrink-0 w-full bg-light-surface ${safeTopPad} px-4 pb-1`}>
          <header className="h-11 flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label="返回系统设置"
              onClick={() => onChangeSubPage('overview')}
              className="linen-touch-compact w-9 h-9 -ml-1.5 rounded-lg inline-flex items-center justify-center text-light-on-surface active:bg-light-surface-container-low cursor-pointer"
            >
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                arrow_back
              </span>
            </button>
            <h1 className="font-headline text-[16.5px] font-semibold text-light-on-surface truncate">
              AI 大模型配置
            </h1>
            <button
              type="button"
              aria-label="添加 AI 模型"
              onClick={onOpenCreateLlm}
              className="linen-touch-compact w-8 h-8 rounded-full bg-[#FFF1EB] text-light-primary inline-flex items-center justify-center active:opacity-80 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                add
              </span>
            </button>
          </header>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto linen-scroll px-4 pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+20px)] flex flex-col gap-4">
          {/* Default Translation Target Language */}
          <section className="flex flex-col gap-1.5">
            <span className="px-1 font-label text-[11.5px] font-medium text-light-on-surface-variant">
              默认翻译目标语言
            </span>
            <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 p-3.5 flex flex-col gap-2.5">
              <div className="grid grid-cols-4 gap-1.5">
                {TRANSLATION_LANG_OPTIONS.map((opt) => {
                  const selected = activeLang === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSystemSettings({ translationTargetLang: opt.id })}
                      className={`linen-touch-compact h-9 rounded-lg font-label text-[12.5px] transition-colors cursor-pointer ${
                        selected
                          ? 'bg-light-primary text-light-on-primary font-medium'
                          : 'bg-light-surface-container-low text-light-on-surface-variant'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <span className="font-body text-[11.5px] text-light-on-surface-variant">
                选择「自动识别」时，中文邮件译为英文，外文邮件自动译为简体中文。
              </span>
            </div>
          </section>

          {/* Model Cards */}
          <section className="flex flex-col gap-2">
            <span className="px-1 font-label text-[11.5px] font-medium text-light-on-surface-variant">
              已配置模型 ({llmProfiles.length})
            </span>

            {llmProfiles.length === 0 ? (
              <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 p-6 flex flex-col items-center gap-3 text-center">
                <span
                  className="material-symbols-outlined text-[32px] text-light-outline"
                  aria-hidden="true"
                >
                  auto_awesome
                </span>
                <div className="flex flex-col gap-1">
                  <span className="font-label text-[14.5px] font-medium text-light-on-surface">
                    尚未配置 AI 大模型
                  </span>
                  <span className="font-body text-[12.5px] text-light-on-surface-variant">
                    支持 OpenAI 兼容与 Claude 原生协议，用于邮件翻译与写信润色
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onOpenCreateLlm}
                  className="mt-1 px-4 h-10 rounded-xl bg-light-primary text-light-on-primary font-label text-[13.5px] font-medium cursor-pointer"
                >
                  添加模型配置
                </button>
              </div>
            ) : (
              llmProfiles.map((item) => {
                const isClaude =
                  item.apiFormat === 'anthropic' ||
                  (!item.apiFormat && item.baseUrl.toLowerCase().includes('anthropic'));
                const confirmingDelete = confirmDeleteLlmId === item.id;
                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl bg-light-surface-container-lowest border p-3.5 flex flex-col gap-2.5 ${
                      item.active ? 'border-light-primary/45' : 'border-light-outline-variant/25'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-title text-[14.5px] font-semibold text-light-on-surface truncate">
                            {item.name}
                          </span>
                          {item.active && (
                            <span className="px-1.5 py-0.5 rounded-[6px] bg-light-primary/12 text-light-primary font-label text-[10.5px] font-medium shrink-0">
                              当前启用
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-[12px] text-light-on-surface-variant truncate">
                          {item.model}
                        </span>
                        <span className="font-mono text-[11px] text-light-outline truncate">
                          {item.baseUrl}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded-lg bg-light-surface-container-low font-label text-[11px] text-light-on-surface-variant shrink-0">
                        {isClaude ? 'Claude' : 'OpenAI'}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {(item.enableTranslate ?? true) && (
                        <span className="px-2 py-0.5 rounded-lg bg-light-secondary-container/40 font-label text-[11px] text-light-secondary">
                          邮件翻译
                        </span>
                      )}
                      {(item.enablePolish ?? true) && (
                        <span className="px-2 py-0.5 rounded-lg bg-light-secondary-container/40 font-label text-[11px] text-light-secondary">
                          写信润色
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-lg bg-light-surface-container-low font-label text-[11px] text-light-on-surface-variant">
                        {item.hasApiKey ? '已存密钥' : '未设密钥'}
                      </span>
                    </div>

                    <div className="h-[0.5px] bg-light-outline-variant/30" aria-hidden="true" />

                    {confirmingDelete ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-body text-[12px] text-light-error">确认删除该模型配置？</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onRequestDeleteLlm(null)}
                            className="linen-touch-compact px-2.5 py-1.5 rounded-lg bg-light-surface-container-low text-light-on-surface font-label text-[12px] cursor-pointer"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            disabled={deletingLlmId === item.id}
                            onClick={() => onConfirmDeleteLlm(item.id)}
                            className="linen-touch-compact px-2.5 py-1.5 rounded-lg bg-light-error text-light-on-error font-label text-[12px] cursor-pointer disabled:opacity-50"
                          >
                            {deletingLlmId === item.id ? '删除中' : '确认删除'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-end gap-2">
                        {!item.active && (
                          <button
                            type="button"
                            onClick={() => onActivateLlm(item.id)}
                            className="linen-touch-compact px-3 py-1.5 rounded-lg bg-light-primary text-light-on-primary font-label text-[12px] font-medium cursor-pointer"
                          >
                            启用
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenEditLlm(item)}
                          className="linen-touch-compact px-3 py-1.5 rounded-lg bg-light-surface-container-low text-light-on-surface font-label text-[12px] cursor-pointer"
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          onClick={() => onRequestDeleteLlm(item.id)}
                          className="linen-touch-compact px-3 py-1.5 rounded-lg bg-light-error-container/35 text-light-error font-label text-[12px] cursor-pointer"
                        >
                          删除
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </section>
        </div>
      </div>
    );
  }

  // =========================================================================
  // L2 · Screen 09: Personal Labels + 24px Bottom Sheet
  // =========================================================================
  if (subPage === 'labels') {
    return (
      <div className="md:hidden relative h-full min-h-0 w-full flex flex-col bg-light-surface overflow-hidden">
        <div className={`shrink-0 w-full bg-light-surface ${safeTopPad} px-4 pb-1`}>
          <header className="h-11 flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label="返回系统设置"
              onClick={() => onChangeSubPage('overview')}
              className="linen-touch-compact w-9 h-9 -ml-1.5 rounded-lg inline-flex items-center justify-center text-light-on-surface active:bg-light-surface-container-low cursor-pointer"
            >
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                arrow_back
              </span>
            </button>
            <h1 className="font-headline text-[16.5px] font-semibold text-light-on-surface truncate">
              个人标签
            </h1>
            <button
              type="button"
              aria-label="新建个人标签"
              onClick={onOpenNewLabel}
              className="linen-touch-compact w-8 h-8 rounded-full bg-[#FFF1EB] text-light-primary inline-flex items-center justify-center active:opacity-80 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                add
              </span>
            </button>
          </header>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto linen-scroll px-4 pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+20px)] flex flex-col gap-3">
          {labels.length === 0 ? (
            <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 p-6 flex flex-col items-center gap-3 text-center">
              <span
                className="material-symbols-outlined text-[32px] text-light-outline"
                aria-hidden="true"
              >
                label
              </span>
              <div className="flex flex-col gap-1">
                <span className="font-label text-[14.5px] font-medium text-light-on-surface">
                  暂无个人标签
                </span>
                <span className="font-body text-[12.5px] text-light-on-surface-variant">
                  创建色标标签，配合自动过滤规则快速整理重要邮件
                </span>
              </div>
              <button
                type="button"
                onClick={onOpenNewLabel}
                className="mt-1 px-4 h-10 rounded-xl bg-light-primary text-light-on-primary font-label text-[13.5px] font-medium cursor-pointer"
              >
                新建标签
              </button>
            </div>
          ) : (
            <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 overflow-hidden">
              {labels.map((lbl, idx) => (
                <div key={lbl.id}>
                  {idx > 0 && (
                    <div className="mx-3.5 h-[0.5px] bg-light-outline-variant/35" aria-hidden="true" />
                  )}
                  <div className="px-3.5 py-3 flex items-center justify-between gap-2.5">
                    <button
                      type="button"
                      onClick={() => onViewTagInInbox(lbl.name)}
                      className="linen-touch-compact min-w-0 flex-1 flex items-center gap-2.5 text-left cursor-pointer"
                    >
                      <span
                        className={`w-3 h-3 rounded-full shrink-0 ${lbl.dotClass}`}
                        aria-hidden="true"
                      />
                      <span className="font-body text-[14.5px] text-light-on-surface truncate">
                        {lbl.name}
                      </span>
                      <span className="px-1.5 py-0.5 rounded-[6px] bg-light-surface-container-low font-mono text-[11px] text-light-on-surface-variant tabular-nums shrink-0">
                        {lbl.count}
                      </span>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        aria-label={`编辑标签 ${lbl.name}`}
                        onClick={() => onOpenEditLabel(lbl)}
                        className="linen-touch-compact px-2.5 py-1.5 rounded-lg bg-light-surface-container-low text-light-on-surface font-label text-[12px] cursor-pointer"
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        aria-label={`删除标签 ${lbl.name}`}
                        onClick={() => onDeleteLabel(lbl.id)}
                        className="linen-touch-compact px-2.5 py-1.5 rounded-lg bg-light-error-container/35 text-light-error font-label text-[12px] cursor-pointer"
                      >
                        删除
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 24px Bottom Sheet: Create / Edit Label */}
        {labelModalOpen && (
          <div className="fixed inset-0 z-50 flex flex-col justify-end">
            <div
              className="absolute inset-0 bg-black/35"
              onClick={onCloseLabelModal}
              aria-hidden="true"
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label={editingLabelId ? '编辑个人标签' : '新建个人标签'}
              className="relative z-10 w-full rounded-t-[24px] bg-light-surface-container-lowest px-5 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+16px)] shadow-[0_-12px_36px_rgba(35,25,20,0.14)] flex flex-col gap-4"
            >
              <div
                className="w-9 h-1 rounded-full bg-light-outline-variant/55 mx-auto"
                aria-hidden="true"
              />
              <h2 className="font-headline text-[16.5px] font-semibold text-light-on-surface text-center">
                {editingLabelId ? '编辑个人标签' : '新建个人标签'}
              </h2>

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-[12px] text-light-on-surface-variant">标签名称</span>
                <input
                  type="text"
                  value={labelNameInput}
                  onChange={(e) => onLabelNameInputChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      onSaveLabel();
                    }
                  }}
                  placeholder="例如：重要合同、财务报销、开发中"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-light-surface-container-low border-0 font-body text-[14.5px] text-light-on-surface placeholder:text-light-outline focus:outline-none focus:ring-1 focus:ring-light-primary"
                />
              </label>

              <div className="flex flex-col gap-2">
                <span className="font-label text-[12px] text-light-on-surface-variant">选择标签颜色</span>
                <div className="flex items-center justify-between gap-2 px-1">
                  {labelColorOptions.map((opt) => {
                    const selected = labelColorInput === opt.dotClass;
                    return (
                      <button
                        key={opt.dotClass}
                        type="button"
                        aria-label={opt.label}
                        onClick={() => onLabelColorInputChange(opt.dotClass)}
                        className={`linen-touch-compact w-10 h-10 rounded-full inline-flex items-center justify-center transition-transform cursor-pointer ${
                          selected ? 'ring-2 ring-light-primary ring-offset-2 scale-105' : ''
                        }`}
                      >
                        <span className={`w-8 h-8 rounded-full ${opt.dotClass}`} aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              </div>

              {labelFormError && (
                <p role="alert" className="font-body text-[12.5px] text-light-error">
                  {labelFormError}
                </p>
              )}

              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  onClick={onCloseLabelModal}
                  className="h-11 rounded-xl bg-light-surface-container-low text-light-on-surface font-label text-[14.5px] font-medium cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={savingLabel}
                  onClick={onSaveLabel}
                  className="h-11 rounded-xl bg-light-primary text-light-on-primary font-label text-[14.5px] font-medium disabled:opacity-60 cursor-pointer"
                >
                  {savingLabel ? '保存中...' : '保存标签'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // L2 · Screen 13: About LinenMail & Android Updates
  // =========================================================================
  if (subPage === 'about') {
    return (
      <div className="md:hidden h-full min-h-0 w-full flex flex-col bg-light-surface overflow-hidden">
        <div className={`shrink-0 w-full bg-light-surface ${safeTopPad} px-4 pb-1`}>
          <header className="h-11 flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label="返回系统设置"
              onClick={() => onChangeSubPage('overview')}
              className="linen-touch-compact w-9 h-9 -ml-1.5 rounded-lg inline-flex items-center justify-center text-light-on-surface active:bg-light-surface-container-low cursor-pointer"
            >
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                arrow_back
              </span>
            </button>
            <h1 className="font-headline text-[16.5px] font-semibold text-light-on-surface truncate">
              关于素笺
            </h1>
            <span className="w-8 h-8 shrink-0" aria-hidden="true" />
          </header>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto linen-scroll px-4 pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+20px)] flex flex-col gap-4">
          {/* App Brand Hero */}
          <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 p-5 flex flex-col items-center text-center gap-2">
            <div className="w-14 h-14 rounded-2xl bg-[#FFF1EB] text-light-primary inline-flex items-center justify-center">
              <span className="material-symbols-outlined text-[30px]" aria-hidden="true">
                mail
              </span>
            </div>
            <div className="flex flex-col items-center gap-1">
              <span className="font-headline text-[18px] font-semibold text-light-on-surface">
                素笺 LinenMail
              </span>
              <div className="flex items-center gap-1.5">
                <span className="px-2 py-0.5 rounded-[6px] bg-light-surface-container-low font-mono text-[11.5px] text-light-on-surface tabular-nums">
                  {currentVersionLabel}
                </span>
                {versionInfo?.platform && (
                  <span className="px-2 py-0.5 rounded-[6px] bg-light-surface-container-low font-label text-[11px] text-light-on-surface-variant">
                    {versionInfo.platform} · {versionInfo.arch}
                  </span>
                )}
              </div>
            </div>
            <p className="font-body text-[12.5px] text-light-on-surface-variant leading-relaxed">
              纯本地 Rust 加密内核驱动的温润轻盈邮件客户端，无云端中转与隐私追踪。
            </p>
          </div>

          {/* Software Updates */}
          <section className="flex flex-col gap-1.5">
            <span className="px-1 font-label text-[11.5px] font-medium text-light-on-surface-variant">
              版本更新
            </span>
            <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 p-3.5 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex flex-col min-w-0">
                  <span className="font-body text-[14px] text-light-on-surface">自动检查新版本</span>
                  <span className="font-body text-[12px] text-light-on-surface-variant">
                    {formattedLastCheckTime
                      ? `上次检查：${formattedLastCheckTime}`
                      : '启动应用时静默检测发布更新'}
                  </span>
                </div>
                <SwitchToggle
                  checked={systemSettings.autoCheckUpdates !== false}
                  onChange={(next) => onUpdateSystemSettings({ autoCheckUpdates: next })}
                  ariaLabel="切换自动检查新版本"
                />
              </div>

              <button
                type="button"
                disabled={checkingUpdate}
                onClick={onCheckForUpdates}
                className="w-full h-11 rounded-xl bg-light-surface-container-low text-light-on-surface font-label text-[14px] font-medium disabled:opacity-60 cursor-pointer"
              >
                {checkingUpdate ? '正在检查更新...' : '检查新版本'}
              </button>

              {updateError && (
                <p role="alert" className="font-body text-[12.5px] text-light-error">
                  {updateError}
                </p>
              )}

              {installNotice && (
                <p className="font-body text-[12.5px] text-light-secondary">{installNotice}</p>
              )}

              {updateResult && !updateResult.hasUpdate && (
                <div className="rounded-xl bg-light-secondary-container/35 px-3 py-2.5 font-label text-[12.5px] text-light-secondary">
                  当前已是最新版本 ({currentVersionLabel})
                </div>
              )}

              {updateResult?.hasUpdate && (
                <div className="rounded-xl bg-light-surface-container-low/80 border border-light-primary/25 p-3.5 flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded-[6px] bg-light-primary text-light-on-primary font-label text-[10.5px]">
                        发现新版本
                      </span>
                      <span className="font-mono text-[13.5px] font-semibold text-light-on-surface">
                        v{updateResult.latestVersion}
                      </span>
                    </div>
                    {updateResult.size > 0 && (
                      <span className="font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                        {formatUpdateBytes(updateResult.size)}
                      </span>
                    )}
                  </div>

                  {updateResult.notes && (
                    <div className="max-h-48 overflow-y-auto linen-scroll rounded-lg bg-light-surface-container-lowest p-3">
                      <ReleaseNotesMarkdown
                        content={updateResult.notes}
                        onOpenLink={onOpenReleaseNoteLink}
                      />
                    </div>
                  )}

                  {updateProgress && (
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between text-[11.5px] text-light-on-surface-variant">
                        <span>{updateProgress.message}</span>
                        <span className="font-mono tabular-nums">{updateProgress.percent}%</span>
                      </div>
                      <div className="w-full h-1.5 rounded-[6px] bg-light-surface-container-high overflow-hidden">
                        <div
                          className="h-full bg-light-primary transition-all"
                          style={{ width: `${Math.min(100, Math.max(0, updateProgress.percent))}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col gap-2">
                    {downloadingUpdate ? (
                      <button
                        type="button"
                        onClick={onCancelDownload}
                        className="w-full h-11 rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/40 text-light-on-surface font-label text-[14px] cursor-pointer"
                      >
                        取消下载
                      </button>
                    ) : downloadedPackage ? (
                      <button
                        type="button"
                        disabled={installingUpdate}
                        onClick={onInstallUpdate}
                        className="w-full h-11 rounded-xl bg-light-primary text-light-on-primary font-label text-[14px] font-medium disabled:opacity-60 cursor-pointer"
                      >
                        {installingUpdate
                          ? '正在调起安装...'
                          : isMobileNative
                            ? '立即安装新版 APK'
                            : '立即安装更新'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onDownloadUpdate}
                        className="w-full h-11 rounded-xl bg-light-primary text-light-on-primary font-label text-[14px] font-medium cursor-pointer"
                      >
                        下载更新包
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={onOpenManualRelease}
                      className="w-full h-10 rounded-xl bg-light-surface-container-lowest text-light-on-surface-variant font-label text-[13px] cursor-pointer"
                    >
                      手动下载（GitHub Release）
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Mirror Acceleration */}
          <section className="flex flex-col gap-1.5">
            <span className="px-1 font-label text-[11.5px] font-medium text-light-on-surface-variant">
              更新下载镜像加速（可选）
            </span>
            <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 p-3.5 flex flex-col gap-2.5">
              <input
                type="url"
                value={mirrorUrlInput}
                onChange={(e) => onMirrorUrlInputChange(e.target.value)}
                placeholder="留空直连 GitHub，或填写镜像前缀如 https://gh-proxy.com"
                className="w-full px-3 py-2.5 rounded-xl bg-light-surface-container-low border-0 font-mono text-[12.5px] text-light-on-surface placeholder:text-light-outline focus:outline-none focus:ring-1 focus:ring-light-primary"
              />
              {mirrorError && <p className="font-body text-[12px] text-light-error">{mirrorError}</p>}
              {mirrorSavedToast && (
                <p className="font-body text-[12px] text-light-secondary">{mirrorSavedToast}</p>
              )}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={onResetMirrorUrl}
                  className="h-10 rounded-xl bg-light-surface-container-low text-light-on-surface font-label text-[13px] cursor-pointer"
                >
                  恢复直连
                </button>
                <button
                  type="button"
                  onClick={onSaveMirrorUrl}
                  className="h-10 rounded-xl bg-light-primary text-light-on-primary font-label text-[13px] font-medium cursor-pointer"
                >
                  保存镜像
                </button>
              </div>
            </div>
          </section>

          {/* Local Storage & Cache */}
          <section className="flex flex-col gap-1.5">
            <span className="px-1 font-label text-[11.5px] font-medium text-light-on-surface-variant">
              存储与缓存
            </span>
            <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 p-3.5 flex items-center justify-between gap-3">
              <div className="flex flex-col min-w-0 flex-1">
                <span className="font-body text-[14px] text-light-on-surface">
                  离线附件与本地缓存
                </span>
                <span className="font-body text-[12px] text-light-on-surface-variant tabular-nums">
                  {systemSettings.cacheText}
                </span>
              </div>
              <button
                type="button"
                disabled={clearingCache}
                onClick={onClearCacheClick}
                className="linen-touch-compact shrink-0 px-3.5 h-9 rounded-xl bg-light-surface-container-low text-light-on-surface font-label text-[13px] disabled:opacity-50 cursor-pointer"
              >
                {clearingCache ? '清理中...' : '清理缓存'}
              </button>
            </div>
          </section>
        </div>
      </div>
    );
  }

  // =========================================================================
  // L1 · Screen 05: System Settings Overview (4 Grouped 16px White Cards)
  // =========================================================================
  return (
    <div className="md:hidden h-full min-h-0 w-full flex flex-col bg-light-surface overflow-hidden">
      <div className={`shrink-0 w-full bg-light-surface ${safeTopPad} px-4 pb-1`}>
        <header className="h-11 flex items-center justify-between gap-2">
          <h1 className="font-headline text-[19px] font-semibold text-light-on-surface truncate">
            系统设置
          </h1>
          <span className="inline-flex items-center gap-1 font-label text-[12px] text-light-on-surface-variant">
            <span className="material-symbols-outlined text-[15px] text-light-secondary" aria-hidden="true">
              check_circle
            </span>
            <span>自动保存</span>
          </span>
        </header>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto linen-scroll px-4 pt-2 pb-[120px] flex flex-col gap-4">
        {/* Group 1: Mail Organization */}
        <section className="flex flex-col gap-1.5">
          <span className="px-1 font-label text-[11.5px] font-medium text-light-on-surface-variant">
            邮件整理
          </span>
          <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 overflow-hidden">
            <button
              type="button"
              onClick={() => onChangeSubPage('filters')}
              className="w-full px-3.5 py-3.5 flex items-center justify-between gap-2.5 text-left active:bg-light-surface-container-low/70 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-[#FFF1EB] text-light-primary inline-flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    filter_alt
                  </span>
                </span>
                <span className="font-body text-[14.5px] text-light-on-surface truncate">
                  过滤与拦截
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <span className="font-body text-[12.5px] text-light-on-surface-variant tabular-nums">
                  {filters.length} 条规则 · {systemSettings.blocklist.length} 项拦截
                </span>
                <span
                  className="material-symbols-outlined text-[18px] text-light-outline"
                  aria-hidden="true"
                >
                  chevron_right
                </span>
              </div>
            </button>

            <div className="mx-3.5 h-[0.5px] bg-light-outline-variant/35" aria-hidden="true" />

            <button
              type="button"
              onClick={() => onChangeSubPage('labels')}
              className="w-full px-3.5 py-3.5 flex items-center justify-between gap-2.5 text-left active:bg-light-surface-container-low/70 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-[#FFF1EB] text-light-primary inline-flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    label
                  </span>
                </span>
                <span className="font-body text-[14.5px] text-light-on-surface truncate">
                  个人标签
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <span className="font-body text-[12.5px] text-light-on-surface-variant tabular-nums">
                  {labels.length} 个标签
                </span>
                <span
                  className="material-symbols-outlined text-[18px] text-light-outline"
                  aria-hidden="true"
                >
                  chevron_right
                </span>
              </div>
            </button>
          </div>
        </section>

        {/* Group 2: AI Assistant */}
        <section className="flex flex-col gap-1.5">
          <span className="px-1 font-label text-[11.5px] font-medium text-light-on-surface-variant">
            AI 助手
          </span>
          <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 overflow-hidden">
            <button
              type="button"
              onClick={() => onChangeSubPage('llm')}
              className="w-full px-3.5 py-3.5 flex items-center justify-between gap-2.5 text-left active:bg-light-surface-container-low/70 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-[#E4F0EE] text-light-secondary inline-flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    auto_awesome
                  </span>
                </span>
                <span className="font-body text-[14.5px] text-light-on-surface truncate">
                  AI 大模型配置
                </span>
              </div>
              <div className="flex items-center gap-1 min-w-0 max-w-[48%] shrink-0">
                <span className="font-body text-[12.5px] text-light-on-surface-variant truncate">
                  {activeLlm ? activeLlm.name : '未配置'}
                </span>
                <span
                  className="material-symbols-outlined text-[18px] text-light-outline shrink-0"
                  aria-hidden="true"
                >
                  chevron_right
                </span>
              </div>
            </button>
          </div>
        </section>

        {/* Group 3: Reading & Sync (Inline Controls) */}
        <section className="flex flex-col gap-1.5">
          <span className="px-1 font-label text-[11.5px] font-medium text-light-on-surface-variant">
            阅读与同步
          </span>
          <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 px-3.5 py-1 flex flex-col">
            {profile && onUpdateProfile && (
              <>
                <div className="py-3 flex items-center justify-between gap-3">
                  <div className="flex flex-col min-w-0 flex-1">
                    <span className="font-body text-[14.5px] text-light-on-surface">
                      会话串阅读模式
                    </span>
                    <span className="font-body text-[12px] text-light-on-surface-variant">
                      自动聚合同主题往来邮件为连续对话
                    </span>
                  </div>
                  <SwitchToggle
                    checked={Boolean(profile.conversationThreading)}
                    onChange={(next) => onUpdateProfile({ conversationThreading: next })}
                    ariaLabel="切换会话串阅读模式"
                  />
                </div>

                <div className="h-[0.5px] bg-light-outline-variant/35" aria-hidden="true" />

                <div className="py-3 flex items-center justify-between gap-3">
                  <div className="flex flex-col min-w-0 flex-1">
                    <span className="font-body text-[14.5px] text-light-on-surface">
                      发信后允许 5 秒撤回
                    </span>
                    <span className="font-body text-[12px] text-light-on-surface-variant">
                      点击发送后预留 5 秒取消缓冲窗口
                    </span>
                  </div>
                  <SwitchToggle
                    checked={(profile.undoSeconds ?? 5) > 0}
                    onChange={(next) => onUpdateProfile({ undoSeconds: next ? 5 : 0 })}
                    ariaLabel="切换发信后允许 5 秒撤回"
                  />
                </div>

                <div className="h-[0.5px] bg-light-outline-variant/35" aria-hidden="true" />
              </>
            )}

            {/* Inline Sync Frequency */}
            <div className="py-3 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-body text-[14.5px] text-light-on-surface">自动同步频率</span>
                <span className="font-label text-[12px] text-light-primary">
                  {isMobileNative && systemSettings.syncFrequency === '实时推送'
                    ? '切回前台自动'
                    : systemSettings.syncFrequency}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="自动同步频率">
                {SYNC_FREQ_OPTIONS.map((freq) => {
                  const active = systemSettings.syncFrequency === freq;
                  return (
                    <button
                      key={freq}
                      type="button"
                      onClick={() => onUpdateSystemSettings({ syncFrequency: freq })}
                      className={`linen-touch-compact h-8 px-1 rounded-lg font-label text-[11.5px] transition-colors cursor-pointer truncate ${
                        active
                          ? 'bg-light-primary text-light-on-primary font-medium'
                          : 'bg-light-surface-container-low text-light-on-surface-variant'
                      }`}
                    >
                      {isMobileNative && freq === '实时推送' ? '前台自动' : freq}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="h-[0.5px] bg-light-outline-variant/35" aria-hidden="true" />

            {/* New Email System Notifications */}
            <div className="py-3 flex items-center justify-between gap-3">
              <div className="flex flex-col min-w-0 flex-1">
                <span className="font-body text-[14.5px] text-light-on-surface">新邮件系统通知</span>
                <span className="font-body text-[12px] text-light-on-surface-variant">
                  收到新邮件时通过系统通知栏提醒
                </span>
              </div>
              <SwitchToggle
                checked={systemSettings.desktopNotifications ?? true}
                onChange={(next) => onUpdateSystemSettings({ desktopNotifications: next })}
                ariaLabel="切换新邮件系统通知"
              />
            </div>

            {onUpdateProfile && (
              <>
                <div className="h-[0.5px] bg-light-outline-variant/35" aria-hidden="true" />
                <div className="py-3 flex items-center justify-between gap-3">
                  <div className="flex flex-col min-w-0 flex-1">
                    <span className="font-body text-[14.5px] text-light-on-surface">
                      夜间静默免打扰
                    </span>
                    <span className="font-body text-[12px] text-light-on-surface-variant">
                      21:00–08:00 暂停通知提醒，仅静默收信
                    </span>
                  </div>
                  <SwitchToggle
                    checked={effectiveQuietNightMode}
                    onChange={(next) => onUpdateProfile({ quietNightMode: next })}
                    ariaLabel="切换夜间静默免打扰"
                  />
                </div>
              </>
            )}
          </div>
        </section>

        {/* Group 4: Application */}
        <section className="flex flex-col gap-1.5">
          <span className="px-1 font-label text-[11.5px] font-medium text-light-on-surface-variant">
            应用
          </span>
          <div className="rounded-2xl bg-light-surface-container-lowest border border-light-outline-variant/25 overflow-hidden">
            <button
              type="button"
              onClick={() => onChangeSubPage('about')}
              className="w-full px-3.5 py-3.5 flex items-center justify-between gap-2.5 text-left active:bg-light-surface-container-low/70 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-light-surface-container-low text-light-on-surface-variant inline-flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    info
                  </span>
                </span>
                <span className="font-body text-[14.5px] text-light-on-surface truncate">
                  关于素笺
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {updateResult?.hasUpdate && (
                  <span className="px-1.5 py-0.5 rounded-[6px] bg-light-primary text-light-on-primary font-label text-[10.5px] font-medium">
                    新版本
                  </span>
                )}
                <span className="font-mono text-[12.5px] text-light-on-surface-variant tabular-nums">
                  {currentVersionLabel}
                </span>
                <span
                  className="material-symbols-outlined text-[18px] text-light-outline"
                  aria-hidden="true"
                >
                  chevron_right
                </span>
              </div>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
