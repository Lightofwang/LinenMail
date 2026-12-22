import { pasteboard } from '@kit.BasicServicesKit';
import { LinenColors } from '../theme/LinenTheme';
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
  private scroller: Scroller = new Scroller();
  @Event onOpenOnboarding: () => void = () => {
  };
  @Event onOpenSystemSettings: () => void = () => {
  };
  @Event onOpenContacts: () => void = () => {
  };
  @Local signatureDraft: string = '';
  @Local activeNav: string = 'accounts';
  @Local sectionOffsets: number[] = [0, 0, 0, 0];

  // Modal sheet state: '', 'exportBackup', 'pasteBackup', 'importBackup', 'carddav', 'profile', 'confirmDeleteAccount'
  @Local modalMode: string = '';
  @Local modalBusy: boolean = false;
  @Local pendingDeleteAccountId: string = '';
  @Local pendingDeleteAccountEmail: string = '';
  @Local backupPassphrase: string = '';
  @Local backupPassphraseConfirm: string = '';
  @Local lastExportedCiphertext: string = '';
  @Local lastExportedSummary: string = '';
  @Local pastedBackupText: string = '';
  @Local pendingBackupFileName: string = '';
  @Local pendingBackupContent: string = '';
  @Local pendingBackupMeta: string = '';
  @Local restoreMode: string = 'merge';

  @Local cardDavUrl: string = '';
  @Local cardDavUsername: string = '';
  @Local cardDavPassword: string = '';
  @Local cardDavUseDefault: boolean = true;

  @Local profileNameDraft: string = '';

  aboutToAppear(): void {
    this.signatureDraft = this.store.profile.signature;
    this.profileNameDraft = this.store.profile.displayName;
  }

  accountEmail(): string {
    for (let i = 0; i < this.store.accounts.length; i++) {
      if (this.store.accounts[i].isDefault) {
        return this.store.accounts[i].emailAddress;
      }
    }
    return this.store.profile.primaryEmail;
  }

  petShowToast(message: string): void {
    showLinenToast(this.getUIContext(), message, 2000);
  }

  jumpTo(index: number): void {
    const navIds: string[] = ['accounts', 'contacts', 'signature', 'security'];
    this.activeNav = navIds[index];
    const offset = this.sectionOffsets[index];
    this.scroller.scrollTo({ xOffset: 0, yOffset: offset > 8 ? offset - 8 : 0 });
  }

  closeModal(): void {
    this.modalMode = '';
    this.modalBusy = false;
    this.pendingDeleteAccountId = '';
    this.pendingDeleteAccountEmail = '';
    this.backupPassphrase = '';
    this.backupPassphraseConfirm = '';
    this.lastExportedCiphertext = '';
    this.lastExportedSummary = '';
    this.pastedBackupText = '';
    this.pendingBackupContent = '';
    this.pendingBackupFileName = '';
    this.pendingBackupMeta = '';
    this.cardDavPassword = '';
  }

  openConfirmDeleteAccount(account: AccountItem): void {
    this.pendingDeleteAccountId = account.id;
    this.pendingDeleteAccountEmail = account.emailAddress;
    this.modalMode = 'confirmDeleteAccount';
  }

  handleConfirmDeleteAccount(): void {
    if (this.modalBusy || this.pendingDeleteAccountId.length === 0) {
      return;
    }
    const targetId: string = this.pendingDeleteAccountId;
    this.modalBusy = true;
    this.store.deleteAccountNative(targetId).then(() => {
      this.closeModal();
      this.petShowToast('已移除该邮箱账户');
    }).catch((err: Object) => {
      this.modalBusy = false;
      this.petShowToast(extractErrorMessage(err, '移除邮箱账户失败'));
    });
  }

  handleImportContacts(): void {
    if (!this.store.nativeReady) {
      this.petShowToast('请先编译并加载 liblinenmail_ohos.so 原生内核');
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

  openCardDavModal(): void {
    this.cardDavPassword = '';
    this.modalMode = 'carddav';
    if (this.store.nativeReady) {
      this.store.getCardDavConfigNative().then((cfg: CardDavConfigStateDto | null) => {
        if (cfg !== null) {
          this.cardDavUrl = cfg.serverUrl;
          this.cardDavUsername = cfg.username;
          this.cardDavUseDefault = cfg.useDefaultAccount;
        }
      }).catch(() => {
        // Leave inputs editable even if no prior config exists
      });
    }
  }

  handleSyncCardDav(): void {
    if (this.modalBusy) {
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
    this.modalBusy = true;
    const input: CardDavConfigInputDto = {
      serverUrl: this.cardDavUrl.trim(),
      username: this.cardDavUsername.trim(),
      password: this.cardDavPassword,
      useDefaultAccount: this.cardDavUseDefault
    };
    this.store.syncCardDavNative(input).then((res: ContactSyncResultDto) => {
      this.closeModal();
      this.petShowToast(res.message.length > 0 ? res.message : `已同步 ${res.importedCount} 位联系人`);
    }).catch((err: Object) => {
      this.modalBusy = false;
      this.petShowToast(extractErrorMessage(err, 'CardDAV 同步失败'));
    });
  }

  openExportBackupModal(): void {
    if (!this.store.nativeReady) {
      this.petShowToast('请先编译并加载 liblinenmail_ohos.so 原生内核');
      return;
    }
    this.backupPassphrase = '';
    this.backupPassphraseConfirm = '';
    this.lastExportedCiphertext = '';
    this.lastExportedSummary = '';
    this.modalMode = 'exportBackup';
  }

  openPasteBackupModal(): void {
    if (!this.store.nativeReady) {
      this.petShowToast('请先编译并加载 liblinenmail_ohos.so 原生内核');
      return;
    }
    this.pastedBackupText = '';
    this.modalMode = 'pasteBackup';
  }

  handleInspectPastedBackup(): void {
    if (this.modalBusy) {
      return;
    }
    const content: string = this.pastedBackupText.trim();
    if (content.length === 0) {
      this.petShowToast('请先粘贴加密备份文本');
      return;
    }
    this.modalBusy = true;
    this.store.inspectEncryptedBackupNative(content).then((meta: BackupEnvelopeMetaDto) => {
      this.modalBusy = false;
      this.pendingBackupFileName = '剪贴板粘贴备份';
      this.pendingBackupContent = content;
      this.pendingBackupMeta = `备份版本 v${meta.appVersion} · 创建于 ${meta.createdAt}`;
      this.backupPassphrase = '';
      this.restoreMode = 'merge';
      this.modalMode = 'importBackup';
    }).catch((err: Object) => {
      this.modalBusy = false;
      this.petShowToast(extractErrorMessage(err, '加密文本格式无效'));
    });
  }

  handleCopyCachedCiphertext(): void {
    if (this.lastExportedCiphertext.length === 0) {
      return;
    }
    copyTextToClipboard(this.lastExportedCiphertext).then((copied: boolean) => {
      if (copied) {
        const summary: string = this.lastExportedSummary;
        this.closeModal();
        this.petShowToast(summary.length > 0 ? `已复制加密文本（${summary}）` : '已复制加密备份文本到剪贴板');
      } else {
        this.petShowToast('写入系统剪贴板失败');
      }
    });
  }

  handleRunExportBackupToClipboard(): void {
    if (this.modalBusy) {
      return;
    }
    const pass: string = this.backupPassphrase;
    if (pass.length < 6) {
      this.petShowToast('备份加密口令至少需要 6 个字符');
      return;
    }
    if (pass !== this.backupPassphraseConfirm) {
      this.petShowToast('两次输入的备份口令不一致');
      return;
    }
    this.modalBusy = true;
    this.store.exportEncryptedBackupNative(pass).then((result: BackupExportResultDto) => {
      const content: string = result.content ?? '';
      if (content.length === 0) {
        throw new Error('加密备份内容为空');
      }
      copyTextToClipboard(content).then((copied: boolean) => {
        this.modalBusy = false;
        if (copied) {
          this.closeModal();
          this.petShowToast(`已复制加密备份文本（含 ${result.counts.accountsCount} 个账户）`);
        } else {
          this.lastExportedCiphertext = content;
          this.lastExportedSummary = `含 ${result.counts.accountsCount} 个账户`;
          this.petShowToast('写入剪贴板失败，可点击下方按钮重试或另存为文件');
        }
      });
    }).catch((err: Object) => {
      this.modalBusy = false;
      this.petShowToast(extractErrorMessage(err, '生成加密备份失败'));
    });
  }

  handleRunExportBackup(): void {
    if (this.modalBusy) {
      return;
    }
    const pass: string = this.backupPassphrase;
    if (pass.length < 6) {
      this.petShowToast('备份加密口令至少需要 6 个字符');
      return;
    }
    if (pass !== this.backupPassphraseConfirm) {
      this.petShowToast('两次输入的备份口令不一致');
      return;
    }
    const ctx = this.store.getAbilityContext();
    if (ctx === null) {
      this.petShowToast('当前环境不支持系统文件保存器，请改用「复制加密文本」');
      return;
    }
    this.modalBusy = true;
    this.store.exportEncryptedBackupNative(pass).then((result: BackupExportResultDto) => {
      const content: string = result.content ?? '';
      if (content.length === 0) {
        throw new Error('加密备份内容为空');
      }
      LinenFileService.saveTextFile(ctx, result.fileName, content).then((savedName: string | null) => {
        if (savedName !== null) {
          this.closeModal();
          this.petShowToast(`已导出加密备份：${savedName}（含 ${result.counts.accountsCount} 个账户）`);
        } else {
          this.modalBusy = false;
          this.lastExportedCiphertext = content;
          this.lastExportedSummary = `含 ${result.counts.accountsCount} 个账户`;
          this.petShowToast('已取消文件保存，可直接点击下方复制刚生成的加密文本');
        }
      }).catch((err: Object) => {
        this.modalBusy = false;
        this.lastExportedCiphertext = content;
        this.lastExportedSummary = `含 ${result.counts.accountsCount} 个账户`;
        this.petShowToast(extractErrorMessage(err, '保存备份文件失败，可改用复制加密文本'));
      });
    }).catch((err: Object) => {
      this.modalBusy = false;
      this.petShowToast(extractErrorMessage(err, '生成加密备份失败'));
    });
  }

  handlePickAndOpenRestore(): void {
    if (!this.store.nativeReady) {
      this.petShowToast('请先编译并加载 liblinenmail_ohos.so 原生内核');
      return;
    }
    const ctx = this.store.getAbilityContext();
    if (ctx === null) {
      this.petShowToast('当前环境不支持系统文件选择器，可使用「粘贴加密文本恢复」');
      return;
    }
    LinenFileService.pickBackupFile(ctx).then((picked: PickedTextFile | null) => {
      if (picked === null) {
        return;
      }
      this.store.inspectEncryptedBackupNative(picked.content).then((meta: BackupEnvelopeMetaDto) => {
        this.pendingBackupFileName = picked.fileName;
        this.pendingBackupContent = picked.content;
        this.pendingBackupMeta = `备份版本 v${meta.appVersion} · 创建于 ${meta.createdAt}`;
        this.backupPassphrase = '';
        this.restoreMode = 'merge';
        this.modalMode = 'importBackup';
      }).catch((err: Object) => {
        this.petShowToast(extractErrorMessage(err, '备份文件格式无效'));
      });
    }).catch((err: Object) => {
      this.petShowToast(extractErrorMessage(err, '读取备份文件失败'));
    });
  }

  handleRunImportBackup(): void {
    if (this.modalBusy) {
      return;
    }
    if (this.backupPassphrase.length < 6) {
      this.petShowToast('请输入完整的备份解密口令（至少 6 位）');
      return;
    }
    this.modalBusy = true;
    this.store.importEncryptedBackupNative(
      this.pendingBackupContent,
      this.backupPassphrase,
      this.restoreMode
    ).then((summary: BackupImportSummaryDto) => {
      this.closeModal();
      this.signatureDraft = this.store.profile.signature;
      this.profileNameDraft = this.store.profile.displayName;
      this.petShowToast(
        `恢复完成：${summary.accountsCount} 个邮箱 · ${summary.llmProfilesCount} 个 AI · ${summary.filterRulesCount} 条规则`
      );
    }).catch((err: Object) => {
      this.modalBusy = false;
      this.petShowToast(extractErrorMessage(err, '解密恢复失败，请核对口令'));
    });
  }

  handleSaveProfileModal(): void {
    const trimmed: string = this.profileNameDraft.trim();
    if (trimmed.length === 0) {
      this.petShowToast('显示名称不能为空');
      return;
    }
    this.store.profile.displayName = trimmed;
    this.store.profile.initial = trimmed.substring(0, 1).toUpperCase();
    this.store.persistProfile();
    this.closeModal();
    this.petShowToast('个人资料已保存');
  }

  @Builder
  sectionTitle(title: string, trailing: string) {
    Row({ space: 8 }) {
      Text(title)
        .fontSize(16)
        .fontWeight(FontWeight.Bold)
        .fontColor(LinenColors.onSurface)
        .layoutWeight(1)
      if (trailing.length > 0) {
        Text(trailing)
          .fontSize(10.5)
          .fontColor(LinenColors.onSurfaceVariant)
      }
    }
    .width('100%')
  }

  @Builder
  footnote(text: string) {
    Text(text)
      .fontSize(11.5)
      .lineHeight(17)
      .fontColor(LinenColors.onSurfaceVariant)
      .width('100%')
  }

  @Builder
  pillButton(label: string, iconName: string, primary: boolean, onTap: () => void) {
    Row({ space: 5 }) {
      LinenIcon({
        iconName: iconName,
        iconSize: 15,
        iconColor: primary ? LinenColors.onPrimary : LinenColors.onSurface
      })
      Text(label)
        .fontSize(12)
        .fontColor(primary ? LinenColors.onPrimary : LinenColors.onSurface)
    }
    .padding({ left: 12, right: 14, top: 8, bottom: 8 })
    .borderRadius(14)
    .backgroundColor(primary ? LinenColors.primary : LinenColors.surfaceLow)
    .margin({ right: 8, bottom: 8 })
    .onClick(onTap)
  }

  @Builder
  navRow(index: number, navKey: string, iconName: string, label: string) {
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
  accountCard(account: AccountItem) {
    Column({ space: 8 }) {
      Row({ space: 10 }) {
        LinenAvatar({ avatarLabel: account.badgeChar, avatarSize: 38, isSelf: account.isDefault })
        Column({ space: 3 }) {
          Text(account.emailAddress)
            .fontSize(13.5)
            .fontWeight(FontWeight.Medium)
            .fontColor(LinenColors.onSurface)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(`${account.description} · ${account.imapHost}:${account.imapPort} · 上次同步 ${account.lastSyncAt}`)
            .fontSize(10.5)
            .lineHeight(15)
            .fontColor(LinenColors.onSurfaceVariant)
            .maxLines(2)
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
      }
      .width('100%')

      Row({ space: 8 }) {
        Blank()
        if (account.isDefault) {
          Text('默认发信')
            .fontSize(9.5)
            .fontColor(LinenColors.onSecondaryContainer)
            .padding({ left: 8, right: 8, top: 3, bottom: 3 })
            .borderRadius(9)
            .backgroundColor(LinenColors.secondaryContainer)
        } else {
          Text('设为默认')
            .fontSize(11)
            .fontColor(LinenColors.primary)
            .onClick(() => {
              this.store.setDefaultAccount(account.id);
              this.petShowToast('已设为默认发信账户');
            })
          Stack() {
            LinenIcon({ iconName: 'trash', iconSize: 16, iconColor: LinenColors.onSurfaceVariant })
          }
          .width(32)
          .height(32)
          .borderRadius(16)
          .backgroundColor(LinenColors.surfaceLowest)
          .onClick(() => this.openConfirmDeleteAccount(account))
        }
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

        if (this.modalMode === 'exportBackup') {
          Text('导出 .linenbackup 加密配置备份')
            .fontSize(15)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
            .width('100%')
          Text('使用 PBKDF2-SHA256 + AES-256-GCM 独立口令二次加密，可另存为文件或直接复制加密文本跨端传输，与桌面端 / 安卓端完全互通。')
            .fontSize(11.5)
            .lineHeight(17)
            .fontColor(LinenColors.onSurfaceVariant)
            .width('100%')
          TextInput({ text: this.backupPassphrase, placeholder: '设置备份加密口令（至少 6 位）' })
            .type(InputType.Password)
            .fontSize(13)
            .height(42)
            .borderRadius(12)
            .backgroundColor(LinenColors.surfaceLow)
            .padding({ left: 12, right: 12 })
            .width('100%')
            .onChange((v: string) => {
              this.backupPassphrase = v;
            })
          TextInput({ text: this.backupPassphraseConfirm, placeholder: '再次输入备份加密口令' })
            .type(InputType.Password)
            .fontSize(13)
            .height(42)
            .borderRadius(12)
            .backgroundColor(LinenColors.surfaceLow)
            .padding({ left: 12, right: 12 })
            .width('100%')
            .onChange((v: string) => {
              this.backupPassphraseConfirm = v;
            })

          if (this.lastExportedCiphertext.length > 0) {
            Row({ space: 8 }) {
              Text(`已生成加密备份（${this.lastExportedSummary}）`)
                .fontSize(11.5)
                .fontColor(LinenColors.secondary)
                .layoutWeight(1)
              Text('一键复制')
                .fontSize(12)
                .fontWeight(FontWeight.Medium)
                .fontColor(LinenColors.primary)
                .padding({ left: 10, right: 10, top: 5, bottom: 5 })
                .borderRadius(10)
                .backgroundColor(LinenColors.surfaceLowest)
                .onClick(() => this.handleCopyCachedCiphertext())
            }
            .width('100%')
            .padding(10)
            .borderRadius(12)
            .backgroundColor(LinenColors.secondaryContainer)
          }

          Row({ space: 8 }) {
            Text(this.modalBusy ? '加密中...' : '复制加密文本')
              .fontSize(12.5)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.primary)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(40)
              .borderRadius(20)
              .backgroundColor(LinenColors.surfaceLow)
              .onClick(() => this.handleRunExportBackupToClipboard())
            Text(this.modalBusy ? '正在导出...' : '加密并另存')
              .fontSize(12.5)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onPrimary)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(40)
              .borderRadius(20)
              .backgroundColor(LinenColors.primary)
              .onClick(() => this.handleRunExportBackup())
          }
          .width('100%')

          Text('取消')
            .fontSize(12.5)
            .fontColor(LinenColors.onSurfaceVariant)
            .textAlign(TextAlign.Center)
            .width('100%')
            .height(34)
            .onClick(() => this.closeModal())
        } else if (this.modalMode === 'pasteBackup') {
          Text('粘贴加密文本恢复配置')
            .fontSize(15)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
            .width('100%')
          Text('长按下方输入框选择「粘贴」，填入桌面端或鸿蒙端导出的 .linenbackup 加密 JSON 文本即可跨设备恢复，无需额外剪贴板权限。')
            .fontSize(11.5)
            .lineHeight(17)
            .fontColor(LinenColors.onSurfaceVariant)
            .width('100%')
          TextArea({ text: this.pastedBackupText, placeholder: '长按此处粘贴 .linenbackup 加密 JSON 文本...' })
            .fontSize(12)
            .height(110)
            .borderRadius(12)
            .backgroundColor(LinenColors.surfaceLow)
            .padding(10)
            .width('100%')
            .onChange((v: string) => {
              this.pastedBackupText = v;
            })
          Row({ space: 8 }) {
            Text('清空内容')
              .fontSize(12.5)
              .fontColor(LinenColors.onSurfaceVariant)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(40)
              .borderRadius(20)
              .backgroundColor(LinenColors.surfaceLow)
              .onClick(() => {
                this.pastedBackupText = '';
              })
            Text(this.modalBusy ? '解析中...' : '下一步：输入口令')
              .fontSize(12.5)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onPrimary)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(40)
              .borderRadius(20)
              .backgroundColor(LinenColors.primary)
              .onClick(() => this.handleInspectPastedBackup())
          }
          .width('100%')
          Text('取消')
            .fontSize(12.5)
            .fontColor(LinenColors.onSurfaceVariant)
            .textAlign(TextAlign.Center)
            .width('100%')
            .height(34)
            .onClick(() => this.closeModal())
        } else if (this.modalMode === 'importBackup') {
          Text('从 .linenbackup 恢复配置')
            .fontSize(15)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
            .width('100%')
          Text(`${this.pendingBackupFileName}\n${this.pendingBackupMeta}`)
            .fontSize(11.5)
            .lineHeight(17)
            .fontColor(LinenColors.onSurfaceVariant)
            .width('100%')
          TextInput({ text: this.backupPassphrase, placeholder: '输入备份解密口令' })
            .type(InputType.Password)
            .fontSize(13)
            .height(42)
            .borderRadius(12)
            .backgroundColor(LinenColors.surfaceLow)
            .padding({ left: 12, right: 12 })
            .width('100%')
            .onChange((v: string) => {
              this.backupPassphrase = v;
            })
          Row({ space: 8 }) {
            Text('合并恢复（推荐）')
              .fontSize(12)
              .fontColor(this.restoreMode === 'merge' ? LinenColors.onPrimary : LinenColors.onSurfaceVariant)
              .padding({ left: 12, right: 12, top: 7, bottom: 7 })
              .borderRadius(12)
              .backgroundColor(this.restoreMode === 'merge' ? LinenColors.primary : LinenColors.surfaceLow)
              .onClick(() => {
                this.restoreMode = 'merge';
              })
            Text('清空覆盖恢复')
              .fontSize(12)
              .fontColor(this.restoreMode === 'replace' ? LinenColors.onPrimary : LinenColors.onSurfaceVariant)
              .padding({ left: 12, right: 12, top: 7, bottom: 7 })
              .borderRadius(12)
              .backgroundColor(this.restoreMode === 'replace' ? LinenColors.error : LinenColors.surfaceLow)
              .onClick(() => {
                this.restoreMode = 'replace';
              })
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
            Text(this.modalBusy ? '正在解密恢复...' : '验证并恢复')
              .fontSize(13)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onPrimary)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(40)
              .borderRadius(20)
              .backgroundColor(LinenColors.primary)
              .onClick(() => this.handleRunImportBackup())
          }
          .width('100%')
        } else if (this.modalMode === 'carddav') {
          Text('同步 CardDAV 企业通讯录')
            .fontSize(15)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
            .width('100%')
          TextInput({ text: this.cardDavUrl, placeholder: 'CardDAV 服务器地址，如 https://dav.example.com' })
            .fontSize(12.5)
            .height(40)
            .borderRadius(12)
            .backgroundColor(LinenColors.surfaceLow)
            .padding({ left: 12, right: 12 })
            .width('100%')
            .onChange((v: string) => {
              this.cardDavUrl = v;
            })
          TextInput({ text: this.cardDavUsername, placeholder: '用户名（勾选复用默认账户时可留空）' })
            .fontSize(12.5)
            .height(40)
            .borderRadius(12)
            .backgroundColor(LinenColors.surfaceLow)
            .padding({ left: 12, right: 12 })
            .width('100%')
            .onChange((v: string) => {
              this.cardDavUsername = v;
            })
          TextInput({ text: this.cardDavPassword, placeholder: '密码 / 授权码（留空则沿用已加密凭据）' })
            .type(InputType.Password)
            .fontSize(12.5)
            .height(40)
            .borderRadius(12)
            .backgroundColor(LinenColors.surfaceLow)
            .padding({ left: 12, right: 12 })
            .width('100%')
            .onChange((v: string) => {
              this.cardDavPassword = v;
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
            Text(this.modalBusy ? '同步中...' : '立即同步')
              .fontSize(13)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onPrimary)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(40)
              .borderRadius(20)
              .backgroundColor(LinenColors.primary)
              .onClick(() => this.handleSyncCardDav())
          }
          .width('100%')
        } else if (this.modalMode === 'profile') {
          Text('编辑个人资料')
            .fontSize(15)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
            .width('100%')
          TextInput({ text: this.profileNameDraft, placeholder: '输入你的显示名称' })
            .fontSize(13.5)
            .height(42)
            .borderRadius(12)
            .backgroundColor(LinenColors.surfaceLow)
            .padding({ left: 12, right: 12 })
            .width('100%')
            .onChange((v: string) => {
              this.profileNameDraft = v;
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
            Text('保存资料')
              .fontSize(13)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onPrimary)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(40)
              .borderRadius(20)
              .backgroundColor(LinenColors.primary)
              .onClick(() => this.handleSaveProfileModal())
          }
          .width('100%')
        } else if (this.modalMode === 'confirmDeleteAccount') {
          Text('确认移除邮箱账户？')
            .fontSize(15)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
            .width('100%')
          Text(`将从本机移除 ${this.pendingDeleteAccountEmail} 及其本地缓存凭证，不会删除远程邮箱服务器上的邮件。`)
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
            Text(this.modalBusy ? '正在移除...' : '确认移除')
              .fontSize(13)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onPrimary)
              .textAlign(TextAlign.Center)
              .layoutWeight(1)
              .height(40)
              .borderRadius(20)
              .backgroundColor(LinenColors.error)
              .onClick(() => this.handleConfirmDeleteAccount())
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
          LinenIcon({ iconName: 'accountFilled', iconSize: 20, iconColor: LinenColors.primary })
          Text('账户与管理')
            .fontSize(19)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
            .layoutWeight(1)
          LinenIcon({ iconName: 'check', iconSize: 15, iconColor: LinenColors.secondary })
          Text(this.store.nativeReady ? 'Rust 内核已就绪' : '示例预览模式')
            .fontSize(11.5)
            .fontColor(LinenColors.secondary)
        }
        .width('100%')
        .height(44)
        .padding({ left: 14, right: 14 })
        .margin({ top: 4, bottom: 4 })

        Scroll(this.scroller) {
          Column({ space: 12 }) {

            Column({ space: 8 }) {
              LinenAvatar({ avatarLabel: this.store.profile.initial, avatarSize: 72, isSelf: true })
              Text(this.store.profile.displayName)
                .fontSize(20)
                .fontWeight(FontWeight.Bold)
                .fontColor(LinenColors.onSurface)
              Text(this.accountEmail())
                .fontSize(11.5)
                .fontColor(LinenColors.onSurfaceVariant)
              Row({ space: 5 }) {
                LinenIcon({ iconName: 'pencil', iconSize: 14, iconColor: LinenColors.onSurface })
                Text('编辑个人资料')
                  .fontSize(12)
                  .fontColor(LinenColors.onSurface)
              }
              .padding({ left: 12, right: 14, top: 7, bottom: 7 })
              .borderRadius(14)
              .backgroundColor(LinenColors.surfaceLow)
              .margin({ top: 2 })
              .onClick(() => {
                this.profileNameDraft = this.store.profile.displayName;
                this.modalMode = 'profile';
              })
            }
            .width('100%')
            .padding({ top: 16, bottom: 16 })
            .borderRadius(14)
            .backgroundColor(LinenColors.surfaceLowest)

            Column({ space: 2 }) {
              this.navRow(0, 'accounts', 'mail', '关联邮箱账户')
              this.navRow(1, 'contacts', 'group', '通讯录同步与导入')
              this.navRow(2, 'signature', 'pencil', '默认邮件签名')
              this.navRow(3, 'security', 'shield', '安全与设备管理')
              Divider().strokeWidth(0.5).color(LinenColors.outlineVariant).opacity(0.6)
                .margin({ top: 4, bottom: 4 })
              Row({ space: 8 }) {
                LinenIcon({ iconName: 'compose', iconSize: 17, iconColor: LinenColors.primary })
                Text('打开邮箱初始化连接向导')
                  .fontSize(13)
                  .fontColor(LinenColors.primary)
              }
              .width('100%')
              .height(40)
              .padding({ left: 8 })
              .onClick(() => this.onOpenOnboarding())
            }
            .width('100%')
            .padding(8)
            .borderRadius(14)
            .backgroundColor(LinenColors.surfaceLowest)

            Column({ space: 10 }) {
              this.sectionTitle('关联邮箱账户', '')
              this.footnote('在一个收件箱内统一收发多个邮箱地址的往来信件。')
              Row() {
                Blank()
                this.pillButton('添加关联邮箱', 'plus', false, () => this.onOpenOnboarding())
              }
              .width('100%')

              ForEach(this.store.accounts, (account: AccountItem) => {
                this.accountCard(account)
              }, (account: AccountItem): string => account.id)
            }
            .width('100%')
            .padding(14)
            .borderRadius(14)
            .backgroundColor(LinenColors.surfaceLowest)
            .alignItems(HorizontalAlign.Start)
            .onAreaChange((_oldArea: Area, newArea: Area) => {
              this.sectionOffsets[0] = Number(newArea.position.y);
            })

            Column({ space: 10 }) {
              this.sectionTitle('通讯录同步与导入', '')
              this.footnote('同步企业邮箱 / 云端 CardDAV 通讯录，或导入本地 VCF / CSV 联系人文件，同步后自动展示在「联系人」标签与写信收件人补全中。')

              Row({ space: 6 }) {
                LinenIcon({ iconName: 'group', iconSize: 15, iconColor: LinenColors.onSurfaceVariant })
                Text(`已导入 / 同步通讯录：${this.store.contacts.length} 位联系人`)
                  .fontSize(11.5)
                  .fontColor(LinenColors.onSurface)
                  .layoutWeight(1)
              }
              .width('100%')
              .padding(10)
              .borderRadius(11)
              .backgroundColor(LinenColors.surfaceLow)

              Flex({ wrap: FlexWrap.Wrap }) {
                this.pillButton('同步企业通讯录', 'sync', true, () => this.openCardDavModal())
                this.pillButton('导入 VCF / CSV', 'upload', false, () => this.handleImportContacts())
              }
              .width('100%')

              Text('查看联系人 →')
                .fontSize(12)
                .fontColor(LinenColors.primary)
                .onClick(() => this.onOpenContacts())
            }
            .width('100%')
            .padding(14)
            .borderRadius(14)
            .backgroundColor(LinenColors.surfaceLowest)
            .alignItems(HorizontalAlign.Start)
            .onAreaChange((_oldArea: Area, newArea: Area) => {
              this.sectionOffsets[1] = Number(newArea.position.y);
            })

            Column({ space: 10 }) {
              this.sectionTitle('默认邮件签名', '')
              this.footnote('自定义撰写新邮件与回复时自动附带的默认落款。')
              Text('签名内容')
                .fontSize(12)
                .fontColor(LinenColors.onSurface)
              TextArea({ text: this.signatureDraft, placeholder: '输入默认签名' })
                .fontSize(12.5)
                .height(96)
                .borderRadius(10)
                .backgroundColor(LinenColors.surfaceLow)
                .onChange((value: string) => {
                  this.signatureDraft = value;
                  this.store.profile.signature = value;
                })
              Row() {
                Blank()
                this.pillButton('保存签名', 'check', false, () => {
                  this.store.profile.signature = this.signatureDraft;
                  this.store.persistProfile();
                  this.petShowToast('默认签名已保存');
                })
              }
              .width('100%')
            }
            .width('100%')
            .padding(14)
            .borderRadius(14)
            .backgroundColor(LinenColors.surfaceLowest)
            .alignItems(HorizontalAlign.Start)
            .onAreaChange((_oldArea: Area, newArea: Area) => {
              this.sectionOffsets[2] = Number(newArea.position.y);
            })

            Column({ space: 10 }) {
              this.sectionTitle('安全与设备管理', '')
              this.footnote(this.store.nativeReady
                ? `运行环境：素笺 HarmonyOS NEXT 原生引擎 v${this.store.engineVersion}（SQLite + AES-256-GCM 本地加密）`
                : '运行环境：素笺 HarmonyOS 客户端（示例预览模式，编译 Rust N-API 后自动切换本地加密库）')
              Divider().strokeWidth(0.5).color(LinenColors.outlineVariant).opacity(0.6)

              Column({ space: 8 }) {
                Row({ space: 6 }) {
                  LinenIcon({ iconName: 'lock', iconSize: 16, iconColor: LinenColors.onSurface })
                  Text('配置一键加密备份与恢复')
                    .fontSize(13.5)
                    .fontWeight(FontWeight.Medium)
                    .fontColor(LinenColors.onSurface)
                }
                this.footnote('一键加密导出所有邮箱账号与授权码、AI 模型与 API Key、CardDAV 通讯录配置、标签、筛选规则、联系人与偏好设置，与桌面端和安卓端完全互通。支持文件另存或加密文本剪贴板迁移，不包含历史邮件正文与附件。')
                Flex({ wrap: FlexWrap.Wrap }) {
                  this.pillButton('导出加密备份', 'download', true, () => this.openExportBackupModal())
                  this.pillButton('从备份文件恢复', 'upload', false, () => this.handlePickAndOpenRestore())
                  this.pillButton('粘贴加密文本恢复', 'compose', false, () => this.openPasteBackupModal())
                }
                .width('100%')
              }
              .width('100%')
              .padding(11)
              .borderRadius(12)
              .backgroundColor(LinenColors.surfaceLow)
              .alignItems(HorizontalAlign.Start)

              this.footnote('隐私保护说明：你的邮箱授权码、API Key 与 CardDAV 凭据仅在本地加密存储，零云端中转且禁止云备份导出；导出备份时由你自定义的独立口令二次加密。')
            }
            .width('100%')
            .padding(14)
            .borderRadius(14)
            .backgroundColor(LinenColors.surfaceLowest)
            .alignItems(HorizontalAlign.Start)
            .onAreaChange((_oldArea: Area, newArea: Area) => {
              this.sectionOffsets[3] = Number(newArea.position.y);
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
