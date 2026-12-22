import { LinenColors } from '../theme/LinenTheme';
import { LinenIcon } from '../common/LinenIcon';
import { showLinenToast } from '../common/LinenToast';
import { LinenIconButton } from '../common/LinenWidgets';
import { AccountItem, MailAttachment } from '../model/LinenModels';
import { LinenStore } from '../store/LinenStore';
import { LinenFileService, PickedBinaryFile } from '../service/LinenFileService';
import { extractErrorMessage } from '../service/LinenNativeBridge';

@ComponentV2
export struct ComposeView {
  private store: LinenStore = LinenStore.shared();
  private undoTimerId: number = -1;
  @Local recipients: string[] = [];
  @Local ccText: string = '';
  @Local recipientInput: string = '';
  @Local subjectText: string = '';
  @Local bodyText: string = '';
  @Local showCc: boolean = false;
  @Local attachmentName: string = '';
  @Local attachmentSize: string = '';
  @Local attachmentMime: string = 'application/octet-stream';
  @Local attachmentBytes: number = 0;
  @Local attachmentBase64: string = '';
  @Local draftId: string = '';
  @Local inReplyToId: string = '';
  @Local replyReferences: string[] = [];
  @Local polishing: boolean = false;
  @Local sending: boolean = false;
  @Local undoRemaining: number = 0;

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
    this.inReplyToId = prefill.inReplyToId;
    this.replyReferences = prefill.references.slice(0);
    if (prefill.attachment !== null) {
      this.attachmentName = prefill.attachment.name;
      this.attachmentSize = prefill.attachment.sizeText;
      this.attachmentMime = prefill.attachment.mimeType;
      this.attachmentBytes = prefill.attachment.sizeBytes;
      this.attachmentBase64 = prefill.attachment.contentBase64;
    }
  }

  aboutToDisappear(): void {
    if (this.undoRemaining > 0) {
      this.clearUndoTimer();
      this.autoSavePendingAsDraft();
      return;
    }
    this.clearUndoTimer();
  }

  clearUndoTimer(): void {
    if (this.undoTimerId !== -1) {
      clearInterval(this.undoTimerId);
      this.undoTimerId = -1;
    }
    this.undoRemaining = 0;
  }

  autoSavePendingAsDraft(): void {
    const draft = this.store.saveDraft(
      this.recipients,
      this.ccText,
      this.subjectText,
      this.bodyText,
      this.buildCurrentAttachment(),
      this.draftId
    );
    this.draftId = draft.id;
  }

  cancelUndoOnEdit(): void {
    if (this.undoRemaining <= 0) {
      return;
    }
    this.clearUndoTimer();
    this.petShowToast('内容已修改，已自动暂停发送倒计时');
  }

  handleClose(): void {
    if (this.undoRemaining > 0) {
      this.clearUndoTimer();
      this.autoSavePendingAsDraft();
      this.petShowToast('已取消发送并暂存至草稿箱');
      this.onClose();
      return;
    }
    this.clearUndoTimer();
    this.onClose();
  }

  petShowToast(message: string): void {
    showLinenToast(this.getUIContext(), message, 1600);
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
    this.cancelUndoOnEdit();
    this.recipients = this.recipients.filter((item: string): boolean => item !== address);
  }

  buildCurrentAttachment(): MailAttachment | null {
    if (this.attachmentName.length === 0) {
      return null;
    }
    return new MailAttachment(
      this.attachmentName,
      this.attachmentSize,
      this.attachmentMime,
      false,
      '',
      this.attachmentBytes,
      '',
      this.attachmentBase64
    );
  }

  handlePickAttachment(): void {
    this.cancelUndoOnEdit();
    const ctx = this.store.getAbilityContext();
    if (ctx === null) {
      this.petShowToast('当前预览环境不支持系统文件选择器');
      return;
    }
    LinenFileService.pickBinaryAttachment(ctx).then((picked: PickedBinaryFile | null) => {
      if (picked === null) {
        return;
      }
      this.attachmentName = picked.fileName;
      this.attachmentSize = picked.sizeText;
      this.attachmentMime = picked.mimeType;
      this.attachmentBytes = picked.sizeBytes;
      this.attachmentBase64 = picked.base64;
      this.petShowToast(`已添加附件：${picked.fileName}`);
    }).catch((err: Object) => {
      this.petShowToast(extractErrorMessage(err, '读取附件失败'));
    });
  }

  cancelPendingSend(): void {
    if (this.undoRemaining <= 0) {
      return;
    }
    this.clearUndoTimer();
    this.petShowToast('已撤回发送，可继续编辑');
  }

  executeSendNow(): void {
    if (this.sending) {
      return;
    }
    this.sending = true;
    const attachment: MailAttachment | null = this.buildCurrentAttachment();
    const replyRef: string | undefined = this.inReplyToId.length > 0 ? this.inReplyToId : undefined;
    const refs: string[] = this.replyReferences.slice(0);

    this.store.sendEmailNative(
      this.recipients,
      this.ccText,
      this.subjectText,
      this.bodyText,
      attachment,
      replyRef,
      refs
    ).then((msg: string) => {
      this.sending = false;
      if (this.draftId.length > 0) {
        this.store.deleteDraft(this.draftId);
      }
      this.petShowToast(msg);
      this.handleClose();
    }).catch((err: Object) => {
      this.sending = false;
      this.petShowToast(extractErrorMessage(err, '发送邮件失败'));
    });
  }

  handleSend(): void {
    if (this.sending || this.undoRemaining > 0) {
      return;
    }
    if (!this.canSend) {
      this.petShowToast('请至少填写一位收件人');
      return;
    }
    this.addRecipient();
    const undoSec: number = this.store.profile.undoSeconds > 0 ? 5 : 0;
    if (undoSec > 0) {
      this.undoRemaining = undoSec;
      this.undoTimerId = setInterval(() => {
        if (this.undoRemaining <= 1) {
          this.clearUndoTimer();
          this.executeSendNow();
        } else {
          this.undoRemaining -= 1;
        }
      }, 1000);
      return;
    }
    this.executeSendNow();
  }

  handleSaveDraft(): void {
    this.clearUndoTimer();
    const draft = this.store.saveDraft(
      this.recipients,
      this.ccText,
      this.subjectText,
      this.bodyText,
      this.buildCurrentAttachment(),
      this.draftId
    );
    this.draftId = draft.id;
    this.petShowToast('草稿已保存到本地');
    this.handleClose();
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
    this.store.polishDraftNative(this.bodyText).then((polished: string) => {
      this.polishing = false;
      if (polished.trim().length > 0) {
        this.bodyText = polished.trim();
        this.petShowToast('AI 润色完成');
      }
    }).catch((err: Object) => {
      this.polishing = false;
      this.petShowToast(extractErrorMessage(err, 'AI 润色失败'));
    });
  }

  @Builder
  topBar() {
    Row({ space: 4 }) {
      LinenIconButton({
        buttonIcon: 'close',
        buttonSize: 36,
        buttonIconSize: 20,
        onButtonTap: () => this.handleClose()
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
        Text(this.sending ? '发送中...' : (this.undoRemaining > 0 ? `${this.undoRemaining}s` : '发送'))
          .fontSize(13.5)
          .fontWeight(FontWeight.Medium)
          .fontColor(LinenColors.onPrimary)
      }
      .height(34)
      .padding({ left: 12, right: 14 })
      .borderRadius(17)
      .backgroundColor(this.canSend && !this.sending && this.undoRemaining === 0 ? LinenColors.primary : LinenColors.outline)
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
              if (this.recipientInput !== value) {
                this.cancelUndoOnEdit();
              }
              this.recipientInput = value;
            })
            .onSubmit((_enterKey: EnterKeyType) => {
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
              if (this.ccText !== value) {
                this.cancelUndoOnEdit();
              }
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
            if (this.subjectText !== value) {
              this.cancelUndoOnEdit();
            }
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

        if (this.undoRemaining > 0) {
          Row({ space: 10 }) {
            LinenIcon({ iconName: 'clock', iconSize: 16, iconColor: LinenColors.primary })
            Text(`将在 ${this.undoRemaining} 秒后正式发出`)
              .fontSize(12.5)
              .fontColor(LinenColors.onSurface)
              .layoutWeight(1)
            Text('立即撤回')
              .fontSize(12.5)
              .fontWeight(FontWeight.Bold)
              .fontColor(LinenColors.primary)
              .padding({ left: 10, right: 10, top: 5, bottom: 5 })
              .borderRadius(12)
              .backgroundColor(LinenColors.surfaceLowest)
              .onClick(() => this.cancelPendingSend())
          }
          .width('100%')
          .padding({ left: 14, right: 12, top: 8, bottom: 8 })
          .margin({ left: 10, right: 10, bottom: 8 })
          .borderRadius(14)
          .backgroundColor(LinenColors.surfaceContainer)
        }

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
              if (this.bodyText !== value) {
                this.cancelUndoOnEdit();
              }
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
                  this.attachmentBytes = 0;
                  this.attachmentBase64 = '';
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
              onButtonTap: () => this.handlePickAttachment()
            })
            LinenIconButton({
              buttonIcon: 'image',
              buttonSize: 36,
              buttonIconSize: 19,
              onButtonTap: () => this.handlePickAttachment()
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
              buttonColor: this.store.profile.undoSeconds > 0 ? LinenColors.primary : LinenColors.onSurfaceVariant,
              onButtonTap: () => {
                const enabled: boolean = this.store.profile.undoSeconds > 0;
                this.petShowToast(enabled ? '已开启 5 秒发信撤回缓冲，可在系统设置调整' : '已关闭发信撤回缓冲，点击发送将立即发出');
              }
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
