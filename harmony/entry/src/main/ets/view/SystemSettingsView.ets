import { LinenColors } from '../theme/LinenTheme';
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

const LABEL_COLOR_OPTIONS: LabelColorOption[] = [
  { label: '青碧', hex: '#2E6A4E', dotClass: 'bg-light-secondary' },
  { label: '琥珀', hex: '#B85B1C', dotClass: 'bg-amber-500' },
  { label: '赤陶', hex: '#903F00', dotClass: 'bg-light-primary' },
  { label: '翠绿', hex: '#346941', dotClass: 'bg-emerald-600' },
  { label: '丁香', hex: '#6E4B8A', dotClass: 'bg-purple-600' },
  { label: '靛蓝', hex: '#395C87', dotClass: 'bg-light-tertiary' }
];

@ComponentV2
export struct SystemSettingsView {
  private store: LinenStore = LinenStore.shared();
  private scroller: Scroller = new Scroller();
  @Event onOpenAccountPage: () => void = () => {
  };
  @Local activeNav: string = 'filters';
  @Local filterTab: string = 'rules';
  @Local blockInput: string = '';
  @Local mirrorUrl: string = '';
  @Local mirrorUrlEdited: boolean = false;
  @Local checking: boolean = false;
  @Local checkedOnce: boolean = false;
  @Local sectionOffsets: number[] = [0, 0, 0, 0, 0];

  // Native editor bottom-sheet modal: '', 'filter', 'label', 'llm', 'confirmDelete'
  @Local modalMode: string = '';
  @Local modalBusy: boolean = false;
  @Local confirmDeleteKind: string = '';
  @Local confirmDeleteId: string = '';
  @Local confirmDeleteName: string = '';

  // Label form state
  @Local labelEditId: string = '';
  @Local labelNameDraft: string = '';
  @Local labelColorIndex: number = 0;

  // Filter rule form state
  @Local ruleNameDraft: string = '';
  @Local ruleField: string = 'sender';
  @Local ruleKeywordDraft: string = '';
  @Local ruleActionMarkRead: boolean = false;
  @Local ruleActionStar: boolean = false;
  @Local ruleActionArchive: boolean = false;
  @Local ruleNotifyMuted: boolean = false;
  @Local ruleApplyExisting: boolean = true;

  // LLM profile form state
  @Local llmNameDraft: string = '';
  @Local llmBaseUrlDraft: string = 'https://api.openai.com/v1';
  @Local llmModelDraft: string = '';
  @Local llmApiKeyDraft: string = '';
  @Local llmApiFormat: string = 'openai';
  @Local llmSetActive: boolean = true;

  aboutToAppear(): void {
    this.mirrorUrl = this.store.settings.updateMirrorUrl;
    this.mirrorUrlEdited = false;
  }

  get displayedMirrorUrl(): string {
    return this.mirrorUrlEdited ? this.mirrorUrl : this.store.settings.updateMirrorUrl;
  }

  petShowToast(message: string): void {
    showLinenToast(this.getUIContext(), message, 1800);
  }

  jumpTo(index: number): void {
    const navIds: string[] = ['filters', 'labels', 'llm', 'prefs', 'about'];
    this.activeNav = navIds[index];
    const offset = this.sectionOffsets[index];
    this.scroller.scrollTo({ xOffset: 0, yOffset: offset > 8 ? offset - 8 : 0 });
  }

  closeModal(): void {
    this.modalMode = '';
    this.modalBusy = false;
    this.llmApiKeyDraft = '';
    this.confirmDeleteKind = '';
    this.confirmDeleteId = '';
    this.confirmDeleteName = '';
  }

  openConfirmDelete(kind: string, id: string, displayName: string): void {
    this.confirmDeleteKind = kind;
    this.confirmDeleteId = id;
    this.confirmDeleteName = displayName;
    this.modalMode = 'confirmDelete';
  }

  handleConfirmDelete(): void {
    const kind: string = this.confirmDeleteKind;
    const targetId: string = this.confirmDeleteId;
    const targetName: string = this.confirmDeleteName;
    this.closeModal();
    if (kind === 'rule' && targetId.length > 0) {
      this.removeRule(targetId);
    } else if (kind === 'llm' && targetId.length > 0) {
      this.store.deleteLlmProfile(targetId);
      this.petShowToast(`已移除模型 ${targetName}`);
    }
  }

  openNewLabelModal(): void {
    this.labelEditId = '';
    this.labelNameDraft = '';
    this.labelColorIndex = 0;
    this.modalMode = 'label';
  }

  openEditLabelModal(label: LabelItem): void {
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
    this.modalMode = 'label';
  }

  handleSaveLabel(): void {
    if (this.modalBusy) {
      return;
    }
    const cleanName: string = this.labelNameDraft.trim();
    if (cleanName.length === 0) {
      this.petShowToast('请输入标签名称');
      return;
    }
    const chosen: LabelColorOption = LABEL_COLOR_OPTIONS[this.labelColorIndex] ?? LABEL_COLOR_OPTIONS[0];
    this.modalBusy = true;
    this.store.saveLabelNative(this.labelEditId, cleanName, chosen.hex, chosen.dotClass).then(() => {
      const isEdit: boolean = this.labelEditId.length > 0;
      this.closeModal();
      this.petShowToast(isEdit ? '标签已更新' : '新标签已创建');
    }).catch((err: Object) => {
      this.modalBusy = false;
      this.petShowToast(extractErrorMessage(err, '保存标签失败'));
    });
  }

  openNewFilterModal(): void {
    this.ruleNameDraft = '';
    this.ruleField = 'sender';
    this.ruleKeywordDraft = '';
    this.ruleActionMarkRead = false;
    this.ruleActionStar = false;
    this.ruleActionArchive = false;
    this.ruleNotifyMuted = false;
    this.ruleApplyExisting = true;
    this.modalMode = 'filter';
  }

  handleSaveFilterRule(): void {
    if (this.modalBusy) {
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
    const fieldLabel: string = this.ruleField === 'sender'
      ? '发件人'
      : (this.ruleField === 'subject' ? '主题' : '正文');
    // Match crates/linenmail-core/src/db.rs email_matches_rule Chinese field/op enum contract
    const condItem: FilterConditionDto = {
      field: fieldLabel,
      op: '包含',
      value: cleanKeyword
    };
    const actionParts: string[] = [];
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
    const ruleDto: FilterRuleItemDto = {
      id: `rule-${Date.now()}`,
      name: cleanName,
      condition: `${fieldLabel}包含「${cleanKeyword}」`,
      action: actionParts.length > 0 ? actionParts.join(' · ') : '跟随默认提醒',
      hits: 0,
      enabled: true,
      logic: 'AND',
      conditions: [condItem],
      hasAttachment: false,
      actionTag: null,
      actionFolder: null,
      actionFolderName: null,
      actionArchive: this.ruleActionArchive,
      actionMarkRead: this.ruleActionMarkRead,
      actionStar: this.ruleActionStar,
      notifyEnabled: this.ruleNotifyMuted ? false : true,
      notifyColor: null,
      notifyStyle: null
    };

    this.modalBusy = true;
    this.store.saveFilterRuleNative(ruleDto, this.ruleApplyExisting).then((hits: number) => {
      this.closeModal();
      this.petShowToast(this.ruleApplyExisting && hits > 0
        ? `规则已保存 · 历史命中 ${hits} 封`
        : '过滤规则已保存');
    }).catch((err: Object) => {
      this.modalBusy = false;
      this.petShowToast(extractErrorMessage(err, '保存过滤规则失败'));
    });
  }

  openNewLlmModal(): void {
    this.llmNameDraft = '';
    this.llmBaseUrlDraft = 'https://api.openai.com/v1';
    this.llmModelDraft = '';
    this.llmApiKeyDraft = '';
    this.llmApiFormat = 'openai';
    this.llmSetActive = true;
    this.modalMode = 'llm';
  }

  handleSaveLlmProfile(): void {
    if (this.modalBusy) {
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
    const dto: LlmProfileDto = {
      id: `llm-${Date.now()}`,
      name: cleanName,
      baseUrl: cleanUrl,
      apiKey: cleanKey,
      hasApiKey: cleanKey.length > 0,
      model: cleanModel,
      temperature: 0.3,
      active: this.llmSetActive,
      apiFormat: this.llmApiFormat,
      enableTranslate: true,
      enablePolish: true
    };
    this.modalBusy = true;
    this.store.saveLlmProfileNative(dto).then(() => {
      this.closeModal();
      this.petShowToast('AI 大模型配置已加密保存');
    }).catch((err: Object) => {
      this.modalBusy = false;
      this.petShowToast(extractErrorMessage(err, '保存 AI 模型配置失败'));
    });
  }

  removeRule(ruleId: string): void {
    this.store.deleteFilterRule(ruleId);
    this.petShowToast('规则已删除');
  }

  runRuleNow(rule: FilterRuleItem): void {
    this.store.runFilterRuleNative(rule.id).then((matched: number) => {
      this.petShowToast(`「${rule.ruleName}」已执行 · 命中 ${matched} 封邮件`);
    }).catch((err: Object) => {
      this.petShowToast(extractErrorMessage(err, '执行过滤规则失败'));
    });
  }

  removeLabel(labelId: string): void {
    this.store.deleteLabel(labelId);
    this.petShowToast('标签已删除');
  }

  addBlockedItem(): void {
    const value = this.blockInput.trim();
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

  syncFreqLabel(value: string): string {
    return value === '实时推送' ? '切回前台自动' : value;
  }

  @Builder
  cardHeading(title: string, trailing: string, actionLabel: string, onAction: () => void) {
    Column({ space: 6 }) {
      Row({ space: 8 }) {
        Text(title)
          .fontSize(16)
          .fontWeight(FontWeight.Bold)
          .fontColor(LinenColors.onSurface)
          .maxLines(2)
          .layoutWeight(1)
        if (trailing.length > 0) {
          Text(trailing)
            .fontSize(10.5)
            .fontColor(LinenColors.onSurfaceVariant)
        }
      }
      .width('100%')
      .alignItems(VerticalAlign.Top)

      if (actionLabel.length > 0) {
        Row() {
          Blank()
          Row({ space: 3 }) {
            LinenIcon({ iconName: 'plus', iconSize: 14, iconColor: LinenColors.primary })
            Text(actionLabel)
              .fontSize(12)
              .fontColor(LinenColors.primary)
          }
          .padding({ left: 8, right: 10, top: 4, bottom: 4 })
          .borderRadius(12)
          .backgroundColor(LinenColors.surfaceLow)
          .onClick(onAction)
        }
        .width('100%')
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  cardDescription(text: string) {
    Text(text)
      .fontSize(11.5)
      .lineHeight(17)
      .fontColor(LinenColors.onSurfaceVariant)
      .width('100%')
  }

  @Builder
  navRow(index: number, navKey: string, iconName: string, label: string, count: string) {
    Row({ space: 10 }) {
      LinenIcon({
        iconName: iconName,
        iconSize: 18,
        iconColor: this.activeNav === navKey ? LinenColors.primary : LinenColors.onSurfaceVariant
      })
      Text(label)
        .fontSize(13)
        .fontWeight(this.activeNav === navKey ? FontWeight.Medium : FontWeight.Normal)
        .fontColor(this.activeNav === navKey ? LinenColors.primary : LinenColors.onSurface)
        .layoutWeight(1)
      if (count.length > 0) {
        Text(count)
          .fontSize(10.5)
          .fontColor(LinenColors.onSurfaceVariant)
      }
      LinenIcon({ iconName: 'chevronRight', iconSize: 15, iconColor: LinenColors.outline })
    }
    .width('100%')
    .height(38)
    .padding({ left: 8, right: 6 })
    .borderRadius(9)
    .backgroundColor(this.activeNav === navKey ? LinenColors.surfaceLow : Color.Transparent)
    .onClick(() => this.jumpTo(index))
  }

  @Builder
  switchTrack(value: boolean) {
    Stack({ alignContent: Alignment.Start }) {
      Row() {
      }
      .width(40)
      .height(23)
      .borderRadius(12)
      .backgroundColor(value ? LinenColors.primary : LinenColors.surfaceHigh)

      Row() {
      }
      .width(17)
      .height(17)
      .borderRadius(9)
      .backgroundColor(LinenColors.surfaceLowest)
      .margin({ left: value ? 20 : 3 })
    }
    .width(40)
    .height(23)
  }

  @Builder
  toggleRow(title: string, subtitle: string, value: boolean, onToggle: (next: boolean) => void) {
    Row({ space: 12 }) {
      Column({ space: 3 }) {
        Text(title)
          .fontSize(14)
          .fontWeight(FontWeight.Medium)
          .fontColor(LinenColors.onSurface)
        Text(subtitle)
          .fontSize(11.5)
          .lineHeight(16)
          .fontColor(LinenColors.onSurfaceVariant)
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)

      this.switchTrack(value)
    }
    .width('100%')
    .onClick(() => onToggle(!value))
  }

  @Builder
  chipButton(label: string, selected: boolean, onTap: () => void) {
    Text(label)
      .fontSize(12)
      .fontWeight(selected ? FontWeight.Bold : FontWeight.Normal)
      .fontColor(selected ? LinenColors.onPrimary : LinenColors.onSurfaceVariant)
      .padding({ left: 11, right: 11, top: 6, bottom: 6 })
      .borderRadius(13)
      .backgroundColor(selected ? LinenColors.primary : LinenColors.surfaceLow)
      .margin({ right: 6, bottom: 6 })
      .onClick(onTap)
  }

  @Builder
  ruleCard(rule: FilterRuleItem) {
    Column({ space: 6 }) {
      Row({ space: 6 }) {
        Text(rule.ruleName)
          .fontSize(14)
          .fontWeight(FontWeight.Medium)
          .fontColor(LinenColors.onSurface)
          .layoutWeight(1)
        Text(`已命中 ${rule.hits} 封`)
          .fontSize(10)
          .fontColor(LinenColors.onSurfaceVariant)
      }
      .width('100%')

      Text(`条件：${rule.condition}`)
        .fontSize(11.5)
        .lineHeight(16)
        .fontColor(LinenColors.onSurfaceVariant)
        .width('100%')
      Text(`动作：${rule.actionText}`)
        .fontSize(11.5)
        .lineHeight(16)
        .fontColor(LinenColors.onSurfaceVariant)
        .width('100%')

      if (!rule.notifyEnabled) {
        Row({ space: 4 }) {
          LinenIcon({ iconName: 'bellOff', iconSize: 12, iconColor: LinenColors.onSurfaceVariant })
          Text('静默免打扰')
            .fontSize(10)
            .fontColor(LinenColors.onSurfaceVariant)
        }
        .padding({ left: 7, right: 8, top: 3, bottom: 3 })
        .borderRadius(9)
        .backgroundColor(LinenColors.surfaceHigh)
      }

      Row({ space: 8 }) {
        Row({ space: 3 }) {
          LinenIcon({ iconName: 'play', iconSize: 12, iconColor: LinenColors.primary })
          Text('立即生效')
            .fontSize(11.5)
            .fontColor(LinenColors.primary)
        }
        .padding({ left: 8, right: 9, top: 4, bottom: 4 })
        .borderRadius(10)
        .backgroundColor(LinenColors.surfaceLow)
        .onClick(() => this.runRuleNow(rule))

        Blank()
        LinenIcon({ iconName: 'trash', iconSize: 16, iconColor: LinenColors.onSurfaceVariant })
          .onClick(() => this.openConfirmDelete('rule', rule.id, rule.ruleName))
        Row() {
          this.switchTrack(rule.enabled)
        }
        .onClick(() => {
          this.store.toggleFilter(rule.id);
        })
      }
      .width('100%')
    }
    .width('100%')
    .padding(12)
    .borderRadius(12)
    .backgroundColor(LinenColors.surfaceLow)
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  labelRow(label: LabelItem) {
    Row({ space: 8 }) {
      Row() {
      }
      .width(10)
      .height(10)
      .borderRadius(3)
      .backgroundColor(label.color)

      Column({ space: 2 }) {
        Row({ space: 5 }) {
          Text(label.labelName)
            .fontSize(13.5)
            .fontColor(LinenColors.onSurface)
          Text(`· ${label.count} 封邮件`)
            .fontSize(10.5)
            .fontColor(LinenColors.onSurfaceVariant)
        }
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)

      LinenIcon({ iconName: 'pencil', iconSize: 15, iconColor: LinenColors.onSurfaceVariant })
        .onClick(() => this.openEditLabelModal(label))
      LinenIcon({ iconName: 'trash', iconSize: 15, iconColor: LinenColors.onSurfaceVariant })
        .onClick(() => this.removeLabel(label.id))
    }
    .width('100%')
    .height(40)
  }

  @Builder
  modelRow(profile: LlmProfileItem) {
    Column({ space: 6 }) {
      Row({ space: 5 }) {
        Text(profile.profileName)
          .fontSize(13.5)
          .fontWeight(FontWeight.Medium)
          .fontColor(LinenColors.onSurface)
        Text(profile.active ? '· 当前启用' : '')
          .fontSize(10)
          .fontColor(LinenColors.secondary)
        Blank()
        if (!profile.active) {
          Text('启用此模型')
            .fontSize(11)
            .fontColor(LinenColors.primary)
            .onClick(() => {
              this.store.setActiveLlm(profile.id);
              this.petShowToast(`已启用 ${profile.profileName}`);
            })
        }
        Text(profile.apiFormat === 'anthropic' ? 'Claude 协议' : 'OpenAI 协议')
          .fontSize(9.5)
          .fontColor(LinenColors.onSurfaceVariant)
      }
      .width('100%')

      Text(`${profile.baseUrl} · ${profile.model}`)
        .fontSize(10.5)
        .fontColor(LinenColors.onSurfaceVariant)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .width('100%')

      Row({ space: 10 }) {
        Blank()
        LinenIcon({ iconName: 'trash', iconSize: 15, iconColor: LinenColors.onSurfaceVariant })
          .onClick(() => this.openConfirmDelete('llm', profile.id, profile.profileName))
      }
      .width('100%')
    }
    .width('100%')
    .padding(11)
    .borderRadius(12)
    .backgroundColor(LinenColors.surfaceLow)
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  modalSheetOverlay() {
    Column() {
      Blank()
        .width('100%')
        .layoutWeight(1)
        .backgroundColor('rgba(35,25,20,0.42)')
        .onClick(() => {
          if (!this.modalBusy) {
            this.closeModal();
          }
        })

      Column({ space: 10 }) {
        Row() {
          Rect({ width: 36, height: 4 })
            .radius(2)
            .fill(LinenColors.outlineVariant)
        }
        .width('100%')
        .justifyContent(FlexAlign.Center)
        .padding({ top: 4, bottom: 2 })

        if (this.modalMode === 'label') {
          Text(this.labelEditId.length > 0 ? '编辑个人标签' : '新建个人标签')
            .fontSize(15)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
            .width('100%')

          TextInput({ text: this.labelNameDraft, placeholder: '输入标签名称，如：重要合同' })
            .fontSize(13.5)
            .height(42)
            .borderRadius(12)
            .backgroundColor(LinenColors.surfaceLow)
            .padding({ left: 12, right: 12 })
            .width('100%')
            .onChange((v: string) => {
              this.labelNameDraft = v;
            })

          Flex({ wrap: FlexWrap.Wrap }) {
            ForEach(LABEL_COLOR_OPTIONS, (opt: LabelColorOption, idx: number) => {
              Row({ space: 4 }) {
                Row() {
                }
                .width(10)
                .height(10)
                .borderRadius(5)
                .backgroundColor(opt.hex)
                Text(opt.label)
                  .fontSize(11.5)
                  .fontColor(this.labelColorIndex === idx ? LinenColors.onPrimary : LinenColors.onSurface)
              }
              .padding({ left: 9, right: 10, top: 6, bottom: 6 })
              .borderRadius(12)
              .backgroundColor(this.labelColorIndex === idx ? LinenColors.primary : LinenColors.surfaceLow)
              .margin({ right: 6, bottom: 6 })
              .onClick(() => {
                this.labelColorIndex = idx;
              })
            }, (opt: LabelColorOption): string => opt.dotClass)
          }
          .width('100%')

          Row({ space: 8 }) {
            Text('取消')
              .fontSize(13)
              .fontColor(LinenColors.onSurfaceVariant)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(40)
              .borderRadius(20)
              .backgroundColor(LinenColors.surfaceLow)
              .onClick(() => this.closeModal())
            Text(this.modalBusy ? '保存中...' : '保存标签')
              .fontSize(13)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onPrimary)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(40)
              .borderRadius(20)
              .backgroundColor(LinenColors.primary)
              .onClick(() => this.handleSaveLabel())
          }
          .width('100%')
        } else if (this.modalMode === 'filter') {
          Text('新建自动过滤规则')
            .fontSize(15)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
            .width('100%')

          TextInput({ text: this.ruleNameDraft, placeholder: '规则名称，如：账单自动归档' })
            .fontSize(13)
            .height(40)
            .borderRadius(12)
            .backgroundColor(LinenColors.surfaceLow)
            .padding({ left: 12, right: 12 })
            .width('100%')
            .onChange((v: string) => {
              this.ruleNameDraft = v;
            })

          Flex({ wrap: FlexWrap.Wrap }) {
            this.chipButton('发件人包含', this.ruleField === 'sender', () => {
              this.ruleField = 'sender';
            })
            this.chipButton('主题包含', this.ruleField === 'subject', () => {
              this.ruleField = 'subject';
            })
            this.chipButton('正文包含', this.ruleField === 'body', () => {
              this.ruleField = 'body';
            })
          }
          .width('100%')

          TextInput({ text: this.ruleKeywordDraft, placeholder: '匹配关键词或域名，如：@billing.com' })
            .fontSize(13)
            .height(40)
            .borderRadius(12)
            .backgroundColor(LinenColors.surfaceLow)
            .padding({ left: 12, right: 12 })
            .width('100%')
            .onChange((v: string) => {
              this.ruleKeywordDraft = v;
            })

          Flex({ wrap: FlexWrap.Wrap }) {
            this.chipButton('标为已读', this.ruleActionMarkRead, () => {
              this.ruleActionMarkRead = !this.ruleActionMarkRead;
            })
            this.chipButton('自动加星', this.ruleActionStar, () => {
              this.ruleActionStar = !this.ruleActionStar;
            })
            this.chipButton('自动归档', this.ruleActionArchive, () => {
              this.ruleActionArchive = !this.ruleActionArchive;
            })
            this.chipButton('静默免打扰', this.ruleNotifyMuted, () => {
              this.ruleNotifyMuted = !this.ruleNotifyMuted;
            })
          }
          .width('100%')

          this.toggleRow('立即对历史邮件生效', '保存后扫描当前本地邮件并应用上述动作',
            this.ruleApplyExisting, (next: boolean) => {
              this.ruleApplyExisting = next;
            })

          Row({ space: 8 }) {
            Text('取消')
              .fontSize(13)
              .fontColor(LinenColors.onSurfaceVariant)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(40)
              .borderRadius(20)
              .backgroundColor(LinenColors.surfaceLow)
              .onClick(() => this.closeModal())
            Text(this.modalBusy ? '保存中...' : '保存规则')
              .fontSize(13)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onPrimary)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(40)
              .borderRadius(20)
              .backgroundColor(LinenColors.primary)
              .onClick(() => this.handleSaveFilterRule())
          }
          .width('100%')
        } else if (this.modalMode === 'llm') {
          Text('添加自定义 AI 大模型')
            .fontSize(15)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
            .width('100%')

          Flex({ wrap: FlexWrap.Wrap }) {
            this.chipButton('OpenAI 兼容协议', this.llmApiFormat === 'openai', () => {
              this.llmApiFormat = 'openai';
            })
            this.chipButton('Claude (Anthropic) 协议', this.llmApiFormat === 'anthropic', () => {
              this.llmApiFormat = 'anthropic';
            })
          }
          .width('100%')

          TextInput({ text: this.llmNameDraft, placeholder: '配置名称，如：DeepSeek / Claude' })
            .fontSize(13)
            .height(40)
            .borderRadius(12)
            .backgroundColor(LinenColors.surfaceLow)
            .padding({ left: 12, right: 12 })
            .width('100%')
            .onChange((v: string) => {
              this.llmNameDraft = v;
            })

          TextInput({ text: this.llmBaseUrlDraft, placeholder: '接口 Base URL，如 https://api.openai.com/v1' })
            .fontSize(12.5)
            .height(40)
            .borderRadius(12)
            .backgroundColor(LinenColors.surfaceLow)
            .padding({ left: 12, right: 12 })
            .width('100%')
            .onChange((v: string) => {
              this.llmBaseUrlDraft = v;
            })

          TextInput({ text: this.llmModelDraft, placeholder: '模型 ID，如 gpt-4o-mini / deepseek-chat' })
            .fontSize(12.5)
            .height(40)
            .borderRadius(12)
            .backgroundColor(LinenColors.surfaceLow)
            .padding({ left: 12, right: 12 })
            .width('100%')
            .onChange((v: string) => {
              this.llmModelDraft = v;
            })

          TextInput({ text: this.llmApiKeyDraft, placeholder: 'API Key（仅在 Rust 本地加密存储）' })
            .type(InputType.Password)
            .fontSize(12.5)
            .height(40)
            .borderRadius(12)
            .backgroundColor(LinenColors.surfaceLow)
            .padding({ left: 12, right: 12 })
            .width('100%')
            .onChange((v: string) => {
              this.llmApiKeyDraft = v;
            })

          this.toggleRow('保存后立即启用此模型', '用于邮件翻译、3 行摘要提炼与写信 AI 润色',
            this.llmSetActive, (next: boolean) => {
              this.llmSetActive = next;
            })

          Row({ space: 8 }) {
            Text('取消')
              .fontSize(13)
              .fontColor(LinenColors.onSurfaceVariant)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(40)
              .borderRadius(20)
              .backgroundColor(LinenColors.surfaceLow)
              .onClick(() => this.closeModal())
            Text(this.modalBusy ? '加密保存中...' : '保存模型')
              .fontSize(13)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onPrimary)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(40)
              .borderRadius(20)
              .backgroundColor(LinenColors.primary)
              .onClick(() => this.handleSaveLlmProfile())
          }
          .width('100%')
        } else if (this.modalMode === 'confirmDelete') {
          Text(this.confirmDeleteKind === 'llm' ? '确认移除 AI 大模型配置？' : '确认删除自动过滤规则？')
            .fontSize(15)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
            .width('100%')
          Text(`将永久移除「${this.confirmDeleteName}」，此操作不可撤销。`)
            .fontSize(12)
            .lineHeight(18)
            .fontColor(LinenColors.onSurfaceVariant)
            .width('100%')
          Row({ space: 8 }) {
            Text('取消')
              .fontSize(13)
              .fontColor(LinenColors.onSurfaceVariant)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(40)
              .borderRadius(20)
              .backgroundColor(LinenColors.surfaceLow)
              .onClick(() => this.closeModal())
            Text('确认删除')
              .fontSize(13)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onPrimary)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(40)
              .borderRadius(20)
              .backgroundColor(LinenColors.error)
              .onClick(() => this.handleConfirmDelete())
          }
          .width('100%')
        }
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 8, bottom: 26 })
      .backgroundColor(LinenColors.surfaceLowest)
      .borderRadius({ topLeft: 26, topRight: 26 })
    }
    .width('100%')
    .height('100%')
  }

  build() {
    Stack({ alignContent: Alignment.BottomEnd }) {
      Column() {
        Row({ space: 6 }) {
          LinenIcon({ iconName: 'slidersFilled', iconSize: 20, iconColor: LinenColors.primary })
          Text('系统设置')
            .fontSize(19)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
            .layoutWeight(1)
          LinenIcon({ iconName: 'check', iconSize: 15, iconColor: LinenColors.secondary })
          Text('更改自动生效')
            .fontSize(11.5)
            .fontColor(LinenColors.secondary)
        }
        .width('100%')
        .height(44)
        .padding({ left: 14, right: 14 })
        .margin({ top: 4, bottom: 4 })

        Scroll(this.scroller) {
          Column({ space: 12 }) {

            Column({ space: 2 }) {
              this.navRow(0, 'filters', 'funnel', '过滤与拦截', `${this.store.filters.length}`)
              this.navRow(1, 'labels', 'tag', '个人标签', `${this.store.labels.length}`)
              this.navRow(2, 'llm', 'sparkle', 'AI 大模型配置', '')
              this.navRow(3, 'prefs', 'sliders', '偏好、通知与同步', '')
              this.navRow(4, 'about', 'cloud', '软件更新与关于', '')
            }
            .width('100%')
            .padding(8)
            .borderRadius(14)
            .backgroundColor(LinenColors.surfaceLowest)

            Column({ space: 10 }) {
              this.cardHeading('过滤与拦截', `${this.store.filters.length} 条规则`, '新建规则', () => this.openNewFilterModal())
              this.cardDescription(this.filterTab === 'rules'
                ? '新邮件到达时自动按发件人、主题、正文或附件条件匹配，并自动放入指定文件夹、添加标签、标记已读、加星或静默归档。'
                : '来自黑名单邮箱或域名的信件将直接移入废纸篓，不触发任何通知提醒。')

              Row({ space: 8 }) {
                this.chipButton(`自动过滤规则 (${this.store.filters.length})`, this.filterTab === 'rules', () => {
                  this.filterTab = 'rules';
                })
                this.chipButton(`发件人黑名单 (${this.store.settings.blocklist.length})`, this.filterTab === 'blocklist', () => {
                  this.filterTab = 'blocklist';
                })
              }
              .width('100%')

              if (this.filterTab === 'rules') {
                if (this.store.filters.length === 0) {
                  Text('暂无自动过滤规则，点击右上角「新建规则」开始自动整理收件箱')
                    .fontSize(12)
                    .lineHeight(18)
                    .fontColor(LinenColors.outline)
                    .width('100%')
                    .padding(12)
                    .borderRadius(12)
                    .backgroundColor(LinenColors.surfaceLow)
                } else {
                  ForEach(this.store.filters, (rule: FilterRuleItem) => {
                    this.ruleCard(rule)
                  }, (rule: FilterRuleItem): string => rule.id)
                }
              } else {
                Flex({ wrap: FlexWrap.Wrap }) {
                  ForEach(this.store.settings.blocklist, (item: string) => {
                    Row({ space: 4 }) {
                      Text(item)
                        .fontSize(11)
                        .fontColor(LinenColors.onSurface)
                      LinenIcon({ iconName: 'close', iconSize: 11, iconColor: LinenColors.onSurfaceVariant })
                    }
                    .padding({ left: 8, right: 5, top: 4, bottom: 4 })
                    .borderRadius(11)
                    .backgroundColor(LinenColors.surfaceLow)
                    .margin({ right: 6, bottom: 6 })
                    .onClick(() => this.removeBlockedItem(item))
                  }, (item: string): string => item)
                }
                .width('100%')

                Row({ space: 8 }) {
                  TextInput({ text: this.blockInput, placeholder: '输入要拦截的邮箱地址或 @域名...' })
                    .fontSize(12)
                    .height(36)
                    .borderRadius(10)
                    .backgroundColor(LinenColors.surfaceLow)
                    .layoutWeight(1)
                    .onChange((value: string) => {
                      this.blockInput = value;
                    })
                  Text('加入黑名单')
                    .fontSize(11.5)
                    .fontColor(LinenColors.onPrimary)
                    .padding({ left: 10, right: 10, top: 6, bottom: 6 })
                    .borderRadius(11)
                    .backgroundColor(LinenColors.primary)
                    .onClick(() => this.addBlockedItem())
                }
                .width('100%')
              }
            }
            .width('100%')
            .padding(14)
            .borderRadius(14)
            .backgroundColor(LinenColors.surfaceLowest)
            .alignItems(HorizontalAlign.Start)
            .onAreaChange((_oldArea: Area, newArea: Area) => {
              this.sectionOffsets[0] = Number(newArea.position.y);
            })

            Column({ space: 8 }) {
              this.cardHeading('个人标签', `共 ${this.store.labels.length} 个`, '新建标签', () => this.openNewLabelModal())
              this.cardDescription('统一管理邮件个人标签与颜色。可在邮件详情操作菜单中为邮件贴标签，也可在自动过滤规则中选择使用。')
              if (this.store.labels.length === 0) {
                Text('暂无个人标签，点击右上角「新建标签」为重点邮件建立专属色彩分类')
                  .fontSize(12)
                  .lineHeight(18)
                  .fontColor(LinenColors.outline)
                  .width('100%')
                  .padding(12)
                  .borderRadius(12)
                  .backgroundColor(LinenColors.surfaceLow)
              } else {
                Column() {
                  ForEach(this.store.labels, (label: LabelItem) => {
                    this.labelRow(label)
                  }, (label: LabelItem): string => label.id)
                }
                .width('100%')
              }
            }
            .width('100%')
            .padding(14)
            .borderRadius(14)
            .backgroundColor(LinenColors.surfaceLowest)
            .alignItems(HorizontalAlign.Start)
            .onAreaChange((_oldArea: Area, newArea: Area) => {
              this.sectionOffsets[1] = Number(newArea.position.y);
            })

            Column({ space: 8 }) {
              this.cardHeading('邮件翻译与 AI 大模型配置', 'OpenAI / Claude 兼容', '添加自定义模型', () => this.openNewLlmModal())
              this.cardDescription('支持接入自定义 OpenAI 兼容或 Claude (Anthropic) 网关，用于整封邮件翻译（结果自动本地缓存）、3 行摘要提炼与写信一键美化。')

              Column({ space: 6 }) {
                Text('默认翻译目标语言')
                  .fontSize(13.5)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onSurface)
                Text('选择「自动识别」时，外文邮件自动译为简体中文，中文邮件自动译为 English')
                  .fontSize(11)
                  .lineHeight(16)
                  .fontColor(LinenColors.onSurfaceVariant)
                Flex({ wrap: FlexWrap.Wrap }) {
                  this.chipButton('自动识别', this.store.settings.translationTargetLang === 'auto', () => {
                    this.store.settings.translationTargetLang = 'auto';
                    this.store.persistSettings();
                  })
                  this.chipButton('简体中文', this.store.settings.translationTargetLang === 'zh', () => {
                    this.store.settings.translationTargetLang = 'zh';
                    this.store.persistSettings();
                  })
                  this.chipButton('English', this.store.settings.translationTargetLang === 'en', () => {
                    this.store.settings.translationTargetLang = 'en';
                    this.store.persistSettings();
                  })
                  this.chipButton('日本語', this.store.settings.translationTargetLang === 'ja', () => {
                    this.store.settings.translationTargetLang = 'ja';
                    this.store.persistSettings();
                  })
                }
                .width('100%')
              }
              .alignItems(HorizontalAlign.Start)
              .width('100%')

              Divider().strokeWidth(0.5).color(LinenColors.outlineVariant).opacity(0.6)

              if (this.store.llmProfiles.length === 0) {
                Text('尚未配置 AI 大模型，点击右上角「添加自定义模型」或通过加密备份导入桌面端配置')
                  .fontSize(12)
                  .lineHeight(18)
                  .fontColor(LinenColors.outline)
                  .width('100%')
                  .padding(12)
                  .borderRadius(12)
                  .backgroundColor(LinenColors.surfaceLow)
              } else {
                ForEach(this.store.llmProfiles, (profile: LlmProfileItem) => {
                  this.modelRow(profile)
                }, (profile: LlmProfileItem): string => profile.id)
              }
            }
            .width('100%')
            .padding(14)
            .borderRadius(14)
            .backgroundColor(LinenColors.surfaceLowest)
            .alignItems(HorizontalAlign.Start)
            .onAreaChange((_oldArea: Area, newArea: Area) => {
              this.sectionOffsets[2] = Number(newArea.position.y);
            })

            Column({ space: 12 }) {
              Text('偏好、通知与同步')
                .fontSize(16)
                .fontWeight(FontWeight.Bold)
                .fontColor(LinenColors.onSurface)

              this.toggleRow('会话串阅读模式', '将同一回复往来的收件与已发送邮件归并为对话时间线，可随时切换回单封列表',
                this.store.profile.conversationThreading, (next: boolean) => {
                  this.store.profile.conversationThreading = next;
                  this.store.persistProfile();
                })

              Divider().strokeWidth(0.5).color(LinenColors.outlineVariant).opacity(0.6)

              this.toggleRow('发信后允许 5 秒撤回', '点击发送后预留 5 秒取消窗口，关闭后将立即发出',
                this.store.profile.undoSeconds > 0, (next: boolean) => {
                  this.store.profile.undoSeconds = next ? 5 : 0;
                  this.store.persistProfile();
                  this.petShowToast(next ? '已开启 5 秒撤回' : '已关闭 5 秒撤回');
                })

              Divider().strokeWidth(0.5).color(LinenColors.outlineVariant).opacity(0.6)

              Column({ space: 6 }) {
                Text('收件同步频率')
                  .fontSize(14)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onSurface)
                Text('应用切回前台时自动增量同步新邮件；也可按需设置应用内定时刷新频率或手动同步')
                  .fontSize(11.5)
                  .lineHeight(16)
                  .fontColor(LinenColors.onSurfaceVariant)
                Flex({ wrap: FlexWrap.Wrap }) {
                  ForEach(['实时推送', '每 5 分钟', '每 15 分钟', '手动'], (option: string) => {
                    this.chipButton(this.syncFreqLabel(option), this.store.settings.syncFrequency === option, () => {
                      this.store.settings.syncFrequency = option;
                      this.store.persistSettings();
                      this.petShowToast(`同步频率已切换为「${this.syncFreqLabel(option)}」`);
                    })
                  }, (option: string): string => option)
                }
                .width('100%')
              }
              .alignItems(HorizontalAlign.Start)
              .width('100%')

              Divider().strokeWidth(0.5).color(LinenColors.outlineVariant).opacity(0.6)

              this.toggleRow('新邮件系统通知', '收到未读新邮件时通过鸿蒙系统通知栏提醒，可在下方开启夜间免打扰',
                this.store.settings.desktopNotifications, (next: boolean) => {
                  this.handleToggleNotifications(next);
                })

              Row({ space: 10 }) {
                LinenIcon({
                  iconName: 'clock',
                  iconSize: 18,
                  iconColor: this.store.settings.quietNightMode ? LinenColors.primary : LinenColors.onSurfaceVariant
                })
                Column({ space: 2 }) {
                  Text('夜间静默免打扰（21:00–08:00）')
                    .fontSize(12.5)
                    .fontColor(LinenColors.onSurface)
                  Text(this.store.settings.quietNightMode
                    ? '已开启：每日 21:00 至次日 08:00 暂停系统通知，仅静默收信'
                    : '每日 21:00 至次日 08:00 暂停新邮件系统通知提醒')
                    .fontSize(11)
                    .lineHeight(15)
                    .fontColor(LinenColors.onSurfaceVariant)
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)
                this.switchTrack(this.store.settings.quietNightMode)
              }
              .width('100%')
              .padding(10)
              .borderRadius(12)
              .backgroundColor(LinenColors.surfaceLow)
              .onClick(() => {
                this.store.settings.quietNightMode = !this.store.settings.quietNightMode;
                this.store.persistProfile();
                this.store.persistSettings();
              })

              Divider().strokeWidth(0.5).color(LinenColors.outlineVariant).opacity(0.6)

              Row({ space: 10 }) {
                Column({ space: 3 }) {
                  Text('本地附件离线缓存与 SQLite 数据库')
                    .fontSize(14)
                    .fontWeight(FontWeight.Medium)
                    .fontColor(LinenColors.onSurface)
                  Text(this.store.settings.cacheText)
                    .fontSize(11.5)
                    .fontColor(LinenColors.onSurfaceVariant)
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)

                Text('清理本地缓存')
                  .fontSize(11.5)
                  .fontColor(LinenColors.onSurface)
                  .padding({ left: 10, right: 10, top: 6, bottom: 6 })
                  .borderRadius(11)
                  .backgroundColor(LinenColors.surfaceLow)
                  .onClick(() => this.handleClearCache())
              }
              .width('100%')
            }
            .width('100%')
            .padding(14)
            .borderRadius(14)
            .backgroundColor(LinenColors.surfaceLowest)
            .alignItems(HorizontalAlign.Start)
            .onAreaChange((_oldArea: Area, newArea: Area) => {
              this.sectionOffsets[3] = Number(newArea.position.y);
            })

            Column({ space: 10 }) {
              Row({ space: 6 }) {
                Text('软件更新与关于')
                  .fontSize(16)
                  .fontWeight(FontWeight.Bold)
                  .fontColor(LinenColors.onSurface)
                  .layoutWeight(1)
                Text(`v${this.store.settings.appVersion}`)
                  .fontSize(10.5)
                  .fontColor(LinenColors.onSurface)
                  .padding({ left: 6, right: 6, top: 2, bottom: 2 })
                  .borderRadius(6)
                  .backgroundColor(LinenColors.surfaceHigh)
              }
              .width('100%')

              this.cardDescription('素笺 LinenMail · HarmonyOS NEXT 原生鸿蒙版。共享纯 Rust 加密与 IMAP/SMTP 内核，支持通过系统文件选择器或剪贴板导出与恢复跨端互通的 .linenbackup 加密配置备份。')

              Text(this.checking ? '正在检查...' : '检查当前内核状态')
                .fontSize(12)
                .fontColor(LinenColors.onPrimary)
                .textAlign(TextAlign.Center)
                .width('100%')
                .padding({ top: 8, bottom: 8 })
                .borderRadius(12)
                .backgroundColor(LinenColors.primary)
                .onClick(() => {
                  this.checkedOnce = true;
                  this.petShowToast(this.store.nativeReady
                    ? `Rust 原生引擎 v${this.store.engineVersion} 运行正常`
                    : '当前为示例预览模式');
                })

              this.toggleRow('自动静默检查更新',
                '启动后定期检查新版本发布状态',
                this.store.settings.autoCheckUpdates, (next: boolean) => {
                  this.store.settings.autoCheckUpdates = next;
                  this.store.persistSettings();
                })

              Column({ space: 6 }) {
                Text('国内镜像加速地址（可选）')
                  .fontSize(13.5)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onSurface)
                Text('支持自建镜像目录、GitHub 反向代理前缀或含 {url} 占位符的代理模板；保存后同步持久化到本地配置中。')
                  .fontSize(11)
                  .lineHeight(16)
                  .fontColor(LinenColors.onSurfaceVariant)
                Row({ space: 8 }) {
                  TextInput({
                    text: this.displayedMirrorUrl,
                    placeholder: '留空直连 GitHub 官方源；如 https://ghfast.top'
                  })
                    .fontSize(11.5)
                    .height(36)
                    .borderRadius(10)
                    .backgroundColor(LinenColors.surfaceLow)
                    .layoutWeight(1)
                    .onChange((value: string) => {
                      this.mirrorUrl = value;
                      this.mirrorUrlEdited = true;
                    })
                  Text('保存镜像')
                    .fontSize(11.5)
                    .fontColor(LinenColors.onSurface)
                    .padding({ left: 10, right: 10, top: 6, bottom: 6 })
                    .borderRadius(11)
                    .backgroundColor(LinenColors.surfaceLow)
                    .onClick(() => {
                      const nextMirror: string = this.displayedMirrorUrl.trim();
                      this.store.settings.updateMirrorUrl = nextMirror;
                      this.mirrorUrl = nextMirror;
                      this.mirrorUrlEdited = false;
                      this.store.persistSettings();
                      this.petShowToast(nextMirror.length > 0 ? '镜像加速地址已保存' : '已恢复直连 GitHub 官方源');
                    })
                }
                .width('100%')
              }
              .alignItems(HorizontalAlign.Start)
              .width('100%')

              if (this.checkedOnce) {
                Row({ space: 6 }) {
                  LinenIcon({ iconName: 'check', iconSize: 15, iconColor: LinenColors.secondary })
                  Text(`当前已是最新版本（v${this.store.settings.appVersion}）`)
                    .fontSize(11.5)
                    .fontColor(LinenColors.onSurface)
                }
                .width('100%')
                .padding(10)
                .borderRadius(11)
                .backgroundColor(LinenColors.surfaceLow)
              }
            }
            .width('100%')
            .padding(14)
            .borderRadius(14)
            .backgroundColor(LinenColors.surfaceLowest)
            .alignItems(HorizontalAlign.Start)
            .onAreaChange((_oldArea: Area, newArea: Area) => {
              this.sectionOffsets[4] = Number(newArea.position.y);
            })
          }
          .width('100%')
          .padding({ left: 12, right: 12, top: 4, bottom: 24 })
        }
        .layoutWeight(1)
        .width('100%')
        .scrollBar(BarState.Off)
        .align(Alignment.Top)
      }
      .width('100%')
      .height('100%')

      if (this.modalMode.length > 0) {
        this.modalSheetOverlay()
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor(LinenColors.background)
  }
}
