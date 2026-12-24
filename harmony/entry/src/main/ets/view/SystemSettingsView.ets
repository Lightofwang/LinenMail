import { LinenColors, LinenRadii } from '../theme/LinenTheme';
import { LinenIcon } from '../common/LinenIcon';
import { showLinenToast } from '../common/LinenToast';
import { FilterRuleItem, LabelItem, LlmProfileItem } from '../model/LinenModels';
import { LinenStore } from '../store/LinenStore';
import { LinenNotificationService } from '../service/LinenNotificationService';
import { extractErrorMessage } from '../service/LinenNativeBridge';
import { FilterConditionDto, FilterRuleItemDto, LlmProfileDto } from '../service/LinenNativeDtos';

interface LabelColorOption {
  label: string;
  hex: string;
  dotClass: string;
}

interface TranslationLangOption {
  id: string;
  label: string;
}

interface LlmQuickPreset {
  id: string;
  label: string;
  name: string;
  baseUrl: string;
  model: string;
  apiFormat: string;
}

const LABEL_COLOR_OPTIONS: LabelColorOption[] = [
  { label: '青碧', hex: '#2E6A4E', dotClass: 'bg-light-secondary' },
  { label: '琥珀', hex: '#B85B1C', dotClass: 'bg-amber-500' },
  { label: '赤陶', hex: '#903F00', dotClass: 'bg-light-primary' },
  { label: '翠绿', hex: '#346941', dotClass: 'bg-emerald-600' },
  { label: '丁香', hex: '#6E4B8A', dotClass: 'bg-purple-600' },
  { label: '靛蓝', hex: '#395C87', dotClass: 'bg-light-tertiary' }
];

const TRANSLATION_LANG_OPTIONS: TranslationLangOption[] = [
  { id: 'auto', label: '自动识别' },
  { id: 'zh-CN', label: '简体中文' },
  { id: 'en', label: 'English' },
  { id: 'ja', label: '日本語' }
];

const SYNC_FREQ_OPTIONS: string[] = ['实时推送', '每 5 分钟', '每 15 分钟', '手动'];
const FILTER_FIELD_OPTIONS: string[] = ['发件人', '主题', '正文'];
const FILTER_OP_OPTIONS: string[] = ['包含', '不包含', '完全等于'];

const LLM_QUICK_PRESETS: LlmQuickPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    name: 'DeepSeek V3',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    apiFormat: 'openai'
  },
  {
    id: 'claude',
    label: 'Claude',
    name: 'Claude Sonnet',
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-sonnet-4-20250514',
    apiFormat: 'anthropic'
  },
  {
    id: 'openai',
    label: 'OpenAI',
    name: 'OpenAI 官方',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    apiFormat: 'openai'
  },
  {
    id: 'custom',
    label: '自定义网关',
    name: '自定义模型网关',
    baseUrl: 'https://',
    model: '',
    apiFormat: 'openai'
  }
];

@ComponentV2
export struct SystemSettingsView {
  private store: LinenStore = LinenStore.shared();
  @Event onOpenAccountPage: () => void = () => {
  };
  @Event onRegisterBackHandler: (handler: () => boolean) => void = () => {
  };

  // L1 -> L2 -> L3 navigation state:
  // 'overview' | 'filters' | 'labels' | 'llm' | 'about' | 'editRule' | 'editLlm'
  @Local pageLevel: string = 'overview';
  @Local filterTab: string = 'rules';
  @Local blockInput: string = '';

  // Bottom sheet overlays: '', 'label', 'confirmDelete'
  @Local sheetMode: string = '';
  @Local busySaving: boolean = false;
  @Local confirmDeleteKind: string = '';
  @Local confirmDeleteId: string = '';
  @Local confirmDeleteName: string = '';

  // Label Bottom Sheet state (Screen 09)
  @Local labelEditId: string = '';
  @Local labelNameDraft: string = '';
  @Local labelColorIndex: number = 0;

  // L3 Filter Rule Form state (Screen 11)
  @Local ruleEditId: string = '';
  @Local ruleEditEnabled: boolean = true;
  @Local ruleEditHits: number = 0;
  @Local ruleNameDraft: string = '';
  @Local ruleLogic: string = 'AND';
  @Local ruleField: string = '发件人';
  @Local ruleOp: string = '包含';
  @Local ruleKeywordDraft: string = '';
  @Local ruleActionTag: string = '';
  @Local ruleActionMarkRead: boolean = false;
  @Local ruleActionStar: boolean = false;
  @Local ruleActionArchive: boolean = false;
  @Local ruleNotifyMuted: boolean = false;
  @Local ruleApplyExisting: boolean = true;

  // L3 LLM Model Form state (Screen 12)
  @Local llmEditId: string = '';
  @Local llmEditHasApiKey: boolean = false;
  @Local llmPresetId: string = 'deepseek';
  @Local llmNameDraft: string = '';
  @Local llmBaseUrlDraft: string = 'https://api.deepseek.com/v1';
  @Local llmModelDraft: string = 'deepseek-chat';
  @Local llmApiKeyDraft: string = '';
  @Local llmApiFormat: string = 'openai';
  @Local llmSetActive: boolean = true;
  @Local llmEnableTranslate: boolean = true;
  @Local llmEnablePolish: boolean = true;

  aboutToAppear(): void {
    this.onRegisterBackHandler((): boolean => this.handleSystemBack());
  }

  aboutToDisappear(): void {
    this.store.setHideBottomDock(false);
  }

  handleSystemBack(): boolean {
    if (this.sheetMode.length > 0) {
      this.closeSheet();
      return true;
    }
    if (this.pageLevel === 'editRule') {
      this.goBackFromRuleL3();
      return true;
    }
    if (this.pageLevel === 'editLlm') {
      this.goBackFromLlmL3();
      return true;
    }
    if (this.pageLevel !== 'overview') {
      this.goBackFromL2();
      return true;
    }
    return false;
  }

  syncDockVisibility(): void {
    const shouldHide: boolean = this.pageLevel !== 'overview' || this.sheetMode.length > 0;
    this.store.setHideBottomDock(shouldHide);
  }

  navigateToLevel(nextLevel: string): void {
    this.pageLevel = nextLevel;
    this.syncDockVisibility();
  }

  goBackFromL2(): void {
    this.sheetMode = '';
    this.pageLevel = 'overview';
    this.syncDockVisibility();
  }

  goBackFromRuleL3(): void {
    this.busySaving = false;
    this.pageLevel = 'filters';
    this.syncDockVisibility();
  }

  goBackFromLlmL3(): void {
    this.busySaving = false;
    this.llmApiKeyDraft = '';
    this.pageLevel = 'llm';
    this.syncDockVisibility();
  }

  closeSheet(): void {
    this.sheetMode = '';
    this.busySaving = false;
    this.confirmDeleteKind = '';
    this.confirmDeleteId = '';
    this.confirmDeleteName = '';
    this.syncDockVisibility();
  }

  petShowToast(message: string): void {
    showLinenToast(this.getUIContext(), message, 1800);
  }

  getActiveLlmName(): string {
    for (let i = 0; i < this.store.llmProfiles.length; i++) {
      if (this.store.llmProfiles[i].active) {
        return this.store.llmProfiles[i].profileName;
      }
    }
    if (this.store.llmProfiles.length > 0) {
      return this.store.llmProfiles[0].profileName;
    }
    return '未配置';
  }

  syncFreqShortLabel(freq: string): string {
    return freq === '实时推送' ? '前台自动' : freq;
  }

  syncFreqFullLabel(freq: string): string {
    return freq === '实时推送' ? '切回前台自动' : freq;
  }

  openConfirmDelete(kind: string, id: string, displayName: string): void {
    this.confirmDeleteKind = kind;
    this.confirmDeleteId = id;
    this.confirmDeleteName = displayName;
    this.sheetMode = 'confirmDelete';
    this.syncDockVisibility();
  }

  handleConfirmDelete(): void {
    const kind: string = this.confirmDeleteKind;
    const targetId: string = this.confirmDeleteId;
    const targetName: string = this.confirmDeleteName;
    this.closeSheet();
    if (kind === 'rule' && targetId.length > 0) {
      this.store.deleteFilterRule(targetId);
      this.petShowToast('规则已删除');
    } else if (kind === 'llm' && targetId.length > 0) {
      this.store.deleteLlmProfile(targetId);
      this.petShowToast(`已移除模型 ${targetName}`);
    } else if (kind === 'label' && targetId.length > 0) {
      this.store.deleteLabel(targetId);
      this.petShowToast('标签已删除');
    }
  }

  openNewLabelSheet(): void {
    this.labelEditId = '';
    this.labelNameDraft = '';
    this.labelColorIndex = 0;
    this.sheetMode = 'label';
    this.syncDockVisibility();
  }

  openEditLabelSheet(label: LabelItem): void {
    this.labelEditId = label.id;
    this.labelNameDraft = label.labelName;
    let matchedIdx: number = -1;
    if (label.dotClass.length > 0) {
      for (let i = 0; i < LABEL_COLOR_OPTIONS.length; i++) {
        if (LABEL_COLOR_OPTIONS[i].dotClass === label.dotClass) {
          matchedIdx = i;
          break;
        }
      }
    }
    if (matchedIdx < 0) {
      for (let i = 0; i < LABEL_COLOR_OPTIONS.length; i++) {
        if (LABEL_COLOR_OPTIONS[i].hex.toLowerCase() === label.color.toLowerCase()) {
          matchedIdx = i;
          break;
        }
      }
    }
    this.labelColorIndex = matchedIdx >= 0 ? matchedIdx : 2;
    this.sheetMode = 'label';
    this.syncDockVisibility();
  }

  handleSaveLabel(): void {
    if (this.busySaving) {
      return;
    }
    const cleanName: string = this.labelNameDraft.trim();
    if (cleanName.length === 0) {
      this.petShowToast('请输入标签名称');
      return;
    }
    const chosen: LabelColorOption = LABEL_COLOR_OPTIONS[this.labelColorIndex] ?? LABEL_COLOR_OPTIONS[0];
    this.busySaving = true;
    const isEdit: boolean = this.labelEditId.length > 0;
    this.store.saveLabelNative(this.labelEditId, cleanName, chosen.hex, chosen.dotClass).then(() => {
      this.closeSheet();
      this.petShowToast(isEdit ? '标签已更新' : '新标签已创建');
    }).catch((err: Object) => {
      this.busySaving = false;
      this.petShowToast(extractErrorMessage(err, '保存标签失败'));
    });
  }

  openNewRulePage(): void {
    this.ruleEditId = '';
    this.ruleEditEnabled = true;
    this.ruleEditHits = 0;
    this.ruleNameDraft = '';
    this.ruleLogic = 'AND';
    this.ruleField = '发件人';
    this.ruleOp = '包含';
    this.ruleKeywordDraft = '';
    this.ruleActionTag = '';
    this.ruleActionMarkRead = false;
    this.ruleActionStar = false;
    this.ruleActionArchive = false;
    this.ruleNotifyMuted = false;
    this.ruleApplyExisting = true;
    this.navigateToLevel('editRule');
  }

  openEditRulePage(rule: FilterRuleItem): void {
    this.ruleEditId = rule.id;
    this.ruleEditEnabled = rule.enabled;
    this.ruleEditHits = rule.hits;
    this.ruleNameDraft = rule.ruleName;
    this.ruleLogic = rule.logic === 'OR' ? 'OR' : 'AND';
    this.ruleField = rule.condition.indexOf('主题') >= 0
      ? '主题'
      : (rule.condition.indexOf('正文') >= 0 ? '正文' : '发件人');
    this.ruleOp = rule.condition.indexOf('不包含') >= 0
      ? '不包含'
      : (rule.condition.indexOf('完全等于') >= 0 ? '完全等于' : '包含');
    this.ruleKeywordDraft = this.extractRuleKeyword(rule.condition);
    this.ruleActionTag = rule.actionTag;
    this.ruleActionMarkRead = rule.actionText.indexOf('已读') >= 0;
    this.ruleActionStar = rule.actionText.indexOf('星标') >= 0 || rule.actionText.indexOf('加星') >= 0;
    this.ruleActionArchive = rule.actionText.indexOf('归档') >= 0;
    this.ruleNotifyMuted = !rule.notifyEnabled;
    this.ruleApplyExisting = true;
    this.navigateToLevel('editRule');
  }

  extractRuleKeyword(conditionText: string): string {
    const startBracket: number = conditionText.indexOf('「');
    const endBracket: number = conditionText.indexOf('」');
    if (startBracket >= 0 && endBracket > startBracket) {
      return conditionText.substring(startBracket + 1, endBracket);
    }
    const firstQuote: number = conditionText.indexOf('"');
    const lastQuote: number = conditionText.lastIndexOf('"');
    if (firstQuote >= 0 && lastQuote > firstQuote) {
      return conditionText.substring(firstQuote + 1, lastQuote);
    }
    return '';
  }

  handleSaveFilterRule(): void {
    if (this.busySaving) {
      return;
    }
    const cleanName: string = this.ruleNameDraft.trim();
    const cleanKeyword: string = this.ruleKeywordDraft.trim();
    if (cleanName.length === 0) {
      this.petShowToast('请填写规则名称');
      return;
    }
    if (cleanKeyword.length === 0) {
      this.petShowToast('请填写匹配关键词');
      return;
    }
    const condItem: FilterConditionDto = {
      field: this.ruleField,
      op: this.ruleOp,
      value: cleanKeyword
    };
    const actionParts: string[] = [];
    const cleanTag: string = this.ruleActionTag.trim();
    if (cleanTag.length > 0) {
      actionParts.push(`添加标签「${cleanTag}」`);
    }
    if (this.ruleActionMarkRead) {
      actionParts.push('标为已读');
    }
    if (this.ruleActionStar) {
      actionParts.push('加星标');
    }
    if (this.ruleActionArchive) {
      actionParts.push('自动归档');
    }
    if (this.ruleNotifyMuted) {
      actionParts.push('静默免打扰');
    }
    const isEdit: boolean = this.ruleEditId.length > 0;
    const ruleDto: FilterRuleItemDto = {
      id: isEdit ? this.ruleEditId : `rule-${Date.now()}`,
      name: cleanName,
      condition: `${this.ruleField}${this.ruleOp}「${cleanKeyword}」`,
      action: actionParts.length > 0 ? actionParts.join(' · ') : '跟随默认提醒',
      hits: isEdit ? this.ruleEditHits : 0,
      enabled: isEdit ? this.ruleEditEnabled : true,
      logic: this.ruleLogic,
      conditions: [condItem],
      hasAttachment: false,
      actionTag: cleanTag.length > 0 ? cleanTag : null,
      actionFolder: null,
      actionFolderName: null,
      actionArchive: this.ruleActionArchive,
      actionMarkRead: this.ruleActionMarkRead,
      actionStar: this.ruleActionStar,
      notifyEnabled: !this.ruleNotifyMuted,
      notifyColor: null,
      notifyStyle: null
    };

    this.busySaving = true;
    this.store.saveFilterRuleNative(ruleDto, this.ruleApplyExisting).then((hits: number) => {
      this.goBackFromRuleL3();
      this.petShowToast(this.ruleApplyExisting && hits > 0
        ? `规则已保存 · 历史命中 ${hits} 封`
        : '过滤规则已保存');
    }).catch((err: Object) => {
      this.busySaving = false;
      this.petShowToast(extractErrorMessage(err, '保存过滤规则失败'));
    });
  }

  runRuleNow(rule: FilterRuleItem): void {
    this.store.runFilterRuleNative(rule.id).then((matched: number) => {
      this.petShowToast(`「${rule.ruleName}」已执行 · 命中 ${matched} 封邮件`);
    }).catch((err: Object) => {
      this.petShowToast(extractErrorMessage(err, '执行过滤规则失败'));
    });
  }

  applyLlmPreset(preset: LlmQuickPreset): void {
    this.llmPresetId = preset.id;
    this.llmNameDraft = preset.name;
    this.llmBaseUrlDraft = preset.baseUrl;
    this.llmModelDraft = preset.model;
    this.llmApiFormat = preset.apiFormat;
  }

  openNewLlmPage(): void {
    this.llmEditId = '';
    this.llmEditHasApiKey = false;
    this.llmPresetId = 'deepseek';
    this.llmNameDraft = 'DeepSeek V3';
    this.llmBaseUrlDraft = 'https://api.deepseek.com/v1';
    this.llmModelDraft = 'deepseek-chat';
    this.llmApiKeyDraft = '';
    this.llmApiFormat = 'openai';
    this.llmSetActive = true;
    this.llmEnableTranslate = true;
    this.llmEnablePolish = true;
    this.navigateToLevel('editLlm');
  }

  openEditLlmPage(profile: LlmProfileItem): void {
    this.llmEditId = profile.id;
    this.llmEditHasApiKey = profile.hasApiKey;
    this.llmPresetId = '';
    this.llmNameDraft = profile.profileName;
    this.llmBaseUrlDraft = profile.baseUrl;
    this.llmModelDraft = profile.model;
    this.llmApiKeyDraft = '';
    this.llmApiFormat = profile.apiFormat === 'anthropic' ? 'anthropic' : 'openai';
    this.llmSetActive = profile.active;
    this.llmEnableTranslate = profile.enableTranslate;
    this.llmEnablePolish = profile.enablePolish;
    this.navigateToLevel('editLlm');
  }

  handleSaveLlmProfile(): void {
    if (this.busySaving) {
      return;
    }
    const cleanName: string = this.llmNameDraft.trim();
    const cleanUrl: string = this.llmBaseUrlDraft.trim();
    const cleanModel: string = this.llmModelDraft.trim();
    const cleanKey: string = this.llmApiKeyDraft.trim();
    if (cleanName.length === 0 || cleanUrl.length === 0 || cleanModel.length === 0) {
      this.petShowToast('请完整填写模型名称、接口地址与模型 ID');
      return;
    }
    const lowerUrl: string = cleanUrl.toLowerCase();
    const hasValidScheme: boolean = lowerUrl.indexOf('http://') === 0 || lowerUrl.indexOf('https://') === 0;
    if (!hasValidScheme || cleanUrl.length <= 8) {
      this.petShowToast('接口地址必须以 http:// 或 https:// 开头');
      return;
    }
    const isEdit: boolean = this.llmEditId.length > 0;
    const dto: LlmProfileDto = {
      id: isEdit ? this.llmEditId : `llm-${Date.now()}`,
      name: cleanName,
      baseUrl: cleanUrl,
      apiKey: cleanKey,
      hasApiKey: isEdit ? (cleanKey.length > 0 || this.llmEditHasApiKey) : cleanKey.length > 0,
      model: cleanModel,
      temperature: 0.3,
      active: this.llmSetActive,
      apiFormat: this.llmApiFormat,
      enableTranslate: this.llmEnableTranslate,
      enablePolish: this.llmEnablePolish
    };
    this.busySaving = true;
    this.store.saveLlmProfileNative(dto).then(() => {
      this.goBackFromLlmL3();
      this.petShowToast(isEdit ? '模型配置已更新' : 'AI 大模型配置已加密保存');
    }).catch((err: Object) => {
      this.busySaving = false;
      this.petShowToast(extractErrorMessage(err, '保存 AI 模型配置失败'));
    });
  }

  addBlockedItem(): void {
    const value: string = this.blockInput.trim();
    if (value.length === 0) {
      return;
    }
    if (this.store.settings.blocklist.indexOf(value) < 0) {
      this.store.settings.blocklist = this.store.settings.blocklist.concat([value]);
      this.store.persistSettings();
    }
    this.blockInput = '';
    this.petShowToast(`已拦截 ${value}`);
  }

  removeBlockedItem(item: string): void {
    this.store.settings.blocklist = this.store.settings.blocklist.filter((entry: string): boolean => entry !== item);
    this.store.persistSettings();
    this.petShowToast(`已移出黑名单：${item}`);
  }

  handleToggleNotifications(next: boolean): void {
    this.store.settings.desktopNotifications = next;
    this.store.persistSettings();
    if (next) {
      const ctx = this.store.getAbilityContext();
      if (ctx !== null) {
        LinenNotificationService.requestEnable(ctx).then((granted: boolean) => {
          this.petShowToast(granted ? '已开启新邮件系统通知' : '请在系统设置中允许素笺发送通知');
        });
      }
    }
  }

  handleClearCache(): void {
    this.store.clearCacheNative().then((summary: string) => {
      this.petShowToast(`缓存已清理 · ${summary}`);
    }).catch((err: Object) => {
      this.petShowToast(extractErrorMessage(err, '清理缓存失败'));
    });
  }

  @Builder
  sectionLabel(title: string) {
    Text(title)
      .fontSize(11.5)
      .fontWeight(FontWeight.Medium)
      .fontColor(LinenColors.onSurfaceVariant)
      .width('100%')
      .padding({ left: 4, bottom: 2 })
  }

  @Builder
  warmDivider() {
    Divider()
      .strokeWidth(0.5)
      .color(LinenColors.outlineVariant)
      .opacity(0.45)
  }

  @Builder
  l2Header(title: string, showAddAction: boolean, onAddAction: () => void) {
    Row({ space: 8 }) {
      Row() {
        LinenIcon({ iconName: 'back', iconSize: 21, iconColor: LinenColors.onSurface })
      }
      .width(36)
      .height(36)
      .borderRadius(LinenRadii.chip)
      .justifyContent(FlexAlign.Center)
      .onClick(() => this.goBackFromL2())

      Text(title)
        .fontSize(17)
        .fontWeight(FontWeight.Bold)
        .fontColor(LinenColors.onSurface)
        .textAlign(TextAlign.Center)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .layoutWeight(1)

      if (showAddAction) {
        Row() {
          LinenIcon({ iconName: 'plus', iconSize: 18, iconColor: LinenColors.primary })
        }
        .width(32)
        .height(32)
        .borderRadius(16)
        .backgroundColor(LinenColors.surfaceLow)
        .justifyContent(FlexAlign.Center)
        .onClick(onAddAction)
      } else {
        Row()
          .width(32)
          .height(32)
      }
    }
    .width('100%')
    .height(44 + this.store.topSafeAreaVp)
    .padding({ left: 12, right: 14, top: this.store.topSafeAreaVp })
    .alignItems(VerticalAlign.Center)
    .backgroundColor(LinenColors.background)
  }

  @Builder
  l3Header(title: string, onCancel: () => void, onSave: () => void) {
    Row({ space: 8 }) {
      Text('取消')
        .fontSize(15)
        .fontColor(LinenColors.onSurfaceVariant)
        .padding({ left: 4, right: 8, top: 6, bottom: 6 })
        .onClick(onCancel)

      Text(title)
        .fontSize(16.5)
        .fontWeight(FontWeight.Bold)
        .fontColor(LinenColors.onSurface)
        .textAlign(TextAlign.Center)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .layoutWeight(1)

      Text(this.busySaving ? '保存中' : '保存')
        .fontSize(15)
        .fontWeight(FontWeight.Bold)
        .fontColor(LinenColors.primary)
        .opacity(this.busySaving ? 0.5 : 1)
        .padding({ left: 8, right: 4, top: 6, bottom: 6 })
        .onClick(onSave)
    }
    .width('100%')
    .height(44 + this.store.topSafeAreaVp)
    .padding({ left: 12, right: 12, top: this.store.topSafeAreaVp })
    .alignItems(VerticalAlign.Center)
    .backgroundColor(LinenColors.background)
  }

  @Builder
  overviewNavRow(iconName: string, iconBg: string, iconColor: string, label: string, trailing: string, onTap: () => void) {
    Row({ space: 10 }) {
      Row() {
        LinenIcon({ iconName: iconName, iconSize: 17, iconColor: iconColor })
      }
      .width(32)
      .height(32)
      .borderRadius(LinenRadii.chip)
      .backgroundColor(iconBg)
      .justifyContent(FlexAlign.Center)

      Text(label)
        .fontSize(14.5)
        .fontColor(LinenColors.onSurface)
        .layoutWeight(1)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })

      Text(trailing)
        .fontSize(12)
        .fontColor(LinenColors.onSurfaceVariant)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .constraintSize({ maxWidth: 155 })

      LinenIcon({ iconName: 'chevronRight', iconSize: 16, iconColor: LinenColors.outline })
    }
    .width('100%')
    .padding({ left: 14, right: 12, top: 13, bottom: 13 })
    .alignItems(VerticalAlign.Center)
    .onClick(onTap)
  }

  // =========================================================================
  // L1 · Screen 05: System Settings Overview
  // =========================================================================
  @Builder
  overviewPage() {
    Column() {
      Row() {
        Text('系统设置')
          .fontSize(20)
          .fontWeight(FontWeight.Bold)
          .fontColor(LinenColors.onSurface)
          .layoutWeight(1)

        Row({ space: 4 }) {
          LinenIcon({ iconName: 'check', iconSize: 13, iconColor: LinenColors.secondary })
          Text('自动保存')
            .fontSize(11.5)
            .fontColor(LinenColors.onSurfaceVariant)
        }
      }
      .width('100%')
      .height(44 + this.store.topSafeAreaVp)
      .padding({ left: 16, right: 16, top: this.store.topSafeAreaVp })
      .alignItems(VerticalAlign.Center)

      Scroll() {
        Column({ space: 14 }) {
          // Group 1: 邮件整理 (Merged Filters+Blocklist & Personal Labels)
          Column({ space: 4 }) {
            this.sectionLabel('邮件整理')
            Column() {
              this.overviewNavRow(
                'funnel',
                LinenColors.surfaceLow,
                LinenColors.primary,
                '过滤与拦截',
                `${this.store.filters.length} 条规则 · ${this.store.settings.blocklist.length} 项拦截`,
                () => this.navigateToLevel('filters')
              )
              Row() {
                this.warmDivider()
              }
              .padding({ left: 14, right: 14 })
              this.overviewNavRow(
                'tag',
                LinenColors.surfaceLow,
                LinenColors.primary,
                '个人标签',
                `${this.store.labels.length} 个标签`,
                () => this.navigateToLevel('labels')
              )
            }
            .width('100%')
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#EAE0DA' })
          }
          .width('100%')

          // Group 2: AI 助手
          Column({ space: 4 }) {
            this.sectionLabel('AI 助手')
            Column() {
              this.overviewNavRow(
                'sparkle',
                '#E4F0EE',
                LinenColors.secondary,
                'AI 大模型配置',
                this.getActiveLlmName(),
                () => this.navigateToLevel('llm')
              )
            }
            .width('100%')
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#EAE0DA' })
          }
          .width('100%')

          // Group 3: 阅读与同步 (Inline Controls)
          Column({ space: 4 }) {
            this.sectionLabel('阅读与同步')
            Column() {
              Row({ space: 10 }) {
                Column({ space: 2 }) {
                  Text('会话串阅读模式')
                    .fontSize(14.5)
                    .fontColor(LinenColors.onSurface)
                  Text('自动聚合同主题往来邮件为连续对话')
                    .fontSize(11.5)
                    .fontColor(LinenColors.onSurfaceVariant)
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)

                Toggle({ type: ToggleType.Switch, isOn: this.store.profile.conversationThreading })
                  .selectedColor(LinenColors.primary)
                  .onChange((isOn: boolean) => {
                    this.store.profile.conversationThreading = isOn;
                    this.store.persistProfile();
                  })
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: 12, bottom: 12 })

              Row() {
                this.warmDivider()
              }
              .padding({ left: 14, right: 14 })

              Row({ space: 10 }) {
                Column({ space: 2 }) {
                  Text('发信后允许 5 秒撤回')
                    .fontSize(14.5)
                    .fontColor(LinenColors.onSurface)
                  Text('点击发送后预留 5 秒取消缓冲窗口')
                    .fontSize(11.5)
                    .fontColor(LinenColors.onSurfaceVariant)
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)

                Toggle({ type: ToggleType.Switch, isOn: this.store.profile.undoSeconds > 0 })
                  .selectedColor(LinenColors.primary)
                  .onChange((isOn: boolean) => {
                    this.store.profile.undoSeconds = isOn ? 5 : 0;
                    this.store.persistProfile();
                  })
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: 12, bottom: 12 })

              Row() {
                this.warmDivider()
              }
              .padding({ left: 14, right: 14 })

              Column({ space: 8 }) {
                Row() {
                  Text('自动同步频率')
                    .fontSize(14.5)
                    .fontColor(LinenColors.onSurface)
                    .layoutWeight(1)
                  Text(this.syncFreqFullLabel(this.store.settings.syncFrequency))
                    .fontSize(12)
                    .fontColor(LinenColors.primary)
                }
                .width('100%')

                Row({ space: 6 }) {
                  ForEach(SYNC_FREQ_OPTIONS, (freq: string) => {
                    Text(this.syncFreqShortLabel(freq))
                      .fontSize(11.5)
                      .fontWeight(this.store.settings.syncFrequency === freq ? FontWeight.Medium : FontWeight.Normal)
                      .fontColor(this.store.settings.syncFrequency === freq ? LinenColors.onPrimary : LinenColors.onSurfaceVariant)
                      .textAlign(TextAlign.Center)
                      .maxLines(1)
                      .height(32)
                      .layoutWeight(1)
                      .borderRadius(LinenRadii.chip)
                      .backgroundColor(this.store.settings.syncFrequency === freq ? LinenColors.primary : LinenColors.surfaceLow)
                      .onClick(() => {
                        this.store.settings.syncFrequency = freq;
                        this.store.persistSettings();
                      })
                  }, (freq: string) => freq)
                }
                .width('100%')
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: 12, bottom: 12 })

              Row() {
                this.warmDivider()
              }
              .padding({ left: 14, right: 14 })

              Row({ space: 10 }) {
                Column({ space: 2 }) {
                  Text('新邮件系统通知')
                    .fontSize(14.5)
                    .fontColor(LinenColors.onSurface)
                  Text('收到新邮件时通过系统通知栏提醒')
                    .fontSize(11.5)
                    .fontColor(LinenColors.onSurfaceVariant)
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)

                Toggle({ type: ToggleType.Switch, isOn: this.store.settings.desktopNotifications })
                  .selectedColor(LinenColors.primary)
                  .onChange((isOn: boolean) => this.handleToggleNotifications(isOn))
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: 12, bottom: 12 })

              Row() {
                this.warmDivider()
              }
              .padding({ left: 14, right: 14 })

              Row({ space: 10 }) {
                Column({ space: 2 }) {
                  Text('夜间静默免打扰')
                    .fontSize(14.5)
                    .fontColor(LinenColors.onSurface)
                  Text('21:00–08:00 暂停通知提醒，仅静默收信')
                    .fontSize(11.5)
                    .fontColor(LinenColors.onSurfaceVariant)
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)

                Toggle({ type: ToggleType.Switch, isOn: this.store.settings.quietNightMode })
                  .selectedColor(LinenColors.primary)
                  .onChange((isOn: boolean) => {
                    this.store.settings.quietNightMode = isOn;
                    this.store.persistProfile();
                  })
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: 12, bottom: 12 })
            }
            .width('100%')
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#EAE0DA' })
          }
          .width('100%')

          // Group 4: 应用
          Column({ space: 4 }) {
            this.sectionLabel('应用')
            Column() {
              this.overviewNavRow(
                'info',
                LinenColors.surfaceLow,
                LinenColors.onSurfaceVariant,
                '关于素笺',
                `v${this.store.settings.appVersion}`,
                () => this.navigateToLevel('about')
              )
            }
            .width('100%')
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#EAE0DA' })
          }
          .width('100%')
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 6, bottom: this.store.bottomSafeAreaVp + 104 })
      }
      .layoutWeight(1)
      .width('100%')
      .scrollBar(BarState.Off)
      .align(Alignment.Top)
    }
    .width('100%')
    .height('100%')
    .backgroundColor(LinenColors.background)
  }

  // =========================================================================
  // L2 · Screen 07: Filters & Blocklist
  // =========================================================================
  @Builder
  filtersL2Page() {
    Column() {
      this.l2Header('过滤与拦截', true, () => this.openNewRulePage())

      Scroll() {
        Column({ space: 12 }) {
          // Native Segmented Control
          Row({ space: 4 }) {
            Text(`自动过滤规则 (${this.store.filters.length})`)
              .fontSize(13)
              .fontWeight(this.filterTab === 'rules' ? FontWeight.Bold : FontWeight.Normal)
              .fontColor(this.filterTab === 'rules' ? LinenColors.onSurface : LinenColors.onSurfaceVariant)
              .textAlign(TextAlign.Center)
              .height(34)
              .layoutWeight(1)
              .borderRadius(LinenRadii.segmentThumb)
              .backgroundColor(this.filterTab === 'rules' ? LinenColors.surfaceLowest : Color.Transparent)
              .shadow(this.filterTab === 'rules'
                ? { radius: 4, color: 'rgba(45, 34, 29, 0.08)', offsetX: 0, offsetY: 1 }
                : { radius: 0, color: Color.Transparent, offsetX: 0, offsetY: 0 })
              .onClick(() => {
                this.filterTab = 'rules';
              })

            Text(`黑名单管理 (${this.store.settings.blocklist.length})`)
              .fontSize(13)
              .fontWeight(this.filterTab === 'blocklist' ? FontWeight.Bold : FontWeight.Normal)
              .fontColor(this.filterTab === 'blocklist' ? LinenColors.onSurface : LinenColors.onSurfaceVariant)
              .textAlign(TextAlign.Center)
              .height(34)
              .layoutWeight(1)
              .borderRadius(LinenRadii.segmentThumb)
              .backgroundColor(this.filterTab === 'blocklist' ? LinenColors.surfaceLowest : Color.Transparent)
              .shadow(this.filterTab === 'blocklist'
                ? { radius: 4, color: 'rgba(45, 34, 29, 0.08)', offsetX: 0, offsetY: 1 }
                : { radius: 0, color: Color.Transparent, offsetX: 0, offsetY: 0 })
              .onClick(() => {
                this.filterTab = 'blocklist';
              })
          }
          .width('100%')
          .padding(3)
          .borderRadius(LinenRadii.segmentTrack)
          .backgroundColor('#F5E5DD')

          if (this.filterTab === 'rules') {
            if (this.store.filters.length === 0) {
              Column({ space: 10 }) {
                LinenIcon({ iconName: 'funnel', iconSize: 30, iconColor: LinenColors.outline })
                Text('暂无自动过滤规则')
                  .fontSize(14.5)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onSurface)
                Text('按发件人、主题或正文关键词自动归类、打标签或静默免打扰')
                  .fontSize(12)
                  .fontColor(LinenColors.onSurfaceVariant)
                  .textAlign(TextAlign.Center)
                Text('新建第一条规则')
                  .fontSize(13.5)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onPrimary)
                  .padding({ left: 18, right: 18, top: 10, bottom: 10 })
                  .borderRadius(LinenRadii.button)
                  .backgroundColor(LinenColors.primary)
                  .margin({ top: 4 })
                  .onClick(() => this.openNewRulePage())
              }
              .width('100%')
              .padding(24)
              .borderRadius(LinenRadii.card)
              .backgroundColor(LinenColors.surfaceLowest)
              .border({ width: 0.5, color: '#EAE0DA' })
            } else {
              ForEach(this.store.filters, (rule: FilterRuleItem) => {
                Column({ space: 10 }) {
                  Row({ space: 10 }) {
                    Column({ space: 4 }) {
                      Row({ space: 6 }) {
                        Text(rule.ruleName)
                          .fontSize(14.5)
                          .fontWeight(FontWeight.Medium)
                          .fontColor(LinenColors.onSurface)
                          .maxLines(1)
                          .textOverflow({ overflow: TextOverflow.Ellipsis })
                          .layoutWeight(1)
                        Text(`命中 ${rule.hits}`)
                          .fontSize(10.5)
                          .fontColor(LinenColors.onSurfaceVariant)
                          .padding({ left: 6, right: 6, top: 2, bottom: 2 })
                          .borderRadius(LinenRadii.badge)
                          .backgroundColor(LinenColors.surfaceLow)
                      }
                      .width('100%')

                      Text(rule.condition)
                        .fontSize(12)
                        .fontColor(LinenColors.onSurfaceVariant)
                        .maxLines(2)
                        .textOverflow({ overflow: TextOverflow.Ellipsis })
                    }
                    .alignItems(HorizontalAlign.Start)
                    .layoutWeight(1)

                    Toggle({ type: ToggleType.Switch, isOn: rule.enabled })
                      .selectedColor(LinenColors.primary)
                      .onChange(() => {
                        this.store.toggleFilter(rule.id);
                      })
                  }
                  .width('100%')

                  Text(rule.actionText)
                    .fontSize(11.5)
                    .fontColor(LinenColors.primary)
                    .padding({ left: 8, right: 8, top: 4, bottom: 4 })
                    .borderRadius(LinenRadii.chip)
                    .backgroundColor(LinenColors.surfaceLow)

                  this.warmDivider()

                  Row({ space: 8 }) {
                    Blank()
                    Text('立即生效')
                      .fontSize(12)
                      .fontColor(LinenColors.secondary)
                      .padding({ left: 10, right: 10, top: 6, bottom: 6 })
                      .borderRadius(LinenRadii.chip)
                      .backgroundColor(LinenColors.surfaceLow)
                      .onClick(() => this.runRuleNow(rule))

                    Text('编辑')
                      .fontSize(12)
                      .fontColor(LinenColors.onSurface)
                      .padding({ left: 10, right: 10, top: 6, bottom: 6 })
                      .borderRadius(LinenRadii.chip)
                      .backgroundColor(LinenColors.surfaceLow)
                      .onClick(() => this.openEditRulePage(rule))

                    Text('删除')
                      .fontSize(12)
                      .fontColor(LinenColors.error)
                      .padding({ left: 10, right: 10, top: 6, bottom: 6 })
                      .borderRadius(LinenRadii.chip)
                      .backgroundColor('#FDECEB')
                      .onClick(() => this.openConfirmDelete('rule', rule.id, rule.ruleName))
                  }
                  .width('100%')
                }
                .width('100%')
                .padding(14)
                .borderRadius(LinenRadii.card)
                .backgroundColor(LinenColors.surfaceLowest)
                .border({ width: 0.5, color: '#EAE0DA' })
                .alignItems(HorizontalAlign.Start)
              }, (rule: FilterRuleItem) => rule.id)
            }
          } else {
            Column({ space: 10 }) {
              Text('来自黑名单邮箱或域名的来信将直接移入废纸篓，不触发通知提醒。')
                .fontSize(12)
                .lineHeight(18)
                .fontColor(LinenColors.onSurfaceVariant)
                .width('100%')

              Row({ space: 8 }) {
                TextInput({ text: this.blockInput, placeholder: '输入邮箱或域名，如 @spam.com' })
                  .layoutWeight(1)
                  .height(40)
                  .fontSize(13)
                  .fontColor(LinenColors.onSurface)
                  .placeholderColor(LinenColors.outline)
                  .backgroundColor(LinenColors.surfaceLow)
                  .borderRadius(LinenRadii.button)
                  .padding({ left: 12, right: 12 })
                  .onChange((val: string) => {
                    this.blockInput = val;
                  })
                  .onSubmit(() => this.addBlockedItem())

                Text('拦截')
                  .fontSize(13)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onPrimary)
                  .height(40)
                  .padding({ left: 16, right: 16 })
                  .textAlign(TextAlign.Center)
                  .borderRadius(LinenRadii.button)
                  .backgroundColor(LinenColors.primary)
                  .onClick(() => this.addBlockedItem())
              }
              .width('100%')
            }
            .width('100%')
            .padding(14)
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#EAE0DA' })

            Column() {
              if (this.store.settings.blocklist.length === 0) {
                Text('暂无拦截名单')
                  .fontSize(13)
                  .fontColor(LinenColors.onSurfaceVariant)
                  .width('100%')
                  .textAlign(TextAlign.Center)
                  .padding(24)
              } else {
                ForEach(this.store.settings.blocklist, (item: string, idx: number) => {
                  Column() {
                    if (idx > 0) {
                      Row() {
                        this.warmDivider()
                      }
                      .padding({ left: 14, right: 14 })
                    }
                    Row({ space: 10 }) {
                      Text(item)
                        .fontSize(13)
                        .fontColor(LinenColors.onSurface)
                        .maxLines(1)
                        .textOverflow({ overflow: TextOverflow.Ellipsis })
                        .layoutWeight(1)

                      Text('移除')
                        .fontSize(12)
                        .fontColor(LinenColors.error)
                        .padding({ left: 10, right: 10, top: 5, bottom: 5 })
                        .borderRadius(LinenRadii.chip)
                        .backgroundColor(LinenColors.surfaceLow)
                        .onClick(() => this.removeBlockedItem(item))
                    }
                    .width('100%')
                    .padding({ left: 14, right: 14, top: 12, bottom: 12 })
                  }
                  .width('100%')
                }, (item: string) => item)
              }
            }
            .width('100%')
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#EAE0DA' })
          }
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 6, bottom: this.store.bottomSafeAreaVp + 24 })
      }
      .layoutWeight(1)
      .width('100%')
      .scrollBar(BarState.Off)
      .align(Alignment.Top)
    }
    .width('100%')
    .height('100%')
    .backgroundColor(LinenColors.background)
  }

  // =========================================================================
  // L2 · Screen 08: AI Model Config
  // =========================================================================
  @Builder
  llmL2Page() {
    Column() {
      this.l2Header('AI 大模型配置', true, () => this.openNewLlmPage())

      Scroll() {
        Column({ space: 14 }) {
          // Default Translation Target Language
          Column({ space: 4 }) {
            this.sectionLabel('默认翻译目标语言')
            Column({ space: 10 }) {
              Row({ space: 6 }) {
                ForEach(TRANSLATION_LANG_OPTIONS, (opt: TranslationLangOption) => {
                  Text(opt.label)
                    .fontSize(12.5)
                    .fontWeight(this.store.settings.translationTargetLang === opt.id ? FontWeight.Medium : FontWeight.Normal)
                    .fontColor(this.store.settings.translationTargetLang === opt.id ? LinenColors.onPrimary : LinenColors.onSurfaceVariant)
                    .textAlign(TextAlign.Center)
                    .maxLines(1)
                    .height(34)
                    .layoutWeight(1)
                    .borderRadius(LinenRadii.chip)
                    .backgroundColor(this.store.settings.translationTargetLang === opt.id ? LinenColors.primary : LinenColors.surfaceLow)
                    .onClick(() => {
                      this.store.settings.translationTargetLang = opt.id;
                      this.store.persistSettings();
                    })
                }, (opt: TranslationLangOption) => opt.id)
              }
              .width('100%')

              Text('选择「自动识别」时，中文邮件译为英文，外文邮件自动译为简体中文。')
                .fontSize(11.5)
                .fontColor(LinenColors.onSurfaceVariant)
                .width('100%')
            }
            .width('100%')
            .padding(14)
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#EAE0DA' })
          }
          .width('100%')

          // Model Cards
          Column({ space: 6 }) {
            this.sectionLabel(`已配置模型 (${this.store.llmProfiles.length})`)

            if (this.store.llmProfiles.length === 0) {
              Column({ space: 10 }) {
                LinenIcon({ iconName: 'sparkle', iconSize: 30, iconColor: LinenColors.outline })
                Text('尚未配置 AI 大模型')
                  .fontSize(14.5)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onSurface)
                Text('支持 OpenAI 兼容与 Claude 原生协议，用于邮件翻译与写信润色')
                  .fontSize(12)
                  .fontColor(LinenColors.onSurfaceVariant)
                  .textAlign(TextAlign.Center)
                Text('添加模型配置')
                  .fontSize(13.5)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onPrimary)
                  .padding({ left: 18, right: 18, top: 10, bottom: 10 })
                  .borderRadius(LinenRadii.button)
                  .backgroundColor(LinenColors.primary)
                  .margin({ top: 4 })
                  .onClick(() => this.openNewLlmPage())
              }
              .width('100%')
              .padding(24)
              .borderRadius(LinenRadii.card)
              .backgroundColor(LinenColors.surfaceLowest)
              .border({ width: 0.5, color: '#EAE0DA' })
            } else {
              Column({ space: 10 }) {
                ForEach(this.store.llmProfiles, (profile: LlmProfileItem) => {
                  Column({ space: 10 }) {
                    Row({ space: 8 }) {
                      Column({ space: 3 }) {
                        Row({ space: 6 }) {
                          Text(profile.profileName)
                            .fontSize(14.5)
                            .fontWeight(FontWeight.Bold)
                            .fontColor(LinenColors.onSurface)
                            .maxLines(1)
                            .textOverflow({ overflow: TextOverflow.Ellipsis })
                          if (profile.active) {
                            Text('当前启用')
                              .fontSize(10.5)
                              .fontWeight(FontWeight.Medium)
                              .fontColor(LinenColors.primary)
                              .padding({ left: 6, right: 6, top: 2, bottom: 2 })
                              .borderRadius(LinenRadii.badge)
                              .backgroundColor(LinenColors.surfaceLow)
                          }
                        }

                        Text(profile.model)
                          .fontSize(12)
                          .fontColor(LinenColors.onSurfaceVariant)
                          .maxLines(1)
                          .textOverflow({ overflow: TextOverflow.Ellipsis })

                        Text(profile.baseUrl)
                          .fontSize(11)
                          .fontColor(LinenColors.outline)
                          .maxLines(1)
                          .textOverflow({ overflow: TextOverflow.Ellipsis })
                      }
                      .alignItems(HorizontalAlign.Start)
                      .layoutWeight(1)

                      Text(profile.apiFormat === 'anthropic' ? 'Claude' : 'OpenAI')
                        .fontSize(11)
                        .fontColor(LinenColors.onSurfaceVariant)
                        .padding({ left: 8, right: 8, top: 3, bottom: 3 })
                        .borderRadius(LinenRadii.chip)
                        .backgroundColor(LinenColors.surfaceLow)
                    }
                    .width('100%')
                    .alignItems(VerticalAlign.Top)

                    Row({ space: 6 }) {
                      if (profile.enableTranslate) {
                        Text('邮件翻译')
                          .fontSize(11)
                          .fontColor(LinenColors.secondary)
                          .padding({ left: 8, right: 8, top: 3, bottom: 3 })
                          .borderRadius(LinenRadii.chip)
                          .backgroundColor('#E4F0EE')
                      }
                      if (profile.enablePolish) {
                        Text('写信润色')
                          .fontSize(11)
                          .fontColor(LinenColors.secondary)
                          .padding({ left: 8, right: 8, top: 3, bottom: 3 })
                          .borderRadius(LinenRadii.chip)
                          .backgroundColor('#E4F0EE')
                      }
                      Text(profile.hasApiKey ? '已存密钥' : '未设密钥')
                        .fontSize(11)
                        .fontColor(LinenColors.onSurfaceVariant)
                        .padding({ left: 8, right: 8, top: 3, bottom: 3 })
                        .borderRadius(LinenRadii.chip)
                        .backgroundColor(LinenColors.surfaceLow)
                    }

                    this.warmDivider()

                    Row({ space: 8 }) {
                      Blank()
                      if (!profile.active) {
                        Text('启用')
                          .fontSize(12)
                          .fontWeight(FontWeight.Medium)
                          .fontColor(LinenColors.onPrimary)
                          .padding({ left: 12, right: 12, top: 6, bottom: 6 })
                          .borderRadius(LinenRadii.chip)
                          .backgroundColor(LinenColors.primary)
                          .onClick(() => {
                            this.store.setActiveLlm(profile.id);
                            this.petShowToast(`已启用 ${profile.profileName}`);
                          })
                      }
                      Text('编辑')
                        .fontSize(12)
                        .fontColor(LinenColors.onSurface)
                        .padding({ left: 12, right: 12, top: 6, bottom: 6 })
                        .borderRadius(LinenRadii.chip)
                        .backgroundColor(LinenColors.surfaceLow)
                        .onClick(() => this.openEditLlmPage(profile))

                      Text('删除')
                        .fontSize(12)
                        .fontColor(LinenColors.error)
                        .padding({ left: 12, right: 12, top: 6, bottom: 6 })
                        .borderRadius(LinenRadii.chip)
                        .backgroundColor('#FDECEB')
                        .onClick(() => this.openConfirmDelete('llm', profile.id, profile.profileName))
                    }
                    .width('100%')
                  }
                  .width('100%')
                  .padding(14)
                  .borderRadius(LinenRadii.card)
                  .backgroundColor(LinenColors.surfaceLowest)
                  .border({ width: profile.active ? 1 : 0.5, color: profile.active ? LinenColors.primary : '#EAE0DA' })
                  .alignItems(HorizontalAlign.Start)
                }, (profile: LlmProfileItem) => profile.id)
              }
              .width('100%')
            }
          }
          .width('100%')
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 6, bottom: this.store.bottomSafeAreaVp + 24 })
      }
      .layoutWeight(1)
      .width('100%')
      .scrollBar(BarState.Off)
      .align(Alignment.Top)
    }
    .width('100%')
    .height('100%')
    .backgroundColor(LinenColors.background)
  }

  // =========================================================================
  // L2 · Screen 09: Personal Labels (+ 24vp Bottom Sheet)
  // =========================================================================
  @Builder
  labelsL2Page() {
    Column() {
      this.l2Header('个人标签', true, () => this.openNewLabelSheet())

      Scroll() {
        Column({ space: 12 }) {
          if (this.store.labels.length === 0) {
            Column({ space: 10 }) {
              LinenIcon({ iconName: 'tag', iconSize: 30, iconColor: LinenColors.outline })
              Text('暂无个人标签')
                .fontSize(14.5)
                .fontWeight(FontWeight.Medium)
                .fontColor(LinenColors.onSurface)
              Text('创建色标标签，配合自动过滤规则快速整理重要邮件')
                .fontSize(12)
                .fontColor(LinenColors.onSurfaceVariant)
                .textAlign(TextAlign.Center)
              Text('新建标签')
                .fontSize(13.5)
                .fontWeight(FontWeight.Medium)
                .fontColor(LinenColors.onPrimary)
                .padding({ left: 18, right: 18, top: 10, bottom: 10 })
                .borderRadius(LinenRadii.button)
                .backgroundColor(LinenColors.primary)
                .margin({ top: 4 })
                .onClick(() => this.openNewLabelSheet())
            }
            .width('100%')
            .padding(24)
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#EAE0DA' })
          } else {
            Column() {
              ForEach(this.store.labels, (label: LabelItem, idx: number) => {
                Column() {
                  if (idx > 0) {
                    Row() {
                      this.warmDivider()
                    }
                    .padding({ left: 14, right: 14 })
                  }
                  Row({ space: 10 }) {
                    Column()
                      .width(12)
                      .height(12)
                      .borderRadius(6)
                      .backgroundColor(label.color)

                    Text(label.labelName)
                      .fontSize(14.5)
                      .fontColor(LinenColors.onSurface)
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .layoutWeight(1)

                    Text(`${label.count}`)
                      .fontSize(11)
                      .fontColor(LinenColors.onSurfaceVariant)
                      .padding({ left: 7, right: 7, top: 2, bottom: 2 })
                      .borderRadius(LinenRadii.badge)
                      .backgroundColor(LinenColors.surfaceLow)

                    Text('编辑')
                      .fontSize(12)
                      .fontColor(LinenColors.onSurface)
                      .padding({ left: 10, right: 10, top: 5, bottom: 5 })
                      .borderRadius(LinenRadii.chip)
                      .backgroundColor(LinenColors.surfaceLow)
                      .onClick(() => this.openEditLabelSheet(label))

                    Text('删除')
                      .fontSize(12)
                      .fontColor(LinenColors.error)
                      .padding({ left: 10, right: 10, top: 5, bottom: 5 })
                      .borderRadius(LinenRadii.chip)
                      .backgroundColor('#FDECEB')
                      .onClick(() => this.openConfirmDelete('label', label.id, label.labelName))
                  }
                  .width('100%')
                  .padding({ left: 14, right: 14, top: 12, bottom: 12 })
                  .alignItems(VerticalAlign.Center)
                }
                .width('100%')
              }, (label: LabelItem) => label.id)
            }
            .width('100%')
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#EAE0DA' })
          }
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 6, bottom: this.store.bottomSafeAreaVp + 24 })
      }
      .layoutWeight(1)
      .width('100%')
      .scrollBar(BarState.Off)
      .align(Alignment.Top)
    }
    .width('100%')
    .height('100%')
    .backgroundColor(LinenColors.background)
  }

  // =========================================================================
  // L2 · Screen 13: About LinenMail (AppGallery Compliant — Zero External Update UI)
  // =========================================================================
  @Builder
  aboutL2Page() {
    Column() {
      this.l2Header('关于素笺', false, () => {
      })

      Scroll() {
        Column({ space: 14 }) {
          // Brand Hero Card
          Column({ space: 10 }) {
            Row() {
              LinenIcon({ iconName: 'mailFilled', iconSize: 28, iconColor: LinenColors.primary })
            }
            .width(56)
            .height(56)
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLow)
            .justifyContent(FlexAlign.Center)

            Text('素笺 LinenMail')
              .fontSize(18)
              .fontWeight(FontWeight.Bold)
              .fontColor(LinenColors.onSurface)

            Row({ space: 6 }) {
              Text(`v${this.store.settings.appVersion}`)
                .fontSize(11)
                .fontWeight(FontWeight.Medium)
                .fontColor(LinenColors.onSurface)
                .padding({ left: 8, right: 8, top: 3, bottom: 3 })
                .borderRadius(LinenRadii.badge)
                .backgroundColor(LinenColors.surfaceLow)

              Text('HarmonyOS NEXT 原生版')
                .fontSize(11)
                .fontColor(LinenColors.primary)
                .padding({ left: 8, right: 8, top: 3, bottom: 3 })
                .borderRadius(LinenRadii.badge)
                .backgroundColor(LinenColors.surfaceLow)
            }

            Row({ space: 6 }) {
              LinenIcon({
                iconName: 'check',
                iconSize: 14,
                iconColor: this.store.nativeReady ? LinenColors.secondary : LinenColors.outline
              })
              Text(this.store.nativeReady
                ? `Rust 加密邮件内核 v${this.store.engineVersion} · 运行正常`
                : '当前为示例预览模式')
                .fontSize(12)
                .fontColor(LinenColors.onSurfaceVariant)
            }
            .padding({ left: 12, right: 12, top: 7, bottom: 7 })
            .borderRadius(LinenRadii.chip)
            .backgroundColor(LinenColors.surfaceLow)
          }
          .width('100%')
          .padding(20)
          .borderRadius(LinenRadii.card)
          .backgroundColor(LinenColors.surfaceLowest)
          .border({ width: 0.5, color: '#EAE0DA' })

          // AppGallery Compliant Update Notice Card
          Column({ space: 4 }) {
            this.sectionLabel('版本更新与分发')
            Column({ space: 8 }) {
              Row({ space: 8 }) {
                LinenIcon({ iconName: 'shield', iconSize: 17, iconColor: LinenColors.primary })
                Text('应用市场统一更新')
                  .fontSize(14.5)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onSurface)
              }
              Text('为保障鸿蒙原生应用安全与合规体验，素笺的版本更新由华为应用市场（AppGallery）统一检测与推送。')
                .fontSize(12.5)
                .lineHeight(19)
                .fontColor(LinenColors.onSurfaceVariant)
                .width('100%')
            }
            .width('100%')
            .padding(14)
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#EAE0DA' })
            .alignItems(HorizontalAlign.Start)
          }
          .width('100%')

          // Local Cache & Storage Card
          Column({ space: 4 }) {
            this.sectionLabel('本地存储与缓存')
            Column({ space: 12 }) {
              Column({ space: 3 }) {
                Text('离线附件缓存与 SQLite 数据库')
                  .fontSize(14.5)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onSurface)
                Text(this.store.settings.cacheText)
                  .fontSize(12)
                  .fontColor(LinenColors.onSurfaceVariant)
              }
              .width('100%')
              .alignItems(HorizontalAlign.Start)

              Text('清理离线缓存')
                .fontSize(14)
                .fontWeight(FontWeight.Medium)
                .fontColor(LinenColors.onSurface)
                .textAlign(TextAlign.Center)
                .width('100%')
                .height(42)
                .borderRadius(LinenRadii.button)
                .backgroundColor(LinenColors.surfaceLow)
                .onClick(() => this.handleClearCache())
            }
            .width('100%')
            .padding(14)
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#EAE0DA' })
          }
          .width('100%')

          // Privacy & Cross-Platform Backup Card
          Column({ space: 4 }) {
            this.sectionLabel('隐私与安全说明')
            Column({ space: 6 }) {
              Text('纯本地加密架构')
                .fontSize(14.5)
                .fontWeight(FontWeight.Medium)
                .fontColor(LinenColors.onSurface)
              Text('所有邮箱凭据、AI 模型密钥与本地 SQLite 邮件正文均由纯 Rust 原生内核在设备端加密存储，直连您的邮件服务器，无任何第三方中转。支持跨端互通的 .linenbackup 加密配置备份。')
                .fontSize(12.5)
                .lineHeight(19)
                .fontColor(LinenColors.onSurfaceVariant)
                .width('100%')
            }
            .width('100%')
            .padding(14)
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#EAE0DA' })
            .alignItems(HorizontalAlign.Start)
          }
          .width('100%')
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 6, bottom: this.store.bottomSafeAreaVp + 24 })
      }
      .layoutWeight(1)
      .width('100%')
      .scrollBar(BarState.Off)
      .align(Alignment.Top)
    }
    .width('100%')
    .height('100%')
    .backgroundColor(LinenColors.background)
  }

  // =========================================================================
  // L3 · Screen 11: Filter Rule Form
  // =========================================================================
  @Builder
  ruleL3FormPage() {
    Column() {
      this.l3Header(
        this.ruleEditId.length > 0 ? '编辑过滤规则' : '新建过滤规则',
        () => this.goBackFromRuleL3(),
        () => this.handleSaveFilterRule()
      )

      Scroll() {
        Column({ space: 14 }) {
          // Rule Name
          Column({ space: 4 }) {
            this.sectionLabel('规则名称')
            Column() {
              TextInput({ text: this.ruleNameDraft, placeholder: '例如：财务发票归类、周报静默' })
                .width('100%')
                .height(42)
                .fontSize(14)
                .fontColor(LinenColors.onSurface)
                .placeholderColor(LinenColors.outline)
                .backgroundColor(LinenColors.surfaceLow)
                .borderRadius(LinenRadii.button)
                .padding({ left: 12, right: 12 })
                .onChange((val: string) => {
                  this.ruleNameDraft = val;
                })
            }
            .width('100%')
            .padding(14)
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#EAE0DA' })
          }
          .width('100%')

          // Match Logic & Condition
          Column({ space: 4 }) {
            this.sectionLabel('匹配条件')
            Column({ space: 12 }) {
              // Native Segmented Control: AND / OR
              Row({ space: 4 }) {
                Text('全部满足')
                  .fontSize(13)
                  .fontWeight(this.ruleLogic === 'AND' ? FontWeight.Bold : FontWeight.Normal)
                  .fontColor(this.ruleLogic === 'AND' ? LinenColors.onSurface : LinenColors.onSurfaceVariant)
                  .textAlign(TextAlign.Center)
                  .height(34)
                  .layoutWeight(1)
                  .borderRadius(LinenRadii.segmentThumb)
                  .backgroundColor(this.ruleLogic === 'AND' ? LinenColors.surfaceLowest : Color.Transparent)
                  .shadow(this.ruleLogic === 'AND'
                    ? { radius: 4, color: 'rgba(45, 34, 29, 0.08)', offsetX: 0, offsetY: 1 }
                    : { radius: 0, color: Color.Transparent, offsetX: 0, offsetY: 0 })
                  .onClick(() => {
                    this.ruleLogic = 'AND';
                  })

                Text('任一满足')
                  .fontSize(13)
                  .fontWeight(this.ruleLogic === 'OR' ? FontWeight.Bold : FontWeight.Normal)
                  .fontColor(this.ruleLogic === 'OR' ? LinenColors.onSurface : LinenColors.onSurfaceVariant)
                  .textAlign(TextAlign.Center)
                  .height(34)
                  .layoutWeight(1)
                  .borderRadius(LinenRadii.segmentThumb)
                  .backgroundColor(this.ruleLogic === 'OR' ? LinenColors.surfaceLowest : Color.Transparent)
                  .shadow(this.ruleLogic === 'OR'
                    ? { radius: 4, color: 'rgba(45, 34, 29, 0.08)', offsetX: 0, offsetY: 1 }
                    : { radius: 0, color: Color.Transparent, offsetX: 0, offsetY: 0 })
                  .onClick(() => {
                    this.ruleLogic = 'OR';
                  })
              }
              .width('100%')
              .padding(3)
              .borderRadius(LinenRadii.segmentTrack)
              .backgroundColor('#F5E5DD')

              Column({ space: 6 }) {
                Text('匹配字段')
                  .fontSize(12)
                  .fontColor(LinenColors.onSurfaceVariant)
                Row({ space: 6 }) {
                  ForEach(FILTER_FIELD_OPTIONS, (field: string) => {
                    Text(field)
                      .fontSize(12.5)
                      .fontWeight(this.ruleField === field ? FontWeight.Medium : FontWeight.Normal)
                      .fontColor(this.ruleField === field ? LinenColors.onPrimary : LinenColors.onSurfaceVariant)
                      .textAlign(TextAlign.Center)
                      .height(34)
                      .layoutWeight(1)
                      .borderRadius(LinenRadii.chip)
                      .backgroundColor(this.ruleField === field ? LinenColors.primary : LinenColors.surfaceLow)
                      .onClick(() => {
                        this.ruleField = field;
                      })
                  }, (field: string) => field)
                }
                .width('100%')
              }
              .width('100%')
              .alignItems(HorizontalAlign.Start)

              Column({ space: 6 }) {
                Text('匹配运算符')
                  .fontSize(12)
                  .fontColor(LinenColors.onSurfaceVariant)
                Row({ space: 6 }) {
                  ForEach(FILTER_OP_OPTIONS, (op: string) => {
                    Text(op)
                      .fontSize(12.5)
                      .fontWeight(this.ruleOp === op ? FontWeight.Medium : FontWeight.Normal)
                      .fontColor(this.ruleOp === op ? LinenColors.onPrimary : LinenColors.onSurfaceVariant)
                      .textAlign(TextAlign.Center)
                      .height(34)
                      .layoutWeight(1)
                      .borderRadius(LinenRadii.chip)
                      .backgroundColor(this.ruleOp === op ? LinenColors.primary : LinenColors.surfaceLow)
                      .onClick(() => {
                        this.ruleOp = op;
                      })
                  }, (op: string) => op)
                }
                .width('100%')
              }
              .width('100%')
              .alignItems(HorizontalAlign.Start)

              TextInput({ text: this.ruleKeywordDraft, placeholder: '输入关键词，如 billing@ 或 发票' })
                .width('100%')
                .height(42)
                .fontSize(14)
                .fontColor(LinenColors.onSurface)
                .placeholderColor(LinenColors.outline)
                .backgroundColor(LinenColors.surfaceLow)
                .borderRadius(LinenRadii.button)
                .padding({ left: 12, right: 12 })
                .onChange((val: string) => {
                  this.ruleKeywordDraft = val;
                })
            }
            .width('100%')
            .padding(14)
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#EAE0DA' })
          }
          .width('100%')

          // Actions White Card
          Column({ space: 4 }) {
            this.sectionLabel('自动执行动作')
            Column() {
              if (this.store.labels.length > 0) {
                Column({ space: 8 }) {
                  Row() {
                    Text('自动添加标签（可选）')
                      .fontSize(14)
                      .fontColor(LinenColors.onSurface)
                      .layoutWeight(1)
                    if (this.ruleActionTag.length > 0) {
                      Text('清除')
                        .fontSize(12)
                        .fontColor(LinenColors.primary)
                        .onClick(() => {
                          this.ruleActionTag = '';
                        })
                    }
                  }
                  .width('100%')

                  Flex({ wrap: FlexWrap.Wrap }) {
                    ForEach(this.store.labels, (lbl: LabelItem) => {
                      Row({ space: 5 }) {
                        Column()
                          .width(8)
                          .height(8)
                          .borderRadius(4)
                          .backgroundColor(lbl.color)
                        Text(lbl.labelName)
                          .fontSize(12)
                          .fontColor(this.ruleActionTag === lbl.labelName ? LinenColors.primary : LinenColors.onSurfaceVariant)
                      }
                      .padding({ left: 10, right: 10, top: 6, bottom: 6 })
                      .margin({ right: 6, bottom: 6 })
                      .borderRadius(LinenRadii.chip)
                      .backgroundColor(this.ruleActionTag === lbl.labelName ? '#FCE5D8' : LinenColors.surfaceLow)
                      .onClick(() => {
                        this.ruleActionTag = this.ruleActionTag === lbl.labelName ? '' : lbl.labelName;
                      })
                    }, (lbl: LabelItem) => lbl.id)
                  }
                  .width('100%')
                }
                .width('100%')
                .padding({ left: 14, right: 14, top: 12, bottom: 8 })

                Row() {
                  this.warmDivider()
                }
                .padding({ left: 14, right: 14 })
              }

              Row() {
                Text('自动标为已读')
                  .fontSize(14)
                  .fontColor(LinenColors.onSurface)
                  .layoutWeight(1)
                Toggle({ type: ToggleType.Switch, isOn: this.ruleActionMarkRead })
                  .selectedColor(LinenColors.primary)
                  .onChange((isOn: boolean) => {
                    this.ruleActionMarkRead = isOn;
                  })
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: 11, bottom: 11 })

              Row() {
                this.warmDivider()
              }
              .padding({ left: 14, right: 14 })

              Row() {
                Text('自动添加星标')
                  .fontSize(14)
                  .fontColor(LinenColors.onSurface)
                  .layoutWeight(1)
                Toggle({ type: ToggleType.Switch, isOn: this.ruleActionStar })
                  .selectedColor(LinenColors.primary)
                  .onChange((isOn: boolean) => {
                    this.ruleActionStar = isOn;
                  })
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: 11, bottom: 11 })

              Row() {
                this.warmDivider()
              }
              .padding({ left: 14, right: 14 })

              Row() {
                Text('跳过收件箱直接归档')
                  .fontSize(14)
                  .fontColor(LinenColors.onSurface)
                  .layoutWeight(1)
                Toggle({ type: ToggleType.Switch, isOn: this.ruleActionArchive })
                  .selectedColor(LinenColors.primary)
                  .onChange((isOn: boolean) => {
                    this.ruleActionArchive = isOn;
                  })
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: 11, bottom: 11 })

              Row() {
                this.warmDivider()
              }
              .padding({ left: 14, right: 14 })

              Row() {
                Column({ space: 2 }) {
                  Text('静默免打扰')
                    .fontSize(14)
                    .fontColor(LinenColors.onSurface)
                  Text('命中该规则的新邮件不触发系统通知')
                    .fontSize(11.5)
                    .fontColor(LinenColors.onSurfaceVariant)
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)

                Toggle({ type: ToggleType.Switch, isOn: this.ruleNotifyMuted })
                  .selectedColor(LinenColors.primary)
                  .onChange((isOn: boolean) => {
                    this.ruleNotifyMuted = isOn;
                  })
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: 11, bottom: 11 })

              Row() {
                this.warmDivider()
              }
              .padding({ left: 14, right: 14 })

              Row() {
                Text('立即对历史邮件生效')
                  .fontSize(14)
                  .fontColor(LinenColors.onSurface)
                  .layoutWeight(1)
                Toggle({ type: ToggleType.Switch, isOn: this.ruleApplyExisting })
                  .selectedColor(LinenColors.primary)
                  .onChange((isOn: boolean) => {
                    this.ruleApplyExisting = isOn;
                  })
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: 11, bottom: 11 })
            }
            .width('100%')
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#EAE0DA' })
          }
          .width('100%')

          Text(this.busySaving ? '保存中...' : (this.ruleEditId.length > 0 ? '保存修改' : '保存过滤规则'))
            .fontSize(15)
            .fontWeight(FontWeight.Medium)
            .fontColor(LinenColors.onPrimary)
            .textAlign(TextAlign.Center)
            .width('100%')
            .height(46)
            .borderRadius(LinenRadii.button)
            .backgroundColor(LinenColors.primary)
            .opacity(this.busySaving ? 0.6 : 1)
            .onClick(() => this.handleSaveFilterRule())
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 6, bottom: this.store.bottomSafeAreaVp + 24 })
      }
      .layoutWeight(1)
      .width('100%')
      .scrollBar(BarState.Off)
      .align(Alignment.Top)
    }
    .width('100%')
    .height('100%')
    .backgroundColor(LinenColors.background)
  }

  // =========================================================================
  // L3 · Screen 12: AI Model Form
  // =========================================================================
  @Builder
  llmL3FormPage() {
    Column() {
      this.l3Header(
        this.llmEditId.length > 0 ? '编辑 AI 模型' : '添加 AI 模型',
        () => this.goBackFromLlmL3(),
        () => this.handleSaveLlmProfile()
      )

      Scroll() {
        Column({ space: 14 }) {
          // Quick Presets
          Column({ space: 6 }) {
            this.sectionLabel('常用服务商模板')
            Row({ space: 6 }) {
              ForEach(LLM_QUICK_PRESETS, (preset: LlmQuickPreset) => {
                Text(preset.label)
                  .fontSize(12)
                  .fontWeight(this.llmPresetId === preset.id ? FontWeight.Medium : FontWeight.Normal)
                  .fontColor(this.llmPresetId === preset.id ? LinenColors.secondary : LinenColors.onSurfaceVariant)
                  .textAlign(TextAlign.Center)
                  .maxLines(1)
                  .height(34)
                  .layoutWeight(1)
                  .borderRadius(LinenRadii.chip)
                  .backgroundColor(this.llmPresetId === preset.id ? '#E4F0EE' : LinenColors.surfaceLowest)
                  .border({ width: 0.5, color: this.llmPresetId === preset.id ? LinenColors.secondary : '#EAE0DA' })
                  .onClick(() => this.applyLlmPreset(preset))
              }, (preset: LlmQuickPreset) => preset.id)
            }
            .width('100%')
          }
          .width('100%')

          // Config Fields Card
          Column({ space: 4 }) {
            this.sectionLabel('接口与模型参数')
            Column({ space: 12 }) {
              Column({ space: 6 }) {
                Text('接口协议格式')
                  .fontSize(12)
                  .fontColor(LinenColors.onSurfaceVariant)

                Row({ space: 4 }) {
                  Text('OpenAI 兼容')
                    .fontSize(13)
                    .fontWeight(this.llmApiFormat === 'openai' ? FontWeight.Bold : FontWeight.Normal)
                    .fontColor(this.llmApiFormat === 'openai' ? LinenColors.onSurface : LinenColors.onSurfaceVariant)
                    .textAlign(TextAlign.Center)
                    .height(34)
                    .layoutWeight(1)
                    .borderRadius(LinenRadii.segmentThumb)
                    .backgroundColor(this.llmApiFormat === 'openai' ? LinenColors.surfaceLowest : Color.Transparent)
                    .shadow(this.llmApiFormat === 'openai'
                      ? { radius: 4, color: 'rgba(45, 34, 29, 0.08)', offsetX: 0, offsetY: 1 }
                      : { radius: 0, color: Color.Transparent, offsetX: 0, offsetY: 0 })
                    .onClick(() => {
                      this.llmApiFormat = 'openai';
                    })

                  Text('Claude 原生')
                    .fontSize(13)
                    .fontWeight(this.llmApiFormat === 'anthropic' ? FontWeight.Bold : FontWeight.Normal)
                    .fontColor(this.llmApiFormat === 'anthropic' ? LinenColors.onSurface : LinenColors.onSurfaceVariant)
                    .textAlign(TextAlign.Center)
                    .height(34)
                    .layoutWeight(1)
                    .borderRadius(LinenRadii.segmentThumb)
                    .backgroundColor(this.llmApiFormat === 'anthropic' ? LinenColors.surfaceLowest : Color.Transparent)
                    .shadow(this.llmApiFormat === 'anthropic'
                      ? { radius: 4, color: 'rgba(45, 34, 29, 0.08)', offsetX: 0, offsetY: 1 }
                      : { radius: 0, color: Color.Transparent, offsetX: 0, offsetY: 0 })
                    .onClick(() => {
                      this.llmApiFormat = 'anthropic';
                    })
                }
                .width('100%')
                .padding(3)
                .borderRadius(LinenRadii.segmentTrack)
                .backgroundColor('#F5E5DD')
              }
              .width('100%')
              .alignItems(HorizontalAlign.Start)

              Column({ space: 5 }) {
                Text('配置名称')
                  .fontSize(12)
                  .fontColor(LinenColors.onSurfaceVariant)
                TextInput({ text: this.llmNameDraft, placeholder: '例如：DeepSeek V3 / Claude 网关' })
                  .width('100%')
                  .height(42)
                  .fontSize(14)
                  .fontColor(LinenColors.onSurface)
                  .placeholderColor(LinenColors.outline)
                  .backgroundColor(LinenColors.surfaceLow)
                  .borderRadius(LinenRadii.button)
                  .padding({ left: 12, right: 12 })
                  .onChange((val: string) => {
                    this.llmNameDraft = val;
                  })
              }
              .width('100%')
              .alignItems(HorizontalAlign.Start)

              Column({ space: 5 }) {
                Text('API Base URL')
                  .fontSize(12)
                  .fontColor(LinenColors.onSurfaceVariant)
                TextInput({ text: this.llmBaseUrlDraft, placeholder: 'https://api.openai.com/v1' })
                  .width('100%')
                  .height(42)
                  .fontSize(13)
                  .fontColor(LinenColors.onSurface)
                  .placeholderColor(LinenColors.outline)
                  .backgroundColor(LinenColors.surfaceLow)
                  .borderRadius(LinenRadii.button)
                  .padding({ left: 12, right: 12 })
                  .onChange((val: string) => {
                    this.llmBaseUrlDraft = val;
                  })
              }
              .width('100%')
              .alignItems(HorizontalAlign.Start)

              Column({ space: 5 }) {
                Text('模型 ID (Model)')
                  .fontSize(12)
                  .fontColor(LinenColors.onSurfaceVariant)
                TextInput({ text: this.llmModelDraft, placeholder: 'deepseek-chat / gpt-4o-mini' })
                  .width('100%')
                  .height(42)
                  .fontSize(13)
                  .fontColor(LinenColors.onSurface)
                  .placeholderColor(LinenColors.outline)
                  .backgroundColor(LinenColors.surfaceLow)
                  .borderRadius(LinenRadii.button)
                  .padding({ left: 12, right: 12 })
                  .onChange((val: string) => {
                    this.llmModelDraft = val;
                  })
              }
              .width('100%')
              .alignItems(HorizontalAlign.Start)

              Column({ space: 5 }) {
                Row() {
                  Text('API Key')
                    .fontSize(12)
                    .fontColor(LinenColors.onSurfaceVariant)
                    .layoutWeight(1)
                  if (this.llmEditId.length > 0 && this.llmEditHasApiKey) {
                    Text('已加密保存 · 留空保持不变')
                      .fontSize(10.5)
                      .fontColor(LinenColors.secondary)
                      .padding({ left: 6, right: 6, top: 2, bottom: 2 })
                      .borderRadius(LinenRadii.badge)
                      .backgroundColor('#E4F0EE')
                  }
                }
                .width('100%')

                TextInput({
                  text: this.llmApiKeyDraft,
                  placeholder: this.llmEditId.length > 0 && this.llmEditHasApiKey
                    ? '输入新密钥将覆盖原密钥'
                    : '输入 sk-... 密钥（本地加密存储）'
                })
                  .type(InputType.Password)
                  .width('100%')
                  .height(42)
                  .fontSize(13)
                  .fontColor(LinenColors.onSurface)
                  .placeholderColor(LinenColors.outline)
                  .backgroundColor(LinenColors.surfaceLow)
                  .borderRadius(LinenRadii.button)
                  .padding({ left: 12, right: 12 })
                  .onChange((val: string) => {
                    this.llmApiKeyDraft = val;
                  })
              }
              .width('100%')
              .alignItems(HorizontalAlign.Start)
            }
            .width('100%')
            .padding(14)
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#EAE0DA' })
          }
          .width('100%')

          // Capability Switches Card
          Column({ space: 4 }) {
            this.sectionLabel('启用与能力授权')
            Column() {
              Row() {
                Text('设为当前启用模型')
                  .fontSize(14)
                  .fontColor(LinenColors.onSurface)
                  .layoutWeight(1)
                Toggle({ type: ToggleType.Switch, isOn: this.llmSetActive })
                  .selectedColor(LinenColors.primary)
                  .onChange((isOn: boolean) => {
                    this.llmSetActive = isOn;
                  })
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: 11, bottom: 11 })

              Row() {
                this.warmDivider()
              }
              .padding({ left: 14, right: 14 })

              Row() {
                Column({ space: 2 }) {
                  Text('收件箱邮件翻译')
                    .fontSize(14)
                    .fontColor(LinenColors.onSurface)
                  Text('阅读外文邮件时一键生成对照译文')
                    .fontSize(11.5)
                    .fontColor(LinenColors.onSurfaceVariant)
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)

                Toggle({ type: ToggleType.Switch, isOn: this.llmEnableTranslate })
                  .selectedColor(LinenColors.primary)
                  .onChange((isOn: boolean) => {
                    this.llmEnableTranslate = isOn;
                  })
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: 11, bottom: 11 })

              Row() {
                this.warmDivider()
              }
              .padding({ left: 14, right: 14 })

              Row() {
                Column({ space: 2 }) {
                  Text('写信一键润色美化')
                    .fontSize(14)
                    .fontColor(LinenColors.onSurface)
                  Text('自动优化商务措辞与段落结构')
                    .fontSize(11.5)
                    .fontColor(LinenColors.onSurfaceVariant)
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)

                Toggle({ type: ToggleType.Switch, isOn: this.llmEnablePolish })
                  .selectedColor(LinenColors.primary)
                  .onChange((isOn: boolean) => {
                    this.llmEnablePolish = isOn;
                  })
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: 11, bottom: 11 })
            }
            .width('100%')
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#EAE0DA' })
          }
          .width('100%')

          Text(this.busySaving ? '保存中...' : (this.llmEditId.length > 0 ? '保存修改' : '保存并启用模型'))
            .fontSize(15)
            .fontWeight(FontWeight.Medium)
            .fontColor(LinenColors.onPrimary)
            .textAlign(TextAlign.Center)
            .width('100%')
            .height(46)
            .borderRadius(LinenRadii.button)
            .backgroundColor(LinenColors.primary)
            .opacity(this.busySaving ? 0.6 : 1)
            .onClick(() => this.handleSaveLlmProfile())
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 6, bottom: this.store.bottomSafeAreaVp + 24 })
      }
      .layoutWeight(1)
      .width('100%')
      .scrollBar(BarState.Off)
      .align(Alignment.Top)
    }
    .width('100%')
    .height('100%')
    .backgroundColor(LinenColors.background)
  }

  // =========================================================================
  // 24vp Bottom Sheet Overlay (Screen 09 Label Drawer & Delete Confirmation)
  // =========================================================================
  @Builder
  bottomSheetOverlay() {
    Stack({ alignContent: Alignment.Bottom }) {
      Column()
        .width('100%')
        .height('100%')
        .backgroundColor('#59000000')
        .onClick(() => this.closeSheet())

      if (this.sheetMode === 'label') {
        Column({ space: 16 }) {
          Column()
            .width(36)
            .height(4)
            .borderRadius(2)
            .backgroundColor(LinenColors.outlineVariant)

          Text(this.labelEditId.length > 0 ? '编辑个人标签' : '新建个人标签')
            .fontSize(16.5)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)

          Column({ space: 6 }) {
            Text('标签名称')
              .fontSize(12)
              .fontColor(LinenColors.onSurfaceVariant)
            TextInput({ text: this.labelNameDraft, placeholder: '例如：重要合同、财务报销、开发中' })
              .width('100%')
              .height(42)
              .fontSize(14.5)
              .fontColor(LinenColors.onSurface)
              .placeholderColor(LinenColors.outline)
              .backgroundColor(LinenColors.surfaceLow)
              .borderRadius(LinenRadii.button)
              .padding({ left: 12, right: 12 })
              .onChange((val: string) => {
                this.labelNameDraft = val;
              })
              .onSubmit(() => this.handleSaveLabel())
          }
          .width('100%')
          .alignItems(HorizontalAlign.Start)

          Column({ space: 8 }) {
            Text('选择标签颜色')
              .fontSize(12)
              .fontColor(LinenColors.onSurfaceVariant)

            Row() {
              ForEach(LABEL_COLOR_OPTIONS, (opt: LabelColorOption, idx: number) => {
                Column() {
                  Column()
                    .width(32)
                    .height(32)
                    .borderRadius(16)
                    .backgroundColor(opt.hex)
                }
                .width(40)
                .height(40)
                .borderRadius(20)
                .justifyContent(FlexAlign.Center)
                .border({
                  width: this.labelColorIndex === idx ? 2 : 0,
                  color: LinenColors.primary
                })
                .onClick(() => {
                  this.labelColorIndex = idx;
                })
              }, (opt: LabelColorOption) => opt.dotClass)
            }
            .width('100%')
            .justifyContent(FlexAlign.SpaceBetween)
          }
          .width('100%')
          .alignItems(HorizontalAlign.Start)

          Row({ space: 10 }) {
            Text('取消')
              .fontSize(14.5)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onSurface)
              .textAlign(TextAlign.Center)
              .height(44)
              .layoutWeight(1)
              .borderRadius(LinenRadii.button)
              .backgroundColor(LinenColors.surfaceLow)
              .onClick(() => this.closeSheet())

            Text(this.busySaving ? '保存中...' : '保存标签')
              .fontSize(14.5)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onPrimary)
              .textAlign(TextAlign.Center)
              .height(44)
              .layoutWeight(1)
              .borderRadius(LinenRadii.button)
              .backgroundColor(LinenColors.primary)
              .opacity(this.busySaving ? 0.6 : 1)
              .onClick(() => this.handleSaveLabel())
          }
          .width('100%')
        }
        .width('100%')
        .padding({ left: 20, right: 20, top: 12, bottom: this.store.bottomSafeAreaVp + 16 })
        .borderRadius({ topLeft: LinenRadii.sheet, topRight: LinenRadii.sheet })
        .backgroundColor(LinenColors.surfaceLowest)
      } else if (this.sheetMode === 'confirmDelete') {
        Column({ space: 14 }) {
          Column()
            .width(36)
            .height(4)
            .borderRadius(2)
            .backgroundColor(LinenColors.outlineVariant)

          Text('确认删除')
            .fontSize(16.5)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)

          Text(`确定要删除「${this.confirmDeleteName}」吗？此操作无法撤销。`)
            .fontSize(13.5)
            .lineHeight(20)
            .fontColor(LinenColors.onSurfaceVariant)
            .textAlign(TextAlign.Center)
            .width('100%')

          Row({ space: 10 }) {
            Text('取消')
              .fontSize(14.5)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onSurface)
              .textAlign(TextAlign.Center)
              .height(44)
              .layoutWeight(1)
              .borderRadius(LinenRadii.button)
              .backgroundColor(LinenColors.surfaceLow)
              .onClick(() => this.closeSheet())

            Text('确认删除')
              .fontSize(14.5)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onPrimary)
              .textAlign(TextAlign.Center)
              .height(44)
              .layoutWeight(1)
              .borderRadius(LinenRadii.button)
              .backgroundColor(LinenColors.error)
              .onClick(() => this.handleConfirmDelete())
          }
          .width('100%')
        }
        .width('100%')
        .padding({ left: 20, right: 20, top: 12, bottom: this.store.bottomSafeAreaVp + 16 })
        .borderRadius({ topLeft: LinenRadii.sheet, topRight: LinenRadii.sheet })
        .backgroundColor(LinenColors.surfaceLowest)
      }
    }
    .width('100%')
    .height('100%')
  }

  build() {
    Stack() {
      if (this.pageLevel === 'editRule') {
        this.ruleL3FormPage()
      } else if (this.pageLevel === 'editLlm') {
        this.llmL3FormPage()
      } else if (this.pageLevel === 'filters') {
        this.filtersL2Page()
      } else if (this.pageLevel === 'llm') {
        this.llmL2Page()
      } else if (this.pageLevel === 'labels') {
        this.labelsL2Page()
      } else if (this.pageLevel === 'about') {
        this.aboutL2Page()
      } else {
        this.overviewPage()
      }

      if (this.sheetMode.length > 0) {
        this.bottomSheetOverlay()
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor(LinenColors.background)
  }
}
