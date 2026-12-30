import { LinenColors, LinenRadii } from '../theme/LinenTheme';
import { LinenIcon } from '../common/LinenIcon';
import { showLinenToast } from '../common/LinenToast';
import { EmailThreadGroup } from '../common/EmailThreading';
import {
  LinenAvatar,
  LinenBadge,
  LinenEmptyState,
  LinenIconButton
} from '../common/LinenWidgets';
import { AccountItem, EmailItem, LabelItem } from '../model/LinenModels';
import { LinenStore } from '../store/LinenStore';
import { ImapFolderItemDto } from '../service/LinenNativeDtos';
import { extractErrorMessage } from '../service/LinenNativeBridge';

@ComponentV2
struct EmailListRow {
  @Require @Param rowEmail: EmailItem;
  @Param rowElevated: boolean = false;
  @Param threadCount: number = 1;
  @Param threadParticipantSummary: string = '';
  @Param threadSubject: string = '';
  @Param threadUnread: boolean = false;
  @Param threadHasAttachment: boolean = false;
  @Param selectionMode: boolean = false;
  @Param rowSelected: boolean = false;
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

  get isMultiThread(): boolean {
    return this.threadCount >= 2;
  }

  get effectiveUnread(): boolean {
    return this.isMultiThread ? this.threadUnread : this.rowEmail.unread;
  }

  get effectiveSender(): string {
    if (this.isMultiThread && this.threadParticipantSummary.length > 0) {
      return this.threadParticipantSummary;
    }
    return this.rowEmail.sender;
  }

  get effectiveSubject(): string {
    if (this.isMultiThread && this.threadSubject.length > 0) {
      return this.threadSubject;
    }
    return this.rowEmail.subject;
  }

  get effectiveHasAttachment(): boolean {
    return this.rowEmail.allAttachments.length > 0 || (this.isMultiThread && this.threadHasAttachment);
  }

  build() {
    Row({ space: 10 }) {
      if (this.selectionMode) {
        Stack() {
          Stack() {
            if (this.rowSelected) {
              LinenIcon({ iconName: 'check', iconSize: 14, iconColor: LinenColors.onPrimary })
            }
          }
          .width(22)
          .height(22)
          .borderRadius(LinenRadii.badge)
          .backgroundColor(this.rowSelected ? LinenColors.primary : LinenColors.surfaceLowest)
          .border({
            width: this.rowSelected ? 0 : 1.5,
            color: this.rowSelected ? Color.Transparent : LinenColors.outlineVariant
          })
        }
        .width(42)
        .height(42)
      } else {
        LinenAvatar({
          avatarLabel: this.rowEmail.initials,
          avatarSize: 42,
          paletteIndex: this.rowPalette
        })
      }

      Column({ space: 3 }) {
        Row({ space: 5 }) {
          Row({ space: 5 }) {
            if (this.effectiveUnread) {
              Circle({ width: 7, height: 7 })
                .fill(LinenColors.secondary)
            }
            Text(this.effectiveSender)
              .fontSize(15)
              .fontWeight(this.effectiveUnread ? FontWeight.Bold : FontWeight.Medium)
              .fontColor(LinenColors.onSurface)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .flexShrink(1)
            if (this.isMultiThread) {
              Text(`${this.threadCount}`)
                .fontSize(11)
                .fontWeight(FontWeight.Medium)
                .fontColor(LinenColors.primary)
                .padding({ left: 6, right: 6, top: 1, bottom: 1 })
                .borderRadius(LinenRadii.badge)
                .backgroundColor(LinenColors.surfaceHigh)
                .maxLines(1)
            }
          }
          .layoutWeight(1)
          .alignItems(VerticalAlign.Center)

          Text(this.rowEmail.timeLabel)
            .fontSize(12)
            .fontColor(LinenColors.onSurfaceVariant)
            .maxLines(1)
          if (!this.selectionMode) {
            LinenIconButton({
              buttonIcon: 'more',
              buttonSize: 24,
              buttonIconSize: 17,
              onButtonTap: () => this.onRowMore(this.rowEmail.id)
            })
          }
        }
        .width('100%')

        Text(this.effectiveSubject)
          .fontSize(14.5)
          .fontWeight(this.effectiveUnread ? FontWeight.Bold : FontWeight.Normal)
          .fontColor(LinenColors.onSurface)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .width('100%')

        Row({ space: 4 }) {
          Text(this.rowEmail.domain)
            .fontSize(12)
            .fontColor(LinenColors.primary)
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
          if (this.effectiveHasAttachment) {
            LinenIcon({ iconName: 'paperclip', iconSize: 15, iconColor: LinenColors.onSurfaceVariant })
          }
        }
        .width('100%')
      }
      .layoutWeight(1)
      .alignItems(HorizontalAlign.Start)
    }
    .width('100%')
    .padding({ left: 12, right: 8, top: 11, bottom: 11 })
    .backgroundColor(
      this.selectionMode && this.rowSelected
        ? '#FFF1EB'
        : (this.rowElevated ? LinenColors.surfaceLowest : Color.Transparent)
    )
    .border({
      width: this.selectionMode && this.rowSelected ? 0.8 : 0,
      color: this.selectionMode && this.rowSelected ? '#33903F00' : Color.Transparent
    })
    .borderRadius(this.rowElevated ? 16 : 12)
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
  // sheetMode: 'workspace' | 'action' | 'newFolder' | 'confirmEmptyTrash'
  //   | 'confirmMarkAllRead' | 'batchMove' | 'batchTag' | 'confirmBatchDelete'
  @Local sheetMode: string = 'workspace';
  @Local pendingEmail: EmailItem | null = null;
  @Local newFolderName: string = '';
  @Local creatingFolder: boolean = false;
  @Local showBackToTop: boolean = false;
  @Local selectionMode: boolean = false;
  @Local selectedRowKeys: string[] = [];
  @Local batchBusy: boolean = false;
  @Local markingAllRead: boolean = false;
  private mailListScroller: Scroller = new Scroller();
  private currentFirstVisibleIndex: number = 0;
  private lastTitleTapMs: number = 0;
  private titleSingleTapTimer: number = -1;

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
  @Event onRegisterBackHandler: (handler: () => boolean) => void = (_handler: () => boolean) => {
  };

  aboutToAppear(): void {
    this.onRegisterBackHandler((): boolean => this.handleSystemBack());
  }

  get visibleEmails(): EmailItem[] {
    if (this.searchOpen && this.searchQuery.trim().length > 0) {
      return this.store.searchAll(this.searchQuery);
    }
    return this.store.getVisibleEmails(this.store.activeFolder, this.currentFilter, '');
  }

  get threadingActive(): boolean {
    return this.store.profile.conversationThreading &&
      !this.store.isTrashOrJunkFolder(this.store.activeFolder);
  }

  get visibleThreads(): EmailThreadGroup[] {
    return this.store.getVisibleThreads(this.visibleEmails);
  }

  get folderUnread(): number {
    const list: EmailItem[] = this.store.getFolderEmails(this.store.activeFolder);
    let count: number = 0;
    for (let i: number = 0; i < list.length; i++) {
      if (list[i].unread) {
        count++;
      }
    }
    return count;
  }

  get activeImapUnreadTotal(): number {
    let total: number = 0;
    for (let i: number = 0; i < this.store.imapFolders.length; i++) {
      const item: ImapFolderItemDto = this.store.imapFolders[i];
      if (this.store.activeAccountId !== 'all' && item.accountId !== this.store.activeAccountId) {
        continue;
      }
      if (item.folderKey === this.store.activeFolder || item.kind === this.store.activeFolder) {
        total += item.unreadCount;
      }
    }
    return total;
  }

  get effectiveFolderUnread(): number {
    const localUnread: number = this.folderUnread;
    const cloudUnread: number = this.activeImapUnreadTotal;
    return cloudUnread > localUnread ? cloudUnread : localUnread;
  }

  get canMarkFolderAllRead(): boolean {
    return !this.searchOpen && this.store.activeFolder !== 'drafts' && this.effectiveFolderUnread > 0;
  }

  get folderTotalCount(): number {
    return this.store.getFolderEmails(this.store.activeFolder).length;
  }

  get accountPillText(): string {
    const active = this.store.activeAccount;
    if (active !== null) {
      return active.compactLabel;
    }
    return `${this.store.accounts.length}账户`;
  }

  isVirtualContainerFolder(folder: ImapFolderItemDto): boolean {
    if (folder.emailCount > 0) {
      return false;
    }
    const lower: string = folder.displayName.trim().toLowerCase();
    return lower === '其他文件夹' ||
      lower === '我的文件夹' ||
      lower === 'other folders' ||
      lower === '[gmail]' ||
      lower === '[google mail]' ||
      lower === '[qqmail]' ||
      lower === '[exmail]';
  }

  get customImapFolders(): ImapFolderItemDto[] {
    return this.store.imapFolders.filter(
      (folder: ImapFolderItemDto): boolean =>
        folder.kind === 'custom' && !this.isVirtualContainerFolder(folder)
    );
  }

  get customFoldersTotalUnread(): number {
    let total: number = 0;
    const list: ImapFolderItemDto[] = this.customImapFolders;
    for (let i: number = 0; i < list.length; i++) {
      total += list[i].unreadCount;
    }
    return total;
  }

  get selectableRowCount(): number {
    return this.threadingActive ? this.visibleThreads.length : this.visibleEmails.length;
  }

  getVisibleRowKeys(): string[] {
    const keys: string[] = [];
    if (this.threadingActive) {
      const threads: EmailThreadGroup[] = this.visibleThreads;
      for (let i: number = 0; i < threads.length; i++) {
        keys.push(threads[i].threadId);
      }
    } else {
      const emails: EmailItem[] = this.visibleEmails;
      for (let i: number = 0; i < emails.length; i++) {
        keys.push(emails[i].id);
      }
    }
    return keys;
  }

  isRowSelected(rowKey: string): boolean {
    return this.selectedRowKeys.indexOf(rowKey) >= 0;
  }

  getSelectedEmailIds(): string[] {
    const selectedSet: Set<string> = new Set<string>(this.selectedRowKeys);
    const ids: string[] = [];
    const seen: Set<string> = new Set<string>();
    if (this.threadingActive) {
      const threads: EmailThreadGroup[] = this.visibleThreads;
      for (let i: number = 0; i < threads.length; i++) {
        const thread: EmailThreadGroup = threads[i];
        if (!selectedSet.has(thread.threadId)) {
          continue;
        }
        for (let j: number = 0; j < thread.messages.length; j++) {
          const msgId: string = thread.messages[j].id;
          if (!seen.has(msgId)) {
            seen.add(msgId);
            ids.push(msgId);
          }
        }
      }
    } else {
      const emails: EmailItem[] = this.visibleEmails;
      for (let i: number = 0; i < emails.length; i++) {
        const emailId: string = emails[i].id;
        if (selectedSet.has(emailId) && !seen.has(emailId)) {
          seen.add(emailId);
          ids.push(emailId);
        }
      }
    }
    return ids;
  }

  get selectedEmailCount(): number {
    return this.getSelectedEmailIds().length;
  }

  get allVisibleSelected(): boolean {
    const visibleKeys: string[] = this.getVisibleRowKeys();
    if (visibleKeys.length === 0 || this.selectedRowKeys.length < visibleKeys.length) {
      return false;
    }
    const selectedSet: Set<string> = new Set<string>(this.selectedRowKeys);
    for (let i: number = 0; i < visibleKeys.length; i++) {
      if (!selectedSet.has(visibleKeys[i])) {
        return false;
      }
    }
    return true;
  }

  syncDockVisibility(): void {
    this.store.setHideBottomDock(this.sheetOpen || this.selectionMode);
  }

  enterSelectionMode(initialRowKey?: string): void {
    this.selectionMode = true;
    if (initialRowKey !== undefined && initialRowKey.length > 0) {
      this.selectedRowKeys = [initialRowKey];
    } else {
      this.selectedRowKeys = [];
    }
    this.syncDockVisibility();
  }

  toggleRowSelection(rowKey: string): void {
    const next: string[] = [];
    let removed: boolean = false;
    for (let i: number = 0; i < this.selectedRowKeys.length; i++) {
      if (this.selectedRowKeys[i] === rowKey) {
        removed = true;
      } else {
        next.push(this.selectedRowKeys[i]);
      }
    }
    if (!removed) {
      next.push(rowKey);
    }
    this.selectedRowKeys = next;
  }

  toggleSelectAllVisible(): void {
    if (this.allVisibleSelected) {
      this.selectedRowKeys = [];
    } else {
      this.selectedRowKeys = this.getVisibleRowKeys();
    }
  }

  clearSelection(): void {
    if (this.selectionMode || this.selectedRowKeys.length > 0) {
      this.selectionMode = false;
      this.selectedRowKeys = [];
      this.syncDockVisibility();
    }
  }

  handleSystemBack(): boolean {
    if (this.sheetOpen) {
      this.setSheetVisible(false);
      return true;
    }
    if (this.selectionMode) {
      this.clearSelection();
      return true;
    }
    if (this.searchOpen) {
      this.searchOpen = false;
      this.searchQuery = '';
      return true;
    }
    return false;
  }

  petShowToast(message: string): void {
    showLinenToast(this.getUIContext(), message, 1600);
  }

  handleRowTap(email: EmailItem): void {
    this.store.markRead(email.id);
    this.onOpenEmail(email.id);
  }

  handleThreadTap(thread: EmailThreadGroup): void {
    const unreadIds: string[] = [];
    for (let i: number = 0; i < thread.messages.length; i++) {
      if (thread.messages[i].unread) {
        unreadIds.push(thread.messages[i].id);
      }
    }
    if (unreadIds.length > 0) {
      this.store.markEmailsReadBatch(unreadIds);
    }
    this.onOpenEmail(thread.latestMessage.id);
  }

  aboutToDisappear(): void {
    this.selectionMode = false;
    this.selectedRowKeys = [];
    this.sheetOpen = false;
    this.store.setHideBottomDock(false);
    this.store.stopLoadAllOlder();
    if (this.titleSingleTapTimer !== -1) {
      clearTimeout(this.titleSingleTapTimer);
      this.titleSingleTapTimer = -1;
    }
  }

  scrollToListTop(): void {
    this.mailListScroller.scrollToIndex(0, true);
    this.showBackToTop = false;
    this.currentFirstVisibleIndex = 0;
  }

  handleTitleBarTap(): void {
    const now: number = Date.now();
    if (now - this.lastTitleTapMs < 320) {
      if (this.titleSingleTapTimer !== -1) {
        clearTimeout(this.titleSingleTapTimer);
        this.titleSingleTapTimer = -1;
      }
      this.lastTitleTapMs = 0;
      this.scrollToListTop();
      return;
    }
    this.lastTitleTapMs = now;
    if (this.currentFirstVisibleIndex <= 0 && !this.showBackToTop) {
      this.openWorkspaceSheet();
      return;
    }
    if (this.titleSingleTapTimer !== -1) {
      clearTimeout(this.titleSingleTapTimer);
    }
    this.titleSingleTapTimer = setTimeout(() => {
      this.titleSingleTapTimer = -1;
      this.openWorkspaceSheet();
    }, 240);
  }

  setSheetVisible(open: boolean): void {
    this.sheetOpen = open;
    this.syncDockVisibility();
  }

  openActionSheet(email: EmailItem): void {
    this.pendingEmail = email;
    this.sheetMode = 'action';
    this.setSheetVisible(true);
  }

  openWorkspaceSheet(): void {
    this.sheetMode = 'workspace';
    this.setSheetVisible(true);
  }

  openNewFolderSheet(): void {
    this.newFolderName = '';
    this.sheetMode = 'newFolder';
    this.setSheetVisible(true);
  }

  openEmptyTrashConfirm(): void {
    this.sheetMode = 'confirmEmptyTrash';
    this.setSheetVisible(true);
  }

  openMarkAllReadConfirm(): void {
    if (this.markingAllRead || !this.canMarkFolderAllRead) {
      return;
    }
    this.sheetMode = 'confirmMarkAllRead';
    this.setSheetVisible(true);
  }

  openBatchMoveSheet(): void {
    if (this.selectedEmailCount === 0) {
      this.petShowToast('请先选择至少一封邮件');
      return;
    }
    this.sheetMode = 'batchMove';
    this.setSheetVisible(true);
  }

  openBatchTagSheet(): void {
    if (this.selectedEmailCount === 0) {
      this.petShowToast('请先选择至少一封邮件');
      return;
    }
    this.sheetMode = 'batchTag';
    this.setSheetVisible(true);
  }

  openBatchDeleteConfirm(): void {
    if (this.selectedEmailCount === 0) {
      this.petShowToast('请先选择至少一封邮件');
      return;
    }
    this.sheetMode = 'confirmBatchDelete';
    this.setSheetVisible(true);
  }

  runMarkFolderAllRead(): void {
    if (this.markingAllRead) {
      return;
    }
    this.markingAllRead = true;
    const folderKey: string = this.store.activeFolder;
    const accountId: string = this.store.activeAccountId;
    const folderLabel: string = this.store.activeFolderTitle;
    this.setSheetVisible(false);
    this.store.markFolderAllReadNative(folderKey, accountId, folderLabel).then((msg: string) => {
      this.markingAllRead = false;
      if (msg.length > 0) {
        this.petShowToast(msg);
      }
    }).catch((err: Object) => {
      this.markingAllRead = false;
      this.petShowToast(extractErrorMessage(err, '全部标为已读失败'));
    });
  }

  runBatchAction(action: string, value?: string | null, targetLabel?: string): void {
    if (this.batchBusy) {
      return;
    }
    const emailIds: string[] = this.getSelectedEmailIds();
    if (emailIds.length === 0) {
      this.petShowToast('请先选择至少一封邮件');
      return;
    }
    this.batchBusy = true;
    this.setSheetVisible(false);
    this.store.batchOperateEmailsNative(emailIds, action, value, targetLabel).then((msg: string) => {
      this.batchBusy = false;
      this.clearSelection();
      if (msg.length > 0) {
        this.petShowToast(msg);
      }
    }).catch((err: Object) => {
      this.batchBusy = false;
      this.petShowToast(extractErrorMessage(err, '批量操作失败'));
    });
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

  runLoadOlder(): void {
    if (this.store.loadingOlder || this.store.loadingAllOlder || this.store.syncing) {
      return;
    }
    this.store.loadOlderEmailsNative(this.store.activeFolder, this.store.activeAccountId).then((msg: string) => {
      if (msg.length > 0) {
        showLinenToast(this.getUIContext(), msg, msg.length > 26 ? 3200 : 2000);
      }
    }).catch((err: Object) => {
      this.petShowToast(extractErrorMessage(err, '加载更早邮件失败'));
    });
  }

  runLoadAllOlder(): void {
    if (this.store.loadingOlder || this.store.loadingAllOlder || this.store.syncing) {
      return;
    }
    this.store.loadAllOlderEmailsNative(this.store.activeFolder, this.store.activeAccountId).then((msg: string) => {
      if (msg.length > 0) {
        showLinenToast(this.getUIContext(), msg, msg.length > 26 ? 3200 : 2200);
      }
    }).catch((err: Object) => {
      this.petShowToast(extractErrorMessage(err, '加载全部历史邮件失败'));
    });
  }

  runStopLoadAllOlder(): void {
    this.store.stopLoadAllOlder();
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
      this.setSheetVisible(false);
      this.petShowToast(msg);
    }).catch((err: Object) => {
      this.creatingFolder = false;
      this.petShowToast(extractErrorMessage(err, '新建文件夹失败'));
    });
  }

  runEmptyTrash(): void {
    const removed: number = this.store.emptyTrash();
    this.setSheetVisible(false);
    this.petShowToast(removed > 0 ? `已清空回收站（${removed} 封）` : '回收站已是空的');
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
    this.setSheetVisible(false);
    this.pendingEmail = null;
  }

  @Builder
  actionSheetContent() {
    Column() {
      Row({ space: 10 }) {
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
    .padding({ left: 14, right: 14, top: 8, bottom: 26 })
  }

  @Builder
  workspaceSheetContent() {
    Scroll() {
      Column({ space: 8 }) {
        // Section 1: 邮箱账户
        Row() {
          Text('邮箱账户')
            .fontSize(15)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
            .layoutWeight(1)
          Row({ space: 2 }) {
            Text('管理账户')
              .fontSize(12.5)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.primary)
            LinenIcon({ iconName: 'chevronRight', iconSize: 14, iconColor: LinenColors.primary })
          }
          .padding({ left: 6, right: 2, top: 4, bottom: 4 })
          .onClick(() => {
            this.setSheetVisible(false);
            this.onOpenAccounts();
          })
        }
        .width('100%')

        Row({ space: 10 }) {
          Stack() {
            LinenIcon({ iconName: 'inbox', iconSize: 17, iconColor: LinenColors.primary })
          }
          .width(32)
          .height(32)
          .borderRadius(10)
          .backgroundColor(LinenColors.surfaceLow)

          Column({ space: 1 }) {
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

          if (this.store.accountUnread('all') > 0) {
            LinenBadge({ badgeCount: this.store.accountUnread('all') })
          }

          if (this.store.activeAccountId === 'all') {
            LinenIcon({ iconName: 'check', iconSize: 17, iconColor: LinenColors.primary })
          }
        }
        .width('100%')
        .padding({ left: 10, right: 10, top: 8, bottom: 8 })
        .borderRadius(12)
        .backgroundColor(this.store.activeAccountId === 'all' ? LinenColors.surfaceLow : Color.Transparent)
        .onClick(() => {
          this.store.setAccount('all');
          this.clearSelection();
          this.showBackToTop = false;
          this.currentFirstVisibleIndex = 0;
          this.setSheetVisible(false);
        })

        ForEach(this.store.accounts, (account: AccountItem) => {
          Row({ space: 10 }) {
            LinenAvatar({ avatarLabel: account.badgeChar, avatarSize: 32, isSelf: account.isDefault })
            Column({ space: 1 }) {
              Text(account.emailAddress)
                .fontSize(13.5)
                .fontWeight(FontWeight.Medium)
                .fontColor(LinenColors.onSurface)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
              Text(account.description)
                .fontSize(11)
                .fontColor(LinenColors.onSurfaceVariant)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
            }
            .alignItems(HorizontalAlign.Start)
            .layoutWeight(1)

            if (this.store.accountUnread(account.id) > 0) {
              LinenBadge({ badgeCount: this.store.accountUnread(account.id) })
            }

            if (this.store.activeAccountId === account.id) {
              LinenIcon({ iconName: 'check', iconSize: 17, iconColor: LinenColors.primary })
            }
          }
          .width('100%')
          .padding({ left: 10, right: 10, top: 8, bottom: 8 })
          .borderRadius(12)
          .backgroundColor(this.store.activeAccountId === account.id ? LinenColors.surfaceLow : Color.Transparent)
          .onClick(() => {
            this.store.setAccount(account.id);
            this.clearSelection();
            this.showBackToTop = false;
            this.currentFirstVisibleIndex = 0;
            this.setSheetVisible(false);
          })
        }, (account: AccountItem): string => account.id)

        Divider()
          .strokeWidth(0.5)
          .color(LinenColors.outlineVariant)
          .opacity(0.6)
          .margin({ top: 4, bottom: 2 })

        // Section 2: 邮件文件夹
        Row({ space: 4 }) {
          Text('邮件文件夹')
            .fontSize(15)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
            .layoutWeight(1)

          LinenIconButton({
            buttonIcon: 'folderPlus',
            buttonSize: 32,
            buttonIconSize: 18,
            buttonColor: LinenColors.onSurfaceVariant,
            buttonBackground: LinenColors.surfaceLow,
            onButtonTap: () => this.openNewFolderSheet()
          })
          LinenIconButton({
            buttonIcon: 'sync',
            buttonSize: 32,
            buttonIconSize: 17,
            buttonColor: this.store.syncing ? LinenColors.primary : LinenColors.onSurfaceVariant,
            buttonBackground: LinenColors.surfaceLow,
            onButtonTap: () => this.runRefreshFolders()
          })
        }
        .width('100%')

        ForEach(['inbox', 'sent', 'archive', 'trash', 'junk'], (folderKey: string) => {
          Row({ space: 10 }) {
            LinenIcon({
              iconName: this.store.folderIcon(folderKey),
              iconSize: 18,
              iconColor: this.store.activeFolder === folderKey ? LinenColors.primary : LinenColors.onSurfaceVariant
            })
            Text(this.store.folderTitle(folderKey))
              .fontSize(14)
              .fontWeight(this.store.activeFolder === folderKey ? FontWeight.Medium : FontWeight.Normal)
              .fontColor(LinenColors.onSurface)
              .layoutWeight(1)
            if (this.store.getFolderEmails(folderKey).length > 0) {
              Text(`${this.store.getFolderEmails(folderKey).length}`)
                .fontSize(12)
                .fontColor(LinenColors.onSurfaceVariant)
            }
            if (this.store.activeFolder === folderKey) {
              LinenIcon({ iconName: 'check', iconSize: 17, iconColor: LinenColors.primary })
            }
          }
          .width('100%')
          .height(42)
          .padding({ left: 10, right: 10 })
          .borderRadius(12)
          .backgroundColor(this.store.activeFolder === folderKey ? LinenColors.surfaceLow : Color.Transparent)
          .onClick(() => {
            this.store.setFolder(folderKey);
            this.currentFilter = 'all';
            this.clearSelection();
            this.showBackToTop = false;
            this.currentFirstVisibleIndex = 0;
            this.setSheetVisible(false);
          })
        }, (folderKey: string): string => folderKey)

        Row({ space: 10 }) {
          LinenIcon({ iconName: 'draft', iconSize: 18, iconColor: LinenColors.primary })
          Text(`草稿箱（${this.store.drafts.length}）`)
            .fontSize(14)
            .fontWeight(FontWeight.Medium)
            .fontColor(LinenColors.primary)
            .layoutWeight(1)
          LinenIcon({ iconName: 'chevronRight', iconSize: 16, iconColor: LinenColors.primary })
        }
        .width('100%')
        .height(42)
        .padding({ left: 10, right: 10 })
        .borderRadius(12)
        .backgroundColor(LinenColors.surfaceLow)
        .onClick(() => {
          this.clearSelection();
          this.setSheetVisible(false);
          this.onOpenDrafts();
        })

        if (this.customImapFolders.length > 0) {
          Row({ space: 6 }) {
            LinenIcon({
              iconName: this.store.customFoldersCollapsed ? 'chevronRight' : 'chevronDown',
              iconSize: 14,
              iconColor: LinenColors.outline
            })
            Text('自定义云端文件夹')
              .fontSize(12)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onSurfaceVariant)
              .layoutWeight(1)
            if (this.store.customFoldersCollapsed && this.customFoldersTotalUnread > 0) {
              Text(`${this.customFoldersTotalUnread}`)
                .fontSize(11)
                .fontWeight(FontWeight.Medium)
                .fontColor('#005A52')
                .padding({ left: 6, right: 6, top: 1, bottom: 1 })
                .borderRadius(LinenRadii.badge)
                .backgroundColor('#E4F4F1')
                .maxLines(1)
            }
            Text(`${this.customImapFolders.length}`)
              .fontSize(11.5)
              .fontColor(LinenColors.outline)
              .maxLines(1)
          }
          .width('100%')
          .height(32)
          .padding({ left: 4, right: 6, top: 4 })
          .alignItems(VerticalAlign.Center)
          .onClick(() => {
            this.store.toggleCustomFoldersCollapsed();
          })

          if (!this.store.customFoldersCollapsed) {
            ForEach(this.customImapFolders, (folderItem: ImapFolderItemDto) => {
              Row({ space: 10 }) {
                LinenIcon({
                  iconName: 'folder',
                  iconSize: 18,
                  iconColor: this.store.activeFolder === folderItem.folderKey ? LinenColors.primary : LinenColors.onSurfaceVariant
                })
                Text(folderItem.displayName)
                  .fontSize(13.5)
                  .fontWeight(this.store.activeFolder === folderItem.folderKey ? FontWeight.Medium : FontWeight.Normal)
                  .fontColor(LinenColors.onSurface)
                  .layoutWeight(1)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                if (folderItem.unreadCount > 0) {
                  Text(`${folderItem.unreadCount}`)
                    .fontSize(11)
                    .fontWeight(FontWeight.Medium)
                    .fontColor('#005A52')
                    .padding({ left: 6, right: 6, top: 1, bottom: 1 })
                    .borderRadius(LinenRadii.badge)
                    .backgroundColor('#E4F4F1')
                    .maxLines(1)
                } else if (folderItem.emailCount > 0) {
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
              .padding({ left: 10, right: 10 })
              .borderRadius(12)
              .backgroundColor(this.store.activeFolder === folderItem.folderKey ? LinenColors.surfaceLow : Color.Transparent)
              .onClick(() => {
                this.store.setFolder(folderItem.folderKey);
                this.currentFilter = 'all';
                this.clearSelection();
                this.showBackToTop = false;
                this.currentFirstVisibleIndex = 0;
                this.setSheetVisible(false);
              })
            }, (folderItem: ImapFolderItemDto): string => folderItem.id)
          }
        }
      }
      .width('100%')
      .padding({ left: 14, right: 14, top: 8, bottom: 26 })
    }
    .scrollBar(BarState.Off)
    .constraintSize({ maxHeight: '72%' })
    .width('100%')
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
          .borderRadius(LinenRadii.button)
          .backgroundColor(LinenColors.surfaceLow)
          .onClick(() => {
            this.setSheetVisible(false);
          })

        Text(this.creatingFolder ? '创建中...' : '创建文件夹')
          .fontSize(13)
          .fontWeight(FontWeight.Medium)
          .fontColor(LinenColors.onPrimary)
          .textAlign(TextAlign.Center)
          .layoutWeight(1)
          .height(40)
          .borderRadius(LinenRadii.button)
          .backgroundColor(LinenColors.primary)
          .onClick(() => this.runCreateFolder())
      }
      .width('100%')
    }
    .width('100%')
    .padding({ left: 14, right: 14, top: 8, bottom: 26 })
  }

  @Builder
  confirmEmptyTrashSheetContent() {
    Column({ space: 12 }) {
      Text('清空回收站')
        .fontSize(16)
        .fontWeight(FontWeight.Bold)
        .fontColor(LinenColors.onSurface)
        .width('100%')

      Text(`将永久删除当前回收站内的 ${this.store.getFolderEmails('trash').length} 封邮件，此操作不可恢复。`)
        .fontSize(13)
        .lineHeight(20)
        .fontColor(LinenColors.onSurfaceVariant)
        .width('100%')

      Row({ space: 8 }) {
        Text('取消')
          .fontSize(13)
          .fontColor(LinenColors.onSurfaceVariant)
          .textAlign(TextAlign.Center)
          .layoutWeight(1)
          .height(40)
          .borderRadius(LinenRadii.button)
          .backgroundColor(LinenColors.surfaceLow)
          .onClick(() => {
            this.setSheetVisible(false);
          })

        Text('确认清空')
          .fontSize(13)
          .fontWeight(FontWeight.Medium)
          .fontColor(LinenColors.onPrimary)
          .textAlign(TextAlign.Center)
          .layoutWeight(1)
          .height(40)
          .borderRadius(LinenRadii.button)
          .backgroundColor(LinenColors.error)
          .onClick(() => this.runEmptyTrash())
      }
      .width('100%')
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 8, bottom: 26 })
  }

  @Builder
  confirmMarkAllReadSheetContent() {
    Column({ space: 12 }) {
      Text('全部标为已读')
        .fontSize(16)
        .fontWeight(FontWeight.Bold)
        .fontColor(LinenColors.onSurface)
        .width('100%')

      Text(`确认将「${this.store.activeFolderTitle}」全部未读邮件（含云端未读）标为已读？`)
        .fontSize(13)
        .lineHeight(20)
        .fontColor(LinenColors.onSurfaceVariant)
        .width('100%')

      Row({ space: 8 }) {
        Text('取消')
          .fontSize(13)
          .fontColor(LinenColors.onSurfaceVariant)
          .textAlign(TextAlign.Center)
          .layoutWeight(1)
          .height(40)
          .borderRadius(LinenRadii.button)
          .backgroundColor(LinenColors.surfaceLow)
          .onClick(() => {
            this.setSheetVisible(false);
          })

        Text(this.markingAllRead ? '处理中...' : '全部标为已读')
          .fontSize(13)
          .fontWeight(FontWeight.Medium)
          .fontColor(LinenColors.onPrimary)
          .textAlign(TextAlign.Center)
          .layoutWeight(1)
          .height(40)
          .borderRadius(LinenRadii.button)
          .backgroundColor(LinenColors.primary)
          .onClick(() => this.runMarkFolderAllRead())
      }
      .width('100%')
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 8, bottom: 26 })
  }

  @Builder
  batchMoveSheetContent() {
    Scroll() {
      Column({ space: 8 }) {
        Text(`将已选 ${this.selectedEmailCount} 封邮件移至`)
          .fontSize(15)
          .fontWeight(FontWeight.Bold)
          .fontColor(LinenColors.onSurface)
          .width('100%')
          .padding({ bottom: 2 })

        Row({ space: 10 }) {
          LinenIcon({ iconName: 'inbox', iconSize: 18, iconColor: LinenColors.primary })
          Text('收件箱')
            .fontSize(14)
            .fontWeight(FontWeight.Medium)
            .fontColor(LinenColors.onSurface)
            .layoutWeight(1)
        }
        .width('100%')
        .height(44)
        .padding({ left: 10, right: 10 })
        .borderRadius(LinenRadii.button)
        .backgroundColor(LinenColors.surfaceLow)
        .onClick(() => this.runBatchAction('move_folder', 'inbox', '收件箱'))

        if (this.customImapFolders.length > 0) {
          Text('自定义云端文件夹')
            .fontSize(11.5)
            .fontColor(LinenColors.outline)
            .width('100%')
            .padding({ top: 4, left: 4 })

          ForEach(this.customImapFolders, (folderItem: ImapFolderItemDto) => {
            Row({ space: 10 }) {
              LinenIcon({ iconName: 'folder', iconSize: 18, iconColor: LinenColors.onSurfaceVariant })
              Text(folderItem.displayName)
                .fontSize(14)
                .fontColor(LinenColors.onSurface)
                .layoutWeight(1)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
              if (folderItem.emailCount > 0) {
                Text(`${folderItem.emailCount}`)
                  .fontSize(11.5)
                  .fontColor(LinenColors.onSurfaceVariant)
              }
            }
            .width('100%')
            .height(42)
            .padding({ left: 10, right: 10 })
            .borderRadius(LinenRadii.button)
            .backgroundColor(LinenColors.surfaceLow)
            .onClick(() => this.runBatchAction('move_folder', folderItem.folderKey, folderItem.displayName))
          }, (folderItem: ImapFolderItemDto): string => folderItem.id)
        } else {
          Text('暂无其他自定义云端文件夹，可前往文件夹菜单新建')
            .fontSize(12)
            .fontColor(LinenColors.onSurfaceVariant)
            .width('100%')
            .padding({ top: 6, left: 4, bottom: 4 })
        }
      }
      .width('100%')
      .padding({ left: 14, right: 14, top: 8, bottom: 26 })
    }
    .scrollBar(BarState.Off)
    .constraintSize({ maxHeight: '66%' })
    .width('100%')
  }

  @Builder
  batchTagSheetContent() {
    Scroll() {
      Column({ space: 8 }) {
        Text(`为已选 ${this.selectedEmailCount} 封邮件设置标签`)
          .fontSize(15)
          .fontWeight(FontWeight.Bold)
          .fontColor(LinenColors.onSurface)
          .width('100%')
          .padding({ bottom: 2 })

        if (this.store.labels.length > 0) {
          ForEach(this.store.labels, (labelItem: LabelItem) => {
            Row({ space: 10 }) {
              Circle({ width: 10, height: 10 })
                .fill(labelItem.color.length > 0 ? labelItem.color : LinenColors.primary)
              Text(labelItem.labelName)
                .fontSize(14)
                .fontColor(LinenColors.onSurface)
                .layoutWeight(1)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
              if (labelItem.count > 0) {
                Text(`${labelItem.count}`)
                  .fontSize(11.5)
                  .fontColor(LinenColors.onSurfaceVariant)
              }
            }
            .width('100%')
            .height(42)
            .padding({ left: 12, right: 12 })
            .borderRadius(LinenRadii.button)
            .backgroundColor(LinenColors.surfaceLow)
            .onClick(() => this.runBatchAction('set_tag', labelItem.labelName, labelItem.labelName))
          }, (labelItem: LabelItem): string => labelItem.id)
        } else {
          Text('暂无个人标签，可前往「设置 -> 标签管理」创建')
            .fontSize(12)
            .fontColor(LinenColors.onSurfaceVariant)
            .width('100%')
            .padding({ top: 4, bottom: 4 })
        }

        Row({ space: 10 }) {
          LinenIcon({ iconName: 'close', iconSize: 16, iconColor: LinenColors.onSurfaceVariant })
          Text('清除标签')
            .fontSize(13.5)
            .fontWeight(FontWeight.Medium)
            .fontColor(LinenColors.onSurfaceVariant)
            .layoutWeight(1)
        }
        .width('100%')
        .height(42)
        .padding({ left: 12, right: 12 })
        .borderRadius(LinenRadii.button)
        .backgroundColor(LinenColors.surfaceHigh)
        .onClick(() => this.runBatchAction('set_tag', '', ''))
      }
      .width('100%')
      .padding({ left: 14, right: 14, top: 8, bottom: 26 })
    }
    .scrollBar(BarState.Off)
    .constraintSize({ maxHeight: '66%' })
    .width('100%')
  }

  @Builder
  confirmBatchDeleteSheetContent() {
    Column({ space: 12 }) {
      Text('彻底删除已选邮件')
        .fontSize(16)
        .fontWeight(FontWeight.Bold)
        .fontColor(LinenColors.onSurface)
        .width('100%')

      Text(`确认彻底删除已选的 ${this.selectedEmailCount} 封邮件？此操作不可恢复。`)
        .fontSize(13)
        .lineHeight(20)
        .fontColor(LinenColors.onSurfaceVariant)
        .width('100%')

      Row({ space: 8 }) {
        Text('取消')
          .fontSize(13)
          .fontColor(LinenColors.onSurfaceVariant)
          .textAlign(TextAlign.Center)
          .layoutWeight(1)
          .height(40)
          .borderRadius(LinenRadii.button)
          .backgroundColor(LinenColors.surfaceLow)
          .onClick(() => {
            this.setSheetVisible(false);
          })

        Text(this.batchBusy ? '删除中...' : '确认彻底删除')
          .fontSize(13)
          .fontWeight(FontWeight.Medium)
          .fontColor(LinenColors.onPrimary)
          .textAlign(TextAlign.Center)
          .layoutWeight(1)
          .height(40)
          .borderRadius(LinenRadii.button)
          .backgroundColor(LinenColors.error)
          .onClick(() => this.runBatchAction('delete'))
      }
      .width('100%')
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 8, bottom: 26 })
  }

  handleBatchDockTap(actionKey: string): void {
    if (this.batchBusy || this.selectedEmailCount === 0) {
      return;
    }
    if (actionKey === 'mark_read') {
      this.runBatchAction('mark_read');
    } else if (actionKey === 'mark_unread') {
      this.runBatchAction('mark_unread');
    } else if (actionKey === 'move') {
      this.openBatchMoveSheet();
    } else if (actionKey === 'tag') {
      this.openBatchTagSheet();
    } else if (actionKey === 'archive') {
      this.runBatchAction('archive');
    } else if (actionKey === 'delete') {
      if (this.store.activeFolder === 'trash') {
        this.openBatchDeleteConfirm();
      } else {
        this.runBatchAction('delete');
      }
    }
  }

  @Builder
  batchDockButton(btnIcon: string, btnLabel: string, danger: boolean, disabled: boolean, actionKey: string) {
    Column({ space: 3 }) {
      LinenIcon({
        iconName: btnIcon,
        iconSize: 19,
        iconColor: danger ? LinenColors.error : LinenColors.onSurface
      })
      Text(btnLabel)
        .fontSize(10.5)
        .fontWeight(FontWeight.Medium)
        .fontColor(danger ? LinenColors.error : LinenColors.onSurfaceVariant)
        .maxLines(1)
    }
    .layoutWeight(1)
    .height(50)
    .justifyContent(FlexAlign.Center)
    .alignItems(HorizontalAlign.Center)
    .borderRadius(LinenRadii.button)
    .opacity(disabled ? 0.4 : 1)
    .onClick(() => {
      if (!disabled) {
        this.handleBatchDockTap(actionKey);
      }
    })
  }

  @Builder
  floatingBatchActionBar() {
    Column() {
      Row({ space: 2 }) {
        this.batchDockButton(
          'check',
          '已读',
          false,
          this.batchBusy || this.selectedEmailCount === 0,
          'mark_read'
        )
        this.batchDockButton(
          'mail',
          '未读',
          false,
          this.batchBusy || this.selectedEmailCount === 0,
          'mark_unread'
        )
        this.batchDockButton(
          'folder',
          '移动',
          false,
          this.batchBusy || this.selectedEmailCount === 0,
          'move'
        )
        this.batchDockButton(
          'tag',
          '标签',
          false,
          this.batchBusy || this.selectedEmailCount === 0,
          'tag'
        )
        this.batchDockButton(
          'archive',
          '归档',
          false,
          this.batchBusy || this.selectedEmailCount === 0,
          'archive'
        )
        this.batchDockButton(
          'trash',
          this.store.activeFolder === 'trash' ? '彻底删' : '删除',
          true,
          this.batchBusy || this.selectedEmailCount === 0,
          'delete'
        )
      }
      .width('100%')
      .height(60)
      .padding({ left: 6, right: 6 })
      .alignItems(VerticalAlign.Center)
      .borderRadius(LinenRadii.floatingBar)
      .backgroundColor('#E6FFFFFF')
      .backgroundBlurStyle(BlurStyle.Thin)
      .border({ width: 0.5, color: '#73DDC1B3' })
      .shadow({
        radius: 24,
        color: 'rgba(45,34,29,0.10)',
        offsetX: 0,
        offsetY: 8
      })
    }
    .width('100%')
    .padding({ left: 14, right: 14, bottom: this.store.bottomSafeAreaVp + 8 })
  }

  @Builder
  filterSegmentItem(label: string, key: string) {
    Text(label)
      .fontSize(12.5)
      .fontWeight(this.currentFilter === key ? FontWeight.Medium : FontWeight.Normal)
      .fontColor(this.currentFilter === key ? LinenColors.primary : LinenColors.onSurfaceVariant)
      .textAlign(TextAlign.Center)
      .layoutWeight(1)
      .height(28)
      .borderRadius(LinenRadii.segmentThumb)
      .backgroundColor(this.currentFilter === key ? LinenColors.surfaceLowest : Color.Transparent)
      .shadow(this.currentFilter === key
        ? { radius: 4, color: 'rgba(35,25,20,0.08)', offsetX: 0, offsetY: 1 }
        : { radius: 0, color: Color.Transparent, offsetX: 0, offsetY: 0 })
      .onClick(() => {
        this.currentFilter = key;
        this.clearSelection();
        this.showBackToTop = false;
        this.currentFirstVisibleIndex = 0;
      })
  }

  @Builder
  headerBlock() {
    Column({ space: 6 }) {
      // Tier 1: 44vp minimal transparent header bar
      if (this.searchOpen) {
        Row({ space: 8 }) {
          Row({ space: 6 }) {
            LinenIcon({ iconName: 'search', iconSize: 17, iconColor: LinenColors.onSurfaceVariant })
            TextInput({ text: this.searchQuery, placeholder: `搜索${this.store.activeFolderTitle}或全部邮件...` })
              .fontSize(13.5)
              .fontColor(LinenColors.onSurface)
              .placeholderColor(LinenColors.onSurfaceVariant)
              .backgroundColor(Color.Transparent)
              .padding(0)
              .layoutWeight(1)
              .height(36)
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
          .height(38)
          .borderRadius(LinenRadii.button)
          .backgroundColor(LinenColors.surfaceLowest)
          .layoutWeight(1)

          Text('取消')
            .fontSize(13.5)
            .fontWeight(FontWeight.Medium)
            .fontColor(LinenColors.primary)
            .padding({ left: 4, right: 2, top: 8, bottom: 8 })
            .onClick(() => {
              this.searchOpen = false;
              this.searchQuery = '';
            })
        }
        .width('100%')
        .height(44)
        .padding({ left: 14, right: 14 })
      } else {
        Row({ space: 4 }) {
          Row({ space: 6 }) {
            LinenIcon({
              iconName: this.store.folderIcon(this.store.activeFolder),
              iconSize: 20,
              iconColor: LinenColors.primary
            })
            Text(this.store.activeFolderTitle)
              .fontSize(19)
              .fontWeight(FontWeight.Bold)
              .fontColor(LinenColors.onSurface)
              .maxLines(1)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .constraintSize({ maxWidth: 140 })
            LinenIcon({ iconName: 'chevronDown', iconSize: 16, iconColor: LinenColors.onSurfaceVariant })

            if (this.effectiveFolderUnread > 0 && this.store.activeFolder !== 'drafts') {
              Text(`${this.effectiveFolderUnread} 未读`)
                .fontSize(11)
                .fontWeight(FontWeight.Medium)
                .fontColor(LinenColors.primary)
                .padding({ left: 6, right: 6, top: 2, bottom: 2 })
                .borderRadius(LinenRadii.badge)
                .backgroundColor(LinenColors.surfaceLow)
                .margin({ left: 2 })
                .maxLines(1)
            } else {
              Text(`${this.folderTotalCount}`)
                .fontSize(11)
                .fontColor(LinenColors.onSurfaceVariant)
                .padding({ left: 6, right: 6, top: 2, bottom: 2 })
                .borderRadius(LinenRadii.badge)
                .backgroundColor(LinenColors.surfaceLow)
                .margin({ left: 2 })
                .maxLines(1)
            }

            if (this.store.accounts.length > 1 && this.store.activeAccount !== null) {
              Text(this.store.activeAccount.compactLabel)
                .fontSize(10.5)
                .fontColor(LinenColors.onSurfaceVariant)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .constraintSize({ maxWidth: 68 })
                .padding({ left: 6, right: 6, top: 2, bottom: 2 })
                .borderRadius(LinenRadii.badge)
                .backgroundColor(LinenColors.surfaceHigh)
            }
          }
          .layoutWeight(1)
          .height(44)
          .alignItems(VerticalAlign.Center)
          .onClick(() => {
            if (!this.selectionMode) {
              this.handleTitleBarTap();
            }
          })

          if (!this.selectionMode && this.canMarkFolderAllRead) {
            LinenIconButton({
              buttonIcon: 'doneAll',
              buttonSize: 34,
              buttonIconSize: 20,
              buttonColor: this.markingAllRead ? LinenColors.primary : LinenColors.onSurfaceVariant,
              onButtonTap: () => this.openMarkAllReadConfirm()
            })
          }

          if (!this.selectionMode && this.selectableRowCount > 0) {
            LinenIconButton({
              buttonIcon: 'checklist',
              buttonSize: 34,
              buttonIconSize: 20,
              buttonColor: LinenColors.onSurfaceVariant,
              onButtonTap: () => this.enterSelectionMode()
            })
          }

          LinenIconButton({
            buttonIcon: 'search',
            buttonSize: 34,
            buttonIconSize: 20,
            buttonColor: LinenColors.onSurfaceVariant,
            onButtonTap: () => {
              this.clearSelection();
              this.searchOpen = true;
              this.onOpenSearch();
            }
          })
          LinenIconButton({
            buttonIcon: 'sync',
            buttonSize: 34,
            buttonIconSize: 20,
            buttonColor: this.store.syncing ? LinenColors.primary : LinenColors.onSurfaceVariant,
            onButtonTap: () => this.runSync()
          })
        }
        .width('100%')
        .height(44)
        .padding({ left: 14, right: 10 })
      }

      // Tier 2: Selection bar / Search hint / Segmented filter bar
      if (this.selectionMode) {
        Row({ space: 10 }) {
          Row({ space: 6 }) {
            Stack() {
              if (this.allVisibleSelected) {
                LinenIcon({ iconName: 'check', iconSize: 13, iconColor: LinenColors.onPrimary })
              }
            }
            .width(19)
            .height(19)
            .borderRadius(LinenRadii.badge)
            .backgroundColor(this.allVisibleSelected ? LinenColors.primary : LinenColors.surfaceLowest)
            .border({
              width: this.allVisibleSelected ? 0 : 1.5,
              color: this.allVisibleSelected ? Color.Transparent : LinenColors.outlineVariant
            })

            Text('全选')
              .fontSize(12.5)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onSurface)
          }
          .height(30)
          .padding({ left: 8, right: 10 })
          .borderRadius(LinenRadii.chip)
          .backgroundColor(LinenColors.surfaceLow)
          .alignItems(VerticalAlign.Center)
          .onClick(() => this.toggleSelectAllVisible())

          Text(
            this.threadingActive && this.selectedRowKeys.length > 0 && this.selectedRowKeys.length !== this.selectedEmailCount
              ? `已选 ${this.selectedEmailCount} 封 · ${this.selectedRowKeys.length} 组`
              : `已选 ${this.selectedEmailCount} 封`
          )
            .fontSize(12.5)
            .fontWeight(FontWeight.Medium)
            .fontColor(LinenColors.onSurfaceVariant)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)

          Text('取消')
            .fontSize(12.5)
            .fontWeight(FontWeight.Medium)
            .fontColor(LinenColors.primary)
            .height(30)
            .padding({ left: 12, right: 12 })
            .textAlign(TextAlign.Center)
            .borderRadius(LinenRadii.chip)
            .backgroundColor(LinenColors.surfaceLow)
            .onClick(() => this.clearSelection())
        }
        .width('100%')
        .height(36)
        .padding({ left: 14, right: 14 })
        .alignItems(VerticalAlign.Center)
      } else if (this.searchOpen) {
        Row() {
          Text(this.searchQuery.trim().length > 0
            ? `搜索结果 · 找到 ${this.visibleEmails.length} 封相关邮件`
            : '支持搜索发件人、主题、正文与附件名')
            .fontSize(12)
            .fontColor(LinenColors.onSurfaceVariant)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        .width('100%')
        .height(34)
        .padding({ left: 16, right: 14 })
        .alignItems(VerticalAlign.Center)
      } else {
        Row({ space: 8 }) {
          Row({ space: 2 }) {
            this.filterSegmentItem('全部', 'all')
            this.filterSegmentItem('未读', 'unread')
            this.filterSegmentItem('星标', 'starred')
            if (this.store.activeFolder === 'inbox') {
              this.filterSegmentItem('附件', 'attachment')
            }
          }
          .layoutWeight(1)
          .height(34)
          .padding(3)
          .borderRadius(LinenRadii.segmentTrack)
          .backgroundColor('#F5E5DD')
          .alignItems(VerticalAlign.Center)

          if (this.store.activeFolder === 'trash' && this.store.getFolderEmails('trash').length > 0) {
            Row({ space: 4 }) {
              LinenIcon({ iconName: 'trash', iconSize: 13, iconColor: LinenColors.error })
              Text('清空')
                .fontSize(12)
                .fontWeight(FontWeight.Medium)
                .fontColor(LinenColors.error)
            }
            .height(30)
            .padding({ left: 10, right: 10 })
            .borderRadius(LinenRadii.chip)
            .backgroundColor('#FDECEC')
            .onClick(() => this.openEmptyTrashConfirm())
          } else if (this.store.accounts.length > 1) {
            Row({ space: 4 }) {
              Text(this.accountPillText)
                .fontSize(12)
                .fontColor(LinenColors.onSurfaceVariant)
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .constraintSize({ maxWidth: 80 })
              Column({ space: 0 }) {
                LinenIcon({ iconName: 'chevronUp', iconSize: 10, iconColor: LinenColors.onSurfaceVariant })
                LinenIcon({ iconName: 'chevronDown', iconSize: 10, iconColor: LinenColors.onSurfaceVariant })
              }
            }
            .height(30)
            .padding({ left: 10, right: 8 })
            .borderRadius(LinenRadii.chip)
            .backgroundColor(LinenColors.surfaceLow)
            .onClick(() => this.openWorkspaceSheet())
          }
        }
        .width('100%')
        .height(36)
        .padding({ left: 14, right: 14 })
        .alignItems(VerticalAlign.Center)
      }
    }
    .width('100%')
    .padding({ top: this.store.topSafeAreaVp + 4, bottom: 4 })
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
          List({ space: 4, scroller: this.mailListScroller }) {
            if (this.threadingActive) {
              ForEach(this.visibleThreads, (thread: EmailThreadGroup, index: number) => {
                ListItem() {
                  EmailListRow({
                    rowEmail: thread.displayMessage,
                    rowElevated: index === 0 && thread.hasUnread,
                    threadCount: thread.messageCount,
                    threadParticipantSummary: thread.participantSummary,
                    threadSubject: thread.subject,
                    threadUnread: thread.hasUnread,
                    threadHasAttachment: thread.hasAttachment,
                    selectionMode: this.selectionMode,
                    rowSelected: this.isRowSelected(thread.threadId),
                    onRowTap: (_emailId: string) => {
                      if (this.selectionMode) {
                        this.toggleRowSelection(thread.threadId);
                      } else {
                        this.handleThreadTap(thread);
                      }
                    },
                    onRowMore: (_emailId: string) => {
                      this.openActionSheet(thread.latestMessage);
                    }
                  })
                }
                .gesture(
                  LongPressGesture({ repeat: false, duration: 480 })
                    .onAction(() => {
                      if (!this.selectionMode) {
                        this.enterSelectionMode(thread.threadId);
                      }
                    })
                )
                .swipeAction({
                  end: this.selectionMode ? undefined : {
                    builder: () => {
                      this.swipeReadBuilder(thread.latestMessage)
                    }
                  }
                })
              }, (thread: EmailThreadGroup): string =>
                `${thread.threadId}-${thread.messageCount}-${thread.unreadCount}-${thread.latestMessage.id}-${thread.displayMessage.id}`)
            } else {
              ForEach(this.visibleEmails, (email: EmailItem, index: number) => {
                ListItem() {
                  EmailListRow({
                    rowEmail: email,
                    rowElevated: index === 0 && email.unread,
                    selectionMode: this.selectionMode,
                    rowSelected: this.isRowSelected(email.id),
                    onRowTap: (emailId: string) => {
                      if (this.selectionMode) {
                        this.toggleRowSelection(emailId);
                      } else {
                        const target = this.store.getEmailById(emailId);
                        if (target !== null) {
                          this.handleRowTap(target);
                        }
                      }
                    },
                    onRowMore: (emailId: string) => {
                      const target = this.store.getEmailById(emailId);
                      if (target !== null) {
                        this.openActionSheet(target);
                      }
                    }
                  })
                }
                .gesture(
                  LongPressGesture({ repeat: false, duration: 480 })
                    .onAction(() => {
                      if (!this.selectionMode) {
                        this.enterSelectionMode(email.id);
                      }
                    })
                )
                .swipeAction({
                  end: this.selectionMode ? undefined : {
                    builder: () => {
                      this.swipeReadBuilder(email)
                    }
                  }
                })
              }, (email: EmailItem): string => email.id)
            }

            ListItem() {
              if (!this.searchOpen && this.currentFilter === 'all' &&
                this.store.canLoadOlderFor(this.store.activeFolder)) {
                Column() {
                  if (this.store.loadingAllOlder) {
                    Column({ space: 8 }) {
                      Row({ space: 6 }) {
                        LinenIcon({
                          iconName: 'sync',
                          iconSize: 15,
                          iconColor: LinenColors.primary
                        })
                        Text(
                          this.store.loadAllRemaining > 0
                            ? `正在极速加载历史… 已新增 +${this.store.loadAllFetched} 封（剩余约 ${this.store.loadAllRemaining} 封）`
                            : `正在极速加载历史… 已新增 +${this.store.loadAllFetched} 封`
                        )
                          .fontSize(12.5)
                          .fontWeight(FontWeight.Medium)
                          .fontColor(LinenColors.onSurface)
                          .maxLines(1)
                          .textOverflow({ overflow: TextOverflow.Ellipsis })
                          .layoutWeight(1)
                      }
                      .width('100%')
                      .alignItems(VerticalAlign.Center)

                      Text('停止加载')
                        .fontSize(13)
                        .fontWeight(FontWeight.Medium)
                        .fontColor(LinenColors.error)
                        .textAlign(TextAlign.Center)
                        .width('100%')
                        .height(38)
                        .borderRadius(LinenRadii.button)
                        .backgroundColor('#FDECEC')
                        .onClick(() => this.runStopLoadAllOlder())
                    }
                    .width('100%')
                    .padding(10)
                    .borderRadius(LinenRadii.button)
                    .backgroundColor(LinenColors.surfaceLow)
                    .border({ width: 0.5, color: LinenColors.outlineVariant })
                  } else if (this.store.hasMoreOlderFor(this.store.activeFolder, this.store.activeAccountId)) {
                    Row({ space: 8 }) {
                      Row({ space: 5 }) {
                        LinenIcon({
                          iconName: 'sync',
                          iconSize: 15,
                          iconColor: this.store.loadingOlder ? LinenColors.primary : LinenColors.onSurfaceVariant
                        })
                        Text(this.store.loadingOlder ? '极速加载中...' : '加载更多（100 封）')
                          .fontSize(13)
                          .fontWeight(FontWeight.Medium)
                          .fontColor(this.store.loadingOlder ? LinenColors.primary : LinenColors.onSurfaceVariant)
                          .maxLines(1)
                          .textOverflow({ overflow: TextOverflow.Ellipsis })
                      }
                      .layoutWeight(1)
                      .height(42)
                      .padding({ left: 10, right: 10 })
                      .justifyContent(FlexAlign.Center)
                      .alignItems(VerticalAlign.Center)
                      .borderRadius(LinenRadii.button)
                      .backgroundColor(LinenColors.surfaceLow)
                      .opacity(this.store.loadingOlder || this.store.syncing ? 0.65 : 1)
                      .onClick(() => this.runLoadOlder())

                      Row({ space: 4 }) {
                        LinenIcon({
                          iconName: 'download',
                          iconSize: 15,
                          iconColor: LinenColors.primary
                        })
                        Text(
                          this.store.remainingOlderFor(this.store.activeFolder, this.store.activeAccountId) > 0
                            ? `加载全部 (${this.store.remainingOlderFor(this.store.activeFolder, this.store.activeAccountId)})`
                            : '加载全部'
                        )
                          .fontSize(13)
                          .fontWeight(FontWeight.Medium)
                          .fontColor(LinenColors.primary)
                          .maxLines(1)
                      }
                      .height(42)
                      .padding({ left: 14, right: 14 })
                      .justifyContent(FlexAlign.Center)
                      .alignItems(VerticalAlign.Center)
                      .borderRadius(LinenRadii.button)
                      .backgroundColor('#FFF1EB')
                      .border({ width: 0.8, color: '#33903F00' })
                      .opacity(this.store.loadingOlder || this.store.syncing ? 0.65 : 1)
                      .onClick(() => this.runLoadAllOlder())
                    }
                    .width('100%')
                  } else {
                    Text('已加载全部历史邮件')
                      .fontSize(12)
                      .fontColor(LinenColors.outline)
                      .width('100%')
                      .textAlign(TextAlign.Center)
                      .padding({ top: 4 })
                  }
                }
                .width('100%')
                .padding({ top: 12, bottom: this.store.bottomSafeAreaVp + 104, left: 4, right: 4 })
              } else {
                Text('已加载全部历史邮件')
                  .fontSize(12)
                  .fontColor(LinenColors.outline)
                  .width('100%')
                  .textAlign(TextAlign.Center)
                  .padding({ top: 16, bottom: this.store.bottomSafeAreaVp + 104 })
              }
            }
          }
          .width('100%')
          .layoutWeight(1)
          .padding({ left: 10, right: 10, top: 2 })
          .scrollBar(BarState.Off)
          .edgeEffect(EdgeEffect.Spring)
          .onScrollIndex((firstIndex: number) => {
            this.currentFirstVisibleIndex = firstIndex;
            this.showBackToTop = firstIndex >= 6;
          })
        }
      }
      .width('100%')
      .height('100%')

      // Floating Back-to-Top Button (42x42 12vp rounded-square floating 12vp above Compose FAB)
      if (this.showBackToTop && !this.searchOpen && !this.sheetOpen && !this.selectionMode) {
        Stack() {
          LinenIcon({ iconName: 'arrowUp', iconSize: 19, iconColor: LinenColors.onSurface })
        }
        .width(42)
        .height(42)
        .borderRadius(LinenRadii.button)
        .backgroundColor('#E6FFFFFF')
        .backgroundBlurStyle(BlurStyle.Thin)
        .border({ width: 0.5, color: LinenColors.outlineVariant })
        .shadow({
          radius: 14,
          color: 'rgba(35,25,20,0.12)',
          offsetX: 0,
          offsetY: 4
        })
        .margin({ right: 20, bottom: this.store.bottomSafeAreaVp + 142 })
        .onClick(() => this.scrollToListTop())
      }

      // Floating Compose FAB (50x50 16vp rounded-square floating above Bottom Dock)
      if (!this.searchOpen && !this.sheetOpen && !this.selectionMode) {
        Stack() {
          LinenIcon({ iconName: 'compose', iconSize: 22, iconColor: LinenColors.onPrimary })
        }
        .width(50)
        .height(50)
        .borderRadius(LinenRadii.fab)
        .backgroundColor(LinenColors.primary)
        .shadow({
          radius: 18,
          color: 'rgba(144,63,0,0.28)',
          offsetX: 0,
          offsetY: 6
        })
        .margin({ right: 16, bottom: this.store.bottomSafeAreaVp + 80 })
        .onClick(() => this.onOpenCompose())
      }

      // Floating Batch Action Island (replaces Bottom Dock & Compose FAB during multi-select)
      if (this.selectionMode && !this.sheetOpen) {
        this.floatingBatchActionBar()
      }

      if (this.sheetOpen) {
        Column() {
          Blank()
            .width('100%')
            .layoutWeight(1)
            .backgroundColor('rgba(35,25,20,0.38)')
            .onClick(() => {
              this.setSheetVisible(false);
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

            if (this.sheetMode === 'workspace') {
              this.workspaceSheetContent()
            } else if (this.sheetMode === 'newFolder') {
              this.newFolderSheetContent()
            } else if (this.sheetMode === 'confirmEmptyTrash') {
              this.confirmEmptyTrashSheetContent()
            } else if (this.sheetMode === 'confirmMarkAllRead') {
              this.confirmMarkAllReadSheetContent()
            } else if (this.sheetMode === 'batchMove') {
              this.batchMoveSheetContent()
            } else if (this.sheetMode === 'batchTag') {
              this.batchTagSheetContent()
            } else if (this.sheetMode === 'confirmBatchDelete') {
              this.confirmBatchDeleteSheetContent()
            } else {
              this.actionSheetContent()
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
    .borderRadius(16)
    .onClick(() => {
      this.store.setUnread(email.id, !email.unread);
    })
  }
}
