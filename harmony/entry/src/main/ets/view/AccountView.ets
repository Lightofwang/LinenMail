import { pasteboard } from '@kit.BasicServicesKit';
import { LinenColors, LinenRadii } from '../theme/LinenTheme';
import { LinenIcon } from '../common/LinenIcon';
import { showLinenToast } from '../common/LinenToast';
import { LinenAvatar } from '../common/LinenWidgets';
import { AccountItem } from '../model/LinenModels';
import { LinenStore } from '../store/LinenStore';
import { LinenFileService, PickedTextFile } from '../service/LinenFileService';
import { extractErrorMessage } from '../service/LinenNativeBridge';
import {
  BackupEnvelopeMetaDto,
  BackupExportResultDto,
  BackupImportSummaryDto,
  CardDavConfigInputDto,
  CardDavConfigStateDto,
  ContactSyncResultDto
} from '../service/LinenNativeDtos';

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

@ComponentV2
export struct AccountView {
  private store: LinenStore = LinenStore.shared();
  @Event onOpenOnboarding: () => void = () => {
  };
  @Event onOpenSystemSettings: () => void = () => {
  };
  @Event onOpenContacts: () => void = () => {
  };
  @Event onRegisterBackHandler: (handler: () => boolean) => void = (_handler: () => boolean) => {
  };

  // L1 -> L2 navigation: 'overview' | 'export' | 'restore' | 'contacts' | 'signature' | 'security'
  @Local pageLevel: string = 'overview';
  // Bottom sheet overlay: '' | 'profile' | 'confirmDeleteAccount'
  @Local sheetMode: string = '';
  @Local busy: boolean = false;

  // Profile & Signature drafts
  @Local profileNameDraft: string = '';
  @Local profileInitialDraft: string = '';
  @Local signatureDraft: string = '';

  // Delete account confirmation
  @Local pendingDeleteAccountId: string = '';
  @Local pendingDeleteAccountEmail: string = '';

  // Screen 10: Export encrypted backup
  @Local exportPassphrase: string = '';
  @Local exportPassphraseConfirm: string = '';
  @Local lastExportedCiphertext: string = '';
  @Local lastExportedSummary: string = '';
  @Local exportFeedback: string = '';

  // Screen 15: Restore encrypted backup
  @Local restoreSourceTab: string = 'file';
  @Local restoreFileName: string = '';
  @Local restoreFileContent: string = '';
  @Local restoreFileMetaTime: string = '';
  @Local restoreFileMetaVersion: string = '';
  @Local restorePasteText: string = '';
  @Local restoreMode: string = 'merge';
  @Local restorePassphrase: string = '';
  @Local restoreErrorText: string = '';
  @Local restoreSuccessText: string = '';

  // Contacts Sync (CardDAV + VCF/CSV)
  @Local cardDavUrl: string = '';
  @Local cardDavUsername: string = '';
  @Local cardDavPassword: string = '';
  @Local cardDavUseDefault: boolean = true;
  @Local cardDavLastSync: string = '';

  aboutToAppear(): void {
    this.signatureDraft = this.store.profile.signature;
    this.profileNameDraft = this.store.profile.displayName;
    this.profileInitialDraft = this.store.profile.initial;
    this.onRegisterBackHandler((): boolean => this.handleSystemBack());
    this.syncDockVisibility();
  }

  aboutToDisappear(): void {
    this.clearSensitiveInputs();
    this.store.setHideBottomDock(false);
  }

  syncDockVisibility(): void {
    const shouldHide: boolean = this.pageLevel !== 'overview' || this.sheetMode.length > 0;
    this.store.setHideBottomDock(shouldHide);
  }

  clearSensitiveInputs(): void {
    this.exportPassphrase = '';
    this.exportPassphraseConfirm = '';
    this.lastExportedCiphertext = '';
    this.lastExportedSummary = '';
    this.exportFeedback = '';
    this.restorePassphrase = '';
    this.restoreFileContent = '';
    this.restorePasteText = '';
    this.restoreFileName = '';
    this.restoreFileMetaTime = '';
    this.restoreFileMetaVersion = '';
    this.restoreErrorText = '';
    this.restoreSuccessText = '';
    this.cardDavPassword = '';
  }

  handleSystemBack(): boolean {
    if (this.sheetMode.length > 0) {
      this.closeSheet();
      return true;
    }
    if (this.pageLevel !== 'overview') {
      this.navigateOverview();
      return true;
    }
    return false;
  }

  navigateOverview(): void {
    this.clearSensitiveInputs();
    this.busy = false;
    this.pageLevel = 'overview';
    this.syncDockVisibility();
  }

  openSubPage(target: string): void {
    this.clearSensitiveInputs();
    this.busy = false;
    if (target === 'signature') {
      this.signatureDraft = this.store.profile.signature;
    } else if (target === 'restore') {
      this.restoreSourceTab = 'file';
      this.restoreMode = 'merge';
    } else if (target === 'contacts') {
      this.loadCardDavConfig();
    }
    this.pageLevel = target;
    this.syncDockVisibility();
  }

  openProfileSheet(): void {
    this.profileNameDraft = this.store.profile.displayName;
    this.profileInitialDraft = this.store.profile.initial;
    this.sheetMode = 'profile';
    this.syncDockVisibility();
  }

  openConfirmDeleteAccount(account: AccountItem): void {
    this.pendingDeleteAccountId = account.id;
    this.pendingDeleteAccountEmail = account.emailAddress;
    this.sheetMode = 'confirmDeleteAccount';
    this.syncDockVisibility();
  }

  closeSheet(): void {
    this.sheetMode = '';
    this.busy = false;
    this.pendingDeleteAccountId = '';
    this.pendingDeleteAccountEmail = '';
    this.syncDockVisibility();
  }

  petShowToast(message: string): void {
    showLinenToast(this.getUIContext(), message, 2000);
  }

  accountEmail(): string {
    for (let i = 0; i < this.store.accounts.length; i++) {
      if (this.store.accounts[i].isDefault) {
        return this.store.accounts[i].emailAddress;
      }
    }
    return this.store.profile.primaryEmail;
  }

  signatureSummary(): string {
    const raw: string = this.store.profile.signature.trim();
    if (raw.length === 0) {
      return '未设置';
    }
    const newlineIdx: number = raw.indexOf('\n');
    const firstLine: string = newlineIdx >= 0 ? raw.substring(0, newlineIdx).trim() : raw;
    if (firstLine.length > 14) {
      return `${firstLine.substring(0, 14)}…`;
    }
    return firstLine.length > 0 ? firstLine : '已设置';
  }

  passStrengthLevel(): number {
    const pass: string = this.exportPassphrase;
    if (pass.length === 0) {
      return 0;
    }
    if (pass.length < 6) {
      return 1;
    }
    let classes: number = 0;
    let hasLower: boolean = false;
    let hasUpper: boolean = false;
    let hasDigit: boolean = false;
    let hasSymbol: boolean = false;
    for (let i = 0; i < pass.length; i++) {
      const code: number = pass.charCodeAt(i);
      if (code >= 97 && code <= 122) {
        hasLower = true;
      } else if (code >= 65 && code <= 90) {
        hasUpper = true;
      } else if (code >= 48 && code <= 57) {
        hasDigit = true;
      } else {
        hasSymbol = true;
      }
    }
    if (hasLower) {
      classes += 1;
    }
    if (hasUpper) {
      classes += 1;
    }
    if (hasDigit) {
      classes += 1;
    }
    if (hasSymbol) {
      classes += 1;
    }
    if (pass.length >= 10 && classes >= 3) {
      return 3;
    }
    if (pass.length >= 8 && classes >= 2) {
      return 2;
    }
    return 1;
  }

  passStrengthLabel(): string {
    if (this.exportPassphrase.length === 0) {
      return '至少 6 位口令';
    }
    if (this.exportPassphrase.length < 6) {
      return '口令过短';
    }
    const level: number = this.passStrengthLevel();
    if (level >= 3) {
      return '强';
    }
    if (level === 2) {
      return '中';
    }
    return '弱';
  }

  passStrengthColor(): string {
    if (this.exportPassphrase.length === 0) {
      return LinenColors.onSurfaceVariant;
    }
    if (this.exportPassphrase.length < 6) {
      return LinenColors.error;
    }
    const level: number = this.passStrengthLevel();
    if (level >= 3) {
      return LinenColors.secondary;
    }
    if (level === 2) {
      return '#B45309';
    }
    return LinenColors.primary;
  }

  handleSaveProfile(): void {
    const trimmed: string = this.profileNameDraft.trim();
    if (trimmed.length === 0) {
      this.petShowToast('显示昵称不能为空');
      return;
    }
    const initialText: string = this.profileInitialDraft.trim();
    this.store.profile.displayName = trimmed;
    this.store.profile.initial = initialText.length > 0
      ? initialText.substring(0, 1).toUpperCase()
      : trimmed.substring(0, 1).toUpperCase();
    this.store.persistProfile();
    this.closeSheet();
    this.petShowToast('个人档案已保存');
  }

  handleConfirmDeleteAccount(): void {
    if (this.busy || this.pendingDeleteAccountId.length === 0) {
      return;
    }
    const targetId: string = this.pendingDeleteAccountId;
    this.busy = true;
    this.store.deleteAccountNative(targetId).then(() => {
      this.closeSheet();
      this.petShowToast('已移除该邮箱账户');
    }).catch((err: Object) => {
      this.busy = false;
      this.petShowToast(extractErrorMessage(err, '移除邮箱账户失败'));
    });
  }

  // =========================================================================
  // Screen 10: Export Handlers (One-Click File / Clipboard + Passphrase Zeroing)
  // =========================================================================
  handleExportBackupToFile(): void {
    if (this.busy) {
      return;
    }
    if (!this.store.nativeReady) {
      this.petShowToast('请先加载 liblinenmail_ohos.so 原生内核');
      return;
    }
    const pass: string = this.exportPassphrase;
    if (pass.length < 6) {
      this.petShowToast('备份加密口令至少需要 6 位字符');
      return;
    }
    if (pass !== this.exportPassphraseConfirm) {
      this.petShowToast('两次输入的加密口令不一致');
      return;
    }
    const ctx = this.store.getAbilityContext();
    if (ctx === null) {
      this.petShowToast('当前环境不支持系统文件保存器，请改用「复制加密文本」');
      return;
    }
    this.busy = true;
    this.exportFeedback = '';
    this.store.exportEncryptedBackupNative(pass).then((result: BackupExportResultDto) => {
      const content: string = result.content ?? '';
      if (content.length === 0) {
        throw new Error('加密备份内容为空');
      }
      this.exportPassphrase = '';
      this.exportPassphraseConfirm = '';
      LinenFileService.saveTextFile(ctx, result.fileName, content).then((savedName: string | null) => {
        this.busy = false;
        if (savedName !== null) {
          this.lastExportedCiphertext = '';
          this.lastExportedSummary = '';
          this.exportFeedback = `已导出加密备份：${savedName}（含 ${result.counts.accountsCount} 个邮箱账户）`;
          this.petShowToast(`已导出加密备份：${savedName}`);
        } else {
          this.lastExportedCiphertext = content;
          this.lastExportedSummary = `含 ${result.counts.accountsCount} 个邮箱账户`;
          this.exportFeedback = '已取消文件保存，可点击下方按钮复制刚生成的加密文本。';
        }
      }).catch((err: Object) => {
        this.busy = false;
        this.lastExportedCiphertext = content;
        this.lastExportedSummary = `含 ${result.counts.accountsCount} 个邮箱账户`;
        this.petShowToast(extractErrorMessage(err, '保存备份文件失败，可改用复制加密文本'));
      });
    }).catch((err: Object) => {
      this.busy = false;
      this.petShowToast(extractErrorMessage(err, '生成加密备份失败'));
    });
  }

  handleExportBackupToClipboard(): void {
    if (this.busy) {
      return;
    }
    if (!this.store.nativeReady) {
      this.petShowToast('请先加载 liblinenmail_ohos.so 原生内核');
      return;
    }
    if (this.lastExportedCiphertext.length > 0 && this.exportPassphrase.length === 0) {
      copyTextToClipboard(this.lastExportedCiphertext).then((copied: boolean) => {
        if (copied) {
          this.lastExportedCiphertext = '';
          this.exportFeedback = '加密备份文本已复制到剪贴板，可在目标设备粘贴恢复。';
          this.petShowToast('已复制加密文本到剪贴板');
        } else {
          this.petShowToast('写入系统剪贴板失败');
        }
      });
      return;
    }
    const pass: string = this.exportPassphrase;
    if (pass.length < 6) {
      this.petShowToast('备份加密口令至少需要 6 位字符');
      return;
    }
    if (pass !== this.exportPassphraseConfirm) {
      this.petShowToast('两次输入的加密口令不一致');
      return;
    }
    this.busy = true;
    this.exportFeedback = '';
    this.store.exportEncryptedBackupNative(pass).then((result: BackupExportResultDto) => {
      const content: string = result.content ?? '';
      if (content.length === 0) {
        throw new Error('加密备份内容为空');
      }
      this.exportPassphrase = '';
      this.exportPassphraseConfirm = '';
      copyTextToClipboard(content).then((copied: boolean) => {
        this.busy = false;
        if (copied) {
          this.lastExportedCiphertext = '';
          this.lastExportedSummary = '';
          this.exportFeedback = `加密备份文本已复制到剪贴板（含 ${result.counts.accountsCount} 个邮箱账户），口令已清零。`;
          this.petShowToast('已复制加密文本到剪贴板');
        } else {
          this.lastExportedCiphertext = content;
          this.lastExportedSummary = `含 ${result.counts.accountsCount} 个邮箱账户`;
          this.petShowToast('写入剪贴板失败，请重试或导出文件');
        }
      });
    }).catch((err: Object) => {
      this.busy = false;
      this.petShowToast(extractErrorMessage(err, '生成加密备份失败'));
    });
  }

  // =========================================================================
  // Screen 15: Restore Handlers (File Picker + Paste + Mode + Decrypt)
  // =========================================================================
  handlePickRestoreFile(): void {
    if (this.busy) {
      return;
    }
    if (!this.store.nativeReady) {
      this.petShowToast('请先加载 liblinenmail_ohos.so 原生内核');
      return;
    }
    const ctx = this.store.getAbilityContext();
    if (ctx === null) {
      this.petShowToast('当前环境不支持系统文件选择器，请切换「粘贴加密文本」');
      return;
    }
    this.restoreErrorText = '';
    this.restoreSuccessText = '';
    LinenFileService.pickBackupFile(ctx).then((picked: PickedTextFile | null) => {
      if (picked === null) {
        return;
      }
      this.store.inspectEncryptedBackupNative(picked.content).then((meta: BackupEnvelopeMetaDto) => {
        this.restoreFileName = picked.fileName;
        this.restoreFileContent = picked.content;
        this.restoreFileMetaTime = meta.createdAt;
        this.restoreFileMetaVersion = meta.appVersion;
        this.restoreErrorText = '';
      }).catch((err: Object) => {
        this.restoreFileName = '';
        this.restoreFileContent = '';
        this.restoreFileMetaTime = '';
        this.restoreFileMetaVersion = '';
        this.restoreErrorText = extractErrorMessage(err, '所选文件不是有效的 .linenbackup 备份');
      });
    }).catch((err: Object) => {
      this.restoreErrorText = extractErrorMessage(err, '读取备份文件失败');
    });
  }

  handleRunRestoreBackup(): void {
    if (this.busy) {
      return;
    }
    if (!this.store.nativeReady) {
      this.petShowToast('请先加载 liblinenmail_ohos.so 原生内核');
      return;
    }
    const rawContent: string = this.restoreSourceTab === 'file'
      ? this.restoreFileContent.trim()
      : this.restorePasteText.trim();
    if (rawContent.length === 0) {
      this.restoreErrorText = this.restoreSourceTab === 'file'
        ? '请先选择 .linenbackup 备份文件'
        : '请先粘贴 .linenbackup 加密文本';
      return;
    }
    if (this.restorePassphrase.length < 6) {
      this.restoreErrorText = '请输入完整的备份解密口令（至少 6 位）';
      return;
    }

    const passToUse: string = this.restorePassphrase;
    const modeToUse: string = this.restoreMode;
    this.busy = true;
    this.restoreErrorText = '';
    this.restoreSuccessText = '';

    this.store.inspectEncryptedBackupNative(rawContent).then(() => {
      return this.store.importEncryptedBackupNative(rawContent, passToUse, modeToUse);
    }).then((summary: BackupImportSummaryDto) => {
      this.busy = false;
      this.restorePassphrase = '';
      this.restoreFileContent = '';
      this.restorePasteText = '';
      this.restoreFileName = '';
      this.restoreFileMetaTime = '';
      this.restoreFileMetaVersion = '';
      this.signatureDraft = this.store.profile.signature;
      this.profileNameDraft = this.store.profile.displayName;
      this.profileInitialDraft = this.store.profile.initial;
      this.restoreSuccessText =
        `恢复完成：${summary.accountsCount} 个邮箱 · ${summary.llmProfilesCount} 个 AI 模型 · ${summary.filterRulesCount} 条规则 · ${summary.labelsCount} 个标签`;
      this.petShowToast('加密配置已成功恢复');
    }).catch((err: Object) => {
      this.busy = false;
      this.restoreErrorText = extractErrorMessage(err, '解密恢复失败，请核对口令与备份内容');
    });
  }

  // =========================================================================
  // Contacts Sync (CardDAV + VCF/CSV)
  // =========================================================================
  loadCardDavConfig(): void {
    this.cardDavPassword = '';
    if (!this.store.nativeReady) {
      return;
    }
    this.store.getCardDavConfigNative().then((cfg: CardDavConfigStateDto | null) => {
      if (cfg !== null) {
        this.cardDavUrl = cfg.serverUrl;
        this.cardDavUsername = cfg.username;
        this.cardDavUseDefault = cfg.useDefaultAccount;
        if (cfg.lastSyncAt !== null && cfg.lastSyncAt !== undefined && cfg.lastSyncAt.length > 0) {
          const syncCount: number = cfg.lastSyncCount ?? 0;
          this.cardDavLastSync = `上次同步：${cfg.lastSyncAt}（${syncCount} 位）`;
        }
      }
    }).catch(() => {
      // Leave inputs editable
    });
  }

  handleImportContacts(): void {
    if (!this.store.nativeReady) {
      this.petShowToast('请先加载 liblinenmail_ohos.so 原生内核');
      return;
    }
    const ctx = this.store.getAbilityContext();
    if (ctx === null) {
      this.petShowToast('当前环境不支持系统文件选择器');
      return;
    }
    LinenFileService.pickContactsFile(ctx).then((picked: PickedTextFile | null) => {
      if (picked === null) {
        return;
      }
      this.store.importContactsTextNative(picked.content, picked.fileName).then((res: ContactSyncResultDto) => {
        this.petShowToast(res.message.length > 0 ? res.message : `已导入 ${res.importedCount} 位联系人`);
      }).catch((err: Object) => {
        this.petShowToast(extractErrorMessage(err, '导入联系人失败'));
      });
    }).catch((err: Object) => {
      this.petShowToast(extractErrorMessage(err, '读取联系人文件失败'));
    });
  }

  handleSyncCardDav(): void {
    if (this.busy) {
      return;
    }
    if (!this.store.nativeReady) {
      this.petShowToast('请先加载 liblinenmail_ohos.so 原生内核');
      return;
    }
    if (this.cardDavUrl.trim().length === 0) {
      this.petShowToast('请填写 CardDAV 服务器地址');
      return;
    }
    this.busy = true;
    const input: CardDavConfigInputDto = {
      serverUrl: this.cardDavUrl.trim(),
      username: this.cardDavUsername.trim(),
      password: this.cardDavPassword,
      useDefaultAccount: this.cardDavUseDefault
    };
    this.store.syncCardDavNative(input).then((res: ContactSyncResultDto) => {
      this.busy = false;
      this.cardDavPassword = '';
      this.cardDavLastSync = `刚刚同步 ${res.importedCount} 位联系人`;
      this.petShowToast(res.message.length > 0 ? res.message : `已同步 ${res.importedCount} 位联系人`);
    }).catch((err: Object) => {
      this.busy = false;
      this.petShowToast(extractErrorMessage(err, 'CardDAV 同步失败'));
    });
  }

  // =========================================================================
  // Shared Builders
  // =========================================================================
  @Builder
  subPageHeader(title: string, rightText: string, onRightClick: () => void) {
    Row() {
      Stack() {
        LinenIcon({ iconName: 'back', iconSize: 20, iconColor: LinenColors.onSurface })
      }
      .width(36)
      .height(36)
      .borderRadius(LinenRadii.button)
      .onClick(() => {
        this.navigateOverview();
      })

      Text(title)
        .fontSize(16.5)
        .fontWeight(FontWeight.Bold)
        .fontColor(LinenColors.onSurface)
        .textAlign(TextAlign.Center)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .layoutWeight(1)

      if (rightText.length > 0) {
        Text(rightText)
          .fontSize(13.5)
          .fontWeight(FontWeight.Medium)
          .fontColor(LinenColors.primary)
          .padding({ left: 6, right: 6, top: 6, bottom: 6 })
          .borderRadius(LinenRadii.chip)
          .onClick(() => {
            onRightClick();
          })
      } else {
        Row().width(36).height(36)
      }
    }
    .width('100%')
    .height(44)
    .padding({ left: 10, right: 10 })
    .margin({ top: this.store.topSafeAreaVp })
    .alignItems(VerticalAlign.Center)
  }

  @Builder
  groupHeader(title: string, trailing: string) {
    Row() {
      Text(title)
        .fontSize(12)
        .fontWeight(FontWeight.Medium)
        .fontColor(LinenColors.onSurfaceVariant)
        .layoutWeight(1)
      if (trailing.length > 0) {
        Text(trailing)
          .fontSize(11)
          .fontColor(LinenColors.onSurfaceVariant)
      }
    }
    .width('100%')
    .padding({ left: 4, right: 4 })
  }

  @Builder
  hairlineDivider() {
    Row()
      .width('100%')
      .height(0.5)
      .backgroundColor('#40DDC1B3')
  }

  @Builder
  countMicroBadge(label: string) {
    Text(label)
      .fontSize(11)
      .fontWeight(FontWeight.Medium)
      .fontColor(LinenColors.onSurface)
      .padding({ left: 8, right: 8, top: 4, bottom: 4 })
      .margin({ right: 6, bottom: 6 })
      .borderRadius(LinenRadii.badge)
      .backgroundColor('#E6FFFFFF')
  }

  // =========================================================================
  // L1 · Screen 06: 账户与跨端同步中心
  // =========================================================================
  @Builder
  overviewPage() {
    Column() {
      // 44vp Top Bar: Left Title + Right 32x32 Circular #FFF1EB + Button
      Row() {
        Text('账户与同步')
          .fontSize(20)
          .fontWeight(FontWeight.Bold)
          .fontColor(LinenColors.onSurface)
          .layoutWeight(1)

        Stack() {
          LinenIcon({ iconName: 'plus', iconSize: 18, iconColor: LinenColors.primary })
        }
        .width(32)
        .height(32)
        .borderRadius(16)
        .backgroundColor(LinenColors.surfaceLow)
        .onClick(() => {
          this.onOpenOnboarding();
        })
      }
      .width('100%')
      .height(44)
      .padding({ left: 16, right: 16 })
      .margin({ top: this.store.topSafeAreaVp })
      .alignItems(VerticalAlign.Center)

      Scroll() {
        Column({ space: 16 }) {
          // Profile Header Card (16vp White Card)
          Row({ space: 12 }) {
            LinenAvatar({
              avatarLabel: this.store.profile.initial,
              avatarSize: 48,
              isSelf: true
            })
            Column({ space: 3 }) {
              Text(this.store.profile.displayName)
                .fontSize(16)
                .fontWeight(FontWeight.Bold)
                .fontColor(LinenColors.onSurface)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
              Text(this.accountEmail())
                .fontSize(12.5)
                .fontColor(LinenColors.onSurfaceVariant)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
            }
            .alignItems(HorizontalAlign.Start)
            .layoutWeight(1)

            Text('编辑')
              .fontSize(12)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onSurface)
              .padding({ left: 10, right: 10, top: 6, bottom: 6 })
              .borderRadius(LinenRadii.chip)
              .backgroundColor(LinenColors.surfaceLow)
              .onClick(() => {
                this.openProfileSheet();
              })
          }
          .width('100%')
          .padding(14)
          .borderRadius(LinenRadii.card)
          .backgroundColor(LinenColors.surfaceLowest)
          .border({ width: 0.5, color: '#50DDC1B3' })

          // Grouped Card 1 · 已关联邮箱账户
          Column({ space: 6 }) {
            this.groupHeader('已关联邮箱账户', `${this.store.accounts.length} 个账户`)

            Column() {
              if (this.store.accounts.length === 0) {
                Row({ space: 12 }) {
                  Stack() {
                    LinenIcon({ iconName: 'plus', iconSize: 18, iconColor: LinenColors.primary })
                  }
                  .width(34)
                  .height(34)
                  .borderRadius(LinenRadii.button)
                  .backgroundColor(LinenColors.surfaceLow)

                  Column({ space: 2 }) {
                    Text('连接您的第一个邮箱')
                      .fontSize(14)
                      .fontWeight(FontWeight.Medium)
                      .fontColor(LinenColors.onSurface)
                    Text('支持 QQ / 163 / Gmail / Outlook / 企业邮')
                      .fontSize(11.5)
                      .fontColor(LinenColors.onSurfaceVariant)
                  }
                  .alignItems(HorizontalAlign.Start)
                  .layoutWeight(1)

                  LinenIcon({ iconName: 'chevronRight', iconSize: 16, iconColor: LinenColors.outline })
                }
                .width('100%')
                .padding(14)
                .onClick(() => {
                  this.onOpenOnboarding();
                })
              } else {
                ForEach(this.store.accounts, (account: AccountItem, index: number) => {
                  Column() {
                    if (index > 0) {
                      this.hairlineDivider()
                    }
                    Column({ space: 10 }) {
                      Row({ space: 10 }) {
                        Row()
                          .width(8)
                          .height(8)
                          .borderRadius(4)
                          .backgroundColor('#2E7D32')
                          .margin({ top: 5 })

                        Column({ space: 3 }) {
                          Row({ space: 6 }) {
                            Text(account.emailAddress)
                              .fontSize(14)
                              .fontWeight(FontWeight.Medium)
                              .fontColor(LinenColors.onSurface)
                              .maxLines(1)
                              .textOverflow({ overflow: TextOverflow.Ellipsis })
                              .layoutWeight(1)

                            if (account.isDefault) {
                              Text('默认')
                                .fontSize(10.5)
                                .fontWeight(FontWeight.Medium)
                                .fontColor(LinenColors.primary)
                                .padding({ left: 6, right: 6, top: 2, bottom: 2 })
                                .borderRadius(LinenRadii.badge)
                                .backgroundColor(LinenColors.surfaceLow)
                            }
                          }
                          .width('100%')

                          Text(`${account.description.length > 0 ? account.description : account.provider} · ${account.imapHost}`)
                            .fontSize(11.5)
                            .fontColor(LinenColors.onSurfaceVariant)
                            .maxLines(1)
                            .textOverflow({ overflow: TextOverflow.Ellipsis })
                        }
                        .alignItems(HorizontalAlign.Start)
                        .layoutWeight(1)
                      }
                      .width('100%')
                      .alignItems(VerticalAlign.Top)

                      Row({ space: 8 }) {
                        if (!account.isDefault) {
                          Text('设为默认')
                            .fontSize(11.5)
                            .fontWeight(FontWeight.Medium)
                            .fontColor(LinenColors.onSurface)
                            .padding({ left: 10, right: 10, top: 5, bottom: 5 })
                            .borderRadius(LinenRadii.chip)
                            .backgroundColor(LinenColors.surfaceLow)
                            .onClick(() => {
                              this.store.setDefaultAccount(account.id);
                              this.petShowToast('已设为默认发信账户');
                            })
                        }
                        Text('移除')
                          .fontSize(11.5)
                          .fontWeight(FontWeight.Medium)
                          .fontColor(LinenColors.error)
                          .padding({ left: 10, right: 10, top: 5, bottom: 5 })
                          .borderRadius(LinenRadii.chip)
                          .backgroundColor('#FDECEB')
                          .onClick(() => {
                            this.openConfirmDeleteAccount(account);
                          })
                      }
                      .width('100%')
                      .justifyContent(FlexAlign.End)
                    }
                    .width('100%')
                    .padding({ left: 14, right: 14, top: 12, bottom: 12 })
                  }
                }, (account: AccountItem) => `${account.id}_${account.isDefault}`)
              }
            }
            .width('100%')
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#50DDC1B3' })
          }

          // Grouped Card 2 · 跨端加密同步
          Column({ space: 6 }) {
            this.groupHeader('跨端加密同步', '')

            Column() {
              Row({ space: 12 }) {
                Stack() {
                  LinenIcon({ iconName: 'lock', iconSize: 18, iconColor: LinenColors.secondary })
                }
                .width(34)
                .height(34)
                .borderRadius(LinenRadii.button)
                .backgroundColor('#E4F0EE')

                Column({ space: 2 }) {
                  Text('导出加密配置 (.linenbackup)')
                    .fontSize(14)
                    .fontWeight(FontWeight.Medium)
                    .fontColor(LinenColors.onSurface)
                  Text('打包邮箱授权、AI 模型与规则至新设备')
                    .fontSize(11.5)
                    .fontColor(LinenColors.onSurfaceVariant)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)

                LinenIcon({ iconName: 'chevronRight', iconSize: 16, iconColor: LinenColors.outline })
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: 13, bottom: 13 })
              .onClick(() => {
                this.openSubPage('export');
              })

              this.hairlineDivider()

              Row({ space: 12 }) {
                Stack() {
                  LinenIcon({ iconName: 'upload', iconSize: 18, iconColor: LinenColors.primary })
                }
                .width(34)
                .height(34)
                .borderRadius(LinenRadii.button)
                .backgroundColor(LinenColors.surfaceLow)

                Column({ space: 2 }) {
                  Text('恢复加密配置')
                    .fontSize(14)
                    .fontWeight(FontWeight.Medium)
                    .fontColor(LinenColors.onSurface)
                  Text('从 .linenbackup 文件或剪贴板一键还原')
                    .fontSize(11.5)
                    .fontColor(LinenColors.onSurfaceVariant)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)

                LinenIcon({ iconName: 'chevronRight', iconSize: 16, iconColor: LinenColors.outline })
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: 13, bottom: 13 })
              .onClick(() => {
                this.openSubPage('restore');
              })
            }
            .width('100%')
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#50DDC1B3' })
          }

          // Grouped Card 3 · 通讯录与发信偏好
          Column({ space: 6 }) {
            this.groupHeader('通讯录与发信偏好', '')

            Column() {
              Row({ space: 10 }) {
                LinenIcon({ iconName: 'group', iconSize: 18, iconColor: LinenColors.onSurfaceVariant })
                Text('通讯录同步与导入 (CardDAV / VCF)')
                  .fontSize(14)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onSurface)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .layoutWeight(1)
                Text(`${this.store.contacts.length} 位`)
                  .fontSize(12)
                  .fontColor(LinenColors.onSurfaceVariant)
                LinenIcon({ iconName: 'chevronRight', iconSize: 16, iconColor: LinenColors.outline })
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: 14, bottom: 14 })
              .onClick(() => {
                this.openSubPage('contacts');
              })

              this.hairlineDivider()

              Row({ space: 10 }) {
                LinenIcon({ iconName: 'pencil', iconSize: 18, iconColor: LinenColors.onSurfaceVariant })
                Text('发信落款签名')
                  .fontSize(14)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onSurface)
                  .layoutWeight(1)
                Text(this.signatureSummary())
                  .fontSize(12)
                  .fontColor(LinenColors.onSurfaceVariant)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .constraintSize({ maxWidth: 130 })
                LinenIcon({ iconName: 'chevronRight', iconSize: 16, iconColor: LinenColors.outline })
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: 14, bottom: 14 })
              .onClick(() => {
                this.openSubPage('signature');
              })

              this.hairlineDivider()

              Row({ space: 10 }) {
                LinenIcon({ iconName: 'shield', iconSize: 18, iconColor: LinenColors.onSurfaceVariant })
                Text('本地安全与数据说明')
                  .fontSize(14)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onSurface)
                  .layoutWeight(1)
                Text('AES-256')
                  .fontSize(10.5)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.secondary)
                  .padding({ left: 6, right: 6, top: 2, bottom: 2 })
                  .borderRadius(LinenRadii.badge)
                  .backgroundColor('#E4F0EE')
                LinenIcon({ iconName: 'chevronRight', iconSize: 16, iconColor: LinenColors.outline })
              }
              .width('100%')
              .padding({ left: 14, right: 14, top: 14, bottom: 14 })
              .onClick(() => {
                this.openSubPage('security');
              })
            }
            .width('100%')
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#50DDC1B3' })
          }
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 8, bottom: this.store.bottomSafeAreaVp + 104 })
      }
      .layoutWeight(1)
      .width('100%')
      .scrollBar(BarState.Off)
    }
    .width('100%')
    .height('100%')
    .backgroundColor(LinenColors.background)
  }

  // =========================================================================
  // L2 · Screen 10: 导出加密配置 (.linenbackup) — 12vp Button Benchmark
  // =========================================================================
  @Builder
  exportPage() {
    Column() {
      this.subPageHeader('导出加密配置', '', () => {
      })

      Scroll() {
        Column({ space: 14 }) {
          // Teal Soft AES-256-GCM Info Card + 6vp Micro-Badges
          Column({ space: 12 }) {
            Row({ space: 10 }) {
              Stack() {
                LinenIcon({ iconName: 'shield', iconSize: 19, iconColor: LinenColors.secondary })
              }
              .width(36)
              .height(36)
              .borderRadius(LinenRadii.button)
              .backgroundColor('#E6FFFFFF')

              Column({ space: 4 }) {
                Row({ space: 6 }) {
                  Text('本地端到端加密备份')
                    .fontSize(14)
                    .fontWeight(FontWeight.Bold)
                    .fontColor(LinenColors.onSurface)
                  Text('AES-256-GCM')
                    .fontSize(10.5)
                    .fontWeight(FontWeight.Medium)
                    .fontColor(LinenColors.secondary)
                    .padding({ left: 6, right: 6, top: 2, bottom: 2 })
                    .borderRadius(LinenRadii.badge)
                    .backgroundColor('#E6FFFFFF')
                }
                Text('使用您的口令在本地通过 Argon2id + AES-256-GCM 加密打包，绝不经过云端服务器。跨端导入即可同步所有邮箱与偏好。')
                  .fontSize(12)
                  .lineHeight(18)
                  .fontColor(LinenColors.onSurfaceVariant)
              }
              .alignItems(HorizontalAlign.Start)
              .layoutWeight(1)
            }
            .width('100%')
            .alignItems(VerticalAlign.Top)

            Flex({ wrap: FlexWrap.Wrap }) {
              this.countMicroBadge(`${this.store.accounts.length} 邮箱`)
              this.countMicroBadge(`${this.store.llmProfiles.length} AI 模型`)
              this.countMicroBadge(`${this.store.filters.length} 规则`)
              this.countMicroBadge(`${this.store.labels.length} 标签`)
            }
            .width('100%')
          }
          .width('100%')
          .padding(14)
          .borderRadius(LinenRadii.card)
          .backgroundColor('#E4F0EE')
          .border({ width: 0.5, color: '#40006A61' })

          // Grouped White Card: Passphrase + Strength Bar + Confirm
          Column({ space: 14 }) {
            Column({ space: 6 }) {
              Row() {
                Text('设置加密口令')
                  .fontSize(13)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onSurface)
                  .layoutWeight(1)
                Text(this.passStrengthLabel())
                  .fontSize(11.5)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(this.passStrengthColor())
              }
              .width('100%')

              TextInput({ text: this.exportPassphrase, placeholder: '请输入至少 6 位加密口令' })
                .type(InputType.Password)
                .fontSize(14)
                .fontColor(LinenColors.onSurface)
                .placeholderColor(LinenColors.outline)
                .height(44)
                .padding({ left: 12, right: 12 })
                .borderRadius(LinenRadii.button)
                .backgroundColor(LinenColors.surfaceLow)
                .onChange((val: string) => {
                  this.exportPassphrase = val;
                })

              Row({ space: 6 }) {
                Row()
                  .layoutWeight(1)
                  .height(4)
                  .borderRadius(2)
                  .backgroundColor(this.passStrengthLevel() >= 1 ? this.passStrengthColor() : '#40DDC1B3')
                Row()
                  .layoutWeight(1)
                  .height(4)
                  .borderRadius(2)
                  .backgroundColor(this.passStrengthLevel() >= 2 ? this.passStrengthColor() : '#40DDC1B3')
                Row()
                  .layoutWeight(1)
                  .height(4)
                  .borderRadius(2)
                  .backgroundColor(this.passStrengthLevel() >= 3 ? this.passStrengthColor() : '#40DDC1B3')
              }
              .width('100%')
              .margin({ top: 2 })
            }
            .width('100%')

            this.hairlineDivider()

            Column({ space: 6 }) {
              Text('确认加密口令')
                .fontSize(13)
                .fontWeight(FontWeight.Medium)
                .fontColor(LinenColors.onSurface)
                .width('100%')

              TextInput({ text: this.exportPassphraseConfirm, placeholder: '请再次输入口令以确认' })
                .type(InputType.Password)
                .fontSize(14)
                .fontColor(LinenColors.onSurface)
                .placeholderColor(LinenColors.outline)
                .height(44)
                .padding({ left: 12, right: 12 })
                .borderRadius(LinenRadii.button)
                .backgroundColor(LinenColors.surfaceLow)
                .onChange((val: string) => {
                  this.exportPassphraseConfirm = val;
                })
            }
            .width('100%')

            Text('口令仅用于本机加密，导出完成或关闭页面后立即清零，无法找回，请妥善记录。')
              .fontSize(11.5)
              .lineHeight(17)
              .fontColor(LinenColors.onSurfaceVariant)
              .width('100%')
          }
          .width('100%')
          .padding(16)
          .borderRadius(LinenRadii.card)
          .backgroundColor(LinenColors.surfaceLowest)
          .border({ width: 0.5, color: '#50DDC1B3' })

          if (this.exportFeedback.length > 0) {
            Row({ space: 8 }) {
              LinenIcon({ iconName: 'check', iconSize: 16, iconColor: LinenColors.secondary })
              Text(this.exportFeedback)
                .fontSize(12.5)
                .lineHeight(18)
                .fontColor(LinenColors.onSurface)
                .layoutWeight(1)
            }
            .width('100%')
            .padding(12)
            .borderRadius(LinenRadii.button)
            .backgroundColor('#E4F0EE')
          }
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 8, bottom: 24 })
      }
      .layoutWeight(1)
      .width('100%')
      .scrollBar(BarState.Off)

      // Bottom Elevated Dual 12vp Full-Width Rectangular Buttons
      Column({ space: 10 }) {
        Row({ space: 8 }) {
          LinenIcon({ iconName: 'download', iconSize: 17, iconColor: LinenColors.onPrimary })
          Text(this.busy ? '正在加密导出...' : '导出 .linenbackup 文件')
            .fontSize(14.5)
            .fontWeight(FontWeight.Medium)
            .fontColor(LinenColors.onPrimary)
        }
        .width('100%')
        .height(48)
        .justifyContent(FlexAlign.Center)
        .borderRadius(LinenRadii.button)
        .backgroundColor(this.busy ? '#B57B52' : LinenColors.primary)
        .onClick(() => {
          this.handleExportBackupToFile();
        })

        Row({ space: 8 }) {
          LinenIcon({ iconName: 'file', iconSize: 16, iconColor: LinenColors.onSurface })
          Text('复制加密文本到剪贴板')
            .fontSize(14)
            .fontWeight(FontWeight.Medium)
            .fontColor(LinenColors.onSurface)
        }
        .width('100%')
        .height(48)
        .justifyContent(FlexAlign.Center)
        .borderRadius(LinenRadii.button)
        .backgroundColor(LinenColors.surfaceLowest)
        .border({ width: 0.8, color: '#99DDC1B3' })
        .onClick(() => {
          this.handleExportBackupToClipboard();
        })
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 12, bottom: this.store.bottomSafeAreaVp + 14 })
      .backgroundColor('#F5FFF8F6')
      .border({ width: { top: 0.5 }, color: '#45DDC1B3' })
    }
    .width('100%')
    .height('100%')
    .backgroundColor(LinenColors.background)
  }

  // =========================================================================
  // L2 · Screen 15: 恢复加密配置
  // =========================================================================
  @Builder
  restorePage() {
    Column() {
      this.subPageHeader('恢复加密配置', '', () => {
      })

      Scroll() {
        Column({ space: 14 }) {
          // Native Segmented Control (10vp #F5E5DD track + 8vp white shadowed thumb)
          Row({ space: 4 }) {
            Text('从文件导入')
              .fontSize(13)
              .fontWeight(this.restoreSourceTab === 'file' ? FontWeight.Bold : FontWeight.Medium)
              .fontColor(this.restoreSourceTab === 'file' ? LinenColors.onSurface : LinenColors.onSurfaceVariant)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(34)
              .borderRadius(LinenRadii.segmentThumb)
              .backgroundColor(this.restoreSourceTab === 'file' ? LinenColors.surfaceLowest : Color.Transparent)
              .shadow(this.restoreSourceTab === 'file'
                ? { radius: 6, color: 'rgba(45,34,29,0.08)', offsetX: 0, offsetY: 1 }
                : { radius: 0, color: '#00000000', offsetX: 0, offsetY: 0 })
              .onClick(() => {
                this.restoreSourceTab = 'file';
                this.restoreErrorText = '';
              })

            Text('粘贴加密文本')
              .fontSize(13)
              .fontWeight(this.restoreSourceTab === 'paste' ? FontWeight.Bold : FontWeight.Medium)
              .fontColor(this.restoreSourceTab === 'paste' ? LinenColors.onSurface : LinenColors.onSurfaceVariant)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(34)
              .borderRadius(LinenRadii.segmentThumb)
              .backgroundColor(this.restoreSourceTab === 'paste' ? LinenColors.surfaceLowest : Color.Transparent)
              .shadow(this.restoreSourceTab === 'paste'
                ? { radius: 6, color: 'rgba(45,34,29,0.08)', offsetX: 0, offsetY: 1 }
                : { radius: 0, color: '#00000000', offsetX: 0, offsetY: 0 })
              .onClick(() => {
                this.restoreSourceTab = 'paste';
                this.restoreErrorText = '';
              })
          }
          .width('100%')
          .padding(4)
          .borderRadius(LinenRadii.segmentTrack)
          .backgroundColor('#F5E5DD')

          // Source Area
          if (this.restoreSourceTab === 'file') {
            Column({ space: 8 }) {
              Stack() {
                LinenIcon({
                  iconName: this.restoreFileName.length > 0 ? 'file' : 'upload',
                  iconSize: 22,
                  iconColor: LinenColors.primary
                })
              }
              .width(44)
              .height(44)
              .borderRadius(LinenRadii.button)
              .backgroundColor(LinenColors.surfaceLow)

              if (this.restoreFileName.length > 0) {
                Text(this.restoreFileName)
                  .fontSize(13.5)
                  .fontWeight(FontWeight.Bold)
                  .fontColor(LinenColors.onSurface)
                  .textAlign(TextAlign.Center)
                  .maxLines(2)

                Row({ space: 6 }) {
                  if (this.restoreFileMetaTime.length > 0) {
                    Text(`导出于 ${this.restoreFileMetaTime}`)
                      .fontSize(10.5)
                      .fontWeight(FontWeight.Medium)
                      .fontColor(LinenColors.secondary)
                      .padding({ left: 7, right: 7, top: 3, bottom: 3 })
                      .borderRadius(LinenRadii.badge)
                      .backgroundColor('#E4F0EE')
                  }
                  if (this.restoreFileMetaVersion.length > 0) {
                    Text(`v${this.restoreFileMetaVersion}`)
                      .fontSize(10.5)
                      .fontColor(LinenColors.onSurfaceVariant)
                      .padding({ left: 7, right: 7, top: 3, bottom: 3 })
                      .borderRadius(LinenRadii.badge)
                      .backgroundColor(LinenColors.surfaceLow)
                  }
                }

                Text('轻触更换备份文件')
                  .fontSize(11.5)
                  .fontColor(LinenColors.primary)
                  .margin({ top: 2 })
              } else {
                Text('选择 .linenbackup 备份文件')
                  .fontSize(14)
                  .fontWeight(FontWeight.Bold)
                  .fontColor(LinenColors.onSurface)
                Text('支持桌面端、Android 与鸿蒙导出的跨端加密配置包')
                  .fontSize(12)
                  .fontColor(LinenColors.onSurfaceVariant)
                  .textAlign(TextAlign.Center)
              }
            }
            .width('100%')
            .padding({ left: 16, right: 16, top: 22, bottom: 22 })
            .borderRadius(LinenRadii.card)
            .backgroundColor('#FFF9F6')
            .border({ width: 1.2, color: '#CCAD9B', style: BorderStyle.Dashed })
            .onClick(() => {
              this.handlePickRestoreFile();
            })
          } else {
            Column({ space: 8 }) {
              Text('粘贴 .linenbackup 加密文本')
                .fontSize(13)
                .fontWeight(FontWeight.Medium)
                .fontColor(LinenColors.onSurface)
                .width('100%')

              TextArea({
                text: this.restorePasteText,
                placeholder: '在此粘贴完整的 {"app":"LinenMail","format":"linenmail-backup-v1",...} 加密文本'
              })
                .fontSize(12)
                .fontColor(LinenColors.onSurface)
                .placeholderColor(LinenColors.outline)
                .height(126)
                .padding(10)
                .borderRadius(LinenRadii.button)
                .backgroundColor(LinenColors.surfaceLow)
                .onChange((val: string) => {
                  this.restorePasteText = val;
                  this.restoreErrorText = '';
                })
            }
            .width('100%')
            .padding(14)
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#50DDC1B3' })
          }

          // Restore Mode Radio Grouped White Card
          Column({ space: 6 }) {
            this.groupHeader('恢复方式', '')

            Column() {
              Row({ space: 12 }) {
                Stack() {
                  if (this.restoreMode === 'merge') {
                    Row()
                      .width(8)
                      .height(8)
                      .borderRadius(4)
                      .backgroundColor(LinenColors.primary)
                  }
                }
                .width(18)
                .height(18)
                .borderRadius(9)
                .border({
                  width: 1.5,
                  color: this.restoreMode === 'merge' ? LinenColors.primary : LinenColors.outlineVariant
                })
                .margin({ top: 2 })

                Column({ space: 3 }) {
                  Row({ space: 6 }) {
                    Text('智能合并')
                      .fontSize(14)
                      .fontWeight(FontWeight.Medium)
                      .fontColor(LinenColors.onSurface)
                    Text('推荐')
                      .fontSize(10.5)
                      .fontWeight(FontWeight.Medium)
                      .fontColor(LinenColors.primary)
                      .padding({ left: 6, right: 6, top: 2, bottom: 2 })
                      .borderRadius(LinenRadii.badge)
                      .backgroundColor(LinenColors.surfaceLow)
                  }
                  Text('保留本机现有账户、规则与标签，仅补充导入备份中的新增项目。')
                    .fontSize(12)
                    .lineHeight(17)
                    .fontColor(LinenColors.onSurfaceVariant)
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)
              }
              .width('100%')
              .alignItems(VerticalAlign.Top)
              .padding(14)
              .onClick(() => {
                this.restoreMode = 'merge';
              })

              this.hairlineDivider()

              Row({ space: 12 }) {
                Stack() {
                  if (this.restoreMode === 'replace') {
                    Row()
                      .width(8)
                      .height(8)
                      .borderRadius(4)
                      .backgroundColor(LinenColors.primary)
                  }
                }
                .width(18)
                .height(18)
                .borderRadius(9)
                .border({
                  width: 1.5,
                  color: this.restoreMode === 'replace' ? LinenColors.primary : LinenColors.outlineVariant
                })
                .margin({ top: 2 })

                Column({ space: 3 }) {
                  Text('清空旧配置覆盖')
                    .fontSize(14)
                    .fontWeight(FontWeight.Medium)
                    .fontColor(LinenColors.onSurface)
                  Text('用备份中的邮箱、AI 模型、规则与标签覆盖当前配置（不删除历史邮件缓存）。')
                    .fontSize(12)
                    .lineHeight(17)
                    .fontColor(LinenColors.onSurfaceVariant)
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)
              }
              .width('100%')
              .alignItems(VerticalAlign.Top)
              .padding(14)
              .onClick(() => {
                this.restoreMode = 'replace';
              })
            }
            .width('100%')
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#50DDC1B3' })
          }

          // Decryption Passphrase Card
          Column({ space: 8 }) {
            Text('备份解密口令')
              .fontSize(13)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onSurface)
              .width('100%')

            TextInput({ text: this.restorePassphrase, placeholder: '请输入导出此备份时设置的口令' })
              .type(InputType.Password)
              .fontSize(14)
              .fontColor(LinenColors.onSurface)
              .placeholderColor(LinenColors.outline)
              .height(44)
              .padding({ left: 12, right: 12 })
              .borderRadius(LinenRadii.button)
              .backgroundColor(LinenColors.surfaceLow)
              .onChange((val: string) => {
                this.restorePassphrase = val;
                this.restoreErrorText = '';
              })
          }
          .width('100%')
          .padding(14)
          .borderRadius(LinenRadii.card)
          .backgroundColor(LinenColors.surfaceLowest)
          .border({ width: 0.5, color: '#50DDC1B3' })

          if (this.restoreErrorText.length > 0) {
            Text(this.restoreErrorText)
              .fontSize(12.5)
              .lineHeight(18)
              .fontColor(LinenColors.error)
              .width('100%')
              .padding(12)
              .borderRadius(LinenRadii.button)
              .backgroundColor('#FDECEB')
          }

          if (this.restoreSuccessText.length > 0) {
            Row({ space: 8 }) {
              LinenIcon({ iconName: 'check', iconSize: 16, iconColor: LinenColors.secondary })
              Text(this.restoreSuccessText)
                .fontSize(12.5)
                .lineHeight(18)
                .fontColor(LinenColors.onSurface)
                .layoutWeight(1)
            }
            .width('100%')
            .padding(12)
            .borderRadius(LinenRadii.button)
            .backgroundColor('#E4F0EE')
          }
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 8, bottom: 24 })
      }
      .layoutWeight(1)
      .width('100%')
      .scrollBar(BarState.Off)

      // Bottom Elevated Full-Width 12vp Primary Button
      Column() {
        Row({ space: 8 }) {
          LinenIcon({ iconName: 'lock', iconSize: 17, iconColor: LinenColors.onPrimary })
          Text(this.busy ? '正在解密恢复...' : '解密并恢复配置')
            .fontSize(14.5)
            .fontWeight(FontWeight.Medium)
            .fontColor(LinenColors.onPrimary)
        }
        .width('100%')
        .height(48)
        .justifyContent(FlexAlign.Center)
        .borderRadius(LinenRadii.button)
        .backgroundColor(this.busy ? '#B57B52' : LinenColors.primary)
        .onClick(() => {
          this.handleRunRestoreBackup();
        })
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 12, bottom: this.store.bottomSafeAreaVp + 14 })
      .backgroundColor('#F5FFF8F6')
      .border({ width: { top: 0.5 }, color: '#45DDC1B3' })
    }
    .width('100%')
    .height('100%')
    .backgroundColor(LinenColors.background)
  }

  // =========================================================================
  // L2 · 通讯录同步与导入 (CardDAV / VCF / CSV)
  // =========================================================================
  @Builder
  contactsSyncPage() {
    Column() {
      this.subPageHeader('通讯录同步与导入', '通讯录', () => {
        this.navigateOverview();
        this.onOpenContacts();
      })

      Scroll() {
        Column({ space: 14 }) {
          // Local VCF/CSV Import Card
          Column({ space: 12 }) {
            Row() {
              Column({ space: 2 }) {
                Text('导入本地通讯录文件')
                  .fontSize(14.5)
                  .fontWeight(FontWeight.Bold)
                  .fontColor(LinenColors.onSurface)
                Text(`当前已索引 ${this.store.contacts.length} 位联系人，支持 vCard / CSV`)
                  .fontSize(12)
                  .fontColor(LinenColors.onSurfaceVariant)
              }
              .alignItems(HorizontalAlign.Start)
              .layoutWeight(1)

              Text('VCF / CSV')
                .fontSize(10.5)
                .fontColor(LinenColors.onSurfaceVariant)
                .padding({ left: 7, right: 7, top: 3, bottom: 3 })
                .borderRadius(LinenRadii.badge)
                .backgroundColor(LinenColors.surfaceLow)
            }
            .width('100%')

            Row({ space: 6 }) {
              LinenIcon({ iconName: 'upload', iconSize: 16, iconColor: LinenColors.onSurface })
              Text('选择 .vcf / .csv 文件导入')
                .fontSize(13.5)
                .fontWeight(FontWeight.Medium)
                .fontColor(LinenColors.onSurface)
            }
            .width('100%')
            .height(44)
            .justifyContent(FlexAlign.Center)
            .borderRadius(LinenRadii.button)
            .backgroundColor(LinenColors.surfaceLow)
            .onClick(() => {
              this.handleImportContacts();
            })
          }
          .width('100%')
          .padding(14)
          .borderRadius(LinenRadii.card)
          .backgroundColor(LinenColors.surfaceLowest)
          .border({ width: 0.5, color: '#50DDC1B3' })

          // CardDAV Sync Card
          Column({ space: 12 }) {
            Row() {
              Text('CardDAV 企业通讯录同步')
                .fontSize(14.5)
                .fontWeight(FontWeight.Bold)
                .fontColor(LinenColors.onSurface)
                .layoutWeight(1)
              if (this.cardDavLastSync.length > 0) {
                Text('已同步')
                  .fontSize(10.5)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.secondary)
                  .padding({ left: 6, right: 6, top: 2, bottom: 2 })
                  .borderRadius(LinenRadii.badge)
                  .backgroundColor('#E4F0EE')
              }
            }
            .width('100%')

            Column({ space: 6 }) {
              Text('CardDAV 服务器地址')
                .fontSize(12)
                .fontColor(LinenColors.onSurfaceVariant)
                .width('100%')
              TextInput({ text: this.cardDavUrl, placeholder: 'https://dav.exmail.qq.com' })
                .fontSize(13.5)
                .fontColor(LinenColors.onSurface)
                .placeholderColor(LinenColors.outline)
                .height(44)
                .padding({ left: 12, right: 12 })
                .borderRadius(LinenRadii.button)
                .backgroundColor(LinenColors.surfaceLow)
                .onChange((val: string) => {
                  this.cardDavUrl = val;
                })
            }
            .width('100%')

            Row() {
              Column({ space: 2 }) {
                Text('复用默认邮箱凭据')
                  .fontSize(13.5)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onSurface)
                Text(this.accountEmail())
                  .fontSize(11.5)
                  .fontColor(LinenColors.onSurfaceVariant)
                  .maxLines(1)
              }
              .alignItems(HorizontalAlign.Start)
              .layoutWeight(1)

              Toggle({ type: ToggleType.Switch, isOn: this.cardDavUseDefault })
                .selectedColor(LinenColors.primary)
                .onChange((isOn: boolean) => {
                  this.cardDavUseDefault = isOn;
                })
            }
            .width('100%')

            if (!this.cardDavUseDefault) {
              TextInput({ text: this.cardDavUsername, placeholder: 'CardDAV 账号 / 邮箱' })
                .fontSize(13.5)
                .fontColor(LinenColors.onSurface)
                .placeholderColor(LinenColors.outline)
                .height(44)
                .padding({ left: 12, right: 12 })
                .borderRadius(LinenRadii.button)
                .backgroundColor(LinenColors.surfaceLow)
                .onChange((val: string) => {
                  this.cardDavUsername = val;
                })

              TextInput({ text: this.cardDavPassword, placeholder: 'CardDAV 密码或授权码（留空沿用）' })
                .type(InputType.Password)
                .fontSize(13.5)
                .fontColor(LinenColors.onSurface)
                .placeholderColor(LinenColors.outline)
                .height(44)
                .padding({ left: 12, right: 12 })
                .borderRadius(LinenRadii.button)
                .backgroundColor(LinenColors.surfaceLow)
                .onChange((val: string) => {
                  this.cardDavPassword = val;
                })
            }

            if (this.cardDavLastSync.length > 0) {
              Text(this.cardDavLastSync)
                .fontSize(11.5)
                .fontColor(LinenColors.secondary)
                .width('100%')
            }

            Row({ space: 6 }) {
              LinenIcon({ iconName: 'sync', iconSize: 16, iconColor: LinenColors.onPrimary })
              Text(this.busy ? '正在拉取通讯录...' : '立即同步 CardDAV 通讯录')
                .fontSize(14)
                .fontWeight(FontWeight.Medium)
                .fontColor(LinenColors.onPrimary)
            }
            .width('100%')
            .height(46)
            .justifyContent(FlexAlign.Center)
            .borderRadius(LinenRadii.button)
            .backgroundColor(this.busy ? '#B57B52' : LinenColors.primary)
            .onClick(() => {
              this.handleSyncCardDav();
            })
          }
          .width('100%')
          .padding(14)
          .borderRadius(LinenRadii.card)
          .backgroundColor(LinenColors.surfaceLowest)
          .border({ width: 0.5, color: '#50DDC1B3' })
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 8, bottom: this.store.bottomSafeAreaVp + 28 })
      }
      .layoutWeight(1)
      .width('100%')
      .scrollBar(BarState.Off)
    }
    .width('100%')
    .height('100%')
    .backgroundColor(LinenColors.background)
  }

  // =========================================================================
  // L2 · 发信落款签名
  // =========================================================================
  @Builder
  signaturePage() {
    Column() {
      this.subPageHeader('发信落款签名', '保存', () => {
        this.store.profile.signature = this.signatureDraft;
        this.store.persistProfile();
        this.petShowToast('发信落款签名已保存');
        this.navigateOverview();
      })

      Scroll() {
        Column({ space: 12 }) {
          Column({ space: 10 }) {
            Text('撰写新邮件、回复或转发时，素笺将自动在正文末尾附带此处配置的落款签名。')
              .fontSize(12)
              .lineHeight(18)
              .fontColor(LinenColors.onSurfaceVariant)
              .width('100%')

            TextArea({ text: this.signatureDraft, placeholder: '例如：\n此致\n敬礼\n—— 林墨' })
              .fontSize(14)
              .lineHeight(21)
              .fontColor(LinenColors.onSurface)
              .placeholderColor(LinenColors.outline)
              .height(160)
              .padding(12)
              .borderRadius(LinenRadii.button)
              .backgroundColor(LinenColors.surfaceLow)
              .onChange((val: string) => {
                this.signatureDraft = val;
              })
          }
          .width('100%')
          .padding(14)
          .borderRadius(LinenRadii.card)
          .backgroundColor(LinenColors.surfaceLowest)
          .border({ width: 0.5, color: '#50DDC1B3' })
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 8, bottom: 24 })
      }
      .layoutWeight(1)
      .width('100%')
      .scrollBar(BarState.Off)

      Column() {
        Text('保存落款签名')
          .fontSize(14.5)
          .fontWeight(FontWeight.Medium)
          .fontColor(LinenColors.onPrimary)
          .textAlign(TextAlign.Center)
          .width('100%')
          .height(48)
          .borderRadius(LinenRadii.button)
          .backgroundColor(LinenColors.primary)
          .onClick(() => {
            this.store.profile.signature = this.signatureDraft;
            this.store.persistProfile();
            this.petShowToast('发信落款签名已保存');
            this.navigateOverview();
          })
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 12, bottom: this.store.bottomSafeAreaVp + 14 })
      .backgroundColor('#F5FFF8F6')
      .border({ width: { top: 0.5 }, color: '#45DDC1B3' })
    }
    .width('100%')
    .height('100%')
    .backgroundColor(LinenColors.background)
  }

  // =========================================================================
  // L2 · 本地安全与数据说明
  // =========================================================================
  @Builder
  securityPage() {
    Column() {
      this.subPageHeader('本地安全与数据说明', '', () => {
      })

      Scroll() {
        Column({ space: 14 }) {
          Row({ space: 10 }) {
            Stack() {
              LinenIcon({ iconName: 'shield', iconSize: 19, iconColor: LinenColors.secondary })
            }
            .width(36)
            .height(36)
            .borderRadius(LinenRadii.button)
            .backgroundColor('#E6FFFFFF')

            Column({ space: 4 }) {
              Text('零云端中转 · 本地优先架构')
                .fontSize(14)
                .fontWeight(FontWeight.Bold)
                .fontColor(LinenColors.onSurface)
              Text('您的邮件正文、附件缓存、邮箱授权码与 AI API Key 均仅保存于本机应用加密沙盒，由素笺直连邮箱服务商与您指定的模型端点。')
                .fontSize(12)
                .lineHeight(18)
                .fontColor(LinenColors.onSurfaceVariant)
            }
            .alignItems(HorizontalAlign.Start)
            .layoutWeight(1)
          }
          .width('100%')
          .alignItems(VerticalAlign.Top)
          .padding(14)
          .borderRadius(LinenRadii.card)
          .backgroundColor('#E4F0EE')
          .border({ width: 0.5, color: '#40006A61' })

          Column() {
            Row() {
              Text('配置备份加密算法')
                .fontSize(13.5)
                .fontColor(LinenColors.onSurface)
                .layoutWeight(1)
              Text('Argon2id + AES-256-GCM')
                .fontSize(11)
                .fontWeight(FontWeight.Medium)
                .fontColor(LinenColors.secondary)
                .padding({ left: 7, right: 7, top: 3, bottom: 3 })
                .borderRadius(LinenRadii.badge)
                .backgroundColor('#E4F0EE')
            }
            .width('100%')
            .padding(14)

            this.hairlineDivider()

            Row() {
              Text('原生运行内核')
                .fontSize(13.5)
                .fontColor(LinenColors.onSurface)
                .layoutWeight(1)
              Text(this.store.nativeReady ? `HarmonyOS NEXT v${this.store.engineVersion}` : '示例预览模式')
                .fontSize(12.5)
                .fontColor(LinenColors.onSurfaceVariant)
            }
            .width('100%')
            .padding(14)

            this.hairlineDivider()

            Row() {
              Text('本地数据库')
                .fontSize(13.5)
                .fontColor(LinenColors.onSurface)
                .layoutWeight(1)
              Text('应用沙盒 SQLite 加密存储')
                .fontSize(12.5)
                .fontColor(LinenColors.onSurfaceVariant)
            }
            .width('100%')
            .padding(14)
          }
          .width('100%')
          .borderRadius(LinenRadii.card)
          .backgroundColor(LinenColors.surfaceLowest)
          .border({ width: 0.5, color: '#50DDC1B3' })
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 8, bottom: this.store.bottomSafeAreaVp + 28 })
      }
      .layoutWeight(1)
      .width('100%')
      .scrollBar(BarState.Off)
    }
    .width('100%')
    .height('100%')
    .backgroundColor(LinenColors.background)
  }

  // =========================================================================
  // Bottom Sheets (24vp top corners, complete safe-area avoidance)
  // =========================================================================
  @Builder
  bottomSheetOverlay() {
    Stack({ alignContent: Alignment.Bottom }) {
      Column()
        .width('100%')
        .height('100%')
        .backgroundColor('#55000000')
        .onClick(() => {
          if (!this.busy) {
            this.closeSheet();
          }
        })

      if (this.sheetMode === 'profile') {
        Column({ space: 14 }) {
          Row()
            .width(36)
            .height(4)
            .borderRadius(2)
            .backgroundColor('#80DDC1B3')

          Text('编辑个人档案')
            .fontSize(16.5)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)

          Column({ space: 6 }) {
            Text('发信显示昵称')
              .fontSize(12.5)
              .fontColor(LinenColors.onSurfaceVariant)
              .width('100%')
            TextInput({ text: this.profileNameDraft, placeholder: '例如：林墨' })
              .fontSize(14)
              .fontColor(LinenColors.onSurface)
              .height(44)
              .padding({ left: 12, right: 12 })
              .borderRadius(LinenRadii.button)
              .backgroundColor(LinenColors.surfaceLow)
              .onChange((val: string) => {
                this.profileNameDraft = val;
              })
          }
          .width('100%')

          Column({ space: 6 }) {
            Text('头像单字印章')
              .fontSize(12.5)
              .fontColor(LinenColors.onSurfaceVariant)
              .width('100%')
            TextInput({ text: this.profileInitialDraft, placeholder: '素' })
              .maxLength(2)
              .fontSize(14)
              .fontColor(LinenColors.onSurface)
              .height(44)
              .padding({ left: 12, right: 12 })
              .borderRadius(LinenRadii.button)
              .backgroundColor(LinenColors.surfaceLow)
              .onChange((val: string) => {
                this.profileInitialDraft = val;
              })
          }
          .width('100%')

          Row({ space: 10 }) {
            Text('取消')
              .fontSize(14)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onSurface)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(44)
              .borderRadius(LinenRadii.button)
              .backgroundColor(LinenColors.surfaceLow)
              .onClick(() => {
                this.closeSheet();
              })

            Text('保存档案')
              .fontSize(14)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onPrimary)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(44)
              .borderRadius(LinenRadii.button)
              .backgroundColor(LinenColors.primary)
              .onClick(() => {
                this.handleSaveProfile();
              })
          }
          .width('100%')
          .margin({ top: 4 })
        }
        .width('100%')
        .padding({ left: 20, right: 20, top: 12, bottom: this.store.bottomSafeAreaVp + 18 })
        .borderRadius({ topLeft: LinenRadii.sheet, topRight: LinenRadii.sheet })
        .backgroundColor(LinenColors.surfaceLowest)
      } else if (this.sheetMode === 'confirmDeleteAccount') {
        Column({ space: 14 }) {
          Row()
            .width(36)
            .height(4)
            .borderRadius(2)
            .backgroundColor('#80DDC1B3')

          Text('移除邮箱账户')
            .fontSize(16.5)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)

          Text(`确定移除 ${this.pendingDeleteAccountEmail} 吗？本机保存的授权码将被清除，邮箱服务器上的邮件不受影响。`)
            .fontSize(13)
            .lineHeight(19)
            .fontColor(LinenColors.onSurfaceVariant)
            .textAlign(TextAlign.Center)
            .width('100%')

          Row({ space: 10 }) {
            Text('取消')
              .fontSize(14)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onSurface)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(44)
              .borderRadius(LinenRadii.button)
              .backgroundColor(LinenColors.surfaceLow)
              .onClick(() => {
                if (!this.busy) {
                  this.closeSheet();
                }
              })

            Text(this.busy ? '正在移除...' : '确认移除')
              .fontSize(14)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onPrimary)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(44)
              .borderRadius(LinenRadii.button)
              .backgroundColor(LinenColors.error)
              .onClick(() => {
                this.handleConfirmDeleteAccount();
              })
          }
          .width('100%')
          .margin({ top: 4 })
        }
        .width('100%')
        .padding({ left: 20, right: 20, top: 12, bottom: this.store.bottomSafeAreaVp + 18 })
        .borderRadius({ topLeft: LinenRadii.sheet, topRight: LinenRadii.sheet })
        .backgroundColor(LinenColors.surfaceLowest)
      }
    }
    .width('100%')
    .height('100%')
  }

  build() {
    Stack() {
      if (this.pageLevel === 'overview') {
        this.overviewPage()
      } else if (this.pageLevel === 'export') {
        this.exportPage()
      } else if (this.pageLevel === 'restore') {
        this.restorePage()
      } else if (this.pageLevel === 'contacts') {
        this.contactsSyncPage()
      } else if (this.pageLevel === 'signature') {
        this.signaturePage()
      } else if (this.pageLevel === 'security') {
        this.securityPage()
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
