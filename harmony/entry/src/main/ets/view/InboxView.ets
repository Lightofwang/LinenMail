import { LinenColors } from '../theme/LinenTheme';
import { LinenIcon } from '../common/LinenIcon';
import { showLinenToast } from '../common/LinenToast';
import {
  LinenAvatar,
  LinenBadge,
  LinenEmptyState,
  LinenFilterChip,
  LinenIconButton,
  LinenTagPill
} from '../common/LinenWidgets';
import { AccountItem, EmailItem } from '../model/LinenModels';
import { FolderSummary, LinenStore } from '../store/LinenStore';
import { ImapFolderItemDto } from '../service/LinenNativeDtos';
import { extractErrorMessage } from '../service/LinenNativeBridge';

@ComponentV2
struct EmailListRow {
  @Require @Param rowEmail: EmailItem;
  @Event onRowTap: (emailId: string) => void = () => {
  };
  @Event onRowMore: (emailId: string) => void = () => {
  };

  get rowPalette(): number {
    if (this.rowEmail.initials.length === 0) {
      return 0;
    }
    return this.rowEmail.initials.charCodeAt(0) % 5;
  }

  build() {
    Row({ space: 10 }) {
      LinenAvatar({
        avatarLabel: this.rowEmail.initials,
        avatarSize: 46,
        paletteIndex: this.rowPalette
      })

      Column({ space: 3 }) {
        Row({ space: 5 }) {
          if (this.rowEmail.unread) {
            Circle({ width: 7, height: 7 })
              .fill(LinenColors.secondary)
          }
          Text(this.rowEmail.sender)
            .fontSize(15)
            .fontWeight(this.rowEmail.unread ? FontWeight.Bold : FontWeight.Medium)
            .fontColor(LinenColors.onSurface)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)
          Text(this.rowEmail.timeLabel)
            .fontSize(11.5)
            .fontColor(LinenColors.onSurfaceVariant)
            .maxLines(1)
          LinenIconButton({
            buttonIcon: 'more',
            buttonSize: 26,
            buttonIconSize: 18,
            onButtonTap: () => this.onRowMore(this.rowEmail.id)
          })
        }
        .width('100%')

        Text(this.rowEmail.subject)
          .fontSize(15)
          .fontWeight(this.rowEmail.unread ? FontWeight.Bold : FontWeight.Medium)
          .fontColor(LinenColors.onSurface)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .width('100%')

        Row({ space: 5 }) {
          Text(this.rowEmail.domain)
            .fontSize(12)
            .fontColor(LinenColors.primaryContainer)
            .maxLines(1)
          Text('·')
            .fontSize(12)
            .fontColor(LinenColors.outline)
          Text(this.rowEmail.preview)
            .fontSize(12.5)
            .fontColor(LinenColors.onSurfaceVariant)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)
          if (this.rowEmail.attachment !== null) {
            LinenIcon({ iconName: 'paperclip', iconSize: 16, iconColor: LinenColors.outline })
          }
        }
        .width('100%')
      }
      .layoutWeight(1)
      .alignItems(HorizontalAlign.Start)
    }
    .width('100%')
    .padding({ left: 14, right: 8, top: 12, bottom: 12 })
    .backgroundColor(LinenColors.surfaceLowest)
    .borderRadius(18)
    .onClick(() => this.onRowTap(this.rowEmail.id))
  }
}

@ComponentV2
export struct InboxView {
  private store: LinenStore = LinenStore.shared();
  @Local currentFilter: string = 'all';
  @Local searchOpen: boolean = false;
  @Local searchQuery: string = '';
  @Local sheetOpen: boolean = false;
  @Local sheetMode: string = 'account';
  @Local sheetEmailId: string = '';
  @Local pendingEmail: EmailItem | null = null;
  @Local newFolderName: string = '';
  @Local creatingFolder: boolean = false;

  @Event onOpenEmail: (emailId: string) => void = () => {
  };
  @Event onOpenCompose: () => void = () => {
  };
  @Event onOpenDrafts: () => void = () => {
  };
  @Event onOpenAccounts: () => void = () => {
  };
  @Event onOpenSearch: () => void = () => {
  };

  get visibleEmails(): EmailItem[] {
    if (this.searchOpen && this.searchQuery.trim().length > 0) {
      return this.store.searchAll(this.searchQuery);
    }
    return this.store.getVisibleEmails(this.store.activeFolder, this.currentFilter, '');
  }

  get folderUnread(): number {
    const summary: FolderSummary = this.store.folderSummary;
    if (this.store.activeFolder === 'inbox') {
      return summary.unread;
    }
    return 0;
  }

  get titleText(): string {
    if (this.searchOpen) {
      return '搜索邮件';
    }
    return this.store.activeFolderTitle;
  }

  get headerSubtitle(): string {
    if (this.searchOpen) {
      return this.searchQuery.trim().length > 0 ? `匹配 ${this.visibleEmails.length} 封` : '输入关键字开始检索';
    }
    const total = this.store.getFolderEmails(this.store.activeFolder).length;
    if (this.store.activeFolder === 'inbox') {
      return `共 ${total} 封 · ${this.folderUnread} 封未读`;
    }
    return `共 ${total} 封`;
  }

  get totalUnread(): number {
    return this.store.accountUnread(this.store.activeAccountId);
  }

  petShowToast(message: string): void {
    showLinenToast(this.getUIContext(), message, 1600);
  }

  handleRowTap(email: EmailItem): void {
    this.store.markRead(email.id);
    this.onOpenEmail(email.id);
  }

  openSheet(email: EmailItem): void {
    this.pendingEmail = email;
    this.sheetEmailId = email.id;
    this.sheetMode = 'action';
    this.sheetOpen = true;
  }

  openAccountSheet(): void {
    this.sheetMode = 'account';
    this.sheetOpen = true;
  }

  openNewFolderSheet(): void {
    this.newFolderName = '';
    this.sheetMode = 'newFolder';
    this.sheetOpen = true;
  }

  runSync(): void {
    this.store.syncAllNative(false).then((msg: string) => {
      if (msg.length > 0) {
        this.petShowToast(msg);
      }
    }).catch((err: Object) => {
      this.petShowToast(extractErrorMessage(err, '同步邮件失败'));
    });
  }

  runRefreshFolders(): void {
    this.store.refreshFoldersNative().then((msg: string) => {
      this.petShowToast(msg);
    }).catch((err: Object) => {
      this.petShowToast(extractErrorMessage(err, '刷新文件夹失败'));
    });
  }

  runCreateFolder(): void {
    if (this.creatingFolder) {
      return;
    }
    const trimmed: string = this.newFolderName.trim();
    if (trimmed.length === 0) {
      this.petShowToast('请输入文件夹名称');
      return;
    }
    this.creatingFolder = true;
    this.store.createImapFolderNative(trimmed).then((msg: string) => {
      this.creatingFolder = false;
      this.newFolderName = '';
      this.sheetOpen = false;
      this.petShowToast(msg);
    }).catch((err: Object) => {
      this.creatingFolder = false;
      this.petShowToast(extractErrorMessage(err, '新建文件夹失败'));
    });
  }

  get customImapFolders(): ImapFolderItemDto[] {
    return this.store.imapFolders.filter((folder: ImapFolderItemDto): boolean => folder.kind === 'custom');
  }

  @Builder
  sheetActionButton(sheetIcon: string, sheetLabel: string, sheetDanger: boolean, actionIndex: string) {
    Row({ space: 10 }) {
      LinenIcon({
        iconName: sheetIcon,
        iconSize: 20,
        iconColor: sheetDanger ? LinenColors.error : LinenColors.onSurfaceVariant
      })
      Text(sheetLabel)
        .fontSize(14)
        .fontColor(sheetDanger ? LinenColors.error : LinenColors.onSurface)
        .layoutWeight(1)
    }
    .width('100%')
    .height(46)
    .padding({ left: 6, right: 6 })
    .onClick(() => this.runSheetAction(actionIndex))
  }

  runSheetAction(actionIndex: string): void {
    const email = this.pendingEmail;
    if (email === null) {
      return;
    }
    if (actionIndex === 'read') {
      this.store.setUnread(email.id, false);
      this.petShowToast('已标为已读');
    } else if (actionIndex === 'unread') {
      this.store.setUnread(email.id, true);
      this.petShowToast('已标为未读');
    } else if (actionIndex === 'star') {
      this.store.toggleStar(email.id);
      this.petShowToast(email.starred ? '已取消星标' : '已加星标');
    } else if (actionIndex === 'archive') {
      this.store.archiveEmail(email.id);
      this.petShowToast('已归档');
    } else if (actionIndex === 'trash') {
      this.store.trashEmail(email.id);
      this.petShowToast('已移入回收站');
    } else if (actionIndex === 'tag') {
      this.store.applyTag(email.id, email.tag.length > 0 ? '' : '设计评审');
      this.petShowToast('标签已更新');
    }
    this.sheetOpen = false;
    this.pendingEmail = null;
  }

  @Builder
  actionSheetContent() {
    Column() {
      Row() {
        LinenAvatar({
          avatarLabel: this.pendingEmail !== null ? this.pendingEmail.initials : '邮',
          avatarSize: 34
        })
        Column({ space: 2 }) {
          Text(this.pendingEmail !== null ? this.pendingEmail.sender : '')
            .fontSize(14)
            .fontWeight(FontWeight.Medium)
            .fontColor(LinenColors.onSurface)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(this.pendingEmail !== null ? this.pendingEmail.subject : '')
            .fontSize(11.5)
            .fontColor(LinenColors.onSurfaceVariant)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
      }
      .width('100%')
      .padding({ bottom: 8 })

      Divider().strokeWidth(0.5).color(LinenColors.outlineVariant).opacity(0.6)

      this.sheetActionButton('mail', '标为已读', false, 'read')
      this.sheetActionButton('mailFilled', '标为未读', false, 'unread')
      this.sheetActionButton('star', '切换星标', false, 'star')
      this.sheetActionButton('tag', '切换个人标签', false, 'tag')
      this.sheetActionButton('archive', '归档邮件', false, 'archive')
      this.sheetActionButton('trash', '移入回收站', true, 'trash')
    }
    .width('100%')
    .padding({ left: 14, right: 14, top: 10, bottom: 26 })
  }

  @Builder
  accountSheetContent() {
    Column({ space: 6 }) {
      Row() {
        Text('邮箱账户')
          .fontSize(15)
          .fontWeight(FontWeight.Bold)
          .fontColor(LinenColors.onSurface)
          .layoutWeight(1)
        Text(`${this.store.accounts.length} 个账户`)
          .fontSize(11.5)
          .fontColor(LinenColors.outline)
      }
      .width('100%')
      .padding({ bottom: 4 })

      Column() {
        Row({ space: 10 }) {
          Stack() {
            LinenIcon({ iconName: 'inbox', iconSize: 18, iconColor: LinenColors.primary })
          }
          .width(32)
          .height(32)
          .borderRadius(10)
          .backgroundColor(LinenColors.surfaceLow)

          Column({ space: 2 }) {
            Text('全部邮箱')
              .fontSize(14)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onSurface)
            Text('合并查看所有账户的邮件')
              .fontSize(11)
              .fontColor(LinenColors.onSurfaceVariant)
          }
          .alignItems(HorizontalAlign.Start)
          .layoutWeight(1)

          if (this.store.activeAccountId === 'all') {
            LinenIcon({ iconName: 'check', iconSize: 18, iconColor: LinenColors.primary })
          }
        }
        .width('100%')
        .padding(10)
        .onClick(() => {
          this.store.setAccount('all');
          this.sheetOpen = false;
        })
      }
      .borderRadius(14)
      .backgroundColor(LinenColors.surfaceLowest)

      ForEach(this.store.accounts, (account: AccountItem) => {
        Row({ space: 10 }) {
          LinenAvatar({ avatarLabel: account.badgeChar, avatarSize: 32, isSelf: account.isDefault })
          Column({ space: 2 }) {
            Text(account.emailAddress)
              .fontSize(13.5)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onSurface)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
            Row({ space: 5 }) {
              Text(account.description)
                .fontSize(11)
                .fontColor(LinenColors.onSurfaceVariant)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .layoutWeight(1)
              if (this.store.accountUnread(account.id) > 0) {
                LinenBadge({ badgeCount: this.store.accountUnread(account.id) })
              }
            }
            .width('100%')
          }
          .alignItems(HorizontalAlign.Start)
          .layoutWeight(1)

          if (this.store.activeAccountId === account.id) {
            LinenIcon({ iconName: 'check', iconSize: 18, iconColor: LinenColors.primary })
          }
        }
        .width('100%')
        .padding(10)
        .borderRadius(14)
        .backgroundColor(LinenColors.surfaceLowest)
        .onClick(() => {
          this.store.setAccount(account.id);
          this.sheetOpen = false;
        })
      }, (account: AccountItem): string => account.id)

      Row({ space: 6 }) {
        LinenIcon({ iconName: 'plus', iconSize: 16, iconColor: LinenColors.primary })
        Text('管理邮箱账户')
          .fontSize(13)
          .fontColor(LinenColors.primary)
      }
      .width('100%')
      .justifyContent(FlexAlign.Center)
      .padding({ top: 12, bottom: 8 })
      .onClick(() => {
        this.sheetOpen = false;
        this.onOpenAccounts();
      })
    }
    .width('100%')
    .padding({ left: 14, right: 14, top: 10, bottom: 26 })
  }

  @Builder
  folderSheetContent() {
    Column({ space: 6 }) {
      Text('邮件文件夹')
        .fontSize(15)
        .fontWeight(FontWeight.Bold)
        .fontColor(LinenColors.onSurface)
        .width('100%')
        .padding({ bottom: 4 })

      ForEach(['inbox', 'sent', 'archive', 'trash', 'junk'], (folderKey: string) => {
        Row({ space: 10 }) {
          LinenIcon({ iconName: this.store.folderIcon(folderKey), iconSize: 19, iconColor: LinenColors.onSurfaceVariant })
          Text(this.store.folderTitle(folderKey))
            .fontSize(14)
            .fontColor(LinenColors.onSurface)
            .layoutWeight(1)
          if (this.store.getFolderEmails(folderKey).length > 0) {
            Text(`${this.store.getFolderEmails(folderKey).length}`)
              .fontSize(11.5)
              .fontColor(LinenColors.onSurfaceVariant)
          }
          if (this.store.activeFolder === folderKey) {
            LinenIcon({ iconName: 'check', iconSize: 17, iconColor: LinenColors.primary })
          }
        }
        .width('100%')
        .height(42)
        .padding({ left: 8, right: 8 })
        .borderRadius(12)
        .backgroundColor(LinenColors.surfaceLowest)
        .onClick(() => {
          this.store.setFolder(folderKey);
          this.sheetOpen = false;
        })
      }, (folderKey: string): string => folderKey)

      if (this.customImapFolders.length > 0) {
        Text('自定义云端文件夹')
          .fontSize(11.5)
          .fontColor(LinenColors.onSurfaceVariant)
          .width('100%')
          .padding({ top: 6, bottom: 2 })

        ForEach(this.customImapFolders, (folderItem: ImapFolderItemDto) => {
          Row({ space: 10 }) {
            LinenIcon({ iconName: 'folder', iconSize: 18, iconColor: LinenColors.onSurfaceVariant })
            Text(folderItem.displayName)
              .fontSize(13.5)
              .fontColor(LinenColors.onSurface)
              .layoutWeight(1)
            if (folderItem.emailCount > 0) {
              Text(`${folderItem.emailCount}`)
                .fontSize(11.5)
                .fontColor(LinenColors.onSurfaceVariant)
            }
            if (this.store.activeFolder === folderItem.folderKey) {
              LinenIcon({ iconName: 'check', iconSize: 17, iconColor: LinenColors.primary })
            }
          }
          .width('100%')
          .height(40)
          .padding({ left: 8, right: 8 })
          .borderRadius(12)
          .backgroundColor(LinenColors.surfaceLowest)
          .onClick(() => {
            this.store.setFolder(folderItem.folderKey);
            this.sheetOpen = false;
          })
        }, (folderItem: ImapFolderItemDto): string => folderItem.id)
      }

      Row({ space: 6 }) {
        LinenIcon({ iconName: 'draft', iconSize: 17, iconColor: LinenColors.primary })
        Text(`草稿箱（${this.store.drafts.length}）`)
          .fontSize(13.5)
          .fontColor(LinenColors.primary)
          .layoutWeight(1)
        LinenIcon({ iconName: 'chevronRight', iconSize: 16, iconColor: LinenColors.primary })
      }
      .width('100%')
      .height(44)
      .padding({ left: 10, right: 10 })
      .borderRadius(12)
      .backgroundColor(LinenColors.surfaceLow)
      .margin({ top: 4 })
      .onClick(() => {
        this.sheetOpen = false;
        this.onOpenDrafts();
      })
    }
    .width('100%')
    .padding({ left: 14, right: 14, top: 10, bottom: 26 })
  }

  @Builder
  newFolderSheetContent() {
    Column({ space: 10 }) {
      Text('新建 IMAP 文件夹')
        .fontSize(15)
        .fontWeight(FontWeight.Bold)
        .fontColor(LinenColors.onSurface)
        .width('100%')

      TextInput({ text: this.newFolderName, placeholder: '输入文件夹名称，如：项目归档' })
        .fontSize(13.5)
        .height(42)
        .borderRadius(12)
        .backgroundColor(LinenColors.surfaceLow)
        .padding({ left: 12, right: 12 })
        .width('100%')
        .onChange((value: string) => {
          this.newFolderName = value;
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
          .onClick(() => {
            this.sheetOpen = false;
          })

        Text(this.creatingFolder ? '创建中...' : '创建文件夹')
          .fontSize(13)
          .fontWeight(FontWeight.Medium)
          .fontColor(LinenColors.onPrimary)
          .textAlign(TextAlign.Center)
          .layoutWeight(1)
          .height(40)
          .borderRadius(20)
          .backgroundColor(LinenColors.primary)
          .onClick(() => this.runCreateFolder())
      }
      .width('100%')
    }
    .width('100%')
    .padding({ left: 14, right: 14, top: 10, bottom: 26 })
  }

  @Builder
  headerBlock() {
    Column({ space: 8 }) {
      if (this.searchOpen) {
        Row({ space: 8 }) {
          Row({ space: 6 }) {
            LinenIcon({ iconName: 'search', iconSize: 18, iconColor: LinenColors.onSurfaceVariant })
            TextInput({ text: this.searchQuery, placeholder: `搜索${this.store.activeFolderTitle}或全部邮件...` })
              .fontSize(13.5)
              .fontColor(LinenColors.onSurface)
              .placeholderColor(LinenColors.onSurfaceVariant)
              .backgroundColor(Color.Transparent)
              .padding(0)
              .layoutWeight(1)
              .height(38)
              .onChange((value: string) => {
                this.searchQuery = value;
              })
            if (this.searchQuery.length > 0) {
              LinenIconButton({
                buttonIcon: 'close',
                buttonSize: 24,
                buttonIconSize: 15,
                onButtonTap: () => {
                  this.searchQuery = '';
                }
              })
            }
          }
          .padding({ left: 12, right: 6 })
          .height(40)
          .borderRadius(20)
          .backgroundColor(LinenColors.surfaceLowest)
          .layoutWeight(1)

          Text('取消')
            .fontSize(13.5)
            .fontColor(LinenColors.primary)
            .padding({ left: 6, right: 4, top: 8, bottom: 8 })
            .onClick(() => {
              this.searchOpen = false;
              this.searchQuery = '';
            })
        }
        .width('100%')
      } else {
        Row({ space: 4 }) {
          Stack() {
            LinenIcon({ iconName: 'mailFilled', iconSize: 23, iconColor: LinenColors.onPrimary })
          }
          .width(36)
          .height(36)
          .borderRadius(12)
          .backgroundColor(LinenColors.primaryContainer)

          Text('素笺')
            .fontSize(22)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
            .margin({ left: 6 })
            .layoutWeight(1)

          LinenIconButton({
            buttonIcon: 'search',
            buttonSize: 36,
            buttonIconSize: 21,
            onButtonTap: () => {
              this.searchOpen = true;
              this.onOpenSearch();
            }
          })
          LinenIconButton({
            buttonIcon: 'sync',
            buttonSize: 36,
            buttonIconSize: 21,
            buttonColor: this.store.syncing ? LinenColors.primary : LinenColors.onSurfaceVariant,
            onButtonTap: () => this.runSync()
          })
          Row({ space: 6 }) {
            LinenIcon({ iconName: 'compose', iconSize: 18, iconColor: LinenColors.onPrimary })
            Text('写信')
              .fontSize(14)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onPrimary)
          }
          .height(42)
          .padding({ left: 14, right: 16 })
          .borderRadius(21)
          .backgroundColor(LinenColors.primary)
          .margin({ left: 2 })
          .onClick(() => this.onOpenCompose())
        }
        .width('100%')
        .padding({ left: 8, right: 8, top: 8, bottom: 8 })
        .borderRadius(22)
        .backgroundColor(LinenColors.surfaceLowest)
      }

      Row({ space: 10 }) {
        Stack() {
          LinenIcon({ iconName: 'inbox', iconSize: 19, iconColor: LinenColors.primary })
        }
        .width(32)
        .height(32)
        .borderRadius(10)
        .backgroundColor(LinenColors.surfaceLowest)

        Text(this.store.accountLabel)
          .fontSize(14)
          .fontWeight(FontWeight.Medium)
          .fontColor(LinenColors.onSurface)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)

        if (this.totalUnread > 0) {
          Text(`${this.totalUnread}`)
            .fontSize(13.5)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.secondary)
            .margin({ right: 2 })
        }

        Column({ space: 0 }) {
          LinenIcon({ iconName: 'chevronUp', iconSize: 12, iconColor: LinenColors.onSurfaceVariant })
          LinenIcon({ iconName: 'chevronDown', iconSize: 12, iconColor: LinenColors.onSurfaceVariant })
        }
      }
      .width('100%')
      .height(48)
      .padding({ left: 9, right: 12 })
      .borderRadius(16)
      .backgroundColor(LinenColors.surfaceLow)
      .onClick(() => this.openAccountSheet())

      Row({ space: 8 }) {
        Stack() {
          LinenIcon({ iconName: this.store.folderIcon(this.store.activeFolder), iconSize: 19, iconColor: LinenColors.primary })
        }
        .width(32)
        .height(32)
        .borderRadius(10)
        .backgroundColor(LinenColors.surfaceLow)

        Text(this.store.activeFolderTitle)
          .fontSize(17)
          .fontWeight(FontWeight.Bold)
          .fontColor(LinenColors.onSurface)

        if (this.folderUnread > 0) {
          Text(`${this.folderUnread}`)
            .fontSize(11)
            .fontWeight(FontWeight.Medium)
            .fontColor(LinenColors.onSurfaceVariant)
            .padding({ left: 6, right: 6, top: 2, bottom: 2 })
            .borderRadius(9)
            .backgroundColor(LinenColors.surfaceContainer)
        }

        Blank()

        Row({ space: 3 }) {
          Text(`全部 ${this.store.getFolderEmails(this.store.activeFolder).length} 封`)
            .fontSize(12)
            .fontColor(LinenColors.onSurfaceVariant)
          LinenIcon({ iconName: 'chevronDown', iconSize: 15, iconColor: LinenColors.onSurfaceVariant })
        }
        .onClick(() => {
          this.sheetMode = 'folder';
          this.sheetOpen = true;
        })

        LinenIconButton({
          buttonIcon: 'folderPlus',
          buttonSize: 32,
          buttonIconSize: 18,
          onButtonTap: () => this.openNewFolderSheet()
        })
        LinenIconButton({
          buttonIcon: 'sync',
          buttonSize: 32,
          buttonIconSize: 18,
          buttonColor: this.store.syncing ? LinenColors.primary : LinenColors.onSurfaceVariant,
          onButtonTap: () => this.runRefreshFolders()
        })
      }
      .width('100%')
      .height(54)
      .padding({ left: 9, right: 6 })
      .borderRadius(18)
      .backgroundColor(LinenColors.surfaceLowest)

      Row() {
        Text(this.titleText)
          .fontSize(27)
          .fontWeight(FontWeight.Bold)
          .fontColor(LinenColors.onSurface)
          .layoutWeight(1)
        Text(this.headerSubtitle)
          .fontSize(11.5)
          .fontColor(LinenColors.onSurfaceVariant)
      }
      .width('100%')
      .padding({ left: 4, right: 4, top: 2 })

      Scroll() {
        Row({ space: 0 }) {
          LinenFilterChip({
            chipLabel: '全部收件',
            chipSelected: this.currentFilter === 'all',
            onChipTap: () => {
              this.currentFilter = 'all';
            }
          })
          LinenFilterChip({
            chipLabel: '未读',
            chipSelected: this.currentFilter === 'unread',
            onChipTap: () => {
              this.currentFilter = 'unread';
            }
          })
          LinenFilterChip({
            chipLabel: '星标',
            chipSelected: this.currentFilter === 'starred',
            onChipTap: () => {
              this.currentFilter = 'starred';
            }
          })
          LinenFilterChip({
            chipLabel: '附件',
            chipSelected: this.currentFilter === 'attachment',
            onChipTap: () => {
              this.currentFilter = 'attachment';
            }
          })
        }
      }
      .scrollable(ScrollDirection.Horizontal)
      .scrollBar(BarState.Off)
      .width('100%')
      .height(34)
    }
    .width('100%')
    .padding({ left: 12, right: 12, top: 6, bottom: 4 })
  }

  build() {
    Stack({ alignContent: Alignment.BottomEnd }) {
      Column() {
        this.headerBlock()

        if (this.visibleEmails.length === 0) {
          LinenEmptyState({
            emptyIcon: this.searchOpen ? 'search' : 'inbox',
            emptyTitle: this.searchOpen ? '没有匹配的邮件' : (this.currentFilter === 'all' ? '这个文件夹还没有邮件' : '当前筛选下没有邮件'),
            emptyHint: this.searchOpen ? '试试更换关键字，支持发件人、主题、正文与附件名' : '同步完成后，新邮件会出现在这里'
          })
        } else {
          List({ space: 8 }) {
            ForEach(this.visibleEmails, (email: EmailItem) => {
              ListItem() {
                EmailListRow({
                  rowEmail: email,
                  onRowTap: (emailId: string) => {
                    const target = this.store.getEmailById(emailId);
                    if (target !== null) {
                      this.handleRowTap(target);
                    }
                  },
                  onRowMore: (emailId: string) => {
                    const target = this.store.getEmailById(emailId);
                    if (target !== null) {
                      this.openSheet(target);
                    }
                  }
                })
              }
              .swipeAction({
                end: {
                  builder: () => {
                    this.swipeReadBuilder(email)
                  }
                }
              })
            }, (email: EmailItem): string => email.id)

            ListItem() {
              Text(`已经到底了 · 共 ${this.visibleEmails.length} 封邮件`)
                .fontSize(11)
                .fontColor(LinenColors.outline)
                .width('100%')
                .textAlign(TextAlign.Center)
                .padding({ top: 10, bottom: 24 })
            }
          }
          .width('100%')
          .layoutWeight(1)
          .padding({ left: 12, right: 12, top: 4 })
          .scrollBar(BarState.Off)
          .edgeEffect(EdgeEffect.Spring)
        }
      }
      .width('100%')
      .height('100%')

      if (this.sheetOpen) {
        Column() {
          Blank()
            .width('100%')
            .layoutWeight(1)
            .backgroundColor('rgba(35,25,20,0.38)')
            .onClick(() => {
              this.sheetOpen = false;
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

            if (this.sheetMode === 'account') {
              this.accountSheetContent()
            } else if (this.sheetMode === 'folder') {
              this.folderSheetContent()
            } else if (this.sheetMode === 'newFolder') {
              this.newFolderSheetContent()
            } else {
              this.actionSheetContent()
            }
          }
          .width('100%')
          .backgroundColor(LinenColors.surfaceLowest)
          .borderRadius({ topLeft: 26, topRight: 26 })
          .padding({ bottom: 8 })
        }
        .width('100%')
        .height('100%')
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor(LinenColors.background)
  }

  @Builder
  swipeReadBuilder(email: EmailItem) {
    Row() {
      LinenIcon({
        iconName: email.unread ? 'check' : 'mail',
        iconSize: 19,
        iconColor: LinenColors.onPrimary
      })
      Text(email.unread ? '已读' : '未读')
        .fontSize(11.5)
        .fontColor(LinenColors.onPrimary)
        .margin({ left: 4 })
    }
    .width(78)
    .height('100%')
    .justifyContent(FlexAlign.Center)
    .backgroundColor(LinenColors.secondary)
    .borderRadius(18)
    .onClick(() => {
      this.store.setUnread(email.id, !email.unread);
    })
  }
}




