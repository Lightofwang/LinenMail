import { LinenColors } from '../theme/LinenTheme';
import { LinenIcon } from '../common/LinenIcon';
import { LinenAvatar, LinenIconButton, LinenTagPill } from '../common/LinenWidgets';
import { EmailItem, MailAttachment } from '../model/LinenModels';
import { LinenStore } from '../store/LinenStore';

@ComponentV2
export struct EmailDetailView {
  private store: LinenStore = LinenStore.shared();
  @Param detailEmailId: string = '';
  @Local expandedHeaders: boolean = false;
  @Local replyText: string = '';
  @Local translationShown: boolean = false;
  @Local translatedText: string = '';
  @Event onClose: () => void = () => {
  };
  @Event onReply: (emailId: string) => void = () => {
  };
  @Event onForward: (emailId: string) => void = () => {
  };

  get emailData(): EmailItem {
    return this.store.getEmailByIdOrEmpty(this.detailEmailId);
  }

  get emailExists(): boolean {
    return this.emailData.id.length > 0;
  }

  get paletteIndex(): number {
    const item = this.emailData;
    if (item.initials.length === 0) {
      return 0;
    }
    return item.initials.charCodeAt(0) % 5;
  }

  petShowToast(message: string): void {
    this.getUIContext().getPromptAction().showToast({ message: message, duration: 1600 });
  }

  sendQuickReply(item: EmailItem): void {
    if (this.replyText.trim().length === 0) {
      this.petShowToast('请先输入回复内容');
      return;
    }
    this.store.sendEmail([item.emailAddress], '', `回复：${item.subject}`, this.replyText, null);
    this.replyText = '';
    this.petShowToast('回复已发送');
  }

  toggleTranslation(item: EmailItem): void {
    this.translationShown = !this.translationShown;
    if (this.translationShown) {
      this.translatedText = `【AI 译文 · 本地示例】\n${item.paragraphs.join('\n')}\n\n正式版本将由已启用的大模型返回多语种译文，并在本地缓存结果。`;
    }
  }

  @Builder
  attachmentCard(attachment: MailAttachment) {
    Row({ space: 10 }) {
      Stack() {
        LinenIcon({
          iconName: attachment.isImage ? 'image' : 'file',
          iconSize: 20,
          iconColor: LinenColors.primary
        })
      }
      .width(40)
      .height(40)
      .borderRadius(12)
      .backgroundColor(LinenColors.surfaceLow)

      Column({ space: 3 }) {
        Text(attachment.name)
          .fontSize(13)
          .fontWeight(FontWeight.Medium)
          .fontColor(LinenColors.onSurface)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        Text(`${attachment.sizeText} · ${attachment.cached ? '已缓存到本地' : '点击下载后缓存'}`)
          .fontSize(10.5)
          .fontColor(LinenColors.onSurfaceVariant)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)

      Row({ space: 3 }) {
        LinenIcon({ iconName: 'download', iconSize: 15, iconColor: LinenColors.primary })
        Text('另存')
          .fontSize(12)
          .fontColor(LinenColors.primary)
      }
      .padding({ left: 8, right: 8, top: 5, bottom: 5 })
      .borderRadius(10)
      .backgroundColor(LinenColors.surfaceLow)
      .onClick(() => this.petShowToast('系统「另存为」对话框将在阶段二接入文件服务'))
    }
    .width('100%')
    .padding(10)
    .borderRadius(14)
    .backgroundColor(LinenColors.surfaceLowest)
  }

  @Builder
  headerBar(item: EmailItem) {
    Row({ space: 4 }) {
      LinenIconButton({
        buttonIcon: 'back',
        buttonSize: 36,
        buttonIconSize: 20,
        onButtonTap: () => this.onClose()
      })
      Text('邮件详情')
        .fontSize(15)
        .fontWeight(FontWeight.Bold)
        .fontColor(LinenColors.onSurface)
        .layoutWeight(1)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .textAlign(TextAlign.Center)

      LinenIconButton({
        buttonIcon: item.starred ? 'starFilled' : 'star',
        buttonSize: 36,
        buttonIconSize: 20,
        buttonColor: item.starred ? LinenColors.primary : LinenColors.onSurfaceVariant,
        onButtonTap: () => {
          this.store.toggleStar(item.id);
        }
      })
      LinenIconButton({
        buttonIcon: 'archive',
        buttonSize: 36,
        buttonIconSize: 19,
        onButtonTap: () => {
          this.store.archiveEmail(item.id);
          this.petShowToast('已归档');
          this.onClose();
        }
      })
      LinenIconButton({
        buttonIcon: 'trash',
        buttonSize: 36,
        buttonIconSize: 19,
        onButtonTap: () => {
          this.store.trashEmail(item.id);
          this.petShowToast('已移入回收站');
          this.onClose();
        }
      })
    }
    .width('100%')
    .height(52)
    .padding({ left: 4, right: 6 })
    .backgroundColor(LinenColors.background)
  }

  @Builder
  senderRow(item: EmailItem) {
    Row({ space: 10 }) {
      LinenAvatar({ avatarLabel: item.initials, avatarSize: 42, paletteIndex: this.paletteIndex })
      Column({ space: 3 }) {
        Row({ space: 6 }) {
          Text(item.sender)
            .fontSize(15)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          if (item.tag.length > 0) {
            LinenTagPill({
              tagText: item.tag,
              tagColor: LinenColors.surfaceContainer,
              tagTextColor: LinenColors.onSurfaceVariant
            })
          }
        }
        Text(`<${item.emailAddress}>  ·  ${item.fullTime}`)
          .fontSize(11.5)
          .fontColor(LinenColors.onSurfaceVariant)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)

      LinenIconButton({
        buttonIcon: this.expandedHeaders ? 'chevronUp' : 'chevronDown',
        buttonSize: 30,
        buttonIconSize: 17,
        onButtonTap: () => {
          this.expandedHeaders = !this.expandedHeaders;
        }
      })
    }
    .width('100%')
    .padding({ top: 4 })
  }

  @Builder
  headerDetails(item: EmailItem) {
    Column({ space: 6 }) {
      Row({ space: 8 }) {
        Text('收件人')
          .fontSize(11)
          .fontColor(LinenColors.outline)
          .width(42)
        Text(item.to.length > 0 ? item.to : this.store.profile.primaryEmail)
          .fontSize(11.5)
          .fontColor(LinenColors.onSurfaceVariant)
          .layoutWeight(1)
      }
      .width('100%')

      if (item.cc.length > 0) {
        Row({ space: 8 }) {
          Text('抄送')
            .fontSize(11)
            .fontColor(LinenColors.outline)
            .width(42)
          Text(item.cc)
            .fontSize(11.5)
            .fontColor(LinenColors.onSurfaceVariant)
            .layoutWeight(1)
        }
        .width('100%')
      }

      Row({ space: 8 }) {
        Text('所属')
          .fontSize(11)
          .fontColor(LinenColors.outline)
          .width(42)
        Text(this.store.accountEmailOf(item.accountId))
          .fontSize(11.5)
          .fontColor(LinenColors.onSurfaceVariant)
          .layoutWeight(1)
      }
      .width('100%')
    }
    .width('100%')
    .padding(10)
    .borderRadius(12)
    .backgroundColor(LinenColors.surfaceLow)
    .margin({ top: 8 })
  }

  @Builder
  detailBody(item: EmailItem) {
    Column() {
      this.headerBar(item)

      Scroll() {
        Column({ space: 12 }) {
          Column({ space: 8 }) {
            Row({ space: 6 }) {
              LinenIcon({
                iconName: this.store.folderIcon(item.folder),
                iconSize: 13,
                iconColor: LinenColors.primary
              })
              Text(this.store.folderTitle(item.folder))
                .fontSize(11)
                .fontColor(LinenColors.primary)
              if (item.attachment !== null) {
                Text('· 含附件')
                  .fontSize(11)
                  .fontColor(LinenColors.outline)
              }
            }

            Text(item.subject)
              .fontSize(22)
              .fontWeight(FontWeight.Bold)
              .fontColor(LinenColors.onSurface)
              .lineHeight(30)
              .width('100%')
          }
          .alignItems(HorizontalAlign.Start)
          .width('100%')

          this.senderRow(item)

          if (this.expandedHeaders) {
            this.headerDetails(item)
          }

          Divider()
            .strokeWidth(0.5)
            .color(LinenColors.outlineVariant)
            .opacity(0.7)

          Column({ space: 14 }) {
            ForEach(item.paragraphs, (paragraph: string) => {
              Text(paragraph)
                .fontSize(15)
                .lineHeight(26)
                .fontColor(LinenColors.onSurface)
                .width('100%')
            }, (paragraph: string, index: number): string => `${index}-${paragraph.substring(0, 10)}`)

            Text(item.signoff)
              .fontSize(14.5)
              .lineHeight(24)
              .fontColor(LinenColors.onSurfaceVariant)
              .width('100%')
          }
          .width('100%')
          .margin({ top: 4 })

          if (item.attachment !== null) {
            Column({ space: 8 }) {
              Row({ space: 5 }) {
                LinenIcon({ iconName: 'paperclip', iconSize: 14, iconColor: LinenColors.onSurfaceVariant })
                Text('附件 · 1')
                  .fontSize(12)
                  .fontWeight(FontWeight.Bold)
                  .fontColor(LinenColors.onSurfaceVariant)
              }

              if (item.attachment !== null) {
                this.attachmentCard(item.attachment)
              }
            }
            .alignItems(HorizontalAlign.Start)
            .width('100%')
          }

          Row({ space: 8 }) {
            Row({ space: 4 }) {
              LinenIcon({ iconName: 'sparkle', iconSize: 14, iconColor: LinenColors.primary })
              Text(this.translationShown ? '收起译文' : 'AI 翻译')
                .fontSize(12)
                .fontColor(LinenColors.primary)
            }
            .padding({ left: 10, right: 10, top: 6, bottom: 6 })
            .borderRadius(12)
            .backgroundColor(LinenColors.surfaceLow)
            .onClick(() => this.toggleTranslation(item))

            Row({ space: 4 }) {
              LinenIcon({ iconName: 'sparkle', iconSize: 14, iconColor: LinenColors.secondary })
              Text('生成摘要')
                .fontSize(12)
                .fontColor(LinenColors.secondary)
            }
            .padding({ left: 10, right: 10, top: 6, bottom: 6 })
            .borderRadius(12)
            .backgroundColor(LinenColors.secondaryContainer)
            .onClick(() => this.petShowToast('摘要将调用已启用的大模型配置（阶段二接入）'))
          }
          .width('100%')

          if (this.translationShown) {
            Text(this.translatedText)
              .fontSize(13.5)
              .lineHeight(22)
              .fontColor(LinenColors.onSurfaceVariant)
              .width('100%')
              .padding(12)
              .borderRadius(14)
              .backgroundColor(LinenColors.surfaceLow)
          }

          Column({ space: 8 }) {
            Row({ space: 5 }) {
              LinenIcon({ iconName: 'reply', iconSize: 14, iconColor: LinenColors.onSurfaceVariant })
              Text('快捷回复')
                .fontSize(12)
                .fontWeight(FontWeight.Bold)
                .fontColor(LinenColors.onSurfaceVariant)
              Blank()
              Text(`发送至 ${item.sender}`)
                .fontSize(10.5)
                .fontColor(LinenColors.outline)
            }
            .width('100%')

            Row({ space: 8 }) {
              TextInput({ text: this.replyText, placeholder: '写一句简短回复...' })
                .fontSize(13.5)
                .fontColor(LinenColors.onSurface)
                .placeholderColor(LinenColors.outline)
                .backgroundColor(LinenColors.surfaceLowest)
                .borderRadius(18)
                .height(40)
                .padding({ left: 14, right: 14 })
                .layoutWeight(1)
                .onChange((value: string) => {
                  this.replyText = value;
                })

              Stack() {
                LinenIcon({ iconName: 'send', iconSize: 18, iconColor: LinenColors.onPrimary })
              }
              .width(40)
              .height(40)
              .borderRadius(20)
              .backgroundColor(LinenColors.primary)
              .onClick(() => this.sendQuickReply(item))
            }
            .width('100%')
          }
          .width('100%')
          .padding({ top: 6 })

          Blank().height(12)
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 6, bottom: 12 })
        .alignItems(HorizontalAlign.Start)
      }
      .layoutWeight(1)
      .scrollBar(BarState.Off)
      .edgeEffect(EdgeEffect.Spring)
      .align(Alignment.Top)

      Row({ space: 8 }) {
        Row({ space: 5 }) {
          LinenIcon({ iconName: 'reply', iconSize: 16, iconColor: LinenColors.onPrimary })
          Text('回复')
            .fontSize(13.5)
            .fontWeight(FontWeight.Medium)
            .fontColor(LinenColors.onPrimary)
        }
        .layoutWeight(1)
        .height(40)
        .justifyContent(FlexAlign.Center)
        .borderRadius(20)
        .backgroundColor(LinenColors.primary)
        .onClick(() => this.onReply(this.detailEmailId))

        Row({ space: 5 }) {
          LinenIcon({ iconName: 'forward', iconSize: 16, iconColor: LinenColors.primary })
          Text('转发')
            .fontSize(13.5)
            .fontWeight(FontWeight.Medium)
            .fontColor(LinenColors.primary)
        }
        .layoutWeight(1)
        .height(40)
        .justifyContent(FlexAlign.Center)
        .borderRadius(20)
        .backgroundColor(LinenColors.surfaceLow)
        .onClick(() => this.onForward(this.detailEmailId))
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 8, bottom: 12 })
      .backgroundColor(LinenColors.background)
    }
    .width('100%')
    .height('100%')
  }

  build() {
    NavDestination() {
      if (!this.emailExists) {
        Column({ space: 8 }) {
          LinenIcon({ iconName: 'mail', iconSize: 30, iconColor: LinenColors.outline })
          Text('邮件不存在或已被删除')
            .fontSize(14)
            .fontColor(LinenColors.onSurfaceVariant)
        }
        .width('100%')
        .height('100%')
        .justifyContent(FlexAlign.Center)
        .backgroundColor(LinenColors.background)
      } else {
        this.detailBody(this.emailData)
      }
    }
    .hideTitleBar(true)
    .backgroundColor(LinenColors.background)
  }
}
