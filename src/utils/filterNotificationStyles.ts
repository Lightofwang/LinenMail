import {
  FilterNotifyColor,
  FilterNotifyStyle,
  FilterRuleItem,
  FilterToastItem,
  LabelItem,
} from '../types/mail';

export const FIXED_DEFAULT_NOTIFY_COLOR: FilterNotifyColor = 'terracotta';
export const FIXED_DEFAULT_NOTIFY_STYLE: FilterNotifyStyle = 'minimal';
export const LABEL_TAG_NOTIFY_STYLE: FilterNotifyStyle = 'letterpress';

export interface NotifyColorPreset {
  id: FilterNotifyColor;
  name: string;
  hint: string;
  swatchHex: string;
  surfaceClass: string;
  borderClass: string;
  innerFrameClass: string;
  headerBandClass: string;
  headerTextClass: string;
  accentTextClass: string;
  titleTextClass: string;
  bodyTextClass: string;
  mutedTextClass: string;
  sealFillHex: string;
  sealStrokeHex: string;
  sealTextClass: string;
  flapStrokeHex: string;
  actionBarClass: string;
  actionBtnClass: string;
  progressBarClass: string;
  monogramBgClass: string;
  monogramTextClass: string;
}

export interface NotifyStylePreset {
  id: FilterNotifyStyle;
  name: string;
  summary: string;
  autoCloseMs: number;
}

export const FILTER_NOTIFY_COLORS: NotifyColorPreset[] = [
  {
    id: 'terracotta',
    name: '赤陶朱印',
    hint: '素笺默认温润陶土色',
    swatchHex: '#903F00',
    surfaceClass: 'bg-[#FFF9F5]',
    borderClass: 'border-[#E6CFC1]',
    innerFrameClass: 'ring-[#903F00]/22',
    headerBandClass: 'bg-[#903F00]',
    headerTextClass: 'text-[#FFF8F6]',
    accentTextClass: 'text-[#903F00]',
    titleTextClass: 'text-[#231914]',
    bodyTextClass: 'text-[#564338]',
    mutedTextClass: 'text-[#897267]',
    sealFillHex: '#903F00',
    sealStrokeHex: '#C2621A',
    sealTextClass: 'text-[#FFF8F6]',
    flapStrokeHex: '#D8B7A3',
    actionBarClass: 'border-[#E6CFC1]/70 bg-[#FFF3EB]/75',
    actionBtnClass: 'text-[#6E340A] hover:bg-[#903F00]/10',
    progressBarClass: 'bg-[#903F00]',
    monogramBgClass: 'bg-[#903F00]/12',
    monogramTextClass: 'text-[#903F00]',
  },
  {
    id: 'crimson',
    name: '朱砂急件',
    hint: '适合加急、告警或老板来信',
    swatchHex: '#B91C1C',
    surfaceClass: 'bg-[#FFF6F6]',
    borderClass: 'border-[#F0C2C2]',
    innerFrameClass: 'ring-[#B91C1C]/25',
    headerBandClass: 'bg-[#B91C1C]',
    headerTextClass: 'text-[#FFFFFF]',
    accentTextClass: 'text-[#B91C1C]',
    titleTextClass: 'text-[#2A1215]',
    bodyTextClass: 'text-[#613439]',
    mutedTextClass: 'text-[#8F5B61]',
    sealFillHex: '#B91C1C',
    sealStrokeHex: '#DC2626',
    sealTextClass: 'text-[#FFFFFF]',
    flapStrokeHex: '#E8A5A5',
    actionBarClass: 'border-[#F0C2C2]/75 bg-[#FFECEC]/75',
    actionBtnClass: 'text-[#991B1B] hover:bg-[#B91C1C]/10',
    progressBarClass: 'bg-[#B91C1C]',
    monogramBgClass: 'bg-[#B91C1C]/12',
    monogramTextClass: 'text-[#B91C1C]',
  },
  {
    id: 'jade',
    name: '松烟青玉',
    hint: '适合财务、发票与审批通知',
    swatchHex: '#006A61',
    surfaceClass: 'bg-[#F3FBF9]',
    borderClass: 'border-[#BCE2DA]',
    innerFrameClass: 'ring-[#006A61]/24',
    headerBandClass: 'bg-[#006A61]',
    headerTextClass: 'text-[#FFFFFF]',
    accentTextClass: 'text-[#006A61]',
    titleTextClass: 'text-[#0F2623]',
    bodyTextClass: 'text-[#315550]',
    mutedTextClass: 'text-[#5A7D78]',
    sealFillHex: '#006A61',
    sealStrokeHex: '#0D9488',
    sealTextClass: 'text-[#FFFFFF]',
    flapStrokeHex: '#9FD3C8',
    actionBarClass: 'border-[#BCE2DA]/75 bg-[#E6F6F2]/75',
    actionBtnClass: 'text-[#005951] hover:bg-[#006A61]/10',
    progressBarClass: 'bg-[#006A61]',
    monogramBgClass: 'bg-[#006A61]/12',
    monogramTextClass: 'text-[#006A61]',
  },
  {
    id: 'cobalt',
    name: '靛青公函',
    hint: '适合重要客户、项目与法务',
    swatchHex: '#005998',
    surfaceClass: 'bg-[#F4F8FF]',
    borderClass: 'border-[#C1D7F0]',
    innerFrameClass: 'ring-[#005998]/24',
    headerBandClass: 'bg-[#005998]',
    headerTextClass: 'text-[#FFFFFF]',
    accentTextClass: 'text-[#005998]',
    titleTextClass: 'text-[#102033]',
    bodyTextClass: 'text-[#364F6B]',
    mutedTextClass: 'text-[#5F7894]',
    sealFillHex: '#005998',
    sealStrokeHex: '#0284C7',
    sealTextClass: 'text-[#FFFFFF]',
    flapStrokeHex: '#A6C4E6',
    actionBarClass: 'border-[#C1D7F0]/75 bg-[#E9F2FF]/75',
    actionBtnClass: 'text-[#004A80] hover:bg-[#005998]/10',
    progressBarClass: 'bg-[#005998]',
    monogramBgClass: 'bg-[#005998]/12',
    monogramTextClass: 'text-[#005998]',
  },
  {
    id: 'amber',
    name: '鎏金琥珀',
    hint: '适合 VIP 联系人与合同签约',
    swatchHex: '#B45309',
    surfaceClass: 'bg-[#FFFDF2]',
    borderClass: 'border-[#EED49B]',
    innerFrameClass: 'ring-[#B45309]/26',
    headerBandClass: 'bg-[#B45309]',
    headerTextClass: 'text-[#FFFDF5]',
    accentTextClass: 'text-[#9A4205]',
    titleTextClass: 'text-[#2B1B08]',
    bodyTextClass: 'text-[#5C4120]',
    mutedTextClass: 'text-[#8C6D46]',
    sealFillHex: '#B45309',
    sealStrokeHex: '#D97706',
    sealTextClass: 'text-[#FFFDF5]',
    flapStrokeHex: '#DFBC75',
    actionBarClass: 'border-[#EED49B]/80 bg-[#FEF6DA]/75',
    actionBtnClass: 'text-[#8B3B00] hover:bg-[#B45309]/10',
    progressBarClass: 'bg-[#B45309]',
    monogramBgClass: 'bg-[#B45309]/12',
    monogramTextClass: 'text-[#9A4205]',
  },
  {
    id: 'obsidian',
    name: '玄墨尊享',
    hint: '深墨金印，屏幕角落极高辨识度',
    swatchHex: '#1D1917',
    surfaceClass: 'bg-[#1D1917]',
    borderClass: 'border-[#3E352F]',
    innerFrameClass: 'ring-[#E5A95C]/30',
    headerBandClass: 'bg-[#2E2621]',
    headerTextClass: 'text-[#F6C884]',
    accentTextClass: 'text-[#F0B86E]',
    titleTextClass: 'text-[#FAF3EB]',
    bodyTextClass: 'text-[#D6C7BC]',
    mutedTextClass: 'text-[#9C8B80]',
    sealFillHex: '#D19344',
    sealStrokeHex: '#F0B86E',
    sealTextClass: 'text-[#1D1917]',
    flapStrokeHex: '#4A3F38',
    actionBarClass: 'border-[#3A312C] bg-[#26201D]',
    actionBtnClass: 'text-[#F0B86E] hover:bg-[#F0B86E]/12',
    progressBarClass: 'bg-[#E5A95C]',
    monogramBgClass: 'bg-[#E5A95C]/18',
    monogramTextClass: 'text-[#F0B86E]',
  },
];

export const FILTER_NOTIFY_STYLES: NotifyStylePreset[] = [
  {
    id: 'letterpress',
    name: '素笺信封',
    summary: '顶部信封折痕与右下角温润印记，雅致耐看',
    autoCloseMs: 9000,
  },
  {
    id: 'urgent',
    name: '急件封条',
    summary: '顶部全宽强对比色带，一眼识别高优先级来信',
    autoCloseMs: 12000,
  },
  {
    id: 'wax-seal',
    name: '朱印请柬',
    summary: '双线花笺内框配镂刻火漆印章，庄重醒目',
    autoCloseMs: 10000,
  },
  {
    id: 'minimal',
    name: '极简微笺',
    summary: '轻巧紧凑低打扰，适合日常订阅与常规归类',
    autoCloseMs: 6500,
  },
];

export function resolveNotifyColor(colorId?: string | null): NotifyColorPreset {
  return (
    FILTER_NOTIFY_COLORS.find((c) => c.id === colorId) || FILTER_NOTIFY_COLORS[0]
  );
}

export function resolveNotifyStyle(styleId?: string | null): NotifyStylePreset {
  return (
    FILTER_NOTIFY_STYLES.find((s) => s.id === styleId) || FILTER_NOTIFY_STYLES[0]
  );
}

export function mapLabelDotClassToNotifyColor(dotClass?: string | null): FilterNotifyColor {
  switch ((dotClass || '').trim()) {
    case 'bg-light-secondary':
    case 'bg-emerald-600':
      return 'jade';
    case 'bg-amber-500':
    case 'bg-amber-600':
      return 'amber';
    case 'bg-light-tertiary':
      return 'cobalt';
    case 'bg-purple-600':
      return 'obsidian';
    case 'bg-rose-600':
    case 'bg-red-600':
      return 'crimson';
    default:
      return FIXED_DEFAULT_NOTIFY_COLOR;
  }
}

export function resolveLabelNotifyColor(
  tag?: string | null,
  labels?: LabelItem[]
): FilterNotifyColor | null {
  const cleanTag = tag?.trim();
  if (!cleanTag) return null;
  const lower = cleanTag.toLowerCase();
  const matched = labels?.find((lbl) => lbl.name.trim().toLowerCase() === lower);
  return matched ? mapLabelDotClassToNotifyColor(matched.dotClass) : FIXED_DEFAULT_NOTIFY_COLOR;
}

export function hasCustomRuleNotification(
  rule: Pick<FilterRuleItem, 'notifyColor' | 'notifyStyle'>
): boolean {
  return Boolean(rule.notifyColor?.trim() || rule.notifyStyle?.trim());
}

export type RuleNotificationTier = 'custom' | 'label' | 'default';

export function resolveRuleEffectiveNotification(
  rule: Pick<FilterRuleItem, 'notifyColor' | 'notifyStyle' | 'actionTag'>,
  labels?: LabelItem[]
): {
  tier: RuleNotificationTier;
  isCustom: boolean;
  color: NotifyColorPreset;
  style: NotifyStylePreset;
} {
  const customColor = rule.notifyColor?.trim() || null;
  const customStyle = rule.notifyStyle?.trim() || null;
  const labelColor = resolveLabelNotifyColor(rule.actionTag, labels);

  if (customColor || customStyle) {
    return {
      tier: 'custom',
      isCustom: true,
      color: resolveNotifyColor(customColor || labelColor || FIXED_DEFAULT_NOTIFY_COLOR),
      style: resolveNotifyStyle(customStyle || LABEL_TAG_NOTIFY_STYLE),
    };
  }

  if (labelColor) {
    return {
      tier: 'label',
      isCustom: false,
      color: resolveNotifyColor(labelColor),
      style: resolveNotifyStyle(LABEL_TAG_NOTIFY_STYLE),
    };
  }

  return {
    tier: 'default',
    isCustom: false,
    color: resolveNotifyColor(FIXED_DEFAULT_NOTIFY_COLOR),
    style: resolveNotifyStyle(FIXED_DEFAULT_NOTIFY_STYLE),
  };
}

export function buildPreviewToastForDefault(): FilterToastItem {
  const now = new Date();
  const timeLabel = `${String(now.getHours()).padStart(2, '0')}:${String(
    now.getMinutes()
  ).padStart(2, '0')}`;
  return {
    id: `preview-default-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    emailId: 'preview-default-toast',
    accountId: null,
    sender: '素笺 LinenMail',
    senderEmail: 'notify@linenmail.local',
    initials: '素',
    subject: '普通新邮件默认提醒（极简微笺）',
    preview:
      '普通未读新邮件统一采用系统默认低调样式；命中带个人标签或专属样式的过滤规则时，将自动弹出高辨识度卡片提醒。',
    timeLabel,
    ruleId: null,
    ruleName: null,
    tag: null,
    folder: 'inbox',
    notifyColor: FIXED_DEFAULT_NOTIFY_COLOR,
    notifyStyle: FIXED_DEFAULT_NOTIFY_STYLE,
    hasAttachment: false,
    isPreview: true,
  };
}

export function buildPreviewToastForRule(params: {
  ruleId?: string | null;
  ruleName?: string | null;
  tag?: string | null;
  folderName?: string | null;
  notifyColor?: string | null;
  notifyStyle?: string | null;
}): FilterToastItem {
  const now = new Date();
  const timeLabel = `${String(now.getHours()).padStart(2, '0')}:${String(
    now.getMinutes()
  ).padStart(2, '0')}`;
  const cleanRuleName = params.ruleName?.trim() || '自定义过滤规则';
  const cleanTag = params.tag?.trim() || null;
  const folderHint = params.folderName?.trim()
    ? `已自动归入「${params.folderName.trim()}」`
    : cleanTag
    ? `已自动标记「${cleanTag}」`
    : '命中规则实时弹出';

  return {
    id: `preview-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    emailId: 'preview-rule-toast',
    accountId: null,
    sender: '素笺提醒预览',
    senderEmail: 'notify@linenmail.local',
    initials: '笺',
    subject: `关于「${cleanRuleName}」的新邮件提醒样式预览`,
    preview: `${folderHint} · 这是该过滤规则命中新邮件时在 Windows 屏幕右下角呈现的真实弹窗效果。`,
    timeLabel,
    ruleId: params.ruleId?.trim() || 'preview-rule',
    ruleName: cleanRuleName,
    tag: cleanTag,
    folder: 'inbox',
    notifyColor: resolveNotifyColor(params.notifyColor).id,
    notifyStyle: resolveNotifyStyle(params.notifyStyle).id,
    hasAttachment: false,
    isPreview: true,
  };
}

export function describeRuleNotification(
  rule: FilterRuleItem,
  labels?: LabelItem[]
): string {
  if (rule.notifyEnabled === false) {
    return '静默免打扰';
  }
  const { tier, color, style } = resolveRuleEffectiveNotification(rule, labels);
  if (tier === 'custom') {
    return `专属样式：${color.name} · ${style.name}`;
  }
  if (tier === 'label') {
    return `跟随标签色（${color.name} · ${style.name}）`;
  }
  return `系统默认（${color.name} · ${style.name}）`;
}
