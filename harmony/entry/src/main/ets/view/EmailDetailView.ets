import { webview } from '@kit.ArkWeb';
import { LinenColors } from '../theme/LinenTheme';
import { LinenIcon } from '../common/LinenIcon';
import { showLinenToast } from '../common/LinenToast';
import { LinenAvatar, LinenIconButton, LinenTagPill } from '../common/LinenWidgets';
import { EmailItem, MailAttachment } from '../model/LinenModels';
import { LinenStore } from '../store/LinenStore';
import { LinenFileService } from '../service/LinenFileService';
import { extractErrorMessage } from '../service/LinenNativeBridge';
import { AttachmentBase64Dto } from '../service/LinenNativeDtos';

function stripScriptTags(rawHtml: string): string {
  return rawHtml
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?>[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[^>]*>/gi, '')
    .replace(/<meta[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(href|src|action|xlink:href)\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*'|javascript:[^\s>]+)/gi, ' $1="#"');
}

function buildSandboxedEmailDocument(rawHtml: string): string {
  const safeBody: string = stripScriptTags(rawHtml);
  return '<!doctype html><html><head><meta charset="utf-8" />'
    + '<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=2.0" />'
    + '<style>'
    + 'html,body{margin:0;padding:6px 2px;background:#FFF8F6;color:#231914;'
    + 'font-family:-apple-system,HarmonyOS Sans,sans-serif;font-size:15px;line-height:1.72;word-break:break-word;}'
    + 'img{max-width:100% !important;height:auto !important;border-radius:8px;}'
    + 'table{max-width:100% !important;border-collapse:collapse;}'
    + 'a{color:#903F00;text-decoration:underline;}'
    + 'blockquote{margin:10px 0;padding:4px 12px;border-left:2px solid #D5C3B5;color:#5A4336;}'
    + '</style></head><body>'
    + safeBody
    + '</body></html>';
}

function isRemoteResourceUrl(rawUrl: string): boolean {
  const normalized: string = rawUrl.trim().toLowerCase();
  return normalized.indexOf('http://') === 0
    || normalized.indexOf('https://') === 0
    || normalized.indexOf('//') === 0;
}

@ComponentV2
export struct EmailDetailView {
  private store: LinenStore = LinenStore.shared();
  private webController: webview.WebviewController = new webview.WebviewController();
  @Param detailEmailId: string = '';
  @Local requestEpoch: number = 0;
  @Local expandedHeaders: boolean = false;
  @Local replyText: string = '';
  @Local sendingReply: boolean = false;
  @Local translationShown: boolean = false;
  @Local translating: boolean = false;
  @Local translatedText: string = '';
  @Local summaryShown: boolean = false;
  @Local summarizing: boolean = false;
  @Local summaryText: string = '';
  @Local richHtmlMode: boolean = true;
  @Local allowRemoteImages: boolean = false;
  @Local blockedRemoteCount: number = 0;
  @Local webAttached: boolean = false;
  @Local downloadingAttId: string = '';
  @Event onClose: () => void = () => {
  };
  @Event onReply: (emailId: string) => void = () => {
  };
  @Event onForward: (emailId: string) => void = () => {
  };

  @Monitor('detailEmailId')
  onDetailEmailIdChanged(): void {
    this.resetDetailState();
    if (this.webAttached && this.richHtmlMode && this.emailData.bodyHtml.trim().length > 0) {
      this.loadSandboxedHtml(this.emailData.bodyHtml);
    }
    this.fetchHtmlForCurrentEmail();
  }

  aboutToAppear(): void {
    this.resetDetailState();
    this.fetchHtmlForCurrentEmail();
  }

  resetDetailState(): void {
    this.requestEpoch += 1;
    this.expandedHeaders = false;
    this.replyText = '';
    this.sendingReply = false;
    this.translationShown = false;
    this.translating = false;
    this.translatedText = '';
    this.summaryShown = false;
    this.summarizing = false;
    this.summaryText = '';
    this.richHtmlMode = true;
    this.allowRemoteImages = false;
    this.blockedRemoteCount = 0;
    this.downloadingAttId = '';
  }

  fetchHtmlForCurrentEmail(): void {
    const targetId: string = this.detailEmailId;
    const epoch: number = this.requestEpoch;
    if (targetId.length > 0 && this.store.nativeReady) {
      this.store.fetchEmailHtmlNative(targetId).then((html: string) => {
        if (this.detailEmailId !== targetId || this.requestEpoch !== epoch) {
          return;
        }
        if (html.length > 0 && this.webAttached && this.richHtmlMode) {
          this.loadSandboxedHtml(html);
        }
      }).catch(() => {
        // Plain-text paragraphs remain visible as fallback
      });
    }
  }

  get emailData(): EmailItem {
    return this.store.getEmailByIdOrEmpty(this.detailEmailId);
  }

  get emailExists(): boolean {
    return this.emailData.id.length > 0;
  }

  get hasHtmlBody(): boolean {
    return this.emailData.bodyHtml.trim().length > 0;
  }

  get paletteIndex(): number {
    const item = this.emailData;
    if (item.initials.length === 0) {
      return 0;
    }
    return item.initials.charCodeAt(0) % 5;
  }

  petShowToast(message: string): void {
    showLinenToast(this.getUIContext(), message, 1800);
  }

  loadSandboxedHtml(rawHtml: string): void {
    if (!this.webAttached || !this.richHtmlMode || rawHtml.trim().length === 0) {
      return;
    }
    try {
      const doc: string = buildSandboxedEmailDocument(rawHtml);
      this.webController.loadData(doc, 'text/html', 'UTF-8', 'about:blank', 'about:blank');
    } catch (_err) {
      this.webAttached = false;
      this.richHtmlMode = false;
    }
  }

  sendQuickReply(item: EmailItem): void {
    if (this.sendingReply) {
      return;
    }
    if (this.replyText.trim().length === 0) {
      this.petShowToast('请先输入回复内容');
      return;
    }
    const targetId: string = this.detailEmailId;
    const epoch: number = this.requestEpoch;
    this.sendingReply = true;
    const replyRef: string | undefined = item.messageId.length > 0 ? item.messageId : undefined;
    const refs: string[] = item.references.slice(0);
    if (item.messageId.length > 0 && refs.indexOf(item.messageId) < 0) {
      refs.push(item.messageId);
    }
    this.store.sendEmailNative(
      [item.emailAddress],
      '',
      item.subject.indexOf('回复：') === 0 ? item.subject : `回复：${item.subject}`,
      this.replyText,
      null,
      replyRef,
      refs
    ).then((msg: string) => {
      if (this.detailEmailId === targetId && this.requestEpoch === epoch) {
        this.sendingReply = false;
        this.replyText = '';
      }
      this.petShowToast(msg);
    }).catch((err: Object) => {
      if (this.detailEmailId === targetId && this.requestEpoch === epoch) {
        this.sendingReply = false;
      }
      this.petShowToast(extractErrorMessage(err, '快捷回复失败'));
    });
  }

  toggleTranslation(item: EmailItem): void {
    if (this.translationShown) {
      this.translationShown = false;
      return;
    }
    if (this.translating) {
      return;
    }
    const targetId: string = this.detailEmailId;
    const epoch: number = this.requestEpoch;
    this.translating = true;
    this.store.translateEmailNative(item).then((text: string) => {
      if (this.detailEmailId !== targetId || this.requestEpoch !== epoch) {
        return;
      }
      this.translating = false;
      this.translatedText = text;
      this.translationShown = true;
    }).catch((err: Object) => {
      if (this.detailEmailId !== targetId || this.requestEpoch !== epoch) {
        return;
      }
      this.translating = false;
      this.petShowToast(extractErrorMessage(err, 'AI 翻译失败'));
    });
  }

  toggleSummary(item: EmailItem): void {
    if (this.summaryShown) {
      this.summaryShown = false;
      return;
    }
    if (this.summarizing) {
      return;
    }
    const targetId: string = this.detailEmailId;
    const epoch: number = this.requestEpoch;
    this.summarizing = true;
    this.store.summarizeEmailNative(item).then((text: string) => {
      if (this.detailEmailId !== targetId || this.requestEpoch !== epoch) {
        return;
      }
      this.summarizing = false;
      this.summaryText = text;
      this.summaryShown = true;
    }).catch((err: Object) => {
      if (this.detailEmailId !== targetId || this.requestEpoch !== epoch) {
        return;
      }
      this.summarizing = false;
      this.petShowToast(extractErrorMessage(err, '生成 AI 摘要失败'));
    });
  }

  handleSaveAttachment(attachment: MailAttachment): void {
    if (this.downloadingAttId.length > 0) {
      return;
    }
    const ctx = this.store.getAbilityContext();
    if (ctx === null) {
      this.petShowToast('当前环境不支持系统文件保存器');
      return;
    }
    if (attachment.contentBase64.length > 0) {
      LinenFileService.saveBase64File(ctx, attachment.name, attachment.contentBase64).then((saved: string | null) => {
        if (saved !== null) {
          this.petShowToast(`已保存附件：${saved}`);
        }
      }).catch((err: Object) => {
        this.petShowToast(extractErrorMessage(err, '保存附件失败'));
      });
      return;
    }
    if (!this.store.nativeReady || attachment.id.length === 0) {
      this.petShowToast('当前为预览示例附件，加载原生内核后支持实时拉取并另存');
      return;
    }

    const targetId: string = this.detailEmailId;
    const epoch: number = this.requestEpoch;
    this.downloadingAttId = attachment.id;
    this.store.downloadAttachmentBase64Native(attachment.id, attachment.name).then((dto: AttachmentBase64Dto) => {
      LinenFileService.saveBase64File(ctx, dto.fileName, dto.base64).then((saved: string | null) => {
        if (this.detailEmailId === targetId && this.requestEpoch === epoch) {
          this.downloadingAttId = '';
        }
        if (saved !== null) {
          attachment.cached = true;
          this.petShowToast(`已保存附件：${saved}`);
        }
      }).catch((err: Object) => {
        if (this.detailEmailId === targetId && this.requestEpoch === epoch) {
          this.downloadingAttId = '';
        }
        this.petShowToast(extractErrorMessage(err, '另存附件失败'));
      });
    }).catch((err: Object) => {
      if (this.detailEmailId === targetId && this.requestEpoch === epoch) {
        this.downloadingAttId = '';
      }
      this.petShowToast(extractErrorMessage(err, '拉取附件内容失败'));
    });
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
        Text(`${attachment.sizeText} · ${attachment.cached ? '已缓存到本地' : '点击另存后拉取缓存'}`)
          .fontSize(10.5)
          .fontColor(LinenColors.onSurfaceVariant)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)

      Row({ space: 3 }) {
        LinenIcon({ iconName: 'download', iconSize: 15, iconColor: LinenColors.primary })
        Text(this.downloadingAttId === attachment.id && attachment.id.length > 0 ? '拉取中' : '另存')
          .fontSize(12)
          .fontColor(LinenColors.primary)
      }
      .padding({ left: 8, right: 8, top: 5, bottom: 5 })
      .borderRadius(10)
      .backgroundColor(LinenColors.surfaceLow)
      .onClick(() => this.handleSaveAttachment(attachment))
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
  htmlSandboxBlock(item: EmailItem) {
    Column({ space: 8 }) {
      Row({ space: 8 }) {
        Row({ space: 4 }) {
          LinenIcon({ iconName: 'shield', iconSize: 13, iconColor: LinenColors.secondary })
          Text(this.allowRemoteImages
            ? '已允许加载远程图片'
            : (this.blockedRemoteCount > 0 ? `已拦截 ${this.blockedRemoteCount} 个远程追踪资源` : '已开启追踪像素防护'))
            .fontSize(11)
            .fontColor(LinenColors.onSurfaceVariant)
            .layoutWeight(1)
        }
        .layoutWeight(1)

        if (!this.allowRemoteImages && this.richHtmlMode) {
          Text('显示远程图')
            .fontSize(11)
            .fontColor(LinenColors.primary)
            .onClick(() => {
              this.allowRemoteImages = true;
              this.blockedRemoteCount = 0;
              if (this.webAttached) {
                this.loadSandboxedHtml(item.bodyHtml);
              }
            })
        }

        Text(this.richHtmlMode ? '纯文本' : '富文本')
          .fontSize(11)
          .fontColor(LinenColors.primary)
          .onClick(() => {
            if (this.richHtmlMode) {
              this.webAttached = false;
              this.richHtmlMode = false;
            } else {
              this.webAttached = false;
              this.richHtmlMode = true;
            }
          })
      }
      .width('100%')
      .padding({ left: 10, right: 10, top: 7, bottom: 7 })
      .borderRadius(10)
      .backgroundColor(LinenColors.surfaceLow)

      if (this.richHtmlMode) {
        Web({ src: 'about:blank', controller: this.webController })
          .width('100%')
          .layoutMode(WebLayoutMode.FIT_CONTENT)
          .backgroundColor(LinenColors.background)
          .javaScriptAccess(false)
          .domStorageAccess(false)
          .fileAccess(false)
          .geolocationAccess(false)
          .mixedMode(MixedMode.None)
          .onControllerAttached(() => {
            this.webAttached = true;
            this.loadSandboxedHtml(this.emailData.bodyHtml);
          })
          .onDisAppear(() => {
            this.webAttached = false;
          })
          .onInterceptRequest((event) => {
            if (event === undefined || event === null || event.request === undefined || event.request === null) {
              return null;
            }
            const url: string = event.request.getRequestUrl();
            if (isRemoteResourceUrl(url) && !this.allowRemoteImages) {
              this.blockedRemoteCount += 1;
              const blocked: WebResourceResponse = new WebResourceResponse();
              blocked.setResponseData('');
              blocked.setResponseEncoding('utf-8');
              blocked.setResponseMimeType('text/plain');
              blocked.setResponseCode(204);
              blocked.setReasonMessage('Tracker Blocked');
              return blocked;
            }
            return null;
          })
      }
    }
    .width('100%')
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
              if (item.allAttachments.length > 0) {
                Text(`· 含 ${item.allAttachments.length} 个附件`)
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

          if (this.hasHtmlBody) {
            this.htmlSandboxBlock(item)
          }

          if (!this.hasHtmlBody || !this.richHtmlMode) {
            Column({ space: 14 }) {
              ForEach(item.paragraphs, (paragraph: string) => {
                Text(paragraph)
                  .fontSize(15)
                  .lineHeight(26)
                  .fontColor(LinenColors.onSurface)
                  .width('100%')
              }, (paragraph: string, index: number): string => `${index}-${paragraph.substring(0, 10)}`)

              if (item.signoff.length > 0) {
                Text(item.signoff)
                  .fontSize(14.5)
                  .lineHeight(24)
                  .fontColor(LinenColors.onSurfaceVariant)
                  .width('100%')
              }
            }
            .width('100%')
            .margin({ top: 4 })
          }

          if (item.allAttachments.length > 0) {
            Column({ space: 8 }) {
              Row({ space: 5 }) {
                LinenIcon({ iconName: 'paperclip', iconSize: 14, iconColor: LinenColors.onSurfaceVariant })
                Text(`附件 · ${item.allAttachments.length}`)
                  .fontSize(12)
                  .fontWeight(FontWeight.Bold)
                  .fontColor(LinenColors.onSurfaceVariant)
              }

              ForEach(item.allAttachments, (att: MailAttachment) => {
                this.attachmentCard(att)
              }, (att: MailAttachment, idx: number): string => `${att.id}-${att.name}-${idx}`)
            }
            .alignItems(HorizontalAlign.Start)
            .width('100%')
          }

          Row({ space: 8 }) {
            Row({ space: 4 }) {
              LinenIcon({ iconName: 'sparkle', iconSize: 14, iconColor: LinenColors.primary })
              Text(this.translating ? '翻译中...' : (this.translationShown ? '收起译文' : 'AI 翻译'))
                .fontSize(12)
                .fontColor(LinenColors.primary)
            }
            .padding({ left: 10, right: 10, top: 6, bottom: 6 })
            .borderRadius(12)
            .backgroundColor(LinenColors.surfaceLow)
            .onClick(() => this.toggleTranslation(item))

            Row({ space: 4 }) {
              LinenIcon({ iconName: 'sparkle', iconSize: 14, iconColor: LinenColors.secondary })
              Text(this.summarizing ? '提炼中...' : (this.summaryShown ? '收起摘要' : '生成摘要'))
                .fontSize(12)
                .fontColor(LinenColors.secondary)
            }
            .padding({ left: 10, right: 10, top: 6, bottom: 6 })
            .borderRadius(12)
            .backgroundColor(LinenColors.secondaryContainer)
            .onClick(() => this.toggleSummary(item))
          }
          .width('100%')

          if (this.summaryShown) {
            Text(this.summaryText)
              .fontSize(13.5)
              .lineHeight(22)
              .fontColor(LinenColors.onSurface)
              .width('100%')
              .padding(12)
              .borderRadius(14)
              .backgroundColor(LinenColors.secondaryContainer)
          }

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
              .backgroundColor(this.sendingReply ? LinenColors.outline : LinenColors.primary)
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
