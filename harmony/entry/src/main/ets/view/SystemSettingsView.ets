import { LinenColors } from '../theme/LinenTheme';
import { LinenIcon } from '../common/LinenIcon';
import { showLinenToast } from '../common/LinenToast';
import { FilterRuleItem, LabelItem, LlmProfileItem } from '../model/LinenModels';
import { LinenStore } from '../store/LinenStore';
import { LinenNotificationService } from '../service/LinenNotificationService';
import { extractErrorMessage } from '../service/LinenNativeBridge';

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
  @Local checking: boolean = false;
  @Local checkedOnce: boolean = false;
  @Local sectionOffsets: number[] = [0, 0, 0, 0, 0];

  aboutToAppear(): void {
    this.mirrorUrl = this.store.settings.updateMirrorUrl;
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
  cardHeading(title: string, trailing: string, actionLabel: string) {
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
          .onClick(() => this.petShowToast(`可在桌面端配置「${actionLabel}」后通过加密备份一键同步`))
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
          .onClick(() => this.removeRule(rule.id))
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

      Text('查看邮件')
        .fontSize(11)
        .fontColor(LinenColors.primary)
        .onClick(() => this.petShowToast(`查看「${label.labelName}」邮件`))
      LinenIcon({ iconName: 'pencil', iconSize: 15, iconColor: LinenColors.onSurfaceVariant })
        .onClick(() => this.petShowToast(`可在桌面端编辑「${label.labelName}」后通过加密备份同步`))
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
          .onClick(() => {
            this.store.deleteLlmProfile(profile.id);
            this.petShowToast(`已移除模型 ${profile.profileName}`);
          })
      }
      .width('100%')
    }
    .width('100%')
    .padding(11)
    .borderRadius(12)
    .backgroundColor(LinenColors.surfaceLow)
    .alignItems(HorizontalAlign.Start)
  }

  build() {
    Column() {
      Row({ space: 8 }) {
        LinenIcon({ iconName: 'sliders', iconSize: 20, iconColor: LinenColors.primary })
        Text('系统设置')
          .fontSize(19)
          .fontWeight(FontWeight.Bold)
          .fontColor(LinenColors.onSurface)
          .layoutWeight(1)
        LinenIcon({ iconName: 'check', iconSize: 15, iconColor: LinenColors.secondary })
        Text('更改自动生效')
          .fontSize(11)
          .fontColor(LinenColors.secondary)
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 8, bottom: 8 })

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
            this.cardHeading('过滤与拦截', `${this.store.filters.length} 条规则`, '新建规则')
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
              ForEach(this.store.filters, (rule: FilterRuleItem) => {
                this.ruleCard(rule)
              }, (rule: FilterRuleItem): string => rule.id)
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
          .onAreaChange((oldArea: Area, newArea: Area) => {
            this.sectionOffsets[0] = Number(newArea.position.y);
          })

          Column({ space: 8 }) {
            this.cardHeading('个人标签', `共 ${this.store.labels.length} 个`, '新建标签')
            this.cardDescription('统一管理邮件个人标签与颜色。可在邮件详情操作菜单中为邮件贴标签，也可在自动过滤规则中选择使用。')
            Column() {
              ForEach(this.store.labels, (label: LabelItem) => {
                this.labelRow(label)
              }, (label: LabelItem): string => label.id)
            }
            .width('100%')
          }
          .width('100%')
          .padding(14)
          .borderRadius(14)
          .backgroundColor(LinenColors.surfaceLowest)
          .alignItems(HorizontalAlign.Start)
          .onAreaChange((oldArea: Area, newArea: Area) => {
            this.sectionOffsets[1] = Number(newArea.position.y);
          })

          Column({ space: 8 }) {
            this.cardHeading('邮件翻译与 AI 大模型配置', 'OpenAI / Claude 兼容', '添加自定义模型')
            this.cardDescription('支持接入自定义 OpenAI 兼容或 Claude (Anthropic) 网关，用于整封邮件翻译（结果自动本地缓存）与写信一键美化。')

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

            ForEach(this.store.llmProfiles, (profile: LlmProfileItem) => {
              this.modelRow(profile)
            }, (profile: LlmProfileItem): string => profile.id)
          }
          .width('100%')
          .padding(14)
          .borderRadius(14)
          .backgroundColor(LinenColors.surfaceLowest)
          .alignItems(HorizontalAlign.Start)
          .onAreaChange((oldArea: Area, newArea: Area) => {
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
          .onAreaChange((oldArea: Area, newArea: Area) => {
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

            this.cardDescription('素笺 LinenMail · HarmonyOS NEXT 原生鸿蒙版。共享纯 Rust 加密与 IMAP/SMTP 内核，支持通过系统文件选择器导出与恢复跨端互通的 .linenbackup 加密配置备份。')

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
                  text: this.mirrorUrl,
                  placeholder: '留空直连 GitHub 官方源；如 https://ghfast.top'
                })
                  .fontSize(11.5)
                  .height(36)
                  .borderRadius(10)
                  .backgroundColor(LinenColors.surfaceLow)
                  .layoutWeight(1)
                  .onChange((value: string) => {
                    this.mirrorUrl = value;
                  })
                Text('保存镜像')
                  .fontSize(11.5)
                  .fontColor(LinenColors.onSurface)
                  .padding({ left: 10, right: 10, top: 6, bottom: 6 })
                  .borderRadius(11)
                  .backgroundColor(LinenColors.surfaceLow)
                  .onClick(() => {
                    this.store.settings.updateMirrorUrl = this.mirrorUrl.trim();
                    this.store.persistSettings();
                    this.petShowToast(this.mirrorUrl.trim().length > 0 ? '镜像加速地址已保存' : '已恢复直连 GitHub 官方源');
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
          .onAreaChange((oldArea: Area, newArea: Area) => {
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
    .backgroundColor(LinenColors.background)
  }
}

