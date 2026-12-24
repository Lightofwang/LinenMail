import { LinenColors } from '../theme/LinenTheme';
import { LinenIcon } from '../common/LinenIcon';
import { showLinenToast } from '../common/LinenToast';
import { LinenIconButton } from '../common/LinenWidgets';
import { DraftItem } from '../model/LinenModels';
import { LinenStore } from '../store/LinenStore';

@ComponentV2
export struct DraftsView {
  private store: LinenStore = LinenStore.shared();
  @Event onClose: () => void = () => {
  };
  @Event onResumeDraft: (draftId: string) => void = () => {
  };
  @Event onOpenCompose: () => void = () => {
  };

  petShowToast(message: string): void {
    showLinenToast(this.getUIContext(), message, 1600);
  }

  build() {
    NavDestination() {
      Column() {
        Row({ space: 4 }) {
          LinenIconButton({
            buttonIcon: 'back',
            buttonSize: 36,
            buttonIconSize: 20,
            onButtonTap: () => this.onClose()
          })
          Text('草稿箱')
            .fontSize(17)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
            .layoutWeight(1)
          LinenIconButton({
            buttonIcon: 'compose',
            buttonSize: 36,
            buttonIconSize: 19,
            onButtonTap: () => this.onOpenCompose()
          })
        }
        .width('100%')
        .height(52)
        .padding({ left: 4, right: 8 })

        Row() {
          Text(`${this.store.drafts.length} 封草稿`)
            .fontSize(12)
            .fontColor(LinenColors.onSurfaceVariant)
            .layoutWeight(1)
          Text('仅保存在本机')
            .fontSize(11)
            .fontColor(LinenColors.outline)
        }
        .width('100%')
        .padding({ left: 16, right: 16, bottom: 6 })

        if (this.store.drafts.length === 0) {
          Column({ space: 10 }) {
            LinenIcon({ iconName: 'draft', iconSize: 44, iconColor: LinenColors.outline })
            Text('草稿箱空空如也')
              .fontSize(13)
              .fontColor(LinenColors.onSurfaceVariant)
            Row({ space: 5 }) {
              LinenIcon({ iconName: 'compose', iconSize: 15, iconColor: LinenColors.onPrimary })
              Text('写一封新邮件')
                .fontSize(12.5)
                .fontColor(LinenColors.onPrimary)
            }
            .padding({ left: 13, right: 15, top: 8, bottom: 8 })
            .borderRadius(16)
            .backgroundColor(LinenColors.primary)
            .onClick(() => this.onOpenCompose())
          }
          .width('100%')
          .layoutWeight(1)
          .justifyContent(FlexAlign.Center)
        } else {
          List({ space: 8 }) {
            ForEach(this.store.drafts, (draft: DraftItem) => {
              ListItem() {
                Row({ space: 10 }) {
                  Stack() {
                    LinenIcon({ iconName: 'draft', iconSize: 20, iconColor: LinenColors.primary })
                  }
                  .width(40)
                  .height(40)
                  .borderRadius(20)
                  .backgroundColor(LinenColors.surfaceLow)

                  Column({ space: 3 }) {
                    Row({ space: 6 }) {
                      Text(draft.recipients.length > 0 ? draft.recipients.join(', ') : '（未填写收件人）')
                        .fontSize(13)
                        .fontWeight(FontWeight.Medium)
                        .fontColor(LinenColors.onSurface)
                        .maxLines(1)
                        .textOverflow({ overflow: TextOverflow.Ellipsis })
                        .layoutWeight(1)
                      Text(draft.updatedAt)
                        .fontSize(10)
                        .fontColor(LinenColors.onSurfaceVariant)
                    }
                    .width('100%')

                    Text(draft.subject.length > 0 ? draft.subject : '（无主题）')
                      .fontSize(13.5)
                      .fontWeight(FontWeight.Bold)
                      .fontColor(LinenColors.onSurface)
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .width('100%')

                    Row({ space: 5 }) {
                      Text(draft.body.length > 0 ? draft.body : '（暂无正文内容）')
                        .fontSize(11.5)
                        .fontColor(LinenColors.onSurfaceVariant)
                        .maxLines(1)
                        .textOverflow({ overflow: TextOverflow.Ellipsis })
                        .layoutWeight(1)
                      if (draft.attachment !== null) {
                        LinenIcon({ iconName: 'paperclip', iconSize: 13, iconColor: LinenColors.onSurfaceVariant })
                      }
                    }
                    .width('100%')
                  }
                  .alignItems(HorizontalAlign.Start)
                  .layoutWeight(1)
                }
                .width('100%')
                .padding(11)
                .borderRadius(12)
                .backgroundColor(LinenColors.surfaceLowest)
                .onClick(() => this.onResumeDraft(draft.id))
              }
            }, (draft: DraftItem): string => draft.id)
          }
          .width('100%')
          .layoutWeight(1)
          .padding({ left: 12, right: 12, top: 4, bottom: 12 })
          .scrollBar(BarState.Off)
          .edgeEffect(EdgeEffect.Spring)
        }
      }
      .width('100%')
      .height('100%')
      .padding({ top: this.store.topSafeAreaVp, bottom: this.store.bottomSafeAreaVp })
      .backgroundColor(LinenColors.background)
    }
    .hideTitleBar(true)
    .backgroundColor(LinenColors.background)
  }
}

