import { LinenColors } from '../theme/LinenTheme';
import { LinenIcon } from '../common/LinenIcon';
import { LinenIconButton } from '../common/LinenWidgets';
import { AccountItem, MailAttachment } from '../model/LinenModels';
import { LinenStore } from '../store/LinenStore';

@ComponentV2
export struct ComposeView {
  private store: LinenStore = LinenStore.shared();
  @Local recipients: string[] = [];
  @Local ccText: string = '';
  @Local recipientInput: string = '';
  @Local subjectText: string = '';
  @Local bodyText: string = '';
  @Local showCc: boolean = false;
  @Local attachmentName: string = '';
  @Local attachmentSize: string = '';
  @Local draftId: string = '';
  @Local polishing: boolean = false;

  @Event onClose: () => void = () => {
  };

  aboutToAppear(): void {
    const prefill = this.store.composePrefill;
    this.recipients = prefill.recipients.slice(0);
    this.ccText = prefill.cc;
    this.subjectText = prefill.subject;
    this.bodyText = prefill.body.length > 0 ? prefill.body : `\n\n${this.store.profile.signature}`;
    this.showCc = prefill.cc.length > 0;
    this.draftId = prefill.draftId;
    if (prefill.attachment !== null) {
      this.attachmentName = prefill.attachment.name;
      this.attachmentSize = prefill.attachment.sizeText;
    }
  }

  petShowToast(message: string): void {
    this.getUIContext().getPromptAction().showToast({ message: message, duration: 1600 });
  }

  get defaultAccountEmail(): string {
    const account = this.store.accounts.find((item: AccountItem): boolean => item.isDefault);
    if (account !== undefined) {
      return account.emailAddress;
    }
    return this.store.profile.primaryEmail;
  }

  get canSend(): boolean {
    return this.recipients.length > 0 || this.recipientInput.trim().length > 0;
  }

  addRecipient(): void {
    const value = this.recipientInput.trim();
    if (value.length === 0) {
      return;
    }
    if (this.recipients.indexOf(value) < 0) {
      this.recipients = this.recipients.concat([value]);
    }
    this.recipientInput = '';
  }

  removeRecipient(address: string): void {
    this.recipients = this.recipients.filter((item: string): boolean => item !== address);
  }

  handleSend(): void {
    if (!this.canSend) {
      this.petShowToast('请至少填写一位收件人');
      return;
    }
    this.addRecipient();
    this.store.sendEmail(
      this.recipients,
      this.ccText,
      this.subjectText,
      this.bodyText,
      this.attachmentName.length > 0
        ? new MailAttachment(this.attachmentName, this.attachmentSize, 'application/pdf', false)
        : null
    );
    if (this.draftId.length > 0) {
      this.store.deleteDraft(this.draftId);
    }
    this.petShowToast('邮件已发送（阶段一为本地写入已发送箱）');
    this.onClose();
  }

  handleSaveDraft(): void {
    const draft = this.store.saveDraft(
      this.recipients,
      this.ccText,
      this.subjectText,
      this.bodyText,
      this.attachmentName.length > 0 ? new MailAttachment(this.attachmentName, this.attachmentSize, 'application/pdf', false) : null,
      this.draftId
    );
    this.draftId = draft.id;
    this.petShowToast('草稿已保存');
    this.onClose();
  }

  handlePolish(): void {
    if (this.polishing) {
      return;
    }
    if (this.bodyText.trim().length === 0) {
      this.petShowToast('正文为空，无法润色');
      return;
    }
    this.polishing = true;
    setTimeout(() => {
      this.polishing = false;
      this.bodyText = `${this.bodyText}\n\n（此段为 AI 润色示例文本：正式版本将由已启用的大模型在不改变原意的前提下优化措辞与语气。）`;
      this.petShowToast('AI 润色完成（示例）');
    }, 900);
  }

  @Builder
  topBar() {
    Row({ space: 4 }) {
      LinenIconButton({
        buttonIcon: 'close',
        buttonSize: 36,
        buttonIconSize: 20,
        onButtonTap: () => this.onClose()
      })
      Column({ space: 1 }) {
        Text('写新邮件')
          .fontSize(15)
          .fontWeight(FontWeight.Bold)
          .fontColor(LinenColors.onSurface)
        Text(this.defaultAccountEmail)
          .fontSize(10.5)
          .fontColor(LinenColors.onSurfaceVariant)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)

      Row({ space: 4 }) {
        LinenIcon({ iconName: 'send', iconSize: 15, iconColor: LinenColors.onPrimary })
        Text('发送')
          .fontSize(13.5)
          .fontWeight(FontWeight.Medium)
          .fontColor(LinenColors.onPrimary)
      }
      .height(34)
      .padding({ left: 12, right: 14 })
      .borderRadius(17)
      .backgroundColor(this.canSend ? LinenColors.primary : LinenColors.outline)
      .onClick(() => this.handleSend())
    }
    .width('100%')
    .height(52)
    .padding({ left: 6, right: 12 })
  }

  @Builder
  recipientBlock() {
    Column({ space: 8 }) {
      Row({ space: 6 }) {
        Text('收件人')
          .fontSize(12)
          .fontColor(LinenColors.outline)
          .width(38)
        Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center }) {
          ForEach(this.recipients, (address: string) => {
            Row({ space: 4 }) {
              Text(address)
                .fontSize(11.5)
                .fontColor(LinenColors.primary)
                .maxLines(1)
              LinenIcon({ iconName: 'close', iconSize: 11, iconColor: LinenColors.primary })
            }
            .padding({ left: 8, right: 6, top: 4, bottom: 4 })
            .borderRadius(10)
            .backgroundColor(LinenColors.surfaceContainer)
            .margin({ right: 5, bottom: 4 })
            .onClick(() => this.removeRecipient(address))
          }, (address: string): string => address)

          TextInput({ text: this.recipientInput, placeholder: this.recipients.length > 0 ? '添加收件人' : '输入邮箱地址' })
            .fontSize(13)
            .fontColor(LinenColors.onSurface)
            .placeholderColor(LinenColors.outline)
            .backgroundColor(Color.Transparent)
            .padding(0)
            .height(28)
            .width(150)
            .onChange((value: string) => {
              this.recipientInput = value;
            })
            .onSubmit((enterKey: EnterKeyType) => {
              this.addRecipient();
            })
        }
        .layoutWeight(1)
      }
      .width('100%')
      .alignItems(VerticalAlign.Top)

      if (this.showCc) {
        Row({ space: 6 }) {
          Text('抄送')
            .fontSize(12)
            .fontColor(LinenColors.outline)
            .width(38)
          TextInput({ text: this.ccText, placeholder: '抄送邮箱地址' })
            .fontSize(13)
            .fontColor(LinenColors.onSurface)
            .placeholderColor(LinenColors.outline)
            .backgroundColor(Color.Transparent)
            .padding(0)
            .height(28)
            .layoutWeight(1)
            .onChange((value: string) => {
              this.ccText = value;
            })
        }
        .width('100%')
      }

      Row({ space: 6 }) {
        Text('主题')
          .fontSize(12)
          .fontColor(LinenColors.outline)
          .width(38)
        TextInput({ text: this.subjectText, placeholder: '填写邮件主题' })
          .fontSize(13.5)
          .fontWeight(this.subjectText.length > 0 ? FontWeight.Medium : FontWeight.Normal)
          .fontColor(LinenColors.onSurface)
          .placeholderColor(LinenColors.outline)
          .backgroundColor(Color.Transparent)
          .padding(0)
          .height(32)
          .layoutWeight(1)
          .onChange((value: string) => {
            this.subjectText = value;
          })
      }
      .width('100%')

      if (!this.showCc) {
        Row({ space: 4 }) {
          LinenIcon({ iconName: 'plus', iconSize: 12, iconColor: LinenColors.onSurfaceVariant })
          Text('添加抄送')
            .fontSize(11.5)
            .fontColor(LinenColors.onSurfaceVariant)
        }
        .padding({ left: 38 })
        .onClick(() => {
          this.showCc = true;
        })
      }
    }
    .width('100%')
    .padding({ left: 12, right: 12, top: 10, bottom: 8 })
    .borderRadius(16)
    .backgroundColor(LinenColors.surfaceLowest)
  }

  build() {
    NavDestination() {
      Column() {
        this.topBar()

        Column() {
          this.recipientBlock()

          Divider()
            .strokeWidth(0.5)
            .color(LinenColors.outlineVariant)
            .opacity(0.5)
            .margin({ top: 10 })

          TextArea({ text: this.bodyText, placeholder: '写下这封邮件...' })
            .fontSize(14.5)
            .lineHeight(24)
            .fontColor(LinenColors.onSurface)
            .placeholderColor(LinenColors.outline)
            .backgroundColor(Color.Transparent)
            .padding({ left: 12, right: 12, top: 12, bottom: 12 })
            .layoutWeight(1)
            .onChange((value: string) => {
              this.bodyText = value;
            })

          if (this.attachmentName.length > 0) {
            Row({ space: 8 }) {
              Stack() {
                LinenIcon({ iconName: 'file', iconSize: 17, iconColor: LinenColors.primary })
              }
              .width(30)
              .height(30)
              .borderRadius(9)
              .backgroundColor(LinenColors.surfaceLow)

              Column({ space: 1 }) {
                Text(this.attachmentName)
                  .fontSize(12)
                  .fontColor(LinenColors.onSurface)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                Text(this.attachmentSize)
                  .fontSize(10)
                  .fontColor(LinenColors.onSurfaceVariant)
              }
              .alignItems(HorizontalAlign.Start)
              .layoutWeight(1)

              LinenIconButton({
                buttonIcon: 'close',
                buttonSize: 24,
                buttonIconSize: 13,
                onButtonTap: () => {
                  this.attachmentName = '';
                  this.attachmentSize = '';
                }
              })
            }
            .width('100%')
            .padding(8)
            .borderRadius(12)
            .backgroundColor(LinenColors.surfaceLow)
            .margin({ left: 12, right: 12, bottom: 8 })
          }

          Row({ space: 6 }) {
            LinenIconButton({
              buttonIcon: 'paperclip',
              buttonSize: 36,
              buttonIconSize: 19,
              onButtonTap: () => {
                this.attachmentName = 'Linen_Attachment_Sample.pdf';
                this.attachmentSize = '640 KB';
                this.petShowToast('已添加示例附件（阶段二接入系统文件选择器）');
              }
            })
            LinenIconButton({
              buttonIcon: 'image',
              buttonSize: 36,
              buttonIconSize: 19,
              onButtonTap: () => this.petShowToast('内嵌图片将在阶段二支持')
            })
            LinenIconButton({
              buttonIcon: 'sparkle',
              buttonSize: 36,
              buttonIconSize: 19,
              buttonColor: this.polishing ? LinenColors.secondary : LinenColors.primary,
              onButtonTap: () => this.handlePolish()
            })
            LinenIconButton({
              buttonIcon: 'clock',
              buttonSize: 36,
              buttonIconSize: 19,
              onButtonTap: () => this.petShowToast('定时发送将在阶段二接入发送队列')
            })
            Blank()
            Row({ space: 4 }) {
              LinenIcon({ iconName: 'draft', iconSize: 15, iconColor: LinenColors.onSurfaceVariant })
              Text('存草稿')
                .fontSize(12)
                .fontColor(LinenColors.onSurfaceVariant)
            }
            .height(32)
            .padding({ left: 10, right: 12 })
            .borderRadius(16)
            .backgroundColor(LinenColors.surfaceLow)
            .onClick(() => this.handleSaveDraft())
          }
          .width('100%')
          .padding({ left: 8, right: 12, top: 4, bottom: 8 })
        }
        .layoutWeight(1)
        .width('100%')
        .margin({ left: 10, right: 10 })
        .borderRadius(20)
        .backgroundColor(LinenColors.surfaceLowest)
        .padding({ top: 6, bottom: 4 })
      }
      .width('100%')
      .height('100%')
      .backgroundColor(LinenColors.background)
    }
    .hideTitleBar(true)
    .backgroundColor(LinenColors.background)
  }
}
