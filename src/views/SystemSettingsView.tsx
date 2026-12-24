import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FilterToastCard } from '../components/FilterToastCard';
import {
  MobileSettingsSubPage,
  MobileSystemSettings,
} from '../components/MobileSystemSettings';
import { ReleaseNotesMarkdown } from '../components/ReleaseNotesMarkdown';
import { ResponsiveFormSheet } from '../components/ResponsiveFormSheet';
import { SwitchToggle } from '../components/SwitchToggle';
import { mailService, matchesFilterRule } from '../services/mailService';
import {
  AppRoute,
  AppVersionInfo,
  EmailItem,
  FilterCondition,
  FilterNotifyColor,
  FilterNotifyStyle,
  FilterRuleItem,
  FilterToastItem,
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
import {
  buildPreviewToastForDefault,
  buildPreviewToastForRule,
  describeRuleNotification,
  FILTER_NOTIFY_COLORS,
  FILTER_NOTIFY_STYLES,
  FIXED_DEFAULT_NOTIFY_COLOR,
  FIXED_DEFAULT_NOTIFY_STYLE,
  hasCustomRuleNotification,
  LABEL_TAG_NOTIFY_STYLE,
  resolveLabelNotifyColor,
  resolveNotifyColor,
  resolveNotifyStyle,
  resolveRuleEffectiveNotification,
} from '../utils/filterNotificationStyles';
import { useMobileBackHandler } from '../utils/mobileBackHandler';

interface SystemSettingsViewProps {
  emails: EmailItem[];
  imapFolders: ImapFolderItem[];
  filters: FilterRuleItem[];
  labels: LabelItem[];
  llmProfiles: LlmProfile[];
  systemSettings: SystemSettingsState;
  profile?: UserProfile;
  onUpdateProfile?: (next: Partial<UserProfile>) => void;
  quietNightMode?: boolean;
  initialSection?: string | null;
  onInitialSectionConsumed?: () => void;
  hasTopBanner?: boolean;
  onBackToInbox: () => void;
  onNavigate: (route: AppRoute) => void;
  onToggleFilter: (id: string) => void;
  onAddFilter: (rule: FilterRuleItem, applyExisting: boolean) => Promise<number>;
  onRunFilter: (id: string) => Promise<number>;
  onDeleteFilter: (id: string) => void;
  onAddLabel: (name: string, dotClass?: string) => Promise<void> | void;
  onRenameLabel: (id: string, name: string, dotClass?: string) => Promise<void> | void;
  onDeleteLabel: (id: string) => Promise<void> | void;
  onViewTagInInbox: (tag: string) => void;
  onViewFolderInInbox: (folderKey: string) => void;
  onActivateLlm: (id: string) => void;
  onAddLlm: (profile: LlmProfile) => Promise<void> | void;
  onDeleteLlm: (id: string) => Promise<void> | void;
  onUpdateSystemSettings: (next: Partial<SystemSettingsState>) => void;
  onClearCache: () => Promise<void>;
  initialUpdateResult?: UpdateCheckResult | null;
  lastUpdateCheckAt?: number | null;
  onUpdateResultChange?: (res: UpdateCheckResult | null, checkedAt?: number) => void;
  onMobileSubPageChange?: (inSubPage: boolean) => void;
}

const LLM_PRESETS = {
  claude: {
    label: 'Claude (Anthropic)',
    name: 'Claude Sonnet · Anthropic',
    url: 'https://api.anthropic.com/v1',
    model: 'claude-sonnet-4-20250514',
    temp: 0.3,
    apiFormat: 'anthropic' as LlmApiFormat,
  },
  deepseek: {
    label: 'DeepSeek',
    name: 'DeepSeek V3 · 个人工作区',
    url: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    temp: 0.3,
    apiFormat: 'openai' as LlmApiFormat,
  },
  openai: {
    label: 'OpenAI 官方',
    name: 'OpenAI 官方接口',
    url: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    temp: 0.3,
    apiFormat: 'openai' as LlmApiFormat,
  },
  ollama: {
    label: '本地 Ollama',
    name: '本地 Ollama 私有模型',
    url: 'http://localhost:11434/v1',
    model: 'llama3.1:8b',
    temp: 0.2,
    apiFormat: 'openai' as LlmApiFormat,
  },
  custom: {
    label: '自定义网关',
    name: '自定义模型网关',
    url: 'https://',
    model: '',
    temp: 0.3,
    apiFormat: 'openai' as LlmApiFormat,
  },
} as const;

const LABEL_COLOR_OPTIONS = [
  { label: '青碧', dotClass: 'bg-light-secondary' },
  { label: '琥珀', dotClass: 'bg-amber-500' },
  { label: '赤陶', dotClass: 'bg-light-primary' },
  { label: '翠绿', dotClass: 'bg-emerald-600' },
  { label: '丁香', dotClass: 'bg-purple-600' },
  { label: '靛蓝', dotClass: 'bg-light-tertiary' },
] as const;

function formatLastUpdateCheckTime(timestamp: number | null): string {
  if (!timestamp || !Number.isFinite(timestamp)) return '';
  const dt = new Date(timestamp);
  if (Number.isNaN(dt.getTime())) return '';
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const hhmm = `${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
  const isSameDay =
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate();
  if (isSameDay) {
    return `今天 ${hhmm}`;
  }
  return `${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${hhmm}`;
}

export const SystemSettingsView: React.FC<SystemSettingsViewProps> = ({
  emails,
  imapFolders,
  filters,
  labels,
  llmProfiles,
  systemSettings,
  profile,
  onUpdateProfile,
  quietNightMode = false,
  initialSection,
  onInitialSectionConsumed,
  hasTopBanner = false,
  onBackToInbox,
  onNavigate,
  onToggleFilter,
  onAddFilter,
  onRunFilter,
  onDeleteFilter,
  onAddLabel,
  onRenameLabel,
  onDeleteLabel,
  onViewTagInInbox,
  onViewFolderInInbox,
  onActivateLlm,
  onAddLlm,
  onDeleteLlm,
  onUpdateSystemSettings,
  onClearCache,
  initialUpdateResult = null,
  lastUpdateCheckAt = null,
  onUpdateResultChange,
  onMobileSubPageChange,
}) => {
  const effectiveQuietNightMode = profile?.quietNightMode ?? quietNightMode;
  const normalizeSectionId = (section?: string | null): string => {
    if (!section) return 'filters-section';
    if (section === 'blocklist-section' || section === 'forwarding-section') {
      return 'filters-section';
    }
    return section;
  };
  const resolveMobileSubPageFromSection = (section?: string | null): MobileSettingsSubPage => {
    if (section === 'filters-section' || section === 'blocklist-section' || section === 'forwarding-section') {
      return 'filters';
    }
    if (section === 'labels-section') return 'labels';
    if (section === 'llm-section') return 'llm';
    if (section === 'about-section') return 'about';
    return 'overview';
  };
  const [activeNav, setActiveNav] = useState(normalizeSectionId(initialSection));
  const [mobileSubPage, setMobileSubPage] = useState<MobileSettingsSubPage>(() =>
    resolveMobileSubPageFromSection(initialSection)
  );
  const [filterSubTab, setFilterSubTab] = useState<'rules' | 'blocklist'>(
    initialSection === 'blocklist-section' ? 'blocklist' : 'rules'
  );
  const [blockInput, setBlockInput] = useState('');
  const [clearingCache, setClearingCache] = useState(false);

  // Software Update & About State
  const [versionInfo, setVersionInfo] = useState<AppVersionInfo | null>(null);
  const [mirrorUrlInput, setMirrorUrlInput] = useState<string>(systemSettings.updateMirrorUrl || '');
  const [mirrorError, setMirrorError] = useState<string | null>(null);
  const [mirrorSavedToast, setMirrorSavedToast] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(initialUpdateResult);
  const [localLastCheckedAt, setLocalLastCheckedAt] = useState<number | null>(lastUpdateCheckAt);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [downloadingUpdate, setDownloadingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgressEvent | null>(null);
  const [downloadedPackage, setDownloadedPackage] = useState<UpdateDownloadResult | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [installNotice, setInstallNotice] = useState<string | null>(null);
  const [copiedXattr, setCopiedXattr] = useState(false);
  const mirrorSavedToastTimerRef = useRef<number | null>(null);
  const copiedXattrTimerRef = useRef<number | null>(null);
  const ruleToastTimerRef = useRef<number | null>(null);
  const defaultToastTimerRef = useRef<number | null>(null);
  const rulePreviewTimerRef = useRef<number | null>(null);
  const isMountedRef = useRef(true);

  // Desktop Default Toast Test & Web Preview State
  const [testingDefaultToast, setTestingDefaultToast] = useState(false);
  const [defaultToastFeedback, setDefaultToastFeedback] = useState<string | null>(null);
  const [previewingRuleToast, setPreviewingRuleToast] = useState(false);
  const [rulePreviewFeedback, setRulePreviewFeedback] = useState<string | null>(null);
  const [webPreviewToast, setWebPreviewToast] = useState<FilterToastItem | null>(null);

  // Auto-Filter Rule Builder / Editor Modal State
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editingRuleEnabled, setEditingRuleEnabled] = useState(true);
  const [editingRuleHits, setEditingRuleHits] = useState(0);
  const [editingFallbackFolderName, setEditingFallbackFolderName] = useState<string | null>(null);
  const [ruleName, setRuleName] = useState('');
  const [logicMode, setLogicMode] = useState<'AND' | 'OR'>('OR');
  const [conditions, setConditions] = useState<FilterCondition[]>([
    { field: '发件人', op: '包含', value: '' },
  ]);
  const [hasAttachmentCheck, setHasAttachmentCheck] = useState(false);
  const [actionTagCheck, setActionTagCheck] = useState(true);
  const [actionTagValue, setActionTagValue] = useState('');
  const [actionFolderCheck, setActionFolderCheck] = useState(false);
  const [actionFolderKey, setActionFolderKey] = useState('');
  const [actionArchiveCheck, setActionArchiveCheck] = useState(false);
  const [actionReadCheck, setActionReadCheck] = useState(false);
  const [actionStarCheck, setActionStarCheck] = useState(false);
  const [notifyMode, setNotifyMode] = useState<'default' | 'custom' | 'muted'>('default');
  const [notifyColorValue, setNotifyColorValue] = useState<FilterNotifyColor>('crimson');
  const [notifyStyleValue, setNotifyStyleValue] = useState<FilterNotifyStyle>('urgent');
  const [editingOriginalNotifyColor, setEditingOriginalNotifyColor] =
    useState<FilterNotifyColor | null>(null);
  const [editingOriginalNotifyStyle, setEditingOriginalNotifyStyle] =
    useState<FilterNotifyStyle | null>(null);
  const [applyExistingCheck, setApplyExistingCheck] = useState(true);
  const [ruleFormError, setRuleFormError] = useState<string | null>(null);
  const [savingRule, setSavingRule] = useState(false);
  const [runningRuleId, setRunningRuleId] = useState<string | null>(null);
  const [ruleToast, setRuleToast] = useState<string | null>(null);

  const selectableFolders = useMemo(() => {
    const custom = imapFolders.filter((f) => f.kind === 'custom');
    const utility = imapFolders.filter((f) => f.kind === 'junk' || f.kind === 'trash');
    return [...custom, ...utility];
  }, [imapFolders]);

  const hasMultipleAccounts = useMemo(() => {
    const set = new Set(imapFolders.map((f) => f.accountId));
    return set.size > 1;
  }, [imapFolders]);

  // Personal Label Modal State
  const [labelModalOpen, setLabelModalOpen] = useState(false);
  const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
  const [labelNameInput, setLabelNameInput] = useState('');
  const [labelColorInput, setLabelColorInput] = useState<string>(LABEL_COLOR_OPTIONS[0].dotClass);
  const [labelFormError, setLabelFormError] = useState<string | null>(null);
  const [savingLabel, setSavingLabel] = useState(false);

  useEffect(() => {
    if (!initialSection) return;
    const targetSection =
      initialSection === 'blocklist-section' || initialSection === 'forwarding-section'
        ? 'filters-section'
        : initialSection;
    if (initialSection === 'blocklist-section') {
      setFilterSubTab('blocklist');
    } else if (initialSection === 'filters-section') {
      setFilterSubTab('rules');
    }
    setActiveNav(targetSection);
    setMobileSubPage(resolveMobileSubPageFromSection(initialSection));
    const frame = window.requestAnimationFrame(() => {
      const el = document.getElementById(targetSection);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
    onInitialSectionConsumed?.();
    return () => window.cancelAnimationFrame(frame);
  }, [initialSection, onInitialSectionConsumed]);

  useEffect(() => {
    let active = true;
    void mailService.getAppVersionInfo().then((info) => {
      if (active) setVersionInfo(info);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setMirrorUrlInput(systemSettings.updateMirrorUrl || '');
  }, [systemSettings.updateMirrorUrl]);

  useEffect(() => {
    if (initialUpdateResult) {
      setUpdateResult(initialUpdateResult);
    }
  }, [initialUpdateResult]);

  useEffect(() => {
    if (lastUpdateCheckAt && (!localLastCheckedAt || lastUpdateCheckAt > localLastCheckedAt)) {
      setLocalLastCheckedAt(lastUpdateCheckAt);
    }
  }, [lastUpdateCheckAt, localLastCheckedAt]);

  const effectiveLastCheckedAt = useMemo(() => {
    const a = localLastCheckedAt ?? 0;
    const b = lastUpdateCheckAt ?? 0;
    const latest = Math.max(a, b);
    return latest > 0 ? latest : null;
  }, [localLastCheckedAt, lastUpdateCheckAt]);

  const formattedLastCheckTime = useMemo(
    () => formatLastUpdateCheckTime(effectiveLastCheckedAt),
    [effectiveLastCheckedAt]
  );

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (mirrorSavedToastTimerRef.current !== null) {
        window.clearTimeout(mirrorSavedToastTimerRef.current);
        mirrorSavedToastTimerRef.current = null;
      }
      if (copiedXattrTimerRef.current !== null) {
        window.clearTimeout(copiedXattrTimerRef.current);
        copiedXattrTimerRef.current = null;
      }
      if (ruleToastTimerRef.current !== null) {
        window.clearTimeout(ruleToastTimerRef.current);
        ruleToastTimerRef.current = null;
      }
      if (defaultToastTimerRef.current !== null) {
        window.clearTimeout(defaultToastTimerRef.current);
        defaultToastTimerRef.current = null;
      }
      if (rulePreviewTimerRef.current !== null) {
        window.clearTimeout(rulePreviewTimerRef.current);
        rulePreviewTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let active = true;
    void mailService
      .onUpdateProgress((ev) => {
        if (!active) return;
        setUpdateProgress(ev);
      })
      .then((fn) => {
        if (active) {
          unlisten = fn;
        } else {
          fn();
        }
      });
    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, []);

  // Add / Edit Custom LLM Modal State
  const [llmModalOpen, setLlmModalOpen] = useState(false);
  const [editingLlmId, setEditingLlmId] = useState<string | null>(null);
  const [editingLlmMeta, setEditingLlmMeta] = useState<{
    active: boolean;
    hasApiKey: boolean;
    enableTranslate?: boolean;
    enablePolish?: boolean;
  } | null>(null);
  const [confirmDeleteLlmId, setConfirmDeleteLlmId] = useState<string | null>(null);
  const [deletingLlmId, setDeletingLlmId] = useState<string | null>(null);
  const [activePreset, setActivePreset] = useState<keyof typeof LLM_PRESETS | null>('claude');
  const [llmApiFormat, setLlmApiFormat] = useState<LlmApiFormat>('anthropic');
  const [llmName, setLlmName] = useState('Claude Sonnet · Anthropic');
  const [llmUrl, setLlmUrl] = useState('https://api.anthropic.com/v1');
  const [llmKey, setLlmKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [llmModel, setLlmModel] = useState('claude-sonnet-4-20250514');
  const [llmTemp, setLlmTemp] = useState('0.3');
  const [enableTranslate, setEnableTranslate] = useState(true);
  const [enablePolish, setEnablePolish] = useState(true);
  const [llmConnStatus, setLlmConnStatus] = useState('待验证');
  const [testingLlm, setTestingLlm] = useState(false);

  const closeLlmModal = () => {
    setLlmModalOpen(false);
    setEditingLlmId(null);
    setEditingLlmMeta(null);
    setLlmKey('');
    setShowKey(false);
    setLlmConnStatus('待验证');
  };

  const mobileInSubPage =
    mobileSubPage !== 'overview' || ruleModalOpen || labelModalOpen || llmModalOpen;

  useEffect(() => {
    onMobileSubPageChange?.(mobileInSubPage);
  }, [mobileInSubPage, onMobileSubPageChange]);

  useEffect(() => {
    return () => {
      onMobileSubPageChange?.(false);
    };
  }, [onMobileSubPageChange]);

  useMobileBackHandler(mobileSubPage !== 'overview', () => setMobileSubPage('overview'));
  useMobileBackHandler(ruleModalOpen, () => setRuleModalOpen(false));
  useMobileBackHandler(labelModalOpen, () => setLabelModalOpen(false));
  useMobileBackHandler(llmModalOpen, closeLlmModal);

  const isMobileNative = mailService.isMobileNative();

  const activeRuleCount = useMemo(
    () => filters.filter((f) => f.enabled).length,
    [filters]
  );

  const showRuleToast = (msg: string) => {
    setRuleToast(msg);
    if (ruleToastTimerRef.current !== null) {
      window.clearTimeout(ruleToastTimerRef.current);
    }
    ruleToastTimerRef.current = window.setTimeout(() => {
      ruleToastTimerRef.current = null;
      if (isMountedRef.current) {
        setRuleToast((curr) => (curr === msg ? null : curr));
      }
    }, 4200);
  };

  const showDefaultToastFeedback = (msg: string) => {
    setDefaultToastFeedback(msg);
    if (defaultToastTimerRef.current !== null) {
      window.clearTimeout(defaultToastTimerRef.current);
    }
    defaultToastTimerRef.current = window.setTimeout(() => {
      defaultToastTimerRef.current = null;
      if (isMountedRef.current) {
        setDefaultToastFeedback((curr) => (curr === msg ? null : curr));
      }
    }, 3600);
  };

  const showRulePreviewFeedback = (msg: string) => {
    setRulePreviewFeedback(msg);
    if (rulePreviewTimerRef.current !== null) {
      window.clearTimeout(rulePreviewTimerRef.current);
    }
    rulePreviewTimerRef.current = window.setTimeout(() => {
      rulePreviewTimerRef.current = null;
      if (isMountedRef.current) {
        setRulePreviewFeedback((curr) => (curr === msg ? null : curr));
      }
    }, 3600);
  };

  const handleTestDefaultToast = async () => {
    if (testingDefaultToast) return;
    setTestingDefaultToast(true);
    try {
      const res = await mailService.sendTestNotification();
      if (!isMountedRef.current) return;
      if (!res.ok) {
        showDefaultToastFeedback(`发送测试弹窗失败：${res.message}`);
        return;
      }
      if (res.mode === 'web') {
        setWebPreviewToast(buildPreviewToastForDefault());
        showDefaultToastFeedback('已在页面右下角展示默认低调样式（极简微笺）预览');
      } else {
        showDefaultToastFeedback('已在屏幕右下角弹出默认低调样式（极简微笺）提醒');
      }
    } catch (err) {
      if (isMountedRef.current) {
        showDefaultToastFeedback(`发送测试弹窗失败：${String(err)}`);
      }
    } finally {
      if (isMountedRef.current) {
        setTestingDefaultToast(false);
      }
    }
  };

  const openNewRuleModal = (presetTag?: string) => {
    setEditingRuleId(null);
    setEditingRuleEnabled(true);
    setEditingRuleHits(0);
    setEditingFallbackFolderName(null);
    setEditingOriginalNotifyColor(null);
    setEditingOriginalNotifyStyle(null);
    setRuleFormError(null);
    setRulePreviewFeedback(null);
    setRuleName('');
    setLogicMode('OR');
    setConditions([{ field: '发件人', op: '包含', value: '' }]);
    setHasAttachmentCheck(false);
    setActionTagCheck(Boolean(presetTag));
    setActionTagValue(presetTag || '');
    setActionFolderCheck(false);
    setActionFolderKey(selectableFolders[0]?.folderKey || '');
    setActionArchiveCheck(false);
    setActionReadCheck(false);
    setActionStarCheck(false);
    setNotifyMode('default');
    const presetTagColor = resolveLabelNotifyColor(presetTag, labels);
    setNotifyColorValue(presetTagColor || 'crimson');
    setNotifyStyleValue(presetTagColor ? LABEL_TAG_NOTIFY_STYLE : 'urgent');
    setApplyExistingCheck(true);
    setRuleModalOpen(true);
  };

  const openEditRuleModal = (rule: FilterRuleItem) => {
    setEditingRuleId(rule.id);
    setEditingRuleEnabled(rule.enabled);
    setEditingRuleHits(rule.hits);
    setEditingFallbackFolderName(rule.actionFolderName || null);
    setRuleFormError(null);
    setRulePreviewFeedback(null);
    setRuleName(rule.name);
    setLogicMode(rule.logic === 'AND' ? 'AND' : 'OR');
    setConditions(
      rule.conditions && rule.conditions.length > 0
        ? rule.conditions.map((c) => ({ ...c }))
        : [{ field: '发件人', op: '包含', value: '' }]
    );
    setHasAttachmentCheck(Boolean(rule.hasAttachment));
    setActionTagCheck(Boolean(rule.actionTag));
    setActionTagValue(rule.actionTag || '');
    setActionFolderCheck(Boolean(rule.actionFolder));
    setActionFolderKey(rule.actionFolder || selectableFolders[0]?.folderKey || '');
    setActionArchiveCheck(Boolean(rule.actionArchive) && !rule.actionFolder);
    setActionReadCheck(Boolean(rule.actionMarkRead));
    setActionStarCheck(Boolean(rule.actionStar));

    const origColor = rule.notifyColor?.trim()
      ? resolveNotifyColor(rule.notifyColor).id
      : null;
    const origStyle = rule.notifyStyle?.trim()
      ? resolveNotifyStyle(rule.notifyStyle).id
      : null;
    setEditingOriginalNotifyColor(origColor);
    setEditingOriginalNotifyStyle(origStyle);

    const fallbackTagColor = resolveLabelNotifyColor(rule.actionTag, labels);
    if (rule.notifyEnabled === false) {
      setNotifyMode('muted');
      setNotifyColorValue(origColor || fallbackTagColor || 'crimson');
      setNotifyStyleValue(origStyle || (fallbackTagColor ? LABEL_TAG_NOTIFY_STYLE : 'urgent'));
    } else if (hasCustomRuleNotification(rule)) {
      setNotifyMode('custom');
      setNotifyColorValue(origColor || fallbackTagColor || FIXED_DEFAULT_NOTIFY_COLOR);
      setNotifyStyleValue(origStyle || LABEL_TAG_NOTIFY_STYLE);
    } else {
      setNotifyMode('default');
      setNotifyColorValue(fallbackTagColor || 'crimson');
      setNotifyStyleValue(fallbackTagColor ? LABEL_TAG_NOTIFY_STYLE : 'urgent');
    }
    setApplyExistingCheck(true);
    setRuleModalOpen(true);
  };

  // Live summary & match preview for Rule Builder Modal
  const joiner = logicMode === 'AND' ? ' 且 ' : ' 或 ';
  const activeConds = conditions.filter((c) => c.value.trim().length > 0);
  const condText = (activeConds.length > 0 ? activeConds : conditions)
    .map((c) => `${c.field}${c.op} "${c.value || '...'}"`)
    .join(joiner);
  const attText = hasAttachmentCheck
    ? activeConds.length > 0
      ? ' 且包含附件'
      : '包含附件'
    : '';
  const displayCondText =
    activeConds.length > 0 ? `${condText}${attText}` : hasAttachmentCheck ? '包含附件' : condText;
  const cleanTag = actionTagValue.trim();
  const selectedFolderObj = useMemo(
    () => selectableFolders.find((f) => f.folderKey === actionFolderKey) || null,
    [selectableFolders, actionFolderKey]
  );
  const resolvedFolderName =
    selectedFolderObj?.displayName ||
    (actionFolderKey && editingFallbackFolderName ? editingFallbackFolderName : '');
  const effectiveFolderKey =
    actionFolderCheck && actionFolderKey && (selectedFolderObj || editingFallbackFolderName)
      ? actionFolderKey
      : null;
  const effectiveFolderName = effectiveFolderKey ? resolvedFolderName || '目标文件夹' : null;

  const modalTagNotifyColor = useMemo(
    () => (actionTagCheck && cleanTag ? resolveLabelNotifyColor(cleanTag, labels) : null),
    [actionTagCheck, cleanTag, labels]
  );

  const handleSelectDesktopNotifyMode = (nextMode: 'default' | 'custom' | 'muted') => {
    if (nextMode === 'custom' && notifyMode !== 'custom') {
      if (!editingOriginalNotifyColor && !editingOriginalNotifyStyle) {
        setNotifyColorValue(modalTagNotifyColor || 'crimson');
        setNotifyStyleValue(modalTagNotifyColor ? LABEL_TAG_NOTIFY_STYLE : 'urgent');
      }
    }
    setNotifyMode(nextMode);
  };

  const notifyActionLabel =
    notifyMode === 'muted'
      ? isMobileNative
        ? '静默免打扰（不发通知提醒）'
        : '静默免打扰（不弹右下角提醒）'
      : isMobileNative
      ? editingOriginalNotifyColor || editingOriginalNotifyStyle
        ? '保留桌面端专属弹窗提醒'
        : null
      : notifyMode === 'custom'
      ? `右下角弹出专属「${resolveNotifyColor(notifyColorValue).name} · ${resolveNotifyStyle(notifyStyleValue).name}」提醒`
      : null;

  const selectedActionLabels = [
    effectiveFolderName ? `直接放入文件夹「${effectiveFolderName}」` : null,
    actionTagCheck && cleanTag ? `添加标签「${cleanTag}」` : null,
    actionArchiveCheck ? '跳过收件箱直接归档' : null,
    actionReadCheck ? '自动标记为已读' : null,
    actionStarCheck ? '星标重点标记' : null,
    notifyActionLabel,
  ].filter(Boolean) as string[];
  const actionSummary = selectedActionLabels.length
    ? selectedActionLabels.join('、')
    : '暂未选择处理动作';
  const liveRuleSummary = `当邮件满足${logicMode === 'AND' ? '全部' : '任意'}条件（${displayCondText}）时，自动${actionSummary}。`;

  const draftRule: FilterRuleItem = useMemo(
    () => ({
      id: editingRuleId || 'preview',
      name: ruleName.trim() || '新建自动规则',
      condition: displayCondText,
      action: actionSummary,
      hits: editingRuleId ? editingRuleHits : 0,
      enabled: editingRuleId ? editingRuleEnabled : true,
      logic: logicMode,
      conditions: activeConds.length > 0 ? activeConds : conditions,
      hasAttachment: hasAttachmentCheck,
      actionTag: actionTagCheck && cleanTag ? cleanTag : null,
      actionFolder: effectiveFolderKey,
      actionFolderName: effectiveFolderName,
      actionArchive: actionArchiveCheck,
      actionMarkRead: actionReadCheck,
      actionStar: actionStarCheck,
      notifyEnabled: notifyMode !== 'muted',
      notifyColor: isMobileNative
        ? editingOriginalNotifyColor
        : notifyMode === 'custom'
        ? notifyColorValue
        : null,
      notifyStyle: isMobileNative
        ? editingOriginalNotifyStyle
        : notifyMode === 'custom'
        ? notifyStyleValue
        : null,
    }),
    [
      editingRuleId,
      editingRuleHits,
      editingRuleEnabled,
      ruleName,
      displayCondText,
      actionSummary,
      logicMode,
      activeConds,
      conditions,
      hasAttachmentCheck,
      actionTagCheck,
      cleanTag,
      effectiveFolderKey,
      effectiveFolderName,
      actionArchiveCheck,
      actionReadCheck,
      actionStarCheck,
      notifyMode,
      isMobileNative,
      editingOriginalNotifyColor,
      editingOriginalNotifyStyle,
      notifyColorValue,
      notifyStyleValue,
    ]
  );

  const modalEffectiveNotifyColor: FilterNotifyColor =
    notifyMode === 'custom'
      ? notifyColorValue
      : modalTagNotifyColor || FIXED_DEFAULT_NOTIFY_COLOR;
  const modalEffectiveNotifyStyle: FilterNotifyStyle =
    notifyMode === 'custom'
      ? notifyStyleValue
      : modalTagNotifyColor
      ? LABEL_TAG_NOTIFY_STYLE
      : FIXED_DEFAULT_NOTIFY_STYLE;

  const modalPreviewToast = useMemo(
    () =>
      buildPreviewToastForRule({
        ruleId: editingRuleId,
        ruleName: ruleName.trim() || '新建过滤规则',
        tag: actionTagCheck && cleanTag ? cleanTag : null,
        folderName: effectiveFolderName,
        notifyColor: modalEffectiveNotifyColor,
        notifyStyle: modalEffectiveNotifyStyle,
      }),
    [
      editingRuleId,
      ruleName,
      actionTagCheck,
      cleanTag,
      effectiveFolderName,
      modalEffectiveNotifyColor,
      modalEffectiveNotifyStyle,
    ]
  );

  const handlePreviewRuleToast = async () => {
    if (previewingRuleToast) return;
    setPreviewingRuleToast(true);
    try {
      const payload: FilterToastItem = {
        ...modalPreviewToast,
        id: `preview-rule-${Date.now()}`,
      };
      const res = await mailService.previewFilterToast(payload);
      if (!isMountedRef.current) return;
      if (res.mode === 'web') {
        setWebPreviewToast(payload);
      }
      showRulePreviewFeedback(res.message);
    } catch (err) {
      if (isMountedRef.current) {
        showRulePreviewFeedback(`预览弹出失败：${String(err)}`);
      }
    } finally {
      if (isMountedRef.current) {
        setPreviewingRuleToast(false);
      }
    }
  };

  const liveMatchCount = useMemo(
    () => emails.filter((e) => matchesFilterRule(e, draftRule)).length,
    [emails, draftRule]
  );

  const handleSaveRule = async () => {
    const trimmedName = ruleName.trim();
    const hasConditionVal =
      hasAttachmentCheck || conditions.some((c) => c.value.trim().length > 0);
    if (!hasConditionVal) {
      setRuleFormError('请至少填写一个匹配条件关键词，或勾选「仅对包含附件的邮件生效」。');
      return;
    }
    if (selectedActionLabels.length === 0) {
      setRuleFormError('请至少选择一项自动执行动作（如直接放入文件夹、添加标签、标记已读等）。');
      return;
    }
    setRuleFormError(null);
    setSavingRule(true);
    try {
      const finalName =
        trimmedName ||
        (effectiveFolderName
          ? `自动放入：${effectiveFolderName}`
          : cleanTag
          ? `自动归类：${cleanTag}`
          : `自动规则 ${filters.length + 1}`);
      const nextRule: FilterRuleItem = {
        ...draftRule,
        id: editingRuleId || `flt-${Date.now()}`,
        name: finalName,
        enabled: editingRuleId ? (applyExistingCheck ? true : editingRuleEnabled) : true,
        hits: editingRuleId ? editingRuleHits : 0,
      };
      const matched = await onAddFilter(nextRule, applyExistingCheck);
      setRuleModalOpen(false);
      if (applyExistingCheck) {
        showRuleToast(
          matched > 0
            ? `规则「${finalName}」已保存并立即生效，共处理 ${matched} 封邮件`
            : `规则「${finalName}」已保存，当前暂无匹配的现有邮件`
        );
      } else {
        showRuleToast(`规则「${finalName}」已保存，新邮件到达时自动生效`);
      }
    } catch (err) {
      setRuleFormError(`保存规则失败：${String(err)}`);
    } finally {
      setSavingRule(false);
    }
  };

  const handleRunRuleNow = async (rule: FilterRuleItem) => {
    if (runningRuleId) return;
    setRunningRuleId(rule.id);
    try {
      const matched = await onRunFilter(rule.id);
      showRuleToast(
        matched > 0
          ? `规则「${rule.name}」已立即生效，共处理 ${matched} 封邮件`
          : `规则「${rule.name}」已执行，当前暂无匹配的现有邮件`
      );
    } catch (err) {
      showRuleToast(`执行规则「${rule.name}」失败：${String(err)}`);
    } finally {
      setRunningRuleId(null);
    }
  };

  const handleSaveLabel = async () => {
    if (savingLabel) return;
    const name = labelNameInput.trim();
    if (!name) {
      setLabelFormError('请输入标签名称');
      return;
    }
    const duplicated = labels.some(
      (lbl) => lbl.id !== editingLabelId && lbl.name.trim() === name
    );
    if (duplicated) {
      setLabelFormError(`标签「${name}」已存在，请使用其他名称`);
      return;
    }

    setLabelFormError(null);
    setSavingLabel(true);
    try {
      if (editingLabelId) {
        await onRenameLabel(editingLabelId, name, labelColorInput);
      } else {
        await onAddLabel(name, labelColorInput);
      }
      setLabelModalOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLabelFormError(msg || '保存标签失败，请稍后重试');
    } finally {
      setSavingLabel(false);
    }
  };

  const scrollToSection = (id: string) => {
    const targetId =
      id === 'blocklist-section' || id === 'forwarding-section' ? 'filters-section' : id;
    if (id === 'blocklist-section') {
      setFilterSubTab('blocklist');
    }
    setActiveNav(targetId);
    const el = document.getElementById(targetId);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleAddBlock = () => {
    const val = blockInput.trim();
    if (!val || systemSettings.blocklist.includes(val)) return;
    onUpdateSystemSettings({ blocklist: [...systemSettings.blocklist, val] });
    setBlockInput('');
  };

  const formatUpdateBytes = (bytes: number): string => {
    if (!bytes || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const showMirrorSavedToast = (message: string, durationMs = 2600) => {
    setMirrorSavedToast(message);
    if (mirrorSavedToastTimerRef.current !== null) {
      window.clearTimeout(mirrorSavedToastTimerRef.current);
    }
    mirrorSavedToastTimerRef.current = window.setTimeout(() => {
      setMirrorSavedToast(null);
      mirrorSavedToastTimerRef.current = null;
    }, durationMs);
  };

  const handleSaveMirrorUrl = (): string | null => {
    const trimmed = mirrorUrlInput.trim().replace(/\/+$/, '');
    if (trimmed && !/^https?:\/\/[^\s@]+$/i.test(trimmed)) {
      setMirrorError('镜像地址需以 https:// 或 http:// 开头，且不能包含空格或凭据');
      return null;
    }
    setMirrorError(null);
    onUpdateSystemSettings({ updateMirrorUrl: trimmed });
    showMirrorSavedToast(trimmed ? '镜像加速地址已保存' : '已恢复直连 GitHub 官方源');
    return trimmed;
  };

  const handleCheckForUpdates = async () => {
    if (checkingUpdate) return;
    const trimmedMirror = mirrorUrlInput.trim().replace(/\/+$/, '');
    if (trimmedMirror && !/^https?:\/\/[^\s@]+$/i.test(trimmedMirror)) {
      setMirrorError('镜像地址需以 https:// 或 http:// 开头，且不能包含空格或凭据');
      return;
    }
    setMirrorError(null);
    if (trimmedMirror !== (systemSettings.updateMirrorUrl || '')) {
      onUpdateSystemSettings({ updateMirrorUrl: trimmedMirror });
    }
    setCheckingUpdate(true);
    setUpdateError(null);
    setInstallNotice(null);
    try {
      const res = await mailService.checkForUpdates(trimmedMirror);
      const checkedAt = Date.now();
      setUpdateResult(res);
      setLocalLastCheckedAt(checkedAt);
      onUpdateResultChange?.(res, checkedAt);
      if (
        !res.hasUpdate ||
        (downloadedPackage &&
          (downloadedPackage.version !== res.latestVersion ||
            downloadedPackage.sha256 !== res.sha256))
      ) {
        setDownloadedPackage(null);
        setUpdateProgress(null);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setUpdateError(msg || '检查更新失败，请检查网络连接');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleDownloadUpdate = async () => {
    if (!updateResult || !updateResult.hasUpdate || downloadingUpdate) return;
    setDownloadingUpdate(true);
    setUpdateError(null);
    setInstallNotice(null);
    setUpdateProgress({
      stage: 'downloading',
      downloadedBytes: 0,
      totalBytes: updateResult.size,
      percent: 0,
      message: '正在连接更新服务器...',
    });
    try {
      const pkg = await mailService.downloadUpdatePackage(updateResult.latestVersion);
      setDownloadedPackage(pkg);
      setUpdateProgress({
        stage: 'completed',
        downloadedBytes: pkg.size,
        totalBytes: pkg.size,
        percent: 100,
        message: '下载完成且 SHA-256 校验通过',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('已取消')) {
        setUpdateError(msg || '下载更新包失败');
      }
    } finally {
      setDownloadingUpdate(false);
    }
  };

  const handleCancelDownload = async () => {
    await mailService.cancelUpdateDownload();
  };

  const handleInstallUpdate = async () => {
    if (!updateResult || installingUpdate) return;
    setInstallingUpdate(true);
    setUpdateError(null);
    setInstallNotice(null);
    try {
      if (!downloadedPackage) {
        setUpdateError('请先下载并校验更新安装包');
        return;
      }
      const res = await mailService.installDownloadedUpdate();
      if (!isMountedRef.current) return;

      if (res.action === 'install_android_apk') {
        const androidBridge = (
          window as Window & {
            LinenAndroidUpdater?: { installApk: (apkPath: string) => string };
          }
        ).LinenAndroidUpdater;

        if (!res.filePath || !androidBridge || typeof androidBridge.installApk !== 'function') {
          setUpdateError(
            '当前环境未检测到 Android 原生安装桥接，请点击右侧「手动下载（GitHub Release）」安装新版 APK。'
          );
          return;
        }

        let rawBridgeResult = '';
        try {
          rawBridgeResult = androidBridge.installApk(res.filePath);
        } catch (bridgeErr) {
          const bridgeMsg = bridgeErr instanceof Error ? bridgeErr.message : String(bridgeErr);
          setUpdateError(
            `${bridgeMsg || '调起 Android 系统安装器失败'}，请点击右侧「手动下载（GitHub Release）」手动安装。`
          );
          return;
        }

        let parsed: { status?: string; message?: string } | null = null;
        try {
          parsed = JSON.parse(rawBridgeResult) as { status?: string; message?: string };
        } catch {
          parsed = null;
        }

        if (parsed?.status === 'launched' || parsed?.status === 'needs_permission') {
          setInstallNotice(parsed.message || res.message || '已调起 Android 系统安装器');
        } else {
          setUpdateError(
            `${parsed?.message || '调起 Android 系统安装器失败'}，请点击右侧「手动下载（GitHub Release）」手动安装。`
          );
        }
        return;
      }

      setInstallNotice(res.message);
      if (res.action === 'open_url' && res.downloadUrl) {
        await mailService.openReleasePage(res.downloadUrl);
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      const msg = err instanceof Error ? err.message : String(err);
      setUpdateError(msg || '启动更新安装失败');
    } finally {
      if (isMountedRef.current) {
        setInstallingUpdate(false);
      }
    }
  };

  const handleOpenManualRelease = async () => {
    setUpdateError(null);
    try {
      const url = await mailService.openReleasePage(updateResult?.releasePageUrl);
      if (!mailService.isDesktop()) {
        setInstallNotice(`发布页地址：${url}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setUpdateError(msg || '无法打开发布页');
    }
  };

  const handleOpenReleaseNoteLink = (url: string) => {
    setUpdateError(null);
    void mailService
      .openReleasePage(url)
      .then((openedUrl) => {
        if (!isMountedRef.current) return;
        if (!mailService.isDesktop()) {
          setInstallNotice(`发布页链接：${openedUrl}`);
        }
      })
      .catch((err) => {
        if (!isMountedRef.current) return;
        const msg = err instanceof Error ? err.message : String(err);
        setUpdateError(msg || '无法打开该外部链接');
      });
  };

  const handleCopyXattrCmd = async () => {
    try {
      await navigator.clipboard.writeText('xattr -cr /Applications/LinenMail.app');
      setCopiedXattr(true);
      if (copiedXattrTimerRef.current !== null) {
        window.clearTimeout(copiedXattrTimerRef.current);
      }
      copiedXattrTimerRef.current = window.setTimeout(() => {
        setCopiedXattr(false);
        copiedXattrTimerRef.current = null;
      }, 2200);
    } catch {
      setInstallNotice('请在终端手动复制执行：xattr -cr /Applications/LinenMail.app');
    }
  };

  const openCreateLlmModal = () => {
    const preset = LLM_PRESETS.claude;
    setEditingLlmId(null);
    setEditingLlmMeta(null);
    setActivePreset('claude');
    setLlmApiFormat(preset.apiFormat);
    setLlmName(preset.name);
    setLlmUrl(preset.url);
    setLlmModel(preset.model);
    setLlmTemp(String(preset.temp));
    setLlmKey('');
    setShowKey(false);
    setEnableTranslate(true);
    setEnablePolish(true);
    setLlmConnStatus('待验证');
    setConfirmDeleteLlmId(null);
    setLlmModalOpen(true);
  };

  const openEditLlmModal = (profile: LlmProfile) => {
    const normalizedFormat: LlmApiFormat =
      profile.apiFormat === 'anthropic' ||
      (!profile.apiFormat && profile.baseUrl.toLowerCase().includes('anthropic'))
        ? 'anthropic'
        : 'openai';
    setEditingLlmId(profile.id);
    setEditingLlmMeta({
      active: profile.active,
      hasApiKey: Boolean(profile.hasApiKey),
      enableTranslate: profile.enableTranslate,
      enablePolish: profile.enablePolish,
    });
    setActivePreset(null);
    setLlmApiFormat(normalizedFormat);
    setLlmName(profile.name);
    setLlmUrl(profile.baseUrl);
    setLlmModel(profile.model);
    setLlmTemp(String(profile.temperature));
    // Never backfill plaintext API key in edit mode
    setLlmKey('');
    setShowKey(false);
    setEnableTranslate(profile.enableTranslate ?? true);
    setEnablePolish(profile.enablePolish ?? true);
    setLlmConnStatus('待验证');
    setConfirmDeleteLlmId(null);
    setLlmModalOpen(true);
  };

  const handleConfirmDeleteLlm = async (id: string) => {
    if (deletingLlmId) return;
    setDeletingLlmId(id);
    try {
      await onDeleteLlm(id);
    } finally {
      if (isMountedRef.current) {
        setDeletingLlmId(null);
        setConfirmDeleteLlmId((curr) => (curr === id ? null : curr));
      }
    }
  };

  const handlePresetClick = (key: keyof typeof LLM_PRESETS) => {
    setActivePreset(key);
    const p = LLM_PRESETS[key];
    setLlmName(p.name);
    setLlmUrl(p.url);
    setLlmModel(p.model);
    setLlmTemp(String(p.temp));
    setLlmApiFormat(p.apiFormat);
    setLlmConnStatus('待验证');
  };

  const handleTestLlm = async () => {
    const trimmedUrl = llmUrl.trim();
    const trimmedKey = llmKey.trim();
    if (!trimmedUrl) {
      setLlmConnStatus('连接失败：请先填写 API Base URL');
      return;
    }

    let isLocalEndpoint = false;
    try {
      const parsed = new URL(trimmedUrl);
      const host = parsed.hostname.toLowerCase();
      isLocalEndpoint = host === 'localhost' || host === '127.0.0.1' || host === '::1';
    } catch {
      isLocalEndpoint = false;
    }

    if (!editingLlmId && !trimmedKey && !isLocalEndpoint) {
      setLlmConnStatus('连接失败：请先填写 API Key 再测试连接');
      return;
    }
    if (editingLlmId && !trimmedKey && !editingLlmMeta?.hasApiKey && !isLocalEndpoint) {
      setLlmConnStatus('连接失败：请先填写 API Key 再测试连接');
      return;
    }

    setTestingLlm(true);
    setLlmConnStatus('正在测试连通性...');
    const start = performance.now();
    try {
      const defaultModel =
        llmApiFormat === 'anthropic' ? 'claude-sonnet-4-20250514' : 'gpt-4o-mini';
      const parsedTemp = Number.parseFloat(llmTemp);
      await mailService.invokeLlmChat({
        ...(editingLlmId ? { profileId: editingLlmId } : {}),
        baseUrl: trimmedUrl,
        apiKey: trimmedKey,
        model: llmModel.trim() || defaultModel,
        temperature: Number.isFinite(parsedTemp) ? parsedTemp : 0.3,
        apiFormat: llmApiFormat,
        messages: [{ role: 'user', content: 'ping' }],
      });
      if (!isMountedRef.current) return;
      const ms = Math.round(performance.now() - start);
      setLlmConnStatus(`连接正常 · ${llmModel.trim() || defaultModel} (${ms}ms)`);
    } catch (e) {
      if (!isMountedRef.current) return;
      const cleanErr = String(e).replace(/^Error:\s*/i, '').trim();
      setLlmConnStatus(`连接失败：${cleanErr.slice(0, 120)}`);
    } finally {
      if (isMountedRef.current) {
        setTestingLlm(false);
      }
    }
  };

  const handleSaveLlmProfile = () => {
    const defaultUrl =
      llmApiFormat === 'anthropic'
        ? 'https://api.anthropic.com/v1'
        : 'https://api.openai.com/v1';
    const defaultModel =
      llmApiFormat === 'anthropic' ? 'claude-sonnet-4-20250514' : 'gpt-4o-mini';
    const parsedTemp = Number.parseFloat(llmTemp);
    const trimmedKey = llmKey.trim();
    const isEditing = Boolean(editingLlmId);

    void onAddLlm({
      id: editingLlmId || `llm-${Date.now()}`,
      name:
        llmName.trim() ||
        (llmApiFormat === 'anthropic' ? '自定义 Claude 模型' : '自定义 OpenAI 模型'),
      baseUrl: llmUrl.trim() || defaultUrl,
      apiKey: trimmedKey,
      hasApiKey: isEditing
        ? Boolean(trimmedKey) || Boolean(editingLlmMeta?.hasApiKey)
        : Boolean(trimmedKey),
      model: llmModel.trim() || defaultModel,
      temperature: Number.isFinite(parsedTemp) ? parsedTemp : 0.3,
      active: isEditing ? Boolean(editingLlmMeta?.active) : true,
      apiFormat: llmApiFormat,
      enableTranslate,
      enablePolish,
    });
    closeLlmModal();
  };

  const basePreview = (
    llmUrl.trim() ||
    (llmApiFormat === 'anthropic' ? 'https://api.anthropic.com/v1' : 'https://api.openai.com/v1')
  ).replace(/\/+$/, '');
  const endpointSuffixPreview =
    llmApiFormat === 'anthropic'
      ? basePreview.toLowerCase().endsWith('/messages')
        ? ''
        : '/messages'
      : basePreview.toLowerCase().endsWith('/chat/completions')
      ? ''
      : '/chat/completions';
  const modelPreview =
    llmModel.trim() || (llmApiFormat === 'anthropic' ? 'claude-sonnet-4-20250514' : 'gpt-4o-mini');

  const mobileLlmPresetOptions = useMemo(
    () =>
      (Object.keys(LLM_PRESETS) as (keyof typeof LLM_PRESETS)[]).map((key) => ({
        key,
        label: LLM_PRESETS[key].label,
      })),
    []
  );

  return (
    <div className="h-full min-h-0 w-full overflow-hidden bg-light-surface flex flex-col">
      {/* Mobile Native L1 -> L2 -> L3 Settings (< md only) */}
      <MobileSystemSettings
        hasTopBanner={hasTopBanner}
        isMobileNative={isMobileNative}
        subPage={mobileSubPage}
        onChangeSubPage={setMobileSubPage}
        profile={profile}
        onUpdateProfile={onUpdateProfile}
        effectiveQuietNightMode={effectiveQuietNightMode}
        systemSettings={systemSettings}
        onUpdateSystemSettings={onUpdateSystemSettings}
        filters={filters}
        filterSubTab={filterSubTab}
        onChangeFilterSubTab={setFilterSubTab}
        blockInput={blockInput}
        onBlockInputChange={setBlockInput}
        onAddBlock={handleAddBlock}
        onRemoveBlock={(item) =>
          onUpdateSystemSettings({
            blocklist: systemSettings.blocklist.filter((b) => b !== item),
          })
        }
        ruleToast={ruleToast}
        runningRuleId={runningRuleId}
        onToggleFilter={onToggleFilter}
        onRunRuleNow={(rule) => void handleRunRuleNow(rule)}
        onDeleteFilter={onDeleteFilter}
        onOpenNewRule={() => openNewRuleModal()}
        onOpenEditRule={openEditRuleModal}
        ruleModalOpen={ruleModalOpen}
        onCloseRuleModal={() => setRuleModalOpen(false)}
        editingRuleId={editingRuleId}
        ruleName={ruleName}
        onRuleNameChange={setRuleName}
        logicMode={logicMode}
        onLogicModeChange={setLogicMode}
        conditions={conditions}
        onConditionsChange={setConditions}
        hasAttachmentCheck={hasAttachmentCheck}
        onHasAttachmentCheckChange={setHasAttachmentCheck}
        actionTagCheck={actionTagCheck}
        onActionTagCheckChange={setActionTagCheck}
        actionTagValue={actionTagValue}
        onActionTagValueChange={setActionTagValue}
        selectableFolders={selectableFolders}
        hasMultipleAccounts={hasMultipleAccounts}
        actionFolderCheck={actionFolderCheck}
        onActionFolderCheckChange={setActionFolderCheck}
        actionFolderKey={actionFolderKey}
        onActionFolderKeyChange={setActionFolderKey}
        actionArchiveCheck={actionArchiveCheck}
        onActionArchiveCheckChange={setActionArchiveCheck}
        actionReadCheck={actionReadCheck}
        onActionReadCheckChange={setActionReadCheck}
        actionStarCheck={actionStarCheck}
        onActionStarCheckChange={setActionStarCheck}
        notifyMuted={notifyMode === 'muted'}
        onNotifyMutedChange={(muted) => handleSelectDesktopNotifyMode(muted ? 'muted' : 'default')}
        applyExistingCheck={applyExistingCheck}
        onApplyExistingCheckChange={setApplyExistingCheck}
        liveRuleSummary={liveRuleSummary}
        liveMatchCount={liveMatchCount}
        ruleFormError={ruleFormError}
        savingRule={savingRule}
        onSaveRule={() => void handleSaveRule()}
        labels={labels}
        labelColorOptions={LABEL_COLOR_OPTIONS}
        onOpenNewLabel={() => {
          setEditingLabelId(null);
          setLabelNameInput('');
          setLabelColorInput(LABEL_COLOR_OPTIONS[0].dotClass);
          setLabelFormError(null);
          setLabelModalOpen(true);
        }}
        onOpenEditLabel={(lbl) => {
          setEditingLabelId(lbl.id);
          setLabelNameInput(lbl.name);
          setLabelColorInput(lbl.dotClass || LABEL_COLOR_OPTIONS[0].dotClass);
          setLabelFormError(null);
          setLabelModalOpen(true);
        }}
        onDeleteLabel={(id) => void onDeleteLabel(id)}
        onViewTagInInbox={onViewTagInInbox}
        labelModalOpen={labelModalOpen}
        onCloseLabelModal={() => {
          setLabelFormError(null);
          setLabelModalOpen(false);
        }}
        editingLabelId={editingLabelId}
        labelNameInput={labelNameInput}
        onLabelNameInputChange={(val) => {
          setLabelNameInput(val);
          if (labelFormError) setLabelFormError(null);
        }}
        labelColorInput={labelColorInput}
        onLabelColorInputChange={setLabelColorInput}
        labelFormError={labelFormError}
        savingLabel={savingLabel}
        onSaveLabel={() => void handleSaveLabel()}
        llmProfiles={llmProfiles}
        onActivateLlm={onActivateLlm}
        onOpenCreateLlm={openCreateLlmModal}
        onOpenEditLlm={openEditLlmModal}
        confirmDeleteLlmId={confirmDeleteLlmId}
        deletingLlmId={deletingLlmId}
        onRequestDeleteLlm={setConfirmDeleteLlmId}
        onConfirmDeleteLlm={(id) => void handleConfirmDeleteLlm(id)}
        llmModalOpen={llmModalOpen}
        onCloseLlmModal={closeLlmModal}
        editingLlmId={editingLlmId}
        editingLlmHasApiKey={Boolean(editingLlmMeta?.hasApiKey)}
        llmPresets={mobileLlmPresetOptions}
        activePreset={activePreset}
        onPresetClick={(key) => handlePresetClick(key as keyof typeof LLM_PRESETS)}
        llmApiFormat={llmApiFormat}
        onLlmApiFormatChange={(fmt) => {
          setLlmApiFormat(fmt);
          setLlmConnStatus('待验证');
        }}
        llmName={llmName}
        onLlmNameChange={setLlmName}
        llmUrl={llmUrl}
        onLlmUrlChange={(nextUrl) => {
          setLlmUrl(nextUrl);
          const lower = nextUrl.toLowerCase();
          if (lower.includes('anthropic') || lower.endsWith('/messages')) {
            setLlmApiFormat('anthropic');
          }
        }}
        llmKey={llmKey}
        onLlmKeyChange={setLlmKey}
        showKey={showKey}
        onToggleShowKey={() => setShowKey((s) => !s)}
        llmModel={llmModel}
        onLlmModelChange={setLlmModel}
        llmTemp={llmTemp}
        onLlmTempChange={setLlmTemp}
        enableTranslate={enableTranslate}
        onEnableTranslateChange={setEnableTranslate}
        enablePolish={enablePolish}
        onEnablePolishChange={setEnablePolish}
        basePreview={basePreview}
        endpointSuffixPreview={endpointSuffixPreview}
        modelPreview={modelPreview}
        llmConnStatus={llmConnStatus}
        testingLlm={testingLlm}
        onTestLlm={() => void handleTestLlm()}
        onSaveLlmProfile={handleSaveLlmProfile}
        versionInfo={versionInfo}
        updateResult={updateResult}
        formattedLastCheckTime={formattedLastCheckTime}
        checkingUpdate={checkingUpdate}
        downloadingUpdate={downloadingUpdate}
        installingUpdate={installingUpdate}
        updateProgress={updateProgress}
        downloadedPackage={downloadedPackage}
        updateError={updateError}
        installNotice={installNotice}
        mirrorUrlInput={mirrorUrlInput}
        onMirrorUrlInputChange={(val) => {
          setMirrorUrlInput(val);
          if (mirrorError) setMirrorError(null);
        }}
        mirrorError={mirrorError}
        mirrorSavedToast={mirrorSavedToast}
        onSaveMirrorUrl={() => {
          handleSaveMirrorUrl();
        }}
        onResetMirrorUrl={() => {
          setMirrorUrlInput('');
          setMirrorError(null);
          onUpdateSystemSettings({ updateMirrorUrl: '' });
          showMirrorSavedToast('已恢复直连 GitHub 官方源');
        }}
        onCheckForUpdates={() => void handleCheckForUpdates()}
        onDownloadUpdate={() => void handleDownloadUpdate()}
        onCancelDownload={() => void handleCancelDownload()}
        onInstallUpdate={() => void handleInstallUpdate()}
        onOpenManualRelease={() => void handleOpenManualRelease()}
        onOpenReleaseNoteLink={handleOpenReleaseNoteLink}
        formatUpdateBytes={formatUpdateBytes}
        clearingCache={clearingCache}
        onClearCacheClick={() => {
          if (clearingCache) return;
          setClearingCache(true);
          void onClearCache().finally(() => {
            if (isMountedRef.current) setClearingCache(false);
          });
        }}
      />

      {/* Desktop 2-Column Settings Layout & Modals (>= md untouched) */}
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
            tune
          </span>

          <h1 className="font-headline text-title-lg text-light-on-surface truncate">
            系统设置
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
            onClick={() => onNavigate('account')}
            className="hidden md:inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer"
          >
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">
              person
            </span>
            <span>账户与资料</span>
          </button>
        </div>
          </header>
        </div>
      </div>

      {/* Main 2-Column Settings Layout (Independent Scroll Area) */}
      <div className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-clip linen-scroll">
        <main className="w-full max-w-[1720px] mx-auto min-w-0 grid grid-cols-12 gap-4 md:gap-gutter-xl items-start px-3 pt-2 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] md:px-6 md:pt-3 md:pb-8">
          {/* Left Navigation Rail */}
          <aside className="col-span-12 lg:col-span-3 min-w-0 flex flex-col gap-gutter-md lg:sticky lg:top-3">
          <nav
            aria-label="系统设置分类"
            className="bg-light-surface-container-lowest/80 rounded-xl p-gutter-md flex flex-col gap-gutter-xs"
          >
            {[
              {
                id: 'filters-section',
                icon: 'filter_alt',
                label: '过滤与拦截',
                count: activeRuleCount + systemSettings.blocklist.length,
              },
              { id: 'labels-section', icon: 'label', label: '个人标签', count: labels.length },
              { id: 'llm-section', icon: 'auto_awesome', label: 'AI 大模型配置' },
              { id: 'sync-section', icon: 'tune', label: '偏好、通知与同步' },
              {
                id: 'about-section',
                icon: 'system_update',
                label: '软件更新与关于',
                badge: updateResult?.hasUpdate ? '新版本' : undefined,
              },
            ].map((item) => {
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => scrollToSection(item.id)}
                  className={`flex items-center justify-between gap-gutter-sm px-gutter-md py-gutter-sm rounded-lg font-label text-label-lg transition-colors duration-state-change text-left cursor-pointer ${
                    active
                      ? 'bg-light-surface-container-low text-light-on-surface'
                      : 'text-light-on-surface-variant hover:bg-light-surface-container-low'
                  }`}
                >
                  <span className="flex items-center gap-gutter-sm min-w-0">
                    <span
                      className={`material-symbols-outlined text-title-md shrink-0 ${
                        active ? 'text-light-primary' : ''
                      }`}
                      aria-hidden="true"
                    >
                      {item.icon}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {'badge' in item && item.badge ? (
                    <span className="px-2 py-0.5 rounded-full bg-light-primary text-light-on-primary font-label text-[11px] shrink-0">
                      {item.badge}
                    </span>
                  ) : 'count' in item && typeof item.count === 'number' && item.count > 0 ? (
                    <span className="font-mono text-mono-sm tabular-nums text-light-on-surface-variant shrink-0">
                      {item.count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Right Settings Panels */}
        <div className="col-span-12 lg:col-span-9 min-w-0 flex flex-col gap-4 md:gap-gutter-lg">
          {/* Section 1: Auto-Filter Rules & Sender Blocklist */}
          <section
            id="filters-section"
            className="bg-light-surface-container-lowest rounded-xl p-4 sm:p-gutter-xl shadow-[0_12px_36px_-8px_rgba(35,25,20,0.07)] flex flex-col gap-gutter-md scroll-mt-3 min-w-0"
          >
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-gutter-md">
              <div className="flex flex-col gap-gutter-xs flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-gutter-sm">
                  <h2 className="font-headline text-headline-md text-light-on-surface">
                    过滤与拦截
                  </h2>
                  <span className="font-mono text-mono-sm tabular-nums text-light-on-surface-variant">
                    {filterSubTab === 'rules'
                      ? `${activeRuleCount} / ${filters.length} 条规则生效中`
                      : `已拦截 ${systemSettings.blocklist.length} 项`}
                  </span>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  {filterSubTab === 'rules'
                    ? '新邮件到达时自动按发件人、主题、正文或附件条件匹配，并自动放入指定文件夹、添加标签、标记已读、加星或静默归档；也可随时点击「立即生效」对现有邮件重新整理。'
                    : '来自黑名单邮箱或域名的信件将直接移入废纸篓，不触发任何通知提醒。'}
                </p>
              </div>

              {filterSubTab === 'rules' && (
                <button
                  type="button"
                  onClick={() => openNewRuleModal()}
                  className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors duration-state-change shrink-0 whitespace-nowrap self-start cursor-pointer"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    add
                  </span>
                  <span className="font-label text-label-lg">新建规则</span>
                </button>
              )}
            </div>

            {/* Segmented Sub-Tab Switcher: Rules vs Blocklist */}
            <div
              role="tablist"
              aria-label="过滤与拦截子分类"
              className="inline-flex items-center gap-1 bg-light-surface-container-low p-1 rounded-full self-start max-w-full"
            >
              <button
                type="button"
                role="tab"
                aria-selected={filterSubTab === 'rules'}
                onClick={() => setFilterSubTab('rules')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full font-label text-label-md whitespace-nowrap transition-colors duration-state-change cursor-pointer ${
                  filterSubTab === 'rules'
                    ? 'bg-light-surface-container-lowest text-light-on-surface shadow-sm'
                    : 'text-light-on-surface-variant hover:text-light-on-surface'
                }`}
              >
                <span>自动过滤规则</span>
                <span className="font-mono text-mono-sm tabular-nums opacity-75">
                  ({activeRuleCount})
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={filterSubTab === 'blocklist'}
                onClick={() => setFilterSubTab('blocklist')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full font-label text-label-md whitespace-nowrap transition-colors duration-state-change cursor-pointer ${
                  filterSubTab === 'blocklist'
                    ? 'bg-light-surface-container-lowest text-light-on-surface shadow-sm'
                    : 'text-light-on-surface-variant hover:text-light-on-surface'
                }`}
              >
                <span>发件人黑名单</span>
                <span className="font-mono text-mono-sm tabular-nums opacity-75">
                  ({systemSettings.blocklist.length})
                </span>
              </button>
            </div>

            {filterSubTab === 'rules' ? (
              <>
                {ruleToast && (
                  <div className="flex items-center justify-between gap-gutter-sm px-gutter-md py-gutter-xs rounded-lg bg-light-secondary-container/50 text-light-on-surface">
                    <div className="flex items-center gap-gutter-xs min-w-0">
                      <span
                        className="material-symbols-outlined text-title-md text-light-secondary shrink-0"
                        aria-hidden="true"
                      >
                        check_circle
                      </span>
                      <span className="font-body text-body-sm truncate">{ruleToast}</span>
                    </div>
                    <button
                      type="button"
                      aria-label="关闭提示"
                      onClick={() => setRuleToast(null)}
                      className="w-6 h-6 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container cursor-pointer shrink-0"
                    >
                      <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
                        close
                      </span>
                    </button>
                  </div>
                )}

                {filters.length === 0 ? (
                  <div className="py-8 px-gutter-lg rounded-xl bg-light-surface-container-low/60 flex flex-col items-center text-center gap-gutter-sm">
                <span
                  className="material-symbols-outlined text-headline-lg text-light-on-surface-variant"
                  aria-hidden="true"
                >
                  filter_alt
                </span>
                <p className="font-body text-body-sm text-light-on-surface-variant max-w-md">
                  暂未配置自动过滤规则，创建后新邮件到达时将自动完成标签分类或静默归档。
                </p>
                <button
                  type="button"
                  onClick={() => openNewRuleModal()}
                  className="mt-1 inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded-full bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    add
                  </span>
                  <span>创建第一条自动规则</span>
                </button>
              </div>
            ) : (
              <ul className="flex flex-col gap-gutter-sm min-w-0">
                {filters.map((rule) => (
                  <li
                    key={rule.id}
                    className="group flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 p-3.5 sm:p-gutter-md rounded-xl bg-light-surface-container-low/70 hover:bg-light-surface-container-low transition-colors min-w-0"
                  >
                    <div className="flex flex-col gap-gutter-xs min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-gutter-sm">
                        <span className="font-title text-title-md text-light-on-surface break-words">
                          {rule.name}
                        </span>
                        <span className="font-mono text-mono-sm tabular-nums text-light-secondary whitespace-nowrap">
                          已命中 {rule.hits} 封
                        </span>
                        {rule.actionFolder && (
                          <button
                            type="button"
                            onClick={() => onViewFolderInInbox(rule.actionFolder!)}
                            className="inline-flex items-center gap-1 text-light-primary hover:underline font-label text-label-sm cursor-pointer"
                          >
                            <span>
                              查看「
                              {rule.actionFolderName ||
                                imapFolders.find((f) => f.folderKey === rule.actionFolder)
                                  ?.displayName ||
                                '目标文件夹'}
                              」
                            </span>
                            <span
                              className="material-symbols-outlined text-body-sm"
                              aria-hidden="true"
                            >
                              arrow_forward
                            </span>
                          </button>
                        )}
                        {rule.actionTag && (
                          <button
                            type="button"
                            onClick={() => onViewTagInInbox(rule.actionTag!)}
                            className="inline-flex items-center gap-1 text-light-primary hover:underline font-label text-label-sm cursor-pointer"
                          >
                            <span>查看「{rule.actionTag}」邮件</span>
                            <span
                              className="material-symbols-outlined text-body-sm"
                              aria-hidden="true"
                            >
                              arrow_forward
                            </span>
                          </button>
                        )}
                      </div>
                      <p className="font-body text-body-sm text-light-on-surface-variant break-words">
                        条件：{rule.condition}
                      </p>
                      <p className="font-body text-body-sm text-light-on-surface break-words">
                        动作：{rule.action}
                      </p>
                      {!isMobileNative ? (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-body-sm text-light-on-surface-variant">
                          {rule.notifyEnabled !== false && (
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/10"
                              style={{
                                backgroundColor: resolveRuleEffectiveNotification(
                                  rule,
                                  labels
                                ).color.swatchHex,
                              }}
                              aria-hidden="true"
                            />
                          )}
                          <span className="font-label text-label-sm text-light-on-surface-variant">
                            右下角提醒：{describeRuleNotification(rule, labels)}
                          </span>
                        </div>
                      ) : rule.notifyEnabled === false ? (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-body-sm text-light-on-surface-variant">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-light-surface-container text-light-on-surface-variant font-label text-label-sm">
                            <span
                              className="material-symbols-outlined text-[13px]"
                              aria-hidden="true"
                            >
                              notifications_off
                            </span>
                            <span>静默免打扰</span>
                          </span>
                        </div>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-gutter-xs shrink-0 self-end sm:self-auto">
                      <button
                        type="button"
                        disabled={runningRuleId !== null}
                        onClick={() => void handleRunRuleNow(rule)}
                        title="立即对所有现有邮件执行此规则"
                        className="inline-flex items-center gap-1 px-gutter-sm py-1 rounded-full bg-light-surface-container-lowest text-light-primary hover:bg-light-surface-container font-label text-label-sm transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                      >
                        <span
                          className={`material-symbols-outlined text-body-md ${
                            runningRuleId === rule.id ? 'animate-spin' : ''
                          }`}
                          aria-hidden="true"
                        >
                          {runningRuleId === rule.id ? 'progress_activity' : 'play_arrow'}
                        </span>
                        <span>{runningRuleId === rule.id ? '执行中...' : '立即生效'}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`编辑规则 ${rule.name}`}
                        title="编辑规则"
                        onClick={() => openEditRuleModal(rule)}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-full text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                          edit
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-label={`删除规则 ${rule.name}`}
                        title="删除规则"
                        onClick={() => onDeleteFilter(rule.id)}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-full text-light-on-surface-variant hover:bg-light-error-container hover:text-light-on-error-container transition-colors cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                          delete_outline
                        </span>
                      </button>
                      <SwitchToggle
                        checked={rule.enabled}
                        onChange={() => onToggleFilter(rule.id)}
                        ariaLabel={`切换规则 ${rule.name}`}
                      />
                    </div>
                  </li>
                ))}
              </ul>
                )}
              </>
            ) : (
              <div className="flex flex-col gap-gutter-md">
                {systemSettings.blocklist.length === 0 ? (
                  <div className="py-6 px-gutter-lg rounded-xl bg-light-surface-container-low/60 text-center">
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      暂无发件人黑名单，可在下方添加需要自动拦截的邮箱地址或域名。
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-gutter-xs">
                    {systemSettings.blocklist.map((entry) => (
                      <span
                        key={entry}
                        className="inline-flex items-center gap-gutter-xs pl-gutter-md pr-gutter-xs py-gutter-xs rounded-full bg-light-surface-container-low text-light-on-surface max-w-full"
                      >
                        <span className="font-mono text-mono-sm truncate">{entry}</span>
                        <button
                          type="button"
                          aria-label={`移除拦截 ${entry}`}
                          onClick={() =>
                            onUpdateSystemSettings({
                              blocklist: systemSettings.blocklist.filter((b) => b !== entry),
                            })
                          }
                          className="w-5 h-5 rounded-full inline-flex items-center justify-center hover:bg-light-surface-container shrink-0 cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-body-sm" aria-hidden="true">
                            close
                          </span>
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-gutter-sm min-w-0">
                  <input
                    type="text"
                    value={blockInput}
                    onChange={(e) => setBlockInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddBlock();
                      }
                    }}
                    placeholder="输入要拦截的邮箱地址或 @域名..."
                    className="min-w-0 flex-1 px-gutter-md py-gutter-sm rounded-lg bg-light-surface-container-low border-0 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:ring-1 focus:ring-light-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddBlock}
                    className="px-gutter-md py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-lg transition-colors duration-state-change whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    加入黑名单
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Section 2: Personal Labels */}
          <section
            id="labels-section"
            className="bg-light-surface-container-lowest rounded-xl p-4 sm:p-gutter-xl shadow-[0_12px_36px_-8px_rgba(35,25,20,0.07)] flex flex-col gap-gutter-md scroll-mt-3 min-w-0"
          >
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-gutter-md">
              <div className="flex flex-col gap-gutter-xs flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-gutter-sm">
                  <h2 className="font-headline text-headline-md text-light-on-surface">
                    个人标签
                  </h2>
                  <span className="font-mono text-mono-sm tabular-nums text-light-on-surface-variant">
                    共 {labels.length} 个
                  </span>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  {isMobileNative
                    ? '统一管理邮件个人标签与颜色。可在邮件详情操作菜单中为邮件贴标签，也可在自动过滤规则中选择使用。'
                    : '统一管理邮件个人标签与颜色。可在邮件阅读栏「标签」按钮、列表右键菜单或直接按数字键 1–9 手动为邮件贴标签（按 0 清除），也可在自动过滤规则中选择使用。'}
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setEditingLabelId(null);
                  setLabelNameInput('');
                  setLabelColorInput(
                    LABEL_COLOR_OPTIONS[labels.length % LABEL_COLOR_OPTIONS.length].dotClass
                  );
                  setLabelFormError(null);
                  setLabelModalOpen(true);
                }}
                className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container transition-colors duration-state-change shrink-0 whitespace-nowrap self-start cursor-pointer"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  add
                </span>
                <span className="font-label text-label-lg">新建标签</span>
              </button>
            </div>

            {labels.length === 0 ? (
              <div className="py-8 px-gutter-lg rounded-xl bg-light-surface-container-low/60 flex flex-col items-center text-center gap-gutter-sm">
                <span
                  className="material-symbols-outlined text-headline-lg text-light-on-surface-variant"
                  aria-hidden="true"
                >
                  label_off
                </span>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  还没有个人标签，点击右上角「新建标签」即可开始手动分类整理邮件。
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-light-outline-variant/25 min-w-0">
                {labels.map((lbl, idx) => (
                  <li
                    key={lbl.id}
                    className="group flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 py-3 px-2 rounded-lg hover:bg-light-surface-container-low/70 transition-colors min-w-0"
                  >
                    <button
                      type="button"
                      onClick={() => onViewTagInInbox(lbl.name)}
                      className="flex items-center gap-gutter-sm min-w-0 text-left cursor-pointer"
                    >
                      <span
                        className={`w-3 h-3 rounded-sm shrink-0 ${lbl.dotClass}`}
                        aria-hidden="true"
                      />
                      <span className="font-title text-title-md text-light-on-surface truncate hover:text-light-primary transition-colors">
                        {lbl.name}
                      </span>
                      {!isMobileNative && idx < 9 && (
                        <span
                          title={`阅读邮件时按数字键 ${idx + 1} 可快速切换此标签`}
                          className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-light-surface-container text-light-on-surface-variant tabular-nums shrink-0"
                        >
                          键 {idx + 1}
                        </span>
                      )}
                      <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums shrink-0">
                        · {lbl.count} 封邮件
                      </span>
                    </button>

                    <div className="flex flex-wrap items-center justify-end gap-gutter-xs shrink-0 self-end sm:self-auto">
                      <button
                        type="button"
                        onClick={() => onViewTagInInbox(lbl.name)}
                        className="px-gutter-sm py-1 rounded-full text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface font-label text-label-sm transition-colors whitespace-nowrap cursor-pointer"
                      >
                        查看邮件
                      </button>
                      <button
                        type="button"
                        aria-label={`编辑标签 ${lbl.name}`}
                        title="编辑名称与颜色"
                        onClick={() => {
                          setEditingLabelId(lbl.id);
                          setLabelNameInput(lbl.name);
                          setLabelColorInput(lbl.dotClass || LABEL_COLOR_OPTIONS[0].dotClass);
                          setLabelFormError(null);
                          setLabelModalOpen(true);
                        }}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-full text-light-on-surface-variant hover:bg-light-surface-container transition-colors cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                          edit
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-label={`删除标签 ${lbl.name}`}
                        title="删除标签"
                        onClick={() => {
                          void Promise.resolve(onDeleteLabel(lbl.id)).catch((err) => {
                            const msg = err instanceof Error ? err.message : String(err);
                            showRuleToast(`删除标签失败：${msg}`);
                          });
                        }}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-full text-light-on-surface-variant hover:bg-light-error-container hover:text-light-on-error-container transition-colors cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                          delete_outline
                        </span>
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Section 3: AI LLM Configuration (OpenAI Compatible) */}
          <section
            id="llm-section"
            className="bg-light-surface-container-lowest rounded-xl p-4 sm:p-gutter-xl shadow-[0_12px_36px_-8px_rgba(35,25,20,0.07)] flex flex-col gap-gutter-md scroll-mt-3 min-w-0"
          >
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-gutter-md">
              <div className="flex flex-col gap-gutter-xs flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-gutter-sm">
                  <h2 className="font-headline text-headline-md text-light-on-surface">
                    邮件翻译与 AI 大模型配置
                  </h2>
                  <span className="font-mono text-mono-sm text-light-secondary">
                    OpenAI / Claude 兼容
                  </span>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  支持接入自定义 OpenAI 兼容或 Claude (Anthropic) 网关，用于整封邮件翻译（结果自动本地缓存）与写信一键美化。
                </p>
              </div>

              <button
                type="button"
                onClick={openCreateLlmModal}
                className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors duration-state-change shrink-0 whitespace-nowrap self-start cursor-pointer"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  add
                </span>
                <span className="font-label text-label-lg">添加自定义模型</span>
              </button>
            </div>

            {/* Translation Target Language Default */}
            <div className="flex flex-col gap-gutter-sm py-gutter-sm border-y border-light-outline-variant/25 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col min-w-0">
                  <span className="font-title text-title-md text-light-on-surface">
                    默认翻译目标语言
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    选择「自动识别」时，外文邮件自动译为简体中文，中文邮件自动译为 English
                  </span>
                </div>
                <div
                  className="flex flex-wrap items-center gap-1 bg-light-surface-container-low p-1 rounded-2xl sm:rounded-full max-w-full"
                  role="group"
                  aria-label="默认翻译目标语言"
                >
                  {(
                    [
                      { id: 'auto', label: '自动识别' },
                      { id: 'zh-CN', label: '简体中文' },
                      { id: 'en', label: 'English' },
                      { id: 'ja', label: '日本語' },
                    ] as const
                  ).map((opt) => {
                    const currentPref = systemSettings.translationTargetLang || 'auto';
                    const normalizedPref =
                      currentPref === 'zh-CN' || currentPref === 'en' || currentPref === 'ja'
                        ? currentPref
                        : 'auto';
                    const active = normalizedPref === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdateSystemSettings({ translationTargetLang: opt.id })}
                        className={`px-3 sm:px-gutter-md py-1.5 rounded-full font-label text-label-md whitespace-nowrap shrink-0 transition-colors duration-state-change cursor-pointer ${
                          active
                            ? 'bg-light-surface-container-lowest text-light-on-surface shadow-sm'
                            : 'text-light-on-surface-variant hover:text-light-on-surface'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {llmProfiles.length === 0 ? (
              <div className="rounded-lg bg-light-surface-container-low/55 px-4 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="font-title text-title-sm text-light-on-surface">
                    尚未配置 AI 大模型
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    点击「添加自定义模型」接入 Claude、OpenAI、DeepSeek、本地 Ollama 或自建中转网关。
                  </span>
                </div>
              </div>
            ) : (
              <ul className="flex flex-col gap-gutter-sm min-w-0">
                {llmProfiles.map((p) => {
                  const isClaudeFmt =
                    p.apiFormat === 'anthropic' ||
                    p.baseUrl.toLowerCase().includes('anthropic');
                  const isConfirmingDelete = confirmDeleteLlmId === p.id;
                  const isDeleting = deletingLlmId === p.id;
                  return (
                    <li
                      key={p.id}
                      className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 p-3.5 sm:p-gutter-md rounded-lg bg-light-surface-container-low/70 min-w-0"
                    >
                      <div className="flex flex-col gap-gutter-xs min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-title text-title-md text-light-on-surface">
                            {p.name}
                          </span>
                          <span className="font-mono text-mono-sm text-light-on-surface-variant break-all">
                            · {p.model}
                          </span>
                          <span className="font-mono text-label-sm text-light-on-surface-variant whitespace-nowrap">
                            · {isClaudeFmt ? 'Claude 协议' : 'OpenAI 协议'}
                          </span>
                          <span
                            className={`font-label text-label-sm whitespace-nowrap ${
                              p.hasApiKey
                                ? 'text-light-secondary'
                                : 'text-light-on-surface-variant/80'
                            }`}
                          >
                            · {p.hasApiKey ? '已配置密钥' : '未配置密钥'}
                          </span>
                          {p.active && (
                            <span className="font-label text-label-sm text-light-primary font-medium whitespace-nowrap">
                              · 当前启用
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-mono-sm text-light-on-surface-variant truncate">
                          {p.baseUrl} · Temperature {p.temperature}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0 self-end sm:self-auto">
                        {isConfirmingDelete ? (
                          <>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => void handleConfirmDeleteLlm(p.id)}
                              className="px-3 py-1 rounded-full bg-light-error-container text-light-on-error-container hover:opacity-90 font-label text-label-md transition-opacity whitespace-nowrap cursor-pointer disabled:opacity-60 linen-touch-compact"
                            >
                              {isDeleting ? '删除中...' : '确认删除'}
                            </button>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => setConfirmDeleteLlmId(null)}
                              className="px-3 py-1 rounded-full bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 linen-touch-compact"
                            >
                              取消
                            </button>
                          </>
                        ) : (
                          <>
                            {!p.active && (
                              <button
                                type="button"
                                onClick={() => onActivateLlm(p.id)}
                                className="px-gutter-md py-gutter-xs rounded-full bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer linen-touch-compact"
                              >
                                启用此模型
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label={`编辑模型 ${p.name}`}
                              title="编辑模型"
                              onClick={() => openEditLlmModal(p)}
                              className="inline-flex items-center justify-center w-8 h-8 rounded-full text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors cursor-pointer linen-touch-compact"
                            >
                              <span
                                className="material-symbols-outlined text-title-md"
                                aria-hidden="true"
                              >
                                edit
                              </span>
                            </button>
                            <button
                              type="button"
                              aria-label={`删除模型 ${p.name}`}
                              title="删除模型"
                              onClick={() => setConfirmDeleteLlmId(p.id)}
                              className="inline-flex items-center justify-center w-8 h-8 rounded-full text-light-on-surface-variant hover:bg-light-error-container hover:text-light-on-error-container transition-colors cursor-pointer linen-touch-compact"
                            >
                              <span
                                className="material-symbols-outlined text-title-md"
                                aria-hidden="true"
                              >
                                delete_outline
                              </span>
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Section 4: Preferences, Notifications & Sync */}
          <section
            id="sync-section"
            className="bg-light-surface-container-lowest rounded-xl p-4 sm:p-gutter-xl shadow-[0_12px_36px_-8px_rgba(35,25,20,0.07)] flex flex-col gap-gutter-md scroll-mt-3 min-w-0"
          >
            <h2 className="font-headline text-headline-md text-light-on-surface">
              偏好、通知与同步
            </h2>

            {profile && onUpdateProfile && (
              <>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex flex-col min-w-0 flex-1">
                    <span className="font-title text-title-md text-light-on-surface">
                      会话串阅读模式
                    </span>
                    <span className="font-body text-body-sm text-light-on-surface-variant">
                      将同一回复往来的收件与已发送邮件归并为对话时间线，可随时切换回单封列表
                    </span>
                  </div>
                  <div className="shrink-0">
                    <SwitchToggle
                      checked={Boolean(profile.conversationThreading)}
                      onChange={(next) => onUpdateProfile({ conversationThreading: next })}
                      ariaLabel="切换会话串阅读模式"
                    />
                  </div>
                </div>

                {!isMobileNative && (
                  <>
                    <div className="h-px bg-light-surface-container-high" aria-hidden="true" />

                    <div className="flex items-center justify-between gap-3">
                      <div className="flex flex-col min-w-0 flex-1">
                        <span className="font-title text-title-md text-light-on-surface">
                          启用单键快捷键
                        </span>
                        <span className="font-body text-body-sm text-light-on-surface-variant">
                          使用 J/K 切换邮件、E 快速归档、R 立即回复、F 快捷转发
                        </span>
                      </div>
                      <div className="shrink-0">
                        <SwitchToggle
                          checked={profile.enableShortcuts}
                          onChange={(next) => onUpdateProfile({ enableShortcuts: next })}
                          ariaLabel="切换单键快捷键"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div className="h-px bg-light-surface-container-high" aria-hidden="true" />

                <div className="flex items-center justify-between gap-3">
                  <div className="flex flex-col min-w-0 flex-1">
                    <span className="font-title text-title-md text-light-on-surface">
                      发信后允许 5 秒撤回
                    </span>
                    <span className="font-body text-body-sm text-light-on-surface-variant">
                      点击发送后预留 5 秒取消窗口，关闭后将立即发出
                    </span>
                  </div>
                  <div className="shrink-0">
                    <SwitchToggle
                      checked={(profile.undoSeconds ?? 5) > 0}
                      onChange={(next) => onUpdateProfile({ undoSeconds: next ? 5 : 0 })}
                      ariaLabel="切换发信后允许 5 秒撤回"
                    />
                  </div>
                </div>

                <div className="h-px bg-light-surface-container-high" aria-hidden="true" />
              </>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col min-w-0">
                <span className="font-title text-title-md text-light-on-surface">
                  收件同步频率
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  {isMobileNative
                    ? '应用切回前台时自动增量同步新邮件；也可按需设置应用内定时刷新频率或手动同步'
                    : '桌面端「实时推送」使用 IMAP IDLE 长连接实现秒级来信提醒（不支持的服务器将自动降级为 60 秒轮询）；移动端切回前台自动增量同步'}
                </span>
              </div>

              <div
                className="flex flex-wrap items-center gap-1 bg-light-surface-container-low p-1 rounded-2xl sm:rounded-full max-w-full"
                role="group"
                aria-label="同步频率"
              >
                {(['实时推送', '每 5 分钟', '每 15 分钟', '手动'] as const).map((freq) => {
                  const active = systemSettings.syncFrequency === freq;
                  return (
                    <button
                      key={freq}
                      type="button"
                      onClick={() => onUpdateSystemSettings({ syncFrequency: freq })}
                      className={`px-3 sm:px-gutter-md py-1.5 rounded-full font-label text-label-md whitespace-nowrap shrink-0 transition-colors duration-state-change cursor-pointer ${
                        active
                          ? 'bg-light-surface-container-lowest text-light-on-surface shadow-sm'
                          : 'text-light-on-surface-variant hover:text-light-on-surface'
                      }`}
                    >
                      {isMobileNative && freq === '实时推送' ? '切回前台自动' : freq}
                    </button>
                  );
                })}
              </div>
            </div>

            {!isMobileNative && (
              <>
                <div className="h-px bg-light-surface-container-high" aria-hidden="true" />

                <div className="flex items-center justify-between gap-3">
                  <div className="flex flex-col min-w-0 flex-1">
                    <span className="font-title text-title-md text-light-on-surface">
                      关闭窗口时最小化到系统托盘
                    </span>
                    <span className="font-body text-body-sm text-light-on-surface-variant">
                      桌面端在后台静默保持 IMAP IDLE 实时推送与定时发送任务运行
                    </span>
                  </div>
                  <div className="shrink-0">
                    <SwitchToggle
                      checked={systemSettings.minimizeToTray ?? true}
                      onChange={(next) => onUpdateSystemSettings({ minimizeToTray: next })}
                      ariaLabel="切换关闭窗口最小化到托盘"
                    />
                  </div>
                </div>
              </>
            )}

            <div className="h-px bg-light-surface-container-high" aria-hidden="true" />

            <div className="flex flex-col gap-gutter-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col min-w-0 flex-1">
                  <span className="font-title text-title-md text-light-on-surface">
                    {isMobileNative
                      ? '新邮件系统通知'
                      : 'Windows 桌面右下角新邮件提醒弹窗'}
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    {isMobileNative
                      ? '收到未读新邮件时通过手机系统通知栏提醒，可在下方开启夜间免打扰'
                      : '收到未读新邮件时在屏幕右下角弹出提醒（不抢占输入焦点，点击直达邮件），普通来信低调提醒，命中标签或专属规则时高亮展示'}
                  </span>
                </div>
                <div className="flex items-center gap-gutter-sm shrink-0">
                  <SwitchToggle
                    checked={systemSettings.desktopNotifications ?? true}
                    onChange={(next) => onUpdateSystemSettings({ desktopNotifications: next })}
                    ariaLabel={isMobileNative ? '切换新邮件系统通知' : '切换新邮件桌面通知'}
                  />
                </div>
              </div>

              {/* Layer 1: Inline Quiet Night Mode toggle */}
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-light-surface-container-low/75">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <span
                    className={`material-symbols-outlined text-title-md mt-0.5 shrink-0 ${
                      effectiveQuietNightMode ? 'text-light-primary' : 'text-light-on-surface-variant'
                    }`}
                    aria-hidden="true"
                  >
                    {effectiveQuietNightMode ? 'bedtime' : 'notifications_active'}
                  </span>
                  <div className="flex flex-col min-w-0">
                    <span className="font-label text-label-md text-light-on-surface">
                      夜间静默免打扰（21:00–08:00）
                    </span>
                    <span className="font-body text-body-sm text-light-on-surface-variant">
                      {effectiveQuietNightMode
                        ? isMobileNative
                          ? '已开启：每日 21:00 至次日 08:00 暂停系统通知，仅静默收信'
                          : '已开启：每日 21:00 至次日 08:00 暂停桌面弹窗，仅静默收信'
                        : isMobileNative
                        ? '每日 21:00 至次日 08:00 暂停新邮件系统通知提醒'
                        : '每日 21:00 至次日 08:00 暂停新邮件桌面弹窗提醒'}
                    </span>
                  </div>
                </div>
                {onUpdateProfile && (
                  <div className="shrink-0">
                    <SwitchToggle
                      checked={effectiveQuietNightMode}
                      onChange={(next) => onUpdateProfile({ quietNightMode: next })}
                      ariaLabel="切换夜间静默免打扰"
                    />
                  </div>
                )}
              </div>

              {/* Layer 2 (Desktop only): Compact Fixed Low-Key Default Toast Note */}
              {!isMobileNative && (systemSettings.desktopNotifications ?? true) && (
                <div className="flex flex-col gap-2 px-3.5 py-2.5 rounded-xl bg-light-surface-container-low/75">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="font-body text-body-sm text-light-on-surface-variant min-w-0 flex-1">
                      普通新邮件统一采用系统默认低调样式（
                      <span className="font-label text-light-on-surface">极简微笺</span>
                      ，不可修改）；命中带
                      <span className="font-label text-light-on-surface">个人标签</span>
                      或配置了
                      <span className="font-label text-light-on-surface">专属样式</span>
                      的过滤规则时，将自动弹出高辨识度卡片提醒。
                    </p>
                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      <button
                        type="button"
                        disabled={testingDefaultToast}
                        onClick={() => void handleTestDefaultToast()}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-light-surface-container-lowest text-light-primary hover:bg-light-surface-container font-label text-label-sm transition-colors duration-state-change whitespace-nowrap cursor-pointer disabled:opacity-60 border border-light-outline-variant/40"
                      >
                        <span
                          className={`material-symbols-outlined text-body-sm ${
                            testingDefaultToast ? 'animate-spin' : ''
                          }`}
                          aria-hidden="true"
                        >
                          {testingDefaultToast ? 'progress_activity' : 'notifications'}
                        </span>
                        <span>{testingDefaultToast ? '正在弹出...' : '测试默认样式'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFilterSubTab('rules');
                          scrollToSection('filters-section');
                        }}
                        className="font-label text-label-sm text-light-primary hover:underline whitespace-nowrap cursor-pointer"
                      >
                        前往过滤规则定制 →
                      </button>
                    </div>
                  </div>
                  {defaultToastFeedback && (
                    <p className="font-body text-body-sm text-light-secondary">
                      {defaultToastFeedback}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="h-px bg-light-surface-container-high" aria-hidden="true" />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col min-w-0 flex-1">
                <span className="font-title text-title-md text-light-on-surface">
                  本地附件离线缓存与 SQLite 数据库
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                  {systemSettings.cacheText}
                </span>
              </div>

              <button
                type="button"
                disabled={clearingCache}
                onClick={async () => {
                  setClearingCache(true);
                  await onClearCache();
                  setClearingCache(false);
                }}
                className="px-gutter-md py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {clearingCache ? '正在清理...' : '清理本地缓存'}
              </button>
            </div>
          </section>

          {/* Section 7: Software Update & About */}
          <section
            id="about-section"
            className="bg-light-surface-container-lowest rounded-xl p-4 sm:p-gutter-xl shadow-[0_12px_36px_-8px_rgba(35,25,20,0.07)] flex flex-col gap-gutter-md scroll-mt-3 min-w-0"
          >
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-gutter-md">
              <div className="flex flex-col gap-gutter-xs flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-headline text-headline-md text-light-on-surface">
                    软件更新与关于
                  </h2>
                  <span className="font-mono text-mono-sm px-2 py-0.5 rounded-md bg-light-surface-container text-light-on-surface tabular-nums">
                    v{versionInfo?.version || '1.0.1'}
                  </span>
                  <span className="font-label text-label-sm px-2.5 py-0.5 rounded-full bg-light-secondary-container/70 text-light-on-secondary-container">
                    {versionInfo?.channelLabel || '检测运行环境中...'}
                  </span>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  {isMobileNative
                    ? '素笺 LinenMail · 本地优先的极简邮件客户端。所有新版 APK 下载后均会强制校验 SHA-256 完整性，支持应用内直接拉起系统安装。'
                    : '素笺 LinenMail · 本地优先的极简邮件客户端。所有安装包下载前均会强制校验 SHA-256 完整性，便携版升级会自动完整保留 portable.flag 与本地数据目录。'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0 self-start">
                <button
                  type="button"
                  disabled={checkingUpdate || downloadingUpdate}
                  onClick={() => void handleCheckForUpdates()}
                  className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors duration-state-change shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  <span
                    className={`material-symbols-outlined text-title-md ${
                      checkingUpdate ? 'animate-spin' : ''
                    }`}
                    aria-hidden="true"
                  >
                    {checkingUpdate ? 'progress_activity' : 'refresh'}
                  </span>
                  <span className="font-label text-label-lg">
                    {checkingUpdate ? '正在检查...' : '立即检查更新'}
                  </span>
                </button>
              </div>
            </div>

            <div className="h-px bg-light-surface-container-high" aria-hidden="true" />

            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-col min-w-0 flex-1">
                <span className="font-title text-title-md text-light-on-surface">
                  自动静默检查更新
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  启动 8 秒后检查，并在后台每 2 小时及重新回到应用时（距上次超过 30 分钟）静默检查新版本，发现新版后以非侵入式横幅提醒
                </span>
              </div>
              <div className="shrink-0">
                <SwitchToggle
                  checked={systemSettings.autoCheckUpdates ?? true}
                  onChange={(next) => onUpdateSystemSettings({ autoCheckUpdates: next })}
                  ariaLabel="切换自动静默检查更新"
                />
              </div>
            </div>

            <div className="h-px bg-light-surface-container-high" aria-hidden="true" />

            <div className="flex flex-col gap-2">
              <div className="flex flex-col gap-0.5">
                <span className="font-title text-title-md text-light-on-surface">
                  国内镜像加速地址（可选）
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  支持自建镜像目录（例如 https://mirror.example.com/linenmail）、GitHub 反向代理前缀（例如 https://ghfast.top）或含 {'{url}'} 占位符的代理模板；优先经镜像拉取清单与安装包并校验 SHA-256，失败自动回退 GitHub 官方源。
                </span>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 min-w-0">
                <input
                  type="url"
                  value={mirrorUrlInput}
                  onChange={(e) => {
                    setMirrorUrlInput(e.target.value);
                    if (mirrorError) setMirrorError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSaveMirrorUrl();
                    }
                  }}
                  placeholder="留空直连 GitHub 官方源；如 https://mirror.example.com/linenmail 或 https://ghfast.top"
                  className="min-w-0 flex-1 px-gutter-md py-gutter-sm rounded-lg bg-light-surface-container-low border-0 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:ring-1 focus:ring-light-primary focus:outline-none"
                />
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleSaveMirrorUrl()}
                    className="px-gutter-md py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors whitespace-nowrap cursor-pointer"
                  >
                    保存镜像
                  </button>
                  {mirrorUrlInput.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        setMirrorUrlInput('');
                        setMirrorError(null);
                        onUpdateSystemSettings({ updateMirrorUrl: '' });
                        showMirrorSavedToast('已清空镜像地址，将直连 GitHub 官方源', 2400);
                      }}
                      className="px-gutter-sm py-gutter-sm rounded-full text-light-on-surface-variant hover:bg-light-surface-container font-label text-label-md transition-colors whitespace-nowrap cursor-pointer"
                    >
                      清空
                    </button>
                  )}
                </div>
              </div>
              {mirrorError && (
                <p role="alert" className="font-body text-body-sm text-light-error">
                  {mirrorError}
                </p>
              )}
              {mirrorSavedToast && (
                <p className="font-body text-body-sm text-light-secondary">
                  {mirrorSavedToast}
                </p>
              )}
            </div>

            {updateError && (
              <div
                role="alert"
                className="rounded-xl bg-light-error-container/50 text-light-on-error-container px-4 py-3 font-body text-body-sm flex items-start gap-2"
              >
                <span className="material-symbols-outlined text-title-md shrink-0 mt-0.5" aria-hidden="true">
                  error_outline
                </span>
                <span className="break-words min-w-0">{updateError}</span>
              </div>
            )}

            {installNotice && (
              <div
                role="status"
                className="rounded-xl bg-light-secondary-container/45 text-light-secondary px-4 py-3 font-body text-body-sm flex items-start gap-2"
              >
                <span className="material-symbols-outlined text-title-md shrink-0 mt-0.5" aria-hidden="true">
                  check_circle
                </span>
                <span className="break-words min-w-0">{installNotice}</span>
              </div>
            )}

            {updateResult && !updateResult.hasUpdate && (
              <div className="rounded-xl bg-light-surface-container-low/80 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="material-symbols-outlined text-title-md text-light-secondary shrink-0" aria-hidden="true">
                    verified
                  </span>
                  <span className="font-body text-body-md text-light-on-surface">
                    当前已是最新版本（v{updateResult.currentVersion}）
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                  {formattedLastCheckTime && (
                    <span>上次检查：{formattedLastCheckTime}</span>
                  )}
                  <span>
                    {updateResult.usedFallback
                      ? '镜像不可达 · 已回退 GitHub 官方源'
                      : updateResult.sourceUsed === 'mirror'
                      ? '来自镜像加速源'
                      : '来自 GitHub 官方源'}
                  </span>
                </div>
              </div>
            )}

            {updateResult && updateResult.hasUpdate && (
              <div className="rounded-xl bg-light-surface-container-low/75 p-4 flex flex-col gap-3 ring-1 ring-light-primary/20">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-title text-title-lg text-light-on-surface">
                      发现新版本 v{updateResult.latestVersion}
                    </span>
                    {updateResult.size > 0 && (
                      <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">
                        {formatUpdateBytes(updateResult.size)}
                      </span>
                    )}
                    {systemSettings.skippedUpdateVersion === updateResult.latestVersion && (
                      <button
                        type="button"
                        onClick={() => onUpdateSystemSettings({ skippedUpdateVersion: '' })}
                        className="font-label text-label-sm text-light-primary underline cursor-pointer"
                      >
                        此前已跳过（点此恢复提醒）
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                    {formattedLastCheckTime && (
                      <span>上次检查：{formattedLastCheckTime}</span>
                    )}
                    <span>
                      {updateResult.usedFallback
                        ? '镜像不可达 · 已自动回退官方源'
                        : updateResult.sourceUsed === 'mirror'
                        ? '来源：镜像加速源'
                        : '来源：GitHub 官方'}
                    </span>
                  </div>
                </div>

                {updateResult.notes && (
                  <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/25 px-4 py-3.5 max-h-64 overflow-y-auto">
                    <ReleaseNotesMarkdown
                      content={updateResult.notes}
                      onOpenLink={handleOpenReleaseNoteLink}
                    />
                  </div>
                )}

                {updateResult.sha256 && (
                  <p className="font-mono text-[11px] text-light-on-surface-variant break-all">
                    SHA-256: {updateResult.sha256}
                  </p>
                )}

                {(downloadingUpdate || (updateProgress && updateProgress.stage === 'verifying')) && (
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2 font-label text-label-sm text-light-on-surface-variant tabular-nums">
                      <span>
                        {updateProgress?.stage === 'verifying'
                          ? '正在校验 SHA-256 完整性...'
                          : updateProgress?.message || '正在下载更新包...'}
                      </span>
                      <span>
                        {formatUpdateBytes(updateProgress?.downloadedBytes || 0)}
                        {updateProgress?.totalBytes
                          ? ` / ${formatUpdateBytes(updateProgress.totalBytes)}`
                          : ''}{' '}
                        ({(updateProgress?.percent || 0).toFixed(1)}%)
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-light-surface-container overflow-hidden">
                      <div
                        className="h-full bg-light-primary transition-[width] duration-150"
                        style={{ width: `${Math.min(100, Math.max(2, updateProgress?.percent || 0))}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {downloadingUpdate ? (
                    <button
                      type="button"
                      onClick={() => void handleCancelDownload()}
                      className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded-full bg-light-error-container text-light-on-error-container hover:opacity-90 font-label text-label-md transition-opacity cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                        close
                      </span>
                      <span>取消下载</span>
                    </button>
                  ) : downloadedPackage && downloadedPackage.version === updateResult.latestVersion ? (
                    <button
                      type="button"
                      disabled={installingUpdate}
                      onClick={() => void handleInstallUpdate()}
                      className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                        {updateResult.channel === 'macos-universal'
                          ? 'folder_open'
                          : updateResult.channel === 'android-arm64'
                          ? 'install_mobile'
                          : 'install_desktop'}
                      </span>
                      <span>
                        {installingUpdate
                          ? '正在准备安装...'
                          : updateResult.channel === 'windows-portable'
                          ? '替换便携版并重启'
                          : updateResult.channel === 'macos-universal'
                          ? '打开 DMG 安装镜像'
                          : updateResult.channel === 'android-arm64'
                          ? '安装新版 APK'
                          : '立即安装并重启'}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleDownloadUpdate()}
                      className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md transition-colors cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                        download
                      </span>
                      <span>
                        下载更新包{updateResult.size > 0 ? ` (${formatUpdateBytes(updateResult.size)})` : ''}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleOpenManualRelease()}
                    className="inline-flex items-center gap-1 px-gutter-md py-gutter-sm rounded-full bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                      open_in_new
                    </span>
                    <span>手动下载（GitHub Release）</span>
                  </button>
                </div>
              </div>
            )}

            {(versionInfo?.platform === 'macos' || updateResult?.channel === 'macos-universal') && (
              <div className="rounded-xl bg-light-surface-container-low/80 p-3.5 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-label text-label-md text-light-on-surface">
                    macOS 首次覆盖安装提示（免付费签名版）
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyXattrCmd()}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-light-surface-container-lowest hover:bg-light-surface-container text-light-primary font-label text-label-sm cursor-pointer transition-colors"
                  >
                    <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                      {copiedXattr ? 'check' : 'content_copy'}
                    </span>
                    <span>{copiedXattr ? '已复制命令' : '一键复制'}</span>
                  </button>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  将新版 LinenMail.app 拖入 Applications 后，若提示“无法验证开发者”，请在终端运行：
                </p>
                <code className="block px-3 py-2 rounded-lg bg-light-surface-container-lowest font-mono text-mono-sm text-light-on-surface select-all">
                  xattr -cr /Applications/LinenMail.app
                </code>
              </div>
            )}

            {!updateResult?.hasUpdate && (
              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  需要历史版本或离线安装包？
                </span>
                <button
                  type="button"
                  onClick={() => void handleOpenManualRelease()}
                  className="inline-flex items-center gap-1 px-gutter-md py-1.5 rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    open_in_new
                  </span>
                  <span>手动下载入口</span>
                </button>
              </div>
            )}
          </section>
        </div>
      </main>
      </div>

      {/* Auto-Filter Rule Builder — Full-Screen Subpage on Mobile APP, Centered Modal on Desktop */}
      <ResponsiveFormSheet
        open={ruleModalOpen}
        onClose={() => setRuleModalOpen(false)}
        title={editingRuleId ? '编辑自动过滤规则' : '新建自动过滤规则'}
        titleId="rule-modal-title"
        subtitle="设置匹配条件与自动处理动作，新邮件到达时将按规则自动放入文件夹、打标签、标记已读或静默归档。"
        maxWidthClass="md:max-w-3xl"
        footer={
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <label className="inline-flex items-center gap-gutter-sm cursor-pointer">
              <input
                type="checkbox"
                checked={applyExistingCheck}
                onChange={(e) => setApplyExistingCheck(e.target.checked)}
                className="rounded border-light-outline-variant accent-light-primary shrink-0"
              />
              <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
                立即应用到现有 {liveMatchCount} 封匹配邮件
              </span>
            </label>

            <div className="flex items-center gap-gutter-sm shrink-0">
              <button
                type="button"
                disabled={savingRule}
                onClick={() => setRuleModalOpen(false)}
                className="hidden md:inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-lg transition-colors duration-state-change cursor-pointer disabled:opacity-60"
              >
                取消
              </button>
              <button
                type="button"
                disabled={savingRule}
                onClick={() => void handleSaveRule()}
                className="w-full md:w-auto inline-flex items-center justify-center gap-gutter-xs px-gutter-lg py-gutter-sm rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors duration-state-change cursor-pointer disabled:opacity-60"
              >
                <span
                  className={`material-symbols-outlined text-title-md ${
                    savingRule ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                >
                  {savingRule ? 'progress_activity' : 'check'}
                </span>
                <span className="font-label text-label-lg">
                  {savingRule
                    ? '正在保存...'
                    : editingRuleId
                    ? applyExistingCheck
                      ? '保存并立即生效'
                      : '保存修改'
                    : '保存并启用规则'}
                </span>
              </button>
            </div>
          </div>
        }
      >
        <label className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md text-light-on-surface-variant">
            规则名称
          </span>
          <input
            type="text"
            value={ruleName}
            onChange={(e) => setRuleName(e.target.value)}
            placeholder="例如：财务发票自动归类 / 验证码自动已读归档"
            className="w-full px-gutter-md py-gutter-sm rounded-lg bg-light-surface-container-low border-0 font-body text-body-md text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
          />
        </label>

        {/* Conditions */}
        <div className="flex flex-col gap-gutter-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-title text-title-md text-light-on-surface">
              1. 当邮件满足以下条件时
            </span>
            <div
              className="flex items-center gap-gutter-xs bg-light-surface-container-low p-gutter-xs rounded-full w-full sm:w-auto"
              role="group"
              aria-label="条件逻辑关系"
            >
              {(
                [
                  { id: 'AND', label: '满足全部 (AND)' },
                  { id: 'OR', label: '满足任意 (OR)' },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setLogicMode(mode.id)}
                  className={`flex-1 sm:flex-initial text-center px-3 sm:px-gutter-md py-gutter-xs rounded-full font-label text-label-sm sm:text-label-md whitespace-nowrap transition-colors duration-state-change cursor-pointer ${
                    logicMode === mode.id
                      ? 'bg-light-surface-container-lowest text-light-on-surface shadow-sm'
                      : 'text-light-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {conditions.map((c, idx) => (
              <div
                key={idx}
                className="flex flex-col sm:flex-row sm:items-center gap-2 bg-light-surface-container-low/70 p-2.5 sm:p-2 rounded-xl"
              >
                <div className="flex items-center gap-2 sm:contents">
                  <select
                    value={c.field}
                    onChange={(e) => {
                      const val = e.target.value as FilterCondition['field'];
                      setConditions((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, field: val } : item))
                      );
                    }}
                    className="flex-1 sm:flex-initial px-gutter-sm sm:px-gutter-md py-gutter-xs rounded-lg bg-light-surface-container-lowest border-0 font-label text-label-md text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
                  >
                    <option value="发件人">发件人</option>
                    <option value="收件人">收件人</option>
                    <option value="主题">主题</option>
                    <option value="正文">正文</option>
                  </select>

                  <select
                    value={c.op}
                    onChange={(e) => {
                      const val = e.target.value as FilterCondition['op'];
                      setConditions((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, op: val } : item))
                      );
                    }}
                    className="flex-1 sm:flex-initial px-gutter-sm sm:px-gutter-md py-gutter-xs rounded-lg bg-light-surface-container-lowest border-0 font-label text-label-md text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
                  >
                    <option value="包含">包含</option>
                    <option value="不包含">不包含</option>
                    <option value="完全等于">完全等于</option>
                  </select>

                  <button
                    type="button"
                    aria-label="移除条件"
                    onClick={() => {
                      if (conditions.length > 1) {
                        setConditions((prev) => prev.filter((_, i) => i !== idx));
                      }
                    }}
                    className="sm:order-last w-8 h-8 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface transition-colors duration-state-change shrink-0 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                      close
                    </span>
                  </button>
                </div>

                <input
                  type="text"
                  value={c.value}
                  onChange={(e) => {
                    const val = e.target.value;
                    setConditions((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, value: val } : item))
                    );
                  }}
                  placeholder="输入匹配关键词或邮箱..."
                  className="w-full sm:min-w-[140px] sm:flex-1 px-gutter-md py-2 sm:py-gutter-xs rounded-lg bg-light-surface-container-lowest border-0 font-body text-body-md text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
                />
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-gutter-xs">
            <button
              type="button"
              onClick={() =>
                setConditions((prev) => [...prev, { field: '主题', op: '包含', value: '' }])
              }
              className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change cursor-pointer"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                add
              </span>
              <span>添加条件</span>
            </button>

            <label className="inline-flex items-center gap-gutter-sm cursor-pointer">
              <input
                type="checkbox"
                checked={hasAttachmentCheck}
                onChange={(e) => setHasAttachmentCheck(e.target.checked)}
                className="rounded border-light-outline-variant accent-light-primary shrink-0"
              />
              <span className="font-body text-body-sm text-light-on-surface">
                仅对包含附件的邮件生效
              </span>
            </label>
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-col gap-gutter-sm">
          <span className="font-title text-title-md text-light-on-surface">
            2. 自动执行以下动作
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
            {/* Direct Move to Folder Action */}
            <div className="sm:col-span-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3.5 sm:p-gutter-md rounded-xl bg-light-surface-container-low/80">
              <label className="flex items-start sm:items-center gap-gutter-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={actionFolderCheck}
                  disabled={selectableFolders.length === 0}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setActionFolderCheck(checked);
                    if (checked) {
                      setActionArchiveCheck(false);
                      if (!actionFolderKey && selectableFolders[0]) {
                        setActionFolderKey(selectableFolders[0].folderKey);
                      }
                    }
                  }}
                  className="mt-0.5 sm:mt-0 rounded border-light-outline-variant accent-light-primary disabled:opacity-50 shrink-0"
                />
                <div className="flex flex-col">
                  <span className="font-body text-body-md text-light-on-surface">
                    直接放入文件夹
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">
                    {selectableFolders.length > 0
                      ? '匹配邮件将跳过收件箱，直接移入所选邮箱文件夹（同步到服务器）'
                      : '暂无可用文件夹，请先在收件箱文件夹条点击「新建文件夹」或「刷新」'}
                  </span>
                </div>
              </label>

              {(selectableFolders.length > 0 || (actionFolderKey && editingFallbackFolderName)) && (
                <select
                  aria-label="选择目标文件夹"
                  value={actionFolderKey}
                  onChange={(e) => {
                    setActionFolderKey(e.target.value);
                    if (e.target.value) {
                      setActionFolderCheck(true);
                      setActionArchiveCheck(false);
                    }
                  }}
                  className="w-full sm:w-auto sm:min-w-[180px] sm:max-w-[260px] px-gutter-md py-gutter-xs rounded-lg bg-light-surface-container-lowest border-0 font-label text-label-md text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none cursor-pointer"
                >
                  {actionFolderKey &&
                    !selectableFolders.some((f) => f.folderKey === actionFolderKey) && (
                      <option value={actionFolderKey}>
                        {editingFallbackFolderName || '已选文件夹'}
                      </option>
                    )}
                  {selectableFolders.map((f) => (
                    <option key={f.id} value={f.folderKey}>
                      {f.displayName}
                      {hasMultipleAccounts && f.accountEmail ? ` (${f.accountEmail})` : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 p-3.5 sm:p-gutter-md rounded-xl bg-light-surface-container-low/80 min-w-0">
              <label className="flex items-center gap-gutter-sm cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={actionTagCheck}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setActionTagCheck(checked);
                    if (checked && !actionTagValue.trim() && labels[0]) {
                      setActionTagValue(labels[0].name);
                    }
                  }}
                  className="rounded border-light-outline-variant accent-light-primary shrink-0"
                />
                <span className="font-body text-body-md text-light-on-surface whitespace-nowrap">
                  添加标签
                </span>
              </label>

              {labels.length > 0 ? (
                <select
                  aria-label="选择要添加的标签"
                  value={actionTagValue}
                  onChange={(e) => {
                    setActionTagValue(e.target.value);
                    if (e.target.value) setActionTagCheck(true);
                  }}
                  className="linen-touch-compact min-h-[34px] flex-1 min-w-0 max-w-[170px] px-3 py-1 rounded-lg bg-light-surface-container-lowest border-0 font-label text-label-md text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none cursor-pointer truncate"
                >
                  {!actionTagValue && <option value="">选择个人标签</option>}
                  {actionTagValue && !labels.some((l) => l.name === actionTagValue) && (
                    <option value={actionTagValue}>{actionTagValue}</option>
                  )}
                  {labels.map((lbl) => (
                    <option key={lbl.id} value={lbl.name}>
                      {lbl.name}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={actionTagValue}
                  onChange={(e) => {
                    setActionTagValue(e.target.value);
                    if (e.target.value.trim()) setActionTagCheck(true);
                  }}
                  placeholder="输入标签名"
                  className="flex-1 min-w-0 max-w-[170px] px-3 py-1 rounded-lg bg-light-surface-container-lowest border-0 font-label text-label-md text-light-on-surface placeholder:text-light-on-surface-variant focus:ring-1 focus:ring-light-primary focus:outline-none"
                />
              )}
            </div>

            <label className="flex items-center gap-gutter-sm p-3.5 sm:p-gutter-md rounded-xl bg-light-surface-container-low/80 cursor-pointer hover:bg-light-surface-container-low">
              <input
                type="checkbox"
                checked={actionArchiveCheck}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setActionArchiveCheck(checked);
                  if (checked) setActionFolderCheck(false);
                }}
                className="rounded border-light-outline-variant accent-light-primary shrink-0"
              />
              <span className="font-body text-body-md text-light-on-surface">
                跳过收件箱（直接归档）
              </span>
            </label>

            <label className="flex items-center gap-gutter-sm p-3.5 sm:p-gutter-md rounded-xl bg-light-surface-container-low/80 cursor-pointer hover:bg-light-surface-container-low">
              <input
                type="checkbox"
                checked={actionReadCheck}
                onChange={(e) => setActionReadCheck(e.target.checked)}
                className="rounded border-light-outline-variant accent-light-primary shrink-0"
              />
              <span className="font-body text-body-md text-light-on-surface">
                自动标记为已读
              </span>
            </label>

            <label className="flex items-center gap-gutter-sm p-3.5 sm:p-gutter-md rounded-xl bg-light-surface-container-low/80 cursor-pointer hover:bg-light-surface-container-low">
              <input
                type="checkbox"
                checked={actionStarCheck}
                onChange={(e) => setActionStarCheck(e.target.checked)}
                className="rounded border-light-outline-variant accent-light-primary shrink-0"
              />
              <span className="font-body text-body-md text-light-on-surface">
                星标重点标记
              </span>
            </label>
          </div>
        </div>

        {/* Section 3: Platform-Adapted Rule Notification Setting */}
        {isMobileNative ? (
          <div className="flex flex-col gap-gutter-sm pt-1">
            <div className="flex flex-col gap-2">
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="font-title text-title-md text-light-on-surface">
                  3. 新邮件通知提醒
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  控制命中本规则的新邮件是否通过手机系统通知栏提醒（修改不会覆盖桌面端已定制的弹窗样式）。
                </span>
              </div>
              <div
                className="flex flex-wrap items-center gap-1 bg-light-surface-container-low p-1 rounded-2xl sm:rounded-full self-start max-w-full"
                role="group"
                aria-label="规则新邮件通知提醒"
              >
                {(
                  [
                    { id: 'enabled', label: '开启通知' },
                    { id: 'muted', label: '静默免打扰' },
                  ] as const
                ).map((opt) => {
                  const active =
                    opt.id === 'muted' ? notifyMode === 'muted' : notifyMode !== 'muted';
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setNotifyMode(
                          opt.id === 'muted'
                            ? 'muted'
                            : editingOriginalNotifyColor || editingOriginalNotifyStyle
                            ? 'custom'
                            : 'default'
                        )
                      }
                      className={`px-3 sm:px-gutter-md py-1.5 rounded-full font-label text-label-md whitespace-nowrap shrink-0 transition-colors duration-state-change cursor-pointer ${
                        active
                          ? 'bg-light-surface-container-lowest text-light-on-surface shadow-sm'
                          : 'text-light-on-surface-variant hover:text-light-on-surface'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {(actionReadCheck || actionArchiveCheck) && notifyMode !== 'muted' && (
              <div className="flex items-start gap-2 px-gutter-md py-2.5 rounded-xl bg-amber-500/10 border border-amber-600/20 text-light-on-surface">
                <span
                  className="material-symbols-outlined text-body-lg text-amber-700 shrink-0 mt-0.5"
                  aria-hidden="true"
                >
                  info
                </span>
                <span className="font-body text-body-sm text-light-on-surface">
                  提示：已勾选自动标为已读或自动归档，命中该规则的邮件默认不再发送通知提醒。
                </span>
              </div>
            )}

            {notifyMode === 'muted' && (
              <div className="px-gutter-md py-3 rounded-xl bg-light-surface-container-low/65 font-body text-body-sm text-light-on-surface-variant">
                已为该规则开启静默免打扰：命中此规则的新邮件仍会正常收取并执行分类动作，但不会发送系统通知提醒。
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-gutter-sm pt-1">
            <div className="flex flex-col gap-2">
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="font-title text-title-md text-light-on-surface">
                  3. Windows 右下角新邮件提醒样式
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  支持按个人标签色自动高亮、为本规则定制专属醒目样式，或开启静默免打扰。
                </span>
              </div>
              <div
                className="flex flex-wrap items-center gap-1 bg-light-surface-container-low p-1 rounded-2xl sm:rounded-full self-start max-w-full"
                role="group"
                aria-label="规则桌面提醒模式"
              >
                {(
                  [
                    { id: 'default', label: '默认 / 跟随标签色' },
                    { id: 'custom', label: '专属醒目样式' },
                    { id: 'muted', label: '静默免打扰' },
                  ] as const
                ).map((opt) => {
                  const active = notifyMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectDesktopNotifyMode(opt.id)}
                      className={`px-3 sm:px-gutter-md py-1.5 rounded-full font-label text-label-md whitespace-nowrap shrink-0 transition-colors duration-state-change cursor-pointer ${
                        active
                          ? 'bg-light-surface-container-lowest text-light-on-surface shadow-sm'
                          : 'text-light-on-surface-variant hover:text-light-on-surface'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {(actionReadCheck || actionArchiveCheck) && notifyMode !== 'muted' && (
              <div className="flex items-start gap-2 px-gutter-md py-2.5 rounded-xl bg-amber-500/10 border border-amber-600/20 text-light-on-surface">
                <span
                  className="material-symbols-outlined text-body-lg text-amber-700 shrink-0 mt-0.5"
                  aria-hidden="true"
                >
                  info
                </span>
                <span className="font-body text-body-sm text-light-on-surface">
                  提示：已勾选自动标为已读或自动归档，命中该规则的邮件默认不再弹出提醒。
                </span>
              </div>
            )}

            {notifyMode === 'muted' ? (
              <div className="px-gutter-md py-3 rounded-xl bg-light-surface-container-low/65 font-body text-body-sm text-light-on-surface-variant">
                已为该规则开启静默免打扰：命中此规则的新邮件仍会正常收取并执行分类动作，但不会在屏幕右下角弹出提醒窗口。
              </div>
            ) : (
              <div className="flex flex-col gap-gutter-md p-3.5 sm:p-gutter-md rounded-xl bg-light-surface-container-low/75">
                {notifyMode === 'default' ? (
                  modalTagNotifyColor ? (
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      当前已选个人标签「
                      <span className="font-label text-light-on-surface">{cleanTag}</span>
                      」，将自动联动标签色（
                      <span className="font-label text-light-on-surface">
                        {resolveNotifyColor(modalTagNotifyColor).name} ·{' '}
                        {resolveNotifyStyle(LABEL_TAG_NOTIFY_STYLE).name}
                      </span>
                      ）醒目弹出，与普通新邮件的极简微笺一眼拉开层级。
                    </p>
                  ) : (
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      当前未选择个人标签，将采用系统固定低调默认样式（
                      <span className="font-label text-light-on-surface">
                        {resolveNotifyColor(FIXED_DEFAULT_NOTIFY_COLOR).name} ·{' '}
                        {resolveNotifyStyle(FIXED_DEFAULT_NOTIFY_STYLE).name}
                      </span>
                      ）；勾选「添加个人标签」可自动联动标签色，或切换至「专属醒目样式」独立定制。
                    </p>
                  )
                ) : (
                  <>
                    {/* Color Swatches */}
                    <div className="flex flex-col gap-2">
                      <span className="font-label text-label-md text-light-on-surface-variant">
                        专属提示配色
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {FILTER_NOTIFY_COLORS.map((preset) => {
                          const active = notifyColorValue === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => setNotifyColorValue(preset.id)}
                              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-left transition-colors duration-state-change cursor-pointer border ${
                                active
                                  ? 'bg-light-surface-container-lowest border-light-primary text-light-on-surface shadow-sm'
                                  : 'bg-light-surface-container-lowest/60 border-transparent text-light-on-surface-variant hover:bg-light-surface-container-lowest hover:text-light-on-surface'
                              }`}
                            >
                              <span
                                className="w-4 h-4 rounded-full shrink-0 border border-black/15"
                                style={{ backgroundColor: preset.swatchHex }}
                                aria-hidden="true"
                              />
                              <div className="min-w-0 flex flex-col">
                                <span className="font-label text-label-md leading-4 truncate">
                                  {preset.name}
                                </span>
                                <span className="font-body text-[11px] leading-4 text-light-on-surface-variant truncate">
                                  {preset.hint}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Card Style Selector */}
                    <div className="flex flex-col gap-2">
                      <span className="font-label text-label-md text-light-on-surface-variant">
                        专属卡片样式
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        {FILTER_NOTIFY_STYLES.map((preset) => {
                          const active = notifyStyleValue === preset.id;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => setNotifyStyleValue(preset.id)}
                              className={`flex flex-col gap-0.5 px-3 py-2 rounded-lg text-left transition-colors duration-state-change cursor-pointer border ${
                                active
                                  ? 'bg-light-surface-container-lowest border-light-primary text-light-on-surface shadow-sm'
                                  : 'bg-light-surface-container-lowest/60 border-transparent text-light-on-surface-variant hover:bg-light-surface-container-lowest hover:text-light-on-surface'
                              }`}
                            >
                              <span className="font-label text-label-md text-light-on-surface">
                                {preset.name}
                              </span>
                              <span className="font-body text-[11.5px] leading-4 text-light-on-surface-variant">
                                {preset.summary}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}

                {/* Live Visual Preview + Desktop Real Preview Button */}
                <div className="flex flex-col gap-2 pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-label text-label-md text-light-on-surface-variant">
                      卡片样式示意图
                    </span>
                    <button
                      type="button"
                      disabled={previewingRuleToast}
                      onClick={() => void handlePreviewRuleToast()}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-light-surface-container-lowest text-light-primary hover:bg-light-surface-container font-label text-label-sm transition-colors duration-state-change whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 border border-light-outline-variant/40"
                    >
                      <span
                        className={`material-symbols-outlined text-body-sm ${
                          previewingRuleToast ? 'animate-spin' : ''
                        }`}
                        aria-hidden="true"
                      >
                        {previewingRuleToast ? 'progress_activity' : 'open_in_new'}
                      </span>
                      <span>
                        {previewingRuleToast ? '正在弹出...' : '在 Windows 右下角真机预览'}
                      </span>
                    </button>
                  </div>
                  {rulePreviewFeedback && (
                    <p className="font-body text-body-sm text-light-secondary">
                      {rulePreviewFeedback}
                    </p>
                  )}
                  <div className="w-full max-w-[388px] mx-auto pointer-events-none">
                    <FilterToastCard
                      item={modalPreviewToast}
                      autoDismiss={false}
                      interactive={false}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Live Summary */}
        <div className="bg-light-secondary-container/40 rounded-lg px-gutter-md py-gutter-sm flex flex-wrap items-center justify-between gap-2">
          <p className="font-body text-body-sm text-light-on-surface text-pretty">
            {liveRuleSummary}
          </p>
          <span className="font-mono text-mono-sm text-light-secondary tabular-nums shrink-0">
            预计命中 {liveMatchCount} 封
          </span>
        </div>

        {ruleFormError && (
          <p className="font-body text-body-sm text-light-error px-1">
            {ruleFormError}
          </p>
        )}
      </ResponsiveFormSheet>

      {/* New / Edit Personal Label — Full-Screen Subpage on Mobile APP, Centered Modal on Desktop */}
      <ResponsiveFormSheet
        open={labelModalOpen}
        onClose={() => {
          setLabelFormError(null);
          setLabelModalOpen(false);
        }}
        title={editingLabelId ? '编辑个人标签' : '新建个人标签'}
        titleId="label-modal-title"
        maxWidthClass="md:max-w-md"
        footer={
          <div className="flex items-center justify-end gap-gutter-sm">
            <button
              type="button"
              onClick={() => {
                setLabelFormError(null);
                setLabelModalOpen(false);
              }}
              className="hidden md:inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-lg cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              disabled={savingLabel}
              onClick={() => void handleSaveLabel()}
              className="w-full md:w-auto inline-flex items-center justify-center px-gutter-lg py-gutter-sm rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-lg cursor-pointer disabled:opacity-60"
            >
              {savingLabel ? '保存中...' : '保存标签'}
            </button>
          </div>
        }
      >
        <div className="flex flex-col gap-gutter-md">
          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-variant">标签名称</span>
            <input
              type="text"
              value={labelNameInput}
              onChange={(e) => {
                setLabelNameInput(e.target.value);
                if (labelFormError) setLabelFormError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSaveLabel();
                }
              }}
              placeholder="例如：开发中、已完成、重要合同"
              className="w-full px-gutter-md py-gutter-sm rounded-md bg-light-surface-container-low border-0 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:ring-1 focus:ring-light-primary focus:outline-none"
            />
          </label>

          <div className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-variant">标签颜色</span>
            <div className="flex flex-wrap items-center gap-2">
              {LABEL_COLOR_OPTIONS.map((opt) => {
                const selected = labelColorInput === opt.dotClass;
                return (
                  <button
                    key={opt.dotClass}
                    type="button"
                    onClick={() => setLabelColorInput(opt.dotClass)}
                    className={`linen-touch-compact inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full font-label text-label-sm transition-colors cursor-pointer ${
                      selected
                        ? 'bg-light-surface-container text-light-on-surface ring-1 ring-light-primary'
                        : 'bg-light-surface-container-low text-light-on-surface-variant hover:bg-light-surface-container'
                    }`}
                  >
                    <span className={`w-3 h-3 rounded-sm shrink-0 ${opt.dotClass}`} aria-hidden="true" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {labelFormError && (
            <p role="alert" className="font-body text-body-sm text-light-error px-1">
              {labelFormError}
            </p>
          )}
        </div>
      </ResponsiveFormSheet>

      {/* Custom LLM Setup — Full-Screen Subpage on Mobile APP, Centered Modal on Desktop */}
      <ResponsiveFormSheet
        open={llmModalOpen}
        onClose={closeLlmModal}
        title={editingLlmId ? '编辑 AI 大模型配置' : '添加自定义大模型'}
        titleId="llm-modal-title"
        badge={
          <span className="font-mono text-mono-sm text-light-secondary">
            OpenAI / Claude 协议
          </span>
        }
        subtitle="支持接入 OpenAI (/v1/chat/completions) 或 Anthropic Claude (/v1/messages) 协议的大模型与自定义中转网关，用于收件箱翻译与写信一键美化。"
        maxWidthClass="md:max-w-3xl"
        footer={
          <div className="flex flex-col gap-2.5 min-w-0 w-full">
            {llmConnStatus !== '待验证' && (
              <div
                className={`md:hidden w-full min-w-0 rounded-lg px-3 py-2 font-label text-label-sm leading-relaxed break-words [overflow-wrap:anywhere] whitespace-normal ${
                  llmConnStatus.startsWith('连接失败')
                    ? 'bg-light-error-container/50 text-light-on-error-container'
                    : 'bg-light-secondary-container/45 text-light-secondary'
                }`}
              >
                {llmConnStatus}
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 min-w-0 w-full">
              <button
                type="button"
                disabled={testingLlm}
                onClick={() => void handleTestLlm()}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-md transition-colors duration-state-change cursor-pointer disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-title-md shrink-0" aria-hidden="true">
                  bolt
                </span>
                <span>{testingLlm ? '测试中...' : '测试连通性'}</span>
              </button>

              <div className="flex items-center gap-gutter-sm shrink-0">
                <button
                  type="button"
                  onClick={closeLlmModal}
                  className="hidden md:inline-flex items-center justify-center px-gutter-md py-gutter-sm rounded-full bg-light-surface-container-low text-light-on-surface hover:bg-light-surface-container font-label text-label-lg transition-colors duration-state-change cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleSaveLlmProfile}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-gutter-xs px-gutter-lg py-gutter-sm rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors duration-state-change cursor-pointer"
                >
                  <span className="material-symbols-outlined text-title-md shrink-0" aria-hidden="true">
                    check
                  </span>
                  <span className="font-label text-label-lg">
                    {editingLlmId ? '保存修改' : '保存并启用模型'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        }
      >
        {/* Quick Provider Presets */}
        <div className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md text-light-on-surface-variant">
            快速填充常用服务商模板
          </span>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="模型服务商模板">
            {(Object.keys(LLM_PRESETS) as (keyof typeof LLM_PRESETS)[]).map((key) => {
              const active = activePreset === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handlePresetClick(key)}
                  className={`px-3.5 py-2 sm:py-gutter-xs rounded-full font-label text-label-md transition-colors duration-state-change cursor-pointer ${
                    active
                      ? 'bg-light-secondary-container text-light-on-secondary-container'
                      : 'bg-light-surface-container-low text-light-on-surface-variant hover:bg-light-surface-container'
                  }`}
                >
                  {LLM_PRESETS[key].label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Gateway Protocol Selector (Supports Claude & OpenAI on Custom Gateways) */}
        <div className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md text-light-on-surface-variant">
            接口协议格式（自定义网关可按需切换）
          </span>
          <div
            className="grid grid-cols-1 sm:inline-flex sm:flex-wrap items-center gap-1 p-1 rounded-xl bg-light-surface-container-low w-full sm:w-fit"
            role="group"
            aria-label="接口协议格式"
          >
            {(
              [
                { id: 'openai' as const, label: 'OpenAI 兼容 (/chat/completions)' },
                { id: 'anthropic' as const, label: 'Claude 原生 (/messages)' },
              ]
            ).map((fmt) => {
              const active = llmApiFormat === fmt.id;
              return (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => {
                    setLlmApiFormat(fmt.id);
                    setLlmConnStatus('待验证');
                  }}
                  className={`px-3 py-2 sm:py-1.5 rounded-lg font-label text-label-md text-center transition-colors duration-state-change cursor-pointer ${
                    active
                      ? 'bg-light-surface-container-lowest text-light-on-surface shadow-sm'
                      : 'text-light-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  {fmt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Form Fields */}
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-variant">
              配置名称
            </span>
            <input
              type="text"
              value={llmName}
              onChange={(e) => setLlmName(e.target.value)}
              placeholder="例如：我的 Claude / OpenAI 自定义网关"
              className="w-full px-gutter-md py-gutter-sm rounded-lg bg-light-surface-container-low border-0 font-body text-body-md text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface-variant">
              {llmApiFormat === 'anthropic'
                ? 'API Base URL（不含 /messages 后缀）'
                : 'API Base URL（不含 /chat/completions 后缀）'}
            </span>
            <input
              type="url"
              value={llmUrl}
              onChange={(e) => {
                const nextUrl = e.target.value;
                setLlmUrl(nextUrl);
                const lower = nextUrl.toLowerCase();
                if (lower.includes('anthropic') || lower.endsWith('/messages')) {
                  setLlmApiFormat('anthropic');
                }
              }}
              placeholder={
                llmApiFormat === 'anthropic'
                  ? 'https://api.anthropic.com/v1'
                  : 'https://api.openai.com/v1'
              }
              className="w-full px-gutter-md py-gutter-sm rounded-lg bg-light-surface-container-low border-0 font-mono text-mono-sm text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-gutter-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-label text-label-md text-light-on-surface-variant">
                API Key
              </span>
              {editingLlmId && editingLlmMeta?.hasApiKey && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-light-secondary-container/60 text-light-on-secondary-container font-label text-label-sm">
                  <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                    verified_user
                  </span>
                  <span>已安全保存密钥（留空保持不变，输入新密钥将覆盖）</span>
                </span>
              )}
            </div>
            <div className="relative flex items-center">
              <input
                type={showKey ? 'text' : 'password'}
                value={llmKey}
                onChange={(e) => setLlmKey(e.target.value)}
                autoComplete="off"
                placeholder={
                  editingLlmId && editingLlmMeta?.hasApiKey
                    ? '已加密保存，留空保持原密钥，输入新值将覆盖'
                    : llmApiFormat === 'anthropic'
                      ? '输入 sk-ant-... 密钥'
                      : '输入 sk-... 密钥'
                }
                className="w-full pl-gutter-md pr-12 py-gutter-sm rounded-lg bg-light-surface-container-low border-0 font-mono text-mono-sm text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
              />
              <button
                type="button"
                aria-label="显示或隐藏 API Key"
                onClick={() => setShowKey((s) => !s)}
                className="absolute right-1 w-9 h-9 rounded-full inline-flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container cursor-pointer"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  {showKey ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-gutter-sm">
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-light-on-surface-variant">
                模型名称 (Model ID)
              </span>
              <input
                type="text"
                value={llmModel}
                onChange={(e) => setLlmModel(e.target.value)}
                placeholder={
                  llmApiFormat === 'anthropic'
                    ? '例如：claude-sonnet-4-20250514'
                    : '例如：gpt-4o-mini / claude-sonnet-4 / deepseek-chat'
                }
                className="w-full px-gutter-md py-gutter-sm rounded-lg bg-light-surface-container-low border-0 font-mono text-mono-sm text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-light-on-surface-variant">
                采样温度 (Temperature)
              </span>
              <input
                type="number"
                step="0.1"
                min="0"
                max={llmApiFormat === 'anthropic' ? '1' : '2'}
                value={llmTemp}
                onChange={(e) => setLlmTemp(e.target.value)}
                className="w-full px-gutter-md py-gutter-sm rounded-lg bg-light-surface-container-low border-0 font-mono text-mono-sm tabular-nums text-light-on-surface focus:ring-1 focus:ring-light-primary focus:outline-none"
              />
            </label>
          </div>

          {/* Capability Checkboxes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm pt-gutter-xs">
            <label className="flex items-center gap-gutter-sm p-3.5 sm:p-gutter-md rounded-xl bg-light-surface-container-low/80 cursor-pointer hover:bg-light-surface-container-low">
              <input
                type="checkbox"
                checked={enableTranslate}
                onChange={(e) => setEnableTranslate(e.target.checked)}
                className="rounded border-light-outline-variant accent-light-primary shrink-0"
              />
              <div className="flex flex-col">
                <span className="font-body text-body-md text-light-on-surface">
                  收件箱邮件翻译
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  阅读长邮件时一键对照译文
                </span>
              </div>
            </label>
            <label className="flex items-center gap-gutter-sm p-3.5 sm:p-gutter-md rounded-xl bg-light-surface-container-low/80 cursor-pointer hover:bg-light-surface-container-low">
              <input
                type="checkbox"
                checked={enablePolish}
                onChange={(e) => setEnablePolish(e.target.checked)}
                className="rounded border-light-outline-variant accent-light-primary shrink-0"
              />
              <div className="flex flex-col">
                <span className="font-body text-body-md text-light-on-surface">
                  发件箱一键美化
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  自动优化商务措辞与段落排版
                </span>
              </div>
            </label>
          </div>
        </div>

        {/* Live Endpoint Preview Strip */}
        <div className="w-full min-w-0 overflow-hidden bg-light-secondary-container/40 rounded-lg px-gutter-md py-gutter-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-3">
          <p className="min-w-0 flex-1 font-mono text-mono-sm text-light-on-surface leading-relaxed break-all whitespace-normal">
            POST {basePreview}
            {endpointSuffixPreview} · model: {modelPreview} · temp: {llmTemp || '0.3'}
          </p>
          <span
            className={`w-full sm:w-auto sm:max-w-[46%] min-w-0 font-label text-label-sm leading-relaxed break-words [overflow-wrap:anywhere] whitespace-normal sm:text-right ${
              llmConnStatus.startsWith('连接失败')
                ? 'text-light-error'
                : 'text-light-secondary'
            }`}
          >
            {llmConnStatus}
          </span>
        </div>
      </ResponsiveFormSheet>

      {/* Web-mode Floating Toast Preview Fallback (non-desktop runtime) */}
      {webPreviewToast && (
        <div
          className="fixed right-4 bottom-4 z-[90] w-[min(388px,calc(100vw-2rem))]"
          role="region"
          aria-label="桌面提醒弹窗预览"
        >
          <FilterToastCard
            item={webPreviewToast}
            autoDismiss
            interactive
            onDismiss={() => setWebPreviewToast(null)}
            onOpen={() => setWebPreviewToast(null)}
          />
        </div>
      )}
      </div>
    </div>
  );
};
