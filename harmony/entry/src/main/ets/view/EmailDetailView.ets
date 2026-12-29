import { Want } from '@kit.AbilityKit';
import { webview } from '@kit.ArkWeb';
import { pasteboard } from '@kit.BasicServicesKit';
import { LinenColors, LinenRadii } from '../theme/LinenTheme';
import { LinenIcon } from '../common/LinenIcon';
import { showLinenToast } from '../common/LinenToast';
import { EmailThreadGroup, isEmailSentBySelf } from '../common/EmailThreading';
import { LinenAvatar, LinenIconButton, LinenTagPill } from '../common/LinenWidgets';
import { EmailItem, MailAttachment } from '../model/LinenModels';
import { LinenStore, ReplyAllTargets } from '../store/LinenStore';
import { LinenFileService } from '../service/LinenFileService';
import { extractErrorMessage } from '../service/LinenNativeBridge';
import { AttachmentBase64Dto } from '../service/LinenNativeDtos';

function stripScriptTags(rawHtml: string): string {
  return rawHtml
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?>[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[^>]*>/gi, '')
    .replace(/<base[^>]*>/gi, '')
    .replace(/<meta[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(href|src|action|xlink:href)\s*=\s*(?:"\s*(?:javascript|vbscript|data:text\/html):?[^"]*"|'\s*(?:javascript|vbscript|data:text\/html):?[^']*'|(?:javascript|vbscript):[^\s>]+)/gi, ' $1="#"');
}

function isInvisibleTrackingImgTag(tag: string): boolean {
  // Never remove embedded inline data images
  if (/\ssrc\s*=\s*["']?\s*data:image\//i.test(tag)) {
    return false;
  }
  const widthAttrMatch = tag.match(/\bwidth\s*=\s*["']?\s*([01])(?:px)?\s*["']?(?=[\s/>])/i);
  const heightAttrMatch = tag.match(/\bheight\s*=\s*["']?\s*([01])(?:px)?\s*["']?(?=[\s/>])/i);
  if (widthAttrMatch !== null && heightAttrMatch !== null) {
    return true;
  }
  const styleMatch = tag.match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  if (styleMatch !== null) {
    const styleVal: string = (styleMatch[1] ?? styleMatch[2] ?? '').toLowerCase();
    if (/display\s*:\s*none/.test(styleVal)
      || /visibility\s*:\s*hidden/.test(styleVal)
      || /opacity\s*:\s*0(?:\.0+)?(?:\s*[;]|$)/.test(styleVal)) {
      return true;
    }
    const tinyW: boolean = /(?:^|;)\s*(?:max-)?width\s*:\s*[01]px\b/.test(styleVal);
    const tinyH: boolean = /(?:^|;)\s*(?:max-)?height\s*:\s*[01]px\b/.test(styleVal);
    if (tinyW && tinyH) {
      return true;
    }
  }
  return false;
}

function stripTrackingPixels(html: string): string {
  return html.replace(/<img\b[^>]*>/gi, (imgTag: string): string => {
    return isInvisibleTrackingImgTag(imgTag) ? '' : imgTag;
  });
}

function buildSandboxedEmailDocument(rawHtml: string): string {
  const safeBody: string = stripTrackingPixels(stripScriptTags(rawHtml))
    .replace(/(\ssrc\s*=\s*["'])\/\//gi, '$1https://');
  return '<!doctype html><html><head><meta charset="utf-8" />'
    + '<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=2.0" />'
    + '<style>'
    + 'html,body{margin:0;padding:4px 2px;background:#FFF8F6;color:#231914;'
    + 'font-family:-apple-system,HarmonyOS Sans,sans-serif;font-size:15px;line-height:1.72;word-break:break-word;overflow-wrap:anywhere;}'
    + 'img{max-width:100% !important;height:auto !important;border-radius:8px;}'
    + 'table{max-width:100% !important;border-collapse:collapse;box-sizing:border-box;}'
    + 'pre,code{white-space:pre-wrap;word-break:break-word;}'
    + 'a{color:#903F00;text-decoration:underline;}'
    + 'blockquote{margin:10px 0;padding:4px 12px;border-left:2px solid #D5C3B5;color:#5A4336;}'
    + '</style></head><body>'
    + safeBody
    + '</body></html>';
}

function isSafeHttpUrl(rawUrl: string): boolean {
  const trimmed: string = rawUrl.trim().toLowerCase();
  return trimmed.indexOf('https://') === 0 || trimmed.indexOf('http://') === 0;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    const data: pasteboard.PasteData = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, text);
    const systemPasteboard: pasteboard.SystemPasteboard = pasteboard.getSystemPasteboard();
    await systemPasteboard.setData(data);
    return true;
  } catch (_err) {
    return false;
  }
}

interface LangOption {
  code: string;
  label: string;
}

const TRANSLATION_LANGS: LangOption[] = [
  { code: 'auto', label: '自动' },
  { code: 'zh', label: '中文' },
  { code: 'en', label: 'EN' },
  { code: 'ja', label: '日语' }
];

@ComponentV2
export struct EmailDetailView {
  private store: LinenStore = LinenStore.shared();
  private webController: webview.WebviewController = new webview.WebviewController();
  @Param detailEmailId: string = '';
  @Local requestEpoch: number = 0;
  @Local expandedHeaders: boolean = false;
  @Local replyText: string = '';
  @Local quickReplyExpanded: boolean = false;
  @Local quickReplyAll: boolean = false;
  @Local sendingReply: boolean = false;

  // AI states
  @Local aiTab: string = 'summary';
  @Local translating: boolean = false;
  @Local translatedText: string = '';
  @Local summarizing: boolean = false;
  @Local summaryText: string = '';

  // ArkWeb single-track smart rendering & race-free state machine
  @Local webAttached: boolean = false;
  @Local webRenderFailed: boolean = false;
  @Local webInitialPageEnded: boolean = false;
  @Local loadedHtmlSignature: string = '';

  // On-demand hydration & reverse-chronological thread states
  @Local hydratingBody: boolean = false;
  @Local expandedIds: string[] = [];
  @Local hydratingCardId: string = '';

  // Attachments & bottom sheet: '' | 'attachments' | 'ai' | 'more'
  @Local downloadingAttId: string = '';
  @Local sheetMode: string = '';

  @Event onClose: () => void = () => {
  };
  @Event onReply: (emailId: string, draftBody: string) => void = () => {
  };
  @Event onReplyAll: (emailId: string, draftBody: string) => void = () => {
  };
  @Event onForward: (emailId: string) => void = () => {
  };

  @Monitor('detailEmailId')
  onDetailEmailIdChanged(): void {
    this.resetDetailState();
    this.ensureHtmlLoaded(this.primaryEmail.bodyHtml);
    this.fetchHtmlForCurrentEmail();
  }

  aboutToAppear(): void {
    this.resetDetailState();
    this.fetchHtmlForCurrentEmail();
  }

  initThreadExpandedIds(): void {
    const thread: EmailThreadGroup | null = this.activeThread;
    if (thread === null || thread.messageCount < 2) {
      this.expandedIds = [];
      return;
    }
    const ids: string[] = [thread.latestMessage.id];
    if (this.detailEmailId.length > 0 && ids.indexOf(this.detailEmailId) < 0) {
      ids.push(this.detailEmailId);
    }
    for (let i: number = 0; i < thread.messages.length; i++) {
      const msg: EmailItem = thread.messages[i];
      if (msg.unread && ids.indexOf(msg.id) < 0) {
        ids.push(msg.id);
      }
    }
    this.expandedIds = ids;
  }

  resetDetailState(): void {
    this.requestEpoch += 1;
    this.expandedHeaders = false;
    this.replyText = '';
    this.quickReplyExpanded = false;
    this.quickReplyAll = false;
    this.sendingReply = false;
    this.aiTab = 'summary';
    this.translating = false;
    this.translatedText = '';
    this.summarizing = false;
    this.summaryText = '';
    this.webRenderFailed = false;
    if (!this.webAttached) {
      this.webInitialPageEnded = false;
    }
    this.loadedHtmlSignature = '';
    this.hydratingBody = false;
    this.hydratingCardId = '';
    this.downloadingAttId = '';
    this.sheetMode = '';
    this.initThreadExpandedIds();
  }

  fetchHtmlForCurrentEmail(): void {
    const item: EmailItem = this.primaryEmail;
    const targetId: string = item.id;
    const detailIdSnapshot: string = this.detailEmailId;
    const epoch: number = this.requestEpoch;
    if (targetId.length > 0 && this.store.nativeReady) {
      const needsHydration: boolean =
        item.paragraphs.length === 0 &&
        item.bodyHtml.trim().length === 0 &&
        item.remoteUid > 0;
      if (needsHydration) {
        this.hydratingBody = true;
      }
      this.store.fetchEmailHtmlNative(targetId).then((html: string) => {
        if (this.detailEmailId !== detailIdSnapshot || this.requestEpoch !== epoch) {
          return;
        }
        this.hydratingBody = false;
        if (html.trim().length > 0) {
          this.ensureHtmlLoaded(html);
        }
      }).catch(() => {
        if (this.detailEmailId === detailIdSnapshot && this.requestEpoch === epoch) {
          this.hydratingBody = false;
        }
      });
    }
  }

  get emailData(): EmailItem {
    return this.store.getEmailByIdOrEmpty(this.detailEmailId);
  }

  get activeThread(): EmailThreadGroup | null {
    if (!this.store.profile.conversationThreading) {
      return null;
    }
    return this.store.getThreadForEmail(this.detailEmailId);
  }

  get isMultiThreadView(): boolean {
    const thread: EmailThreadGroup | null = this.activeThread;
    return this.store.profile.conversationThreading && thread !== null && thread.messageCount >= 2;
  }

  get primaryEmail(): EmailItem {
    const thread: EmailThreadGroup | null = this.activeThread;
    if (this.store.profile.conversationThreading && thread !== null && thread.messageCount >= 2) {
      return thread.latestMessage;
    }
    return this.emailData;
  }

  get allThreadExpanded(): boolean {
    const thread: EmailThreadGroup | null = this.activeThread;
    if (thread === null || thread.orderedMessages.length < 2) {
      return false;
    }
    for (let i: number = 0; i < thread.orderedMessages.length; i++) {
      if (this.expandedIds.indexOf(thread.orderedMessages[i].id) < 0) {
        return false;
      }
    }
    return true;
  }

  get emailExists(): boolean {
    return this.emailData.id.length > 0;
  }

  get hasHtmlBody(): boolean {
    return this.primaryEmail.bodyHtml.trim().length > 0;
  }

  get hasAiResult(): boolean {
    return this.summaryText.length > 0 || this.translatedText.length > 0;
  }

  get replyAllTargets(): ReplyAllTargets {
    return this.store.resolveReplyAllTargets(this.primaryEmail);
  }

  get paletteIndex(): number {
    return this.paletteIndexOf(this.primaryEmail);
  }

  paletteIndexOf(msg: EmailItem): number {
    if (msg.initials.length === 0) {
      return 0;
    }
    return msg.initials.charCodeAt(0) % 5;
  }

  isCardExpanded(emailId: string): boolean {
    return this.expandedIds.indexOf(emailId) >= 0;
  }

  isSentByMe(msg: EmailItem): boolean {
    return isEmailSentBySelf(msg, this.store.getOwnEmailsLower(), this.store.getSentFolderKeys());
  }

  getHistoricalPreview(msg: EmailItem): string {
    if (msg.preview.trim().length > 0) {
      return msg.preview.trim();
    }
    if (msg.paragraphs.length > 0 && msg.paragraphs[0].trim().length > 0) {
      return msg.paragraphs[0].trim();
    }
    return '点击展开查看历史邮件内容';
  }

  hydrateHistoricalCardIfNeeded(msg: EmailItem): void {
    if (!this.store.nativeReady || msg.paragraphs.length > 0 || msg.remoteUid <= 0) {
      return;
    }
    const detailIdSnapshot: string = this.detailEmailId;
    const epoch: number = this.requestEpoch;
    const cardId: string = msg.id;
    this.hydratingCardId = cardId;
    this.store.fetchEmailHtmlNative(cardId).then(() => {
      if (this.detailEmailId === detailIdSnapshot && this.requestEpoch === epoch && this.hydratingCardId === cardId) {
        this.hydratingCardId = '';
      }
    }).catch(() => {
      if (this.detailEmailId === detailIdSnapshot && this.requestEpoch === epoch && this.hydratingCardId === cardId) {
        this.hydratingCardId = '';
      }
    });
  }

  toggleCardExpand(msg: EmailItem): void {
    const idx: number = this.expandedIds.indexOf(msg.id);
    if (idx >= 0) {
      const next: string[] = [];
      for (let i: number = 0; i < this.expandedIds.length; i++) {
        if (this.expandedIds[i] !== msg.id) {
          next.push(this.expandedIds[i]);
        }
      }
      this.expandedIds = next;
    } else {
      this.expandedIds = this.expandedIds.concat([msg.id]);
      this.hydrateHistoricalCardIfNeeded(msg);
    }
  }

  toggleExpandAllThread(): void {
    const thread: EmailThreadGroup | null = this.activeThread;
    if (thread === null || thread.orderedMessages.length < 2) {
      return;
    }
    if (this.allThreadExpanded) {
      this.expandedIds = [thread.latestMessage.id];
    } else {
      const allIds: string[] = [];
      let firstUnhydrated: EmailItem | null = null;
      for (let i: number = 0; i < thread.orderedMessages.length; i++) {
        const m: EmailItem = thread.orderedMessages[i];
        allIds.push(m.id);
        if (i > 0 && firstUnhydrated === null && m.paragraphs.length === 0 && m.remoteUid > 0) {
          firstUnhydrated = m;
        }
      }
      this.expandedIds = allIds;
      if (firstUnhydrated !== null) {
        this.hydrateHistoricalCardIfNeeded(firstUnhydrated);
      }
    }
  }

  petShowToast(message: string): void {
    showLinenToast(this.getUIContext(), message, 1800);
  }

  computeHtmlSignature(rawHtml: string): string {
    const len: number = rawHtml.length;
    const head: string = rawHtml.substring(0, 48);
    const tail: string = len > 32 ? rawHtml.substring(len - 32) : rawHtml;
    return `${this.primaryEmail.id}:${len}:${head}:${tail}`;
  }

  ensureHtmlLoaded(rawHtml: string): void {
    if (!this.webAttached || !this.webInitialPageEnded || this.webRenderFailed || rawHtml.trim().length === 0) {
      return;
    }
    const sig: string = this.computeHtmlSignature(rawHtml);
    if (this.loadedHtmlSignature === sig) {
      return;
    }
    try {
      const doc: string = buildSandboxedEmailDocument(rawHtml);
      this.loadedHtmlSignature = sig;
      this.webController.loadData(doc, 'text/html', 'UTF-8', 'about:blank', 'about:blank');
    } catch (_err) {
      this.webRenderFailed = true;
      this.webAttached = false;
      this.webInitialPageEnded = false;
      this.loadedHtmlSignature = '';
    }
  }

  openExternalUrl(rawUrl: string): void {
    if (!isSafeHttpUrl(rawUrl)) {
      return;
    }
    const ctx = this.store.getAbilityContext();
    if (ctx === null) {
      this.petShowToast('当前环境不支持调起系统浏览器');
      return;
    }
    const want: Want = {
      action: 'ohos.want.action.viewData',
      entities: ['entity.system.browsable'],
      uri: rawUrl.trim()
    };
    ctx.startAbility(want).catch((err: Object) => {
      this.petShowToast(extractErrorMessage(err, '无法打开外部链接'));
    });
  }

  openFullReply(replyAll: boolean = false): void {
    const draft: string = this.replyText;
    const targetEmailId: string = this.primaryEmail.id;
    this.replyText = '';
    this.quickReplyExpanded = false;
    if (replyAll && this.replyAllTargets.isMultiParty) {
      this.onReplyAll(targetEmailId, draft);
    } else {
      this.onReply(targetEmailId, draft);
    }
  }

  sendQuickReply(item: EmailItem): void {
    if (this.sendingReply) {
      return;
    }
    const cleanReply: string = this.replyText.trim();
    if (cleanReply.length === 0) {
      this.petShowToast('请先输入回复内容');
      return;
    }
    const targetId: string = this.detailEmailId;
    const epoch: number = this.requestEpoch;
    const useReplyAll: boolean = this.quickReplyAll && this.replyAllTargets.isMultiParty;
    this.sendingReply = true;
    this.store.sendQuickReplyNative(item, cleanReply, useReplyAll).then((msg: string) => {
      if (this.detailEmailId === targetId && this.requestEpoch === epoch) {
        this.sendingReply = false;
        this.replyText = '';
        this.quickReplyExpanded = false;
      }
      this.petShowToast(useReplyAll ? '已回复全部' : msg);
    }).catch((err: Object) => {
      if (this.detailEmailId === targetId && this.requestEpoch === epoch) {
        this.sendingReply = false;
      }
      this.petShowToast(extractErrorMessage(err, '快捷回复失败'));
    });
  }

  runSummary(item: EmailItem, forceRefresh: boolean): void {
    if (this.summarizing) {
      return;
    }
    const targetId: string = this.detailEmailId;
    const epoch: number = this.requestEpoch;
    this.aiTab = 'summary';
    this.summarizing = true;
    this.store.summarizeEmailNative(item, forceRefresh).then((text: string) => {
      if (this.detailEmailId !== targetId || this.requestEpoch !== epoch) {
        return;
      }
      this.summarizing = false;
      this.summaryText = text;
    }).catch((err: Object) => {
      if (this.detailEmailId !== targetId || this.requestEpoch !== epoch) {
        return;
      }
      this.summarizing = false;
      this.petShowToast(extractErrorMessage(err, '生成 AI 摘要失败'));
    });
  }

  runTranslation(item: EmailItem, forceRefresh: boolean): void {
    if (this.translating) {
      return;
    }
    const targetId: string = this.detailEmailId;
    const epoch: number = this.requestEpoch;
    this.aiTab = 'translate';
    this.translating = true;
    this.store.translateEmailNative(item, forceRefresh).then((text: string) => {
      if (this.detailEmailId !== targetId || this.requestEpoch !== epoch) {
        return;
      }
      this.translating = false;
      this.translatedText = text;
    }).catch((err: Object) => {
      if (this.detailEmailId !== targetId || this.requestEpoch !== epoch) {
        return;
      }
      this.translating = false;
      this.petShowToast(extractErrorMessage(err, 'AI 翻译失败'));
    });
  }

  openAiSheet(defaultTab: string): void {
    this.aiTab = defaultTab;
    this.sheetMode = 'ai';
  }

  handleCopyAiResult(text: string): void {
    if (text.trim().length === 0) {
      return;
    }
    copyTextToClipboard(text).then((ok: boolean) => {
      this.petShowToast(ok ? '已复制结果到剪贴板' : '复制失败，请重试');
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
      .width(38)
      .height(38)
      .borderRadius(11)
      .backgroundColor(LinenColors.surfaceLow)

      Column({ space: 2 }) {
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
      .padding({ left: 9, right: 9, top: 5, bottom: 5 })
      .borderRadius(10)
      .backgroundColor(LinenColors.surfaceLow)
      .onClick(() => this.handleSaveAttachment(attachment))
    }
    .width('100%')
    .padding(10)
    .borderRadius(14)
    .backgroundColor(LinenColors.surfaceLow)
  }

  @Builder
  topAttachmentStrip(item: EmailItem) {
    Scroll() {
      Row({ space: 8 }) {
        ForEach(item.allAttachments, (att: MailAttachment) => {
          Row({ space: 5 }) {
            LinenIcon({
              iconName: att.isImage ? 'image' : 'file',
              iconSize: 14,
              iconColor: LinenColors.primary
            })
            Text(att.name)
              .fontSize(12)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onSurface)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .constraintSize({ maxWidth: 132 })
            Text(`· ${att.sizeText}`)
              .fontSize(11)
              .fontColor(LinenColors.onSurfaceVariant)
              .maxLines(1)
            if (this.downloadingAttId === att.id && att.id.length > 0) {
              Text('拉取中')
                .fontSize(11)
                .fontColor(LinenColors.primary)
            } else {
              LinenIcon({ iconName: 'download', iconSize: 13, iconColor: LinenColors.primary })
            }
          }
          .height(32)
          .padding({ left: 10, right: 10 })
          .borderRadius(LinenRadii.chip)
          .backgroundColor(LinenColors.surfaceLow)
          .onClick(() => this.handleSaveAttachment(att))
        }, (att: MailAttachment, idx: number): string => `strip-${att.id}-${att.name}-${idx}`)

        if (item.allAttachments.length > 2) {
          Text(`全部 (${item.allAttachments.length})`)
            .fontSize(12)
            .fontWeight(FontWeight.Medium)
            .fontColor(LinenColors.primary)
            .height(32)
            .padding({ left: 10, right: 10 })
            .borderRadius(LinenRadii.chip)
            .backgroundColor(LinenColors.surfaceContainer)
            .onClick(() => {
              this.sheetMode = 'attachments';
            })
        }
      }
      .alignItems(VerticalAlign.Center)
    }
    .scrollable(ScrollDirection.Horizontal)
    .scrollBar(BarState.Off)
    .width('100%')
    .height(36)
  }

  @Builder
  headerBar(item: EmailItem) {
    Column() {
      Row({ space: 2 }) {
        LinenIconButton({
          buttonIcon: 'back',
          buttonSize: 36,
          buttonIconSize: 20,
          onButtonTap: () => this.onClose()
        })

        Text('邮件详情')
          .fontSize(16.5)
          .fontWeight(FontWeight.Bold)
          .fontColor(LinenColors.onSurface)
          .layoutWeight(1)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .margin({ left: 2 })

        if (item.allAttachments.length > 0) {
          Stack({ alignContent: Alignment.TopEnd }) {
            LinenIconButton({
              buttonIcon: 'paperclip',
              buttonSize: 36,
              buttonIconSize: 19,
              buttonColor: LinenColors.onSurfaceVariant,
              onButtonTap: () => {
                this.sheetMode = 'attachments';
              }
            })
            Text(`${item.allAttachments.length}`)
              .fontSize(9)
              .fontWeight(FontWeight.Bold)
              .fontColor(LinenColors.onPrimary)
              .textAlign(TextAlign.Center)
              .constraintSize({ minWidth: 14 })
              .height(14)
              .padding({ left: 3, right: 3 })
              .borderRadius(LinenRadii.badge)
              .backgroundColor(LinenColors.primary)
              .margin({ top: 3, right: 2 })
          }
          .width(36)
          .height(36)
        }

        LinenIconButton({
          buttonIcon: 'sparkle',
          buttonSize: 36,
          buttonIconSize: 19,
          buttonColor: (this.translating || this.summarizing || this.hasAiResult)
            ? LinenColors.primary
            : LinenColors.onSurfaceVariant,
          buttonBackground: (this.translating || this.summarizing || this.hasAiResult)
            ? LinenColors.surfaceLow
            : Color.Transparent,
          onButtonTap: () => {
            this.openAiSheet(this.translatedText.length > 0 && this.summaryText.length === 0 ? 'translate' : 'summary');
          }
        })

        LinenIconButton({
          buttonIcon: item.starred ? 'starFilled' : 'star',
          buttonSize: 36,
          buttonIconSize: 19,
          buttonColor: item.starred ? LinenColors.primary : LinenColors.onSurfaceVariant,
          onButtonTap: () => {
            this.store.toggleStar(item.id);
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

        LinenIconButton({
          buttonIcon: 'more',
          buttonSize: 36,
          buttonIconSize: 19,
          onButtonTap: () => {
            this.sheetMode = 'more';
          }
        })
      }
      .width('100%')
      .height(44)
      .padding({ left: 6, right: 6 })
    }
    .width('100%')
    .padding({ top: this.store.topSafeAreaVp + 2 })
    .backgroundColor(LinenColors.background)
  }

  @Builder
  senderRow(item: EmailItem) {
    Row({ space: 10 }) {
      LinenAvatar({ avatarLabel: item.initials, avatarSize: 40, paletteIndex: this.paletteIndex })
      Column({ space: 3 }) {
        Row({ space: 6 }) {
          Row({ space: 6 }) {
            Text(item.sender)
              .fontSize(15)
              .fontWeight(FontWeight.Bold)
              .fontColor(LinenColors.onSurface)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .flexShrink(1)
            if (item.tag.length > 0) {
              LinenTagPill({
                tagText: item.tag,
                tagColor: LinenColors.surfaceContainer,
                tagTextColor: LinenColors.onSurfaceVariant
              })
            }
          }
          .layoutWeight(1)
          .alignItems(VerticalAlign.Center)

          Text(item.fullTime)
            .fontSize(11.5)
            .fontColor(LinenColors.onSurfaceVariant)
            .maxLines(1)
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)

        Row({ space: 6 }) {
          Text(item.emailAddress)
            .fontSize(12)
            .fontColor(LinenColors.onSurfaceVariant)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)
          Row({ space: 2 }) {
            Text(this.expandedHeaders ? '收起' : '详情')
              .fontSize(11)
              .fontColor(LinenColors.onSurfaceVariant)
            LinenIcon({
              iconName: this.expandedHeaders ? 'chevronUp' : 'chevronDown',
              iconSize: 15,
              iconColor: LinenColors.onSurfaceVariant
            })
          }
          .alignItems(VerticalAlign.Center)
          .padding({ left: 4, right: 2, top: 2, bottom: 2 })
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)
    }
    .width('100%')
    .alignItems(VerticalAlign.Center)
    .padding({ top: 2, bottom: 2 })
    .onClick(() => {
      this.expandedHeaders = !this.expandedHeaders;
    })
  }

  @Builder
  headerDetails(item: EmailItem) {
    Column({ space: 6 }) {
      if (item.emailAddress.length > 0) {
        Row({ space: 8 }) {
          Text('发件人')
            .fontSize(11)
            .fontColor(LinenColors.outline)
            .width(42)
          Text(`${item.sender} <${item.emailAddress}>`)
            .fontSize(11.5)
            .fontColor(LinenColors.onSurfaceVariant)
            .layoutWeight(1)
        }
        .width('100%')
      }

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
  }

  @Builder
  htmlSandboxBlock() {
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
      })
      .onPageEnd(() => {
        this.webInitialPageEnded = true;
        this.ensureHtmlLoaded(this.primaryEmail.bodyHtml);
      })
      .onDisAppear(() => {
        this.webAttached = false;
        this.webInitialPageEnded = false;
        this.loadedHtmlSignature = '';
      })
      .onLoadIntercept((event) => {
        if (event === undefined || event === null || event.data === undefined || event.data === null) {
          return false;
        }
        const url: string = event.data.getRequestUrl();
        const lower: string = url.trim().toLowerCase();
        if (lower === 'about:blank' || lower.indexOf('data:') === 0) {
          return false;
        }
        if (isSafeHttpUrl(url)) {
          this.openExternalUrl(url);
        }
        return true;
      })
  }

  @Builder
  pinnedReplyBar(item: EmailItem) {
    Column() {
      Column({ space: 8 }) {
        if (!this.quickReplyExpanded) {
          Row({ space: 4 }) {
            Row({ space: 6 }) {
              LinenIcon({ iconName: 'pencil', iconSize: 15, iconColor: LinenColors.onSurfaceVariant })
              Text(this.replyText.trim().length > 0
                ? `[草稿] ${this.replyText.trim()}`
                : `快速回复 ${item.sender}…`)
                .fontSize(13)
                .fontColor(this.replyText.trim().length > 0 ? LinenColors.primary : LinenColors.onSurfaceVariant)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .layoutWeight(1)
            }
            .layoutWeight(1)
            .height(38)
            .padding({ left: 12, right: 12 })
            .borderRadius(LinenRadii.button)
            .backgroundColor(LinenColors.surfaceLow)
            .onClick(() => {
              this.quickReplyExpanded = true;
            })

            if (this.replyAllTargets.isMultiParty) {
              Stack() {
                LinenIcon({ iconName: 'replyAll', iconSize: 19, iconColor: LinenColors.primary })
              }
              .width(38)
              .height(38)
              .borderRadius(LinenRadii.chip)
              .backgroundColor(LinenColors.surfaceLow)
              .onClick(() => this.openFullReply(true))
            }

            Stack() {
              LinenIcon({
                iconName: 'reply',
                iconSize: 19,
                iconColor: this.replyAllTargets.isMultiParty
                  ? LinenColors.onSurfaceVariant
                  : LinenColors.primary
              })
            }
            .width(38)
            .height(38)
            .borderRadius(LinenRadii.chip)
            .onClick(() => this.openFullReply(false))

            Stack() {
              LinenIcon({ iconName: 'forward', iconSize: 19, iconColor: LinenColors.onSurfaceVariant })
            }
            .width(38)
            .height(38)
            .borderRadius(LinenRadii.chip)
            .onClick(() => this.onForward(item.id))
          }
          .width('100%')
          .alignItems(VerticalAlign.Center)
        } else {
          if (this.replyAllTargets.isMultiParty) {
            Row({ space: 6 }) {
              Text('仅回复发件人')
                .fontSize(11.5)
                .fontWeight(!this.quickReplyAll ? FontWeight.Medium : FontWeight.Normal)
                .fontColor(!this.quickReplyAll ? LinenColors.primary : LinenColors.onSurfaceVariant)
                .padding({ left: 9, right: 9, top: 4, bottom: 4 })
                .borderRadius(LinenRadii.chip)
                .backgroundColor(!this.quickReplyAll ? LinenColors.surfaceLowest : LinenColors.surfaceLow)
                .border({
                  width: 0.5,
                  color: !this.quickReplyAll ? LinenColors.primary : Color.Transparent
                })
                .onClick(() => {
                  this.quickReplyAll = false;
                })

              Text(`回复全部 (${this.replyAllTargets.totalCount}人)`)
                .fontSize(11.5)
                .fontWeight(this.quickReplyAll ? FontWeight.Medium : FontWeight.Normal)
                .fontColor(this.quickReplyAll ? LinenColors.primary : LinenColors.onSurfaceVariant)
                .padding({ left: 9, right: 9, top: 4, bottom: 4 })
                .borderRadius(LinenRadii.chip)
                .backgroundColor(this.quickReplyAll ? LinenColors.surfaceLowest : LinenColors.surfaceLow)
                .border({
                  width: 0.5,
                  color: this.quickReplyAll ? LinenColors.primary : Color.Transparent
                })
                .onClick(() => {
                  this.quickReplyAll = true;
                })
            }
            .width('100%')
            .alignItems(VerticalAlign.Center)
          }

          Row({ space: 6 }) {
            Text(this.quickReplyAll && this.replyAllTargets.isMultiParty
              ? `全员 · ${this.replyAllTargets.to.join(', ')}${this.replyAllTargets.cc.length > 0 ? ` · 抄送 ${this.replyAllTargets.cc.length} 人` : ''}`
              : `回复 ${item.sender}`)
              .fontSize(12)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onSurfaceVariant)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .layoutWeight(1)

            Row({ space: 4 }) {
              LinenIcon({ iconName: 'compose', iconSize: 14, iconColor: LinenColors.primary })
              Text('展开完整写信页')
                .fontSize(11.5)
                .fontWeight(FontWeight.Medium)
                .fontColor(LinenColors.primary)
            }
            .height(26)
            .padding({ left: 9, right: 9 })
            .borderRadius(LinenRadii.chip)
            .backgroundColor(LinenColors.surfaceLow)
            .onClick(() => this.openFullReply(this.quickReplyAll))

            LinenIconButton({
              buttonIcon: 'chevronDown',
              buttonSize: 28,
              buttonIconSize: 17,
              buttonColor: LinenColors.onSurfaceVariant,
              onButtonTap: () => {
                this.quickReplyExpanded = false;
              }
            })
          }
          .width('100%')
          .height(28)
          .alignItems(VerticalAlign.Center)

          Row({ space: 8 }) {
            TextArea({ text: this.replyText, placeholder: '写一句简短回复...' })
              .fontSize(13.5)
              .fontColor(LinenColors.onSurface)
              .placeholderColor(LinenColors.outline)
              .backgroundColor(LinenColors.surfaceLow)
              .borderRadius(LinenRadii.button)
              .height(78)
              .padding({ left: 12, right: 12, top: 8, bottom: 8 })
              .layoutWeight(1)
              .onChange((value: string) => {
                this.replyText = value;
              })

            Stack() {
              LinenIcon({ iconName: 'send', iconSize: 18, iconColor: LinenColors.onPrimary })
            }
            .width(42)
            .height(42)
            .borderRadius(LinenRadii.button)
            .backgroundColor(this.sendingReply || this.replyText.trim().length === 0
              ? LinenColors.outline
              : LinenColors.primary)
            .onClick(() => this.sendQuickReply(item))
          }
          .width('100%')
          .alignItems(VerticalAlign.Bottom)
        }
      }
      .width('100%')
      .padding({ left: 8, right: 8, top: 8, bottom: 8 })
      .borderRadius(LinenRadii.floatingBar)
      .backgroundColor('#E6FFFFFF')
      .backgroundBlurStyle(BlurStyle.Thin)
      .border({ width: 0.5, color: '#73DDC1B3' })
      .shadow({
        radius: 22,
        color: 'rgba(45,34,29,0.08)',
        offsetX: 0,
        offsetY: 6
      })
    }
    .width('100%')
    .padding({ left: 16, right: 16, bottom: this.store.bottomSafeAreaVp + 8 })
    .hitTestBehavior(HitTestMode.Transparent)
  }

  @Builder
  attachmentsSheetContent(item: EmailItem) {
    Column({ space: 10 }) {
      Row() {
        Text(`邮件附件（${item.allAttachments.length}）`)
          .fontSize(15.5)
          .fontWeight(FontWeight.Bold)
          .fontColor(LinenColors.onSurface)
          .layoutWeight(1)
        Text('关闭')
          .fontSize(13)
          .fontColor(LinenColors.onSurfaceVariant)
          .onClick(() => {
            this.sheetMode = '';
          })
      }
      .width('100%')

      Scroll() {
        Column({ space: 8 }) {
          ForEach(item.allAttachments, (att: MailAttachment) => {
            this.attachmentCard(att)
          }, (att: MailAttachment, idx: number): string => `sheet-${att.id}-${att.name}-${idx}`)
        }
        .width('100%')
      }
      .scrollBar(BarState.Off)
      .constraintSize({ maxHeight: 340 })
      .width('100%')
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 8, bottom: 26 })
  }

  @Builder
  aiSheetContent(item: EmailItem) {
    Column({ space: 10 }) {
      Row({ space: 6 }) {
        LinenIcon({ iconName: 'sparkle', iconSize: 18, iconColor: LinenColors.primary })
        Text('AI 邮件助手')
          .fontSize(15.5)
          .fontWeight(FontWeight.Bold)
          .fontColor(LinenColors.onSurface)
          .layoutWeight(1)
        Text('收起')
          .fontSize(13)
          .fontColor(LinenColors.onSurfaceVariant)
          .onClick(() => {
            this.sheetMode = '';
          })
      }
      .width('100%')

      Row({ space: 2 }) {
        Row({ space: 5 }) {
          LinenIcon({
            iconName: 'sparkle',
            iconSize: 14,
            iconColor: this.aiTab === 'summary' ? LinenColors.primary : LinenColors.onSurfaceVariant
          })
          Text('3 行要点提炼')
            .fontSize(12.5)
            .fontWeight(this.aiTab === 'summary' ? FontWeight.Medium : FontWeight.Normal)
            .fontColor(this.aiTab === 'summary' ? LinenColors.primary : LinenColors.onSurfaceVariant)
        }
        .layoutWeight(1)
        .height(30)
        .justifyContent(FlexAlign.Center)
        .borderRadius(LinenRadii.segmentThumb)
        .backgroundColor(this.aiTab === 'summary' ? LinenColors.surfaceLowest : Color.Transparent)
        .onClick(() => {
          this.aiTab = 'summary';
          if (this.summaryText.length === 0 && !this.summarizing) {
            this.runSummary(item, false);
          }
        })

        Row({ space: 5 }) {
          LinenIcon({
            iconName: 'translate',
            iconSize: 14,
            iconColor: this.aiTab === 'translate' ? LinenColors.primary : LinenColors.onSurfaceVariant
          })
          Text('翻译整封邮件')
            .fontSize(12.5)
            .fontWeight(this.aiTab === 'translate' ? FontWeight.Medium : FontWeight.Normal)
            .fontColor(this.aiTab === 'translate' ? LinenColors.primary : LinenColors.onSurfaceVariant)
        }
        .layoutWeight(1)
        .height(30)
        .justifyContent(FlexAlign.Center)
        .borderRadius(LinenRadii.segmentThumb)
        .backgroundColor(this.aiTab === 'translate' ? LinenColors.surfaceLowest : Color.Transparent)
        .onClick(() => {
          this.aiTab = 'translate';
          if (this.translatedText.length === 0 && !this.translating) {
            this.runTranslation(item, false);
          }
        })
      }
      .width('100%')
      .padding(3)
      .borderRadius(LinenRadii.segmentTrack)
      .backgroundColor('#F5E5DD')

      if (this.aiTab === 'translate') {
        Row({ space: 6 }) {
          Text('目标语言')
            .fontSize(11.5)
            .fontColor(LinenColors.onSurfaceVariant)
          ForEach(TRANSLATION_LANGS, (opt: LangOption) => {
            Text(opt.label)
              .fontSize(11.5)
              .fontWeight(this.store.settings.translationTargetLang === opt.code ? FontWeight.Bold : FontWeight.Normal)
              .fontColor(this.store.settings.translationTargetLang === opt.code
                ? LinenColors.primary
                : LinenColors.onSurfaceVariant)
              .padding({ left: 10, right: 10, top: 4, bottom: 4 })
              .borderRadius(LinenRadii.chip)
              .backgroundColor(this.store.settings.translationTargetLang === opt.code
                ? LinenColors.surfaceContainer
                : LinenColors.surfaceLow)
              .onClick(() => {
                if (this.store.settings.translationTargetLang !== opt.code) {
                  this.store.settings.translationTargetLang = opt.code;
                  this.store.persistSettings();
                  this.translatedText = '';
                  this.runTranslation(item, false);
                }
              })
          }, (opt: LangOption): string => opt.code)
        }
        .width('100%')
      }

      Scroll() {
        Column({ space: 10 }) {
          if (this.aiTab === 'summary') {
            if (this.summarizing) {
              Text('正在提炼结论、待办与截止时间...')
                .fontSize(13)
                .fontColor(LinenColors.onSurfaceVariant)
                .width('100%')
                .padding(14)
                .borderRadius(12)
                .backgroundColor(LinenColors.surfaceLow)
            } else if (this.summaryText.length > 0) {
              Text(this.summaryText)
                .fontSize(13.5)
                .lineHeight(22)
                .fontColor(LinenColors.onSurface)
                .width('100%')
                .padding(14)
                .borderRadius(12)
                .backgroundColor(LinenColors.surfaceLow)
            } else {
              Column({ space: 8 }) {
                Text('一键提炼长邮件的核心结论、待办事项与截止时间')
                  .fontSize(12.5)
                  .fontColor(LinenColors.onSurfaceVariant)
                  .textAlign(TextAlign.Center)
                Text('立即提炼 3 行要点')
                  .fontSize(13)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onPrimary)
                  .padding({ left: 18, right: 18, top: 9, bottom: 9 })
                  .borderRadius(LinenRadii.button)
                  .backgroundColor(LinenColors.primary)
                  .onClick(() => this.runSummary(item, false))
              }
              .width('100%')
              .padding({ top: 18, bottom: 18 })
              .alignItems(HorizontalAlign.Center)
            }
          } else {
            if (this.translating) {
              Text('正在通过已启用的 AI 模型翻译整封邮件...')
                .fontSize(13)
                .fontColor(LinenColors.onSurfaceVariant)
                .width('100%')
                .padding(14)
                .borderRadius(12)
                .backgroundColor(LinenColors.surfaceLow)
            } else if (this.translatedText.length > 0) {
              Text(this.translatedText)
                .fontSize(13.5)
                .lineHeight(22)
                .fontColor(LinenColors.onSurface)
                .width('100%')
                .padding(14)
                .borderRadius(12)
                .backgroundColor(LinenColors.surfaceLow)
            } else {
              Column({ space: 8 }) {
                Text('将当前邮件主题与正文忠实翻译为目标语言')
                  .fontSize(12.5)
                  .fontColor(LinenColors.onSurfaceVariant)
                  .textAlign(TextAlign.Center)
                Text('开始翻译整封邮件')
                  .fontSize(13)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onPrimary)
                  .padding({ left: 18, right: 18, top: 9, bottom: 9 })
                  .borderRadius(LinenRadii.button)
                  .backgroundColor(LinenColors.primary)
                  .onClick(() => this.runTranslation(item, false))
              }
              .width('100%')
              .padding({ top: 18, bottom: 18 })
              .alignItems(HorizontalAlign.Center)
            }
          }
        }
        .width('100%')
      }
      .scrollBar(BarState.Off)
      .constraintSize({ maxHeight: 280 })
      .width('100%')

      if ((this.aiTab === 'summary' && this.summaryText.length > 0 && !this.summarizing)
        || (this.aiTab === 'translate' && this.translatedText.length > 0 && !this.translating)) {
        Row({ space: 8 }) {
          Text('重新生成')
            .fontSize(12.5)
            .fontColor(LinenColors.onSurface)
            .textAlign(TextAlign.Center)
            .layoutWeight(1)
            .height(38)
            .borderRadius(LinenRadii.button)
            .backgroundColor(LinenColors.surfaceLow)
            .onClick(() => {
              if (this.aiTab === 'summary') {
                this.runSummary(item, true);
              } else {
                this.runTranslation(item, true);
              }
            })

          Text('复制结果')
            .fontSize(12.5)
            .fontWeight(FontWeight.Medium)
            .fontColor(LinenColors.onPrimary)
            .textAlign(TextAlign.Center)
            .layoutWeight(1)
            .height(38)
            .borderRadius(LinenRadii.button)
            .backgroundColor(LinenColors.primary)
            .onClick(() => {
              this.handleCopyAiResult(this.aiTab === 'summary' ? this.summaryText : this.translatedText);
            })
        }
        .width('100%')
      }
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 8, bottom: 26 })
  }

  @Builder
  moreSheetContent(item: EmailItem) {
    Column({ space: 2 }) {
      Text('更多操作')
        .fontSize(15)
        .fontWeight(FontWeight.Bold)
        .fontColor(LinenColors.onSurface)
        .width('100%')
        .padding({ bottom: 6 })

      Row({ space: 10 }) {
        LinenIcon({ iconName: 'archive', iconSize: 19, iconColor: LinenColors.onSurfaceVariant })
        Text('归档邮件')
          .fontSize(14)
          .fontColor(LinenColors.onSurface)
          .layoutWeight(1)
      }
      .width('100%')
      .height(46)
      .onClick(() => {
        this.sheetMode = '';
        this.store.archiveEmail(item.id);
        this.petShowToast('已归档');
        this.onClose();
      })

      Row({ space: 10 }) {
        LinenIcon({ iconName: 'mailFilled', iconSize: 19, iconColor: LinenColors.onSurfaceVariant })
        Text('设为未读')
          .fontSize(14)
          .fontColor(LinenColors.onSurface)
          .layoutWeight(1)
      }
      .width('100%')
      .height(46)
      .onClick(() => {
        this.sheetMode = '';
        this.store.setUnread(item.id, true);
        this.petShowToast('已标为未读');
        this.onClose();
      })

      Row({ space: 10 }) {
        LinenIcon({ iconName: 'tag', iconSize: 19, iconColor: LinenColors.onSurfaceVariant })
        Text(item.tag.length > 0 ? `移除标签「${item.tag}」` : '添加个人标签')
          .fontSize(14)
          .fontColor(LinenColors.onSurface)
          .layoutWeight(1)
      }
      .width('100%')
      .height(46)
      .onClick(() => {
        this.sheetMode = '';
        const defaultTag: string = this.store.labels.length > 0 ? this.store.labels[0].labelName : '重要邮件';
        this.store.applyTag(item.id, item.tag.length > 0 ? '' : defaultTag);
        this.petShowToast('标签已更新');
      })
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 8, bottom: 26 })
  }

  @Builder
  threadSummaryBar(thread: EmailThreadGroup) {
    Row({ space: 8 }) {
      Text(`共 ${thread.messageCount} 封往来`)
        .fontSize(11.5)
        .fontWeight(FontWeight.Medium)
        .fontColor(LinenColors.primary)
        .padding({ left: 8, right: 8, top: 3, bottom: 3 })
        .borderRadius(LinenRadii.badge)
        .backgroundColor(LinenColors.surfaceHigh)

      Text('最新在上')
        .fontSize(11.5)
        .fontColor(LinenColors.onSurfaceVariant)
        .layoutWeight(1)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })

      Text(this.allThreadExpanded ? '仅保留最新' : '全部展开')
        .fontSize(12)
        .fontWeight(FontWeight.Medium)
        .fontColor(LinenColors.primary)
        .padding({ left: 10, right: 10, top: 5, bottom: 5 })
        .borderRadius(LinenRadii.chip)
        .backgroundColor(LinenColors.surfaceLow)
        .onClick(() => this.toggleExpandAllThread())
    }
    .width('100%')
    .alignItems(VerticalAlign.Center)
    .padding({ top: 2, bottom: 2 })
  }

  @Builder
  historicalMessageCard(msg: EmailItem) {
    if (!this.isCardExpanded(msg.id)) {
      Row({ space: 10 }) {
        LinenAvatar({
          avatarLabel: msg.initials,
          avatarSize: 32,
          paletteIndex: this.paletteIndexOf(msg)
        })

        Column({ space: 3 }) {
          Row({ space: 6 }) {
            Row({ space: 5 }) {
              Text(msg.sender)
                .fontSize(13.5)
                .fontWeight(FontWeight.Medium)
                .fontColor(LinenColors.onSurface)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .flexShrink(1)

              if (this.isSentByMe(msg)) {
                Text('我发出')
                  .fontSize(10.5)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.primary)
                  .padding({ left: 5, right: 5, top: 1, bottom: 1 })
                  .borderRadius(LinenRadii.badge)
                  .backgroundColor(LinenColors.surfaceHigh)
                  .maxLines(1)
              }
            }
            .layoutWeight(1)
            .alignItems(VerticalAlign.Center)

            if (msg.starred) {
              LinenIcon({ iconName: 'starFilled', iconSize: 13, iconColor: LinenColors.primary })
            }
            if (msg.allAttachments.length > 0) {
              LinenIcon({ iconName: 'paperclip', iconSize: 13, iconColor: LinenColors.onSurfaceVariant })
            }
            Text(msg.timeLabel)
              .fontSize(11)
              .fontColor(LinenColors.onSurfaceVariant)
              .maxLines(1)
          }
          .width('100%')
          .alignItems(VerticalAlign.Center)

          Text(this.getHistoricalPreview(msg))
            .fontSize(12)
            .fontColor(LinenColors.onSurfaceVariant)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .width('100%')
        }
        .layoutWeight(1)
        .alignItems(HorizontalAlign.Start)
      }
      .width('100%')
      .padding({ left: 12, right: 12, top: 10, bottom: 10 })
      .borderRadius(LinenRadii.button)
      .backgroundColor(LinenColors.surfaceLow)
      .alignItems(VerticalAlign.Center)
      .onClick(() => this.toggleCardExpand(msg))
    } else {
      Column({ space: 10 }) {
        Row({ space: 8 }) {
          Row({ space: 10 }) {
            LinenAvatar({
              avatarLabel: msg.initials,
              avatarSize: 34,
              paletteIndex: this.paletteIndexOf(msg)
            })

            Column({ space: 2 }) {
              Row({ space: 5 }) {
                Text(msg.sender)
                  .fontSize(14)
                  .fontWeight(FontWeight.Bold)
                  .fontColor(LinenColors.onSurface)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .flexShrink(1)

                if (this.isSentByMe(msg)) {
                  Text('我发出')
                    .fontSize(10.5)
                    .fontWeight(FontWeight.Medium)
                    .fontColor(LinenColors.primary)
                    .padding({ left: 5, right: 5, top: 1, bottom: 1 })
                    .borderRadius(LinenRadii.badge)
                    .backgroundColor(LinenColors.surfaceHigh)
                    .maxLines(1)
                }
              }
              .width('100%')
              .alignItems(VerticalAlign.Center)

              Text(msg.fullTime)
                .fontSize(11)
                .fontColor(LinenColors.onSurfaceVariant)
                .maxLines(1)
            }
            .layoutWeight(1)
            .alignItems(HorizontalAlign.Start)
          }
          .layoutWeight(1)
          .alignItems(VerticalAlign.Center)
          .onClick(() => this.toggleCardExpand(msg))

          LinenIconButton({
            buttonIcon: 'reply',
            buttonSize: 30,
            buttonIconSize: 16,
            buttonColor: LinenColors.primary,
            buttonBackground: LinenColors.surfaceLow,
            onButtonTap: () => {
              this.onReply(msg.id, '');
            }
          })

          LinenIconButton({
            buttonIcon: 'chevronUp',
            buttonSize: 28,
            buttonIconSize: 16,
            buttonColor: LinenColors.onSurfaceVariant,
            onButtonTap: () => this.toggleCardExpand(msg)
          })
        }
        .width('100%')
        .alignItems(VerticalAlign.Center)

        Divider()
          .strokeWidth(0.5)
          .color(LinenColors.outlineVariant)
          .opacity(0.5)

        if (msg.allAttachments.length > 0) {
          Column({ space: 6 }) {
            ForEach(msg.allAttachments, (att: MailAttachment) => {
              this.attachmentCard(att)
            }, (att: MailAttachment, idx: number): string => `hist-att-${msg.id}-${att.id}-${att.name}-${idx}`)
          }
          .width('100%')
        }

        if (this.hydratingCardId === msg.id && msg.paragraphs.length === 0) {
          Row({ space: 8 }) {
            LoadingProgress()
              .width(16)
              .height(16)
              .color(LinenColors.primary)
            Text('正在加载正文…')
              .fontSize(12.5)
              .fontColor(LinenColors.onSurfaceVariant)
          }
          .width('100%')
          .padding({ top: 6, bottom: 6 })
          .alignItems(VerticalAlign.Center)
        } else if (msg.paragraphs.length > 0) {
          Column({ space: 10 }) {
            ForEach(msg.paragraphs, (paragraph: string) => {
              Text(paragraph)
                .fontSize(14)
                .lineHeight(23)
                .fontColor(LinenColors.onSurface)
                .width('100%')
            }, (paragraph: string, idx: number): string => `hist-p-${msg.id}-${idx}-${paragraph.substring(0, 10)}`)

            if (msg.signoff.length > 0) {
              Text(msg.signoff)
                .fontSize(13.5)
                .lineHeight(22)
                .fontColor(LinenColors.onSurfaceVariant)
                .width('100%')
            }
          }
          .width('100%')
        } else {
          Text(msg.preview.trim().length > 0 ? msg.preview : '（此历史邮件暂无纯文本正文）')
            .fontSize(13.5)
            .lineHeight(22)
            .fontColor(LinenColors.onSurfaceVariant)
            .width('100%')
        }
      }
      .width('100%')
      .padding(12)
      .borderRadius(LinenRadii.card)
      .backgroundColor(LinenColors.surfaceLowest)
      .border({ width: 0.5, color: LinenColors.outlineVariant })
      .alignItems(HorizontalAlign.Start)
    }
  }

  @Builder
  detailBody(item: EmailItem, thread: EmailThreadGroup | null) {
    Stack({ alignContent: Alignment.Bottom }) {
      Column() {
        this.headerBar(item)

        Scroll() {
          Column({ space: 10 }) {
            Column({ space: 6 }) {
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

              Text(thread !== null && thread.messageCount >= 2 ? thread.subject : item.subject)
                .fontSize(21)
                .fontWeight(FontWeight.Bold)
                .fontColor(LinenColors.onSurface)
                .lineHeight(29)
                .width('100%')
            }
            .alignItems(HorizontalAlign.Start)
            .width('100%')

            if (this.isMultiThreadView && thread !== null) {
              this.threadSummaryBar(thread)
            }

            this.senderRow(item)

            if (this.expandedHeaders) {
              this.headerDetails(item)
            }

            if (item.allAttachments.length > 0) {
              this.topAttachmentStrip(item)
            }

            if (this.hasAiResult) {
              Row({ space: 6 }) {
                LinenIcon({ iconName: 'sparkle', iconSize: 14, iconColor: LinenColors.primary })
                Text(this.summaryText.length > 0 && this.translatedText.length > 0
                  ? '已生成 AI 摘要与译文 · 点击查看'
                  : (this.summaryText.length > 0 ? '已生成 AI 3 行要点提炼 · 点击查看' : '已生成整封邮件译文 · 点击查看'))
                  .fontSize(12)
                  .fontColor(LinenColors.primary)
                  .layoutWeight(1)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                LinenIcon({ iconName: 'chevronRight', iconSize: 14, iconColor: LinenColors.primary })
              }
              .width('100%')
              .padding({ left: 10, right: 10, top: 7, bottom: 7 })
              .borderRadius(10)
              .backgroundColor(LinenColors.surfaceLow)
              .onClick(() => {
                this.openAiSheet(this.summaryText.length > 0 ? 'summary' : 'translate');
              })
            }

            Divider()
              .strokeWidth(0.5)
              .color(LinenColors.outlineVariant)
              .opacity(0.6)

            if (this.hasHtmlBody && !this.webRenderFailed) {
              this.htmlSandboxBlock()
            } else if (this.hydratingBody && item.paragraphs.length === 0) {
              Row({ space: 8 }) {
                LoadingProgress()
                  .width(18)
                  .height(18)
                  .color(LinenColors.primary)
                Text('正在加载完整邮件正文与附件…')
                  .fontSize(13)
                  .fontColor(LinenColors.onSurfaceVariant)
              }
              .width('100%')
              .padding({ top: 12, bottom: 12 })
              .alignItems(VerticalAlign.Center)
            } else {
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

            if (this.isMultiThreadView && thread !== null && thread.orderedMessages.length > 1) {
              Column({ space: 8 }) {
                Row({ space: 6 }) {
                  Text(`更早往来（${thread.orderedMessages.length - 1} 封）`)
                    .fontSize(12)
                    .fontWeight(FontWeight.Medium)
                    .fontColor(LinenColors.onSurfaceVariant)
                }
                .width('100%')
                .padding({ top: 10, bottom: 2 })

                ForEach(thread.orderedMessages.slice(1), (histMsg: EmailItem) => {
                  this.historicalMessageCard(histMsg)
                }, (histMsg: EmailItem): string => histMsg.id)
              }
              .width('100%')
              .margin({ top: 4 })
            }

            Blank().height(this.store.bottomSafeAreaVp + 96)
          }
          .width('100%')
          .padding({ left: 16, right: 16, top: 4, bottom: 16 })
          .alignItems(HorizontalAlign.Start)
        }
        .layoutWeight(1)
        .scrollBar(BarState.Off)
        .edgeEffect(EdgeEffect.Spring)
        .align(Alignment.Top)
      }
      .width('100%')
      .height('100%')

      Column()
        .width('100%')
        .height(this.store.bottomSafeAreaVp + 80)
        .hitTestBehavior(HitTestMode.None)
        .linearGradient({
          direction: GradientDirection.Bottom,
          colors: [['#00FFF8F6', 0.0], ['#D9FFF8F6', 0.58], ['#FFFFF8F6', 1.0]]
        })

      this.pinnedReplyBar(item)

      if (this.sheetMode.length > 0) {
        Column() {
          Blank()
            .width('100%')
            .layoutWeight(1)
            .backgroundColor('rgba(35,25,20,0.38)')
            .onClick(() => {
              this.sheetMode = '';
            })

          Column() {
            Row() {
              Rect({ width: 36, height: 4 })
                .radius(2)
                .fill(LinenColors.outlineVariant)
            }
            .width('100%')
            .justifyContent(FlexAlign.Center)
            .padding({ top: 8, bottom: 4 })

            if (this.sheetMode === 'attachments') {
              this.attachmentsSheetContent(item)
            } else if (this.sheetMode === 'ai') {
              this.aiSheetContent(item)
            } else {
              this.moreSheetContent(item)
            }
          }
          .width('100%')
          .backgroundColor(LinenColors.surfaceLowest)
          .borderRadius({ topLeft: LinenRadii.sheet, topRight: LinenRadii.sheet })
          .padding({ bottom: this.store.bottomSafeAreaVp + 8 })
        }
        .width('100%')
        .height('100%')
      }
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
        this.detailBody(this.primaryEmail, this.activeThread)
      }
    }
    .hideTitleBar(true)
    .backgroundColor(LinenColors.background)
  }
}
