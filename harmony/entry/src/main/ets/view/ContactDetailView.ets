import { LinenColors } from '../theme/LinenTheme';
import { LinenIcon } from '../common/LinenIcon';
import { LinenAvatar } from '../common/LinenWidgets';
import { ContactAttachmentItem, ContactItem, ContactThreadItem } from '../model/LinenModels';
import { LinenStore } from '../store/LinenStore';

@ComponentV2
export struct ContactDetailView {
  private store: LinenStore = LinenStore.shared();
  @Param detailContactId: string = '';
  @Event onClose: () => void = () => {
  };
  @Event onComposeTo: (emailAddress: string) => void = () => {
  };
  @Event onOpenEmail: (emailId: string) => void = () => {
  };
  @Local detailTab: string = 'attachments';

  get contactData(): ContactItem {
    return this.store.getContactByIdOrEmpty(this.detailContactId);
  }

  get contactExists(): boolean {
    return this.contactData.id.length > 0;
  }

  @Builder
  threadRow(thread: ContactThreadItem) {
    Column({ space: 3 }) {
      Row({ space: 6 }) {
        Text(thread.subject)
          .fontSize(13)
          .fontWeight(FontWeight.Medium)
          .fontColor(LinenColors.onSurface)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)
        Text(thread.timeLabel)
          .fontSize(10)
          .fontColor(LinenColors.onSurfaceVariant)
      }
      .width('100%')

      Text(thread.snippet)
        .fontSize(11.5)
        .fontColor(LinenColors.onSurfaceVariant)
        .maxLines(2)
        .lineHeight(16)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .width('100%')
    }
    .width('100%')
    .padding(10)
    .borderRadius(10)
    .backgroundColor(LinenColors.surfaceLow)
    .alignItems(HorizontalAlign.Start)
    .onClick(() => this.onOpenEmail(thread.emailId))
  }

  @Builder
  attachmentRow(attachment: ContactAttachmentItem) {
    Row({ space: 8 }) {
      Stack() {
        LinenIcon({
          iconName: attachment.isImage ? 'image' : 'file',
          iconSize: 17,
          iconColor: LinenColors.primary
        })
      }
      .width(34)
      .height(34)
      .borderRadius(9)
      .backgroundColor(LinenColors.surfaceLowest)

      Column({ space: 2 }) {
        Text(attachment.name)
          .fontSize(12.5)
          .fontWeight(FontWeight.Medium)
          .fontColor(LinenColors.onSurface)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        Text(`${attachment.direction} · ${attachment.sizeText} · ${attachment.dateLabel}`)
          .fontSize(10)
          .fontColor(LinenColors.onSurfaceVariant)
          .maxLines(1)
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)

      Stack() {
        LinenIcon({ iconName: 'chevronRight', iconSize: 15, iconColor: LinenColors.primary })
      }
      .width(30)
      .height(30)
      .borderRadius(15)
      .backgroundColor(LinenColors.surfaceLowest)
      .onClick(() => {
        this.getUIContext().getPromptAction().showToast({ message: '定位原邮件 · 阶段二接入', duration: 1500 });
      })
      Stack() {
        LinenIcon({ iconName: 'download', iconSize: 15, iconColor: LinenColors.onSurfaceVariant })
      }
      .width(30)
      .height(30)
      .borderRadius(15)
      .backgroundColor(LinenColors.surfaceLowest)
      .onClick(() => {
        this.getUIContext().getPromptAction().showToast({ message: `正在下载 ${attachment.name}`, duration: 1500 });
      })
    }
    .width('100%')
    .padding(9)
    .borderRadius(10)
    .backgroundColor(LinenColors.surfaceLow)
  }

  @Builder
  tabChip(label: string, key: string) {
    Text(label)
      .fontSize(12)
      .fontWeight(this.detailTab === key ? FontWeight.Bold : FontWeight.Normal)
      .fontColor(this.detailTab === key ? LinenColors.onSurface : LinenColors.onSurfaceVariant)
      .padding({ left: 12, right: 12, top: 6, bottom: 6 })
      .borderRadius(13)
      .backgroundColor(this.detailTab === key ? LinenColors.surfaceHighest : Color.Transparent)
      .onClick(() => {
        this.detailTab = key;
      })
  }

  build() {
    NavDestination() {
      if (!this.contactExists) {
        Column({ space: 8 }) {
          LinenIcon({ iconName: 'group', iconSize: 30, iconColor: LinenColors.outline })
          Text('联系人或已被移除')
            .fontSize(14)
            .fontColor(LinenColors.onSurfaceVariant)
        }
        .width('100%')
        .height('100%')
        .justifyContent(FlexAlign.Center)
        .backgroundColor(LinenColors.background)
      } else {
        Column() {
          Row({ space: 6 }) {
            Row({ space: 3 }) {
              LinenIcon({ iconName: 'back', iconSize: 19, iconColor: LinenColors.onSurface })
              Text('返回')
                .fontSize(13)
                .fontColor(LinenColors.onSurface)
            }
            .height(40)
            .padding({ left: 8, right: 8 })
            .onClick(() => this.onClose())

            Blank()

            Stack() {
              LinenIcon({
                iconName: this.contactData.starred ? 'starFilled' : 'star',
                iconSize: 19,
                iconColor: this.contactData.starred ? LinenColors.primary : LinenColors.onSurfaceVariant
              })
            }
            .width(38)
            .height(38)
            .borderRadius(19)
            .backgroundColor(LinenColors.surfaceLow)
            .onClick(() => this.store.toggleContactStar(this.contactData.id))

            Row({ space: 5 }) {
              LinenIcon({ iconName: 'compose', iconSize: 15, iconColor: LinenColors.onPrimary })
              Text('写邮件')
                .fontSize(12.5)
                .fontColor(LinenColors.onPrimary)
            }
            .height(38)
            .padding({ left: 12, right: 14 })
            .borderRadius(19)
            .backgroundColor(LinenColors.primary)
            .onClick(() => this.onComposeTo(this.contactData.emailAddress))
          }
          .width('100%')
          .padding({ left: 8, right: 12, top: 6, bottom: 6 })

          Column({ space: 8 }) {
            Row({ space: 10 }) {
              LinenAvatar({
                avatarLabel: this.contactData.initials,
                avatarSize: 56,
                paletteIndex: this.contactData.initials.length > 0
                  ? this.contactData.initials.charCodeAt(0) % 5
                  : 0
              })
              Column({ space: 4 }) {
                Row({ space: 6 }) {
                  Text(this.contactData.name)
                    .fontSize(19)
                    .fontWeight(FontWeight.Bold)
                    .fontColor(LinenColors.onSurface)
                    .maxLines(1)
                  Text(this.contactData.groupLabel)
                    .fontSize(10)
                    .fontColor(LinenColors.onSecondaryContainer)
                    .padding({ left: 7, right: 7, top: 2, bottom: 2 })
                    .borderRadius(8)
                    .backgroundColor(LinenColors.secondaryContainer)
                }
                Text(`${this.contactData.role} · ${this.contactData.emailAddress}`)
                  .fontSize(11.5)
                  .fontColor(LinenColors.onSurfaceVariant)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
              }
              .alignItems(HorizontalAlign.Start)
              .layoutWeight(1)
            }
            .width('100%')
            .padding(12)
            .borderRadius(14)
            .backgroundColor(LinenColors.surfaceLowest)
          }
          .width('100%')
          .padding({ left: 12, right: 12 })

          Row({ space: 4 }) {
            this.tabChip(`往来附件 (${this.contactData.attachments.length})`, 'attachments')
            this.tabChip(`历史邮件 (${this.contactData.threads.length})`, 'threads')
            Blank()
            Text(`最近往来：${this.contactData.lastActive}`)
              .fontSize(9.5)
              .fontColor(LinenColors.outline)
          }
          .width('100%')
          .padding({ left: 12, right: 12, top: 8, bottom: 6 })

          Scroll() {
            Column({ space: 8 }) {
              if (this.detailTab === 'attachments') {
                if (this.contactData.attachments.length === 0) {
                  Column({ space: 6 }) {
                    LinenIcon({ iconName: 'paperclip', iconSize: 30, iconColor: LinenColors.outline })
                    Text('暂无与该联系人的往来附件')
                      .fontSize(12)
                      .fontColor(LinenColors.onSurfaceVariant)
                  }
                  .width('100%')
                  .padding({ top: 50 })
                } else {
                  ForEach(this.contactData.attachments, (attachment: ContactAttachmentItem) => {
                    this.attachmentRow(attachment)
                  }, (attachment: ContactAttachmentItem): string => `${attachment.name}-${attachment.dateLabel}`)
                }
              } else {
                if (this.contactData.threads.length === 0) {
                  Column({ space: 6 }) {
                    LinenIcon({ iconName: 'mail', iconSize: 30, iconColor: LinenColors.outline })
                    Text('暂无往来邮件，写邮件时输入姓名或拼音首字母即可快速联想此人')
                      .fontSize(12)
                      .lineHeight(18)
                      .fontColor(LinenColors.onSurfaceVariant)
                      .textAlign(TextAlign.Center)
                  }
                  .width('100%')
                  .padding({ top: 50, left: 24, right: 24 })
                } else {
                  ForEach(this.contactData.threads, (thread: ContactThreadItem) => {
                    this.threadRow(thread)
                  }, (thread: ContactThreadItem): string => thread.emailId)
                }
              }
              Blank().height(16)
            }
            .width('100%')
            .padding({ left: 12, right: 12 })
            .alignItems(HorizontalAlign.Start)
          }
          .layoutWeight(1)
          .scrollBar(BarState.Off)
          .edgeEffect(EdgeEffect.Spring)
          .align(Alignment.Top)
        }
        .width('100%')
        .height('100%')
        .backgroundColor(LinenColors.background)
      }
    }
    .hideTitleBar(true)
    .backgroundColor(LinenColors.background)
  }
}
