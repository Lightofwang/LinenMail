import { LinenColors, LinenRadii } from '../theme/LinenTheme';
import { LinenIcon } from '../common/LinenIcon';
import { LinenStore } from '../store/LinenStore';
import { InboxView } from '../view/InboxView';
import { EmailDetailView } from '../view/EmailDetailView';
import { ComposeView } from '../view/ComposeView';
import { DraftsView } from '../view/DraftsView';
import { ContactsView } from '../view/ContactsView';
import { ContactDetailView } from '../view/ContactDetailView';
import { SystemSettingsView } from '../view/SystemSettingsView';
import { AccountView } from '../view/AccountView';
import { OnboardingView } from '../view/OnboardingView';

@Entry
@ComponentV2
struct Index {
  private store: LinenStore = LinenStore.shared();
  private tabsController: TabsController = new TabsController();
  @Local navStack: NavPathStack = new NavPathStack();
  @Local activeTab: number = 0;
  @Local detailEmailId: string = '';
  @Local detailContactId: string = '';
  private inboxBackHandler: (() => boolean) | null = null;
  private settingsBackHandler: (() => boolean) | null = null;
  private accountBackHandler: (() => boolean) | null = null;

  onBackPress(): boolean {
    if (this.navStack.size() > 0) {
      return false;
    }
    if (this.activeTab === 0 && this.inboxBackHandler !== null) {
      return this.inboxBackHandler();
    }
    if (this.activeTab === 2 && this.settingsBackHandler !== null) {
      return this.settingsBackHandler();
    }
    if (this.activeTab === 3 && this.accountBackHandler !== null) {
      return this.accountBackHandler();
    }
    return false;
  }

  switchTab(tabIndex: number): void {
    if (tabIndex !== this.activeTab || (tabIndex !== 2 && tabIndex !== 3)) {
      this.store.setHideBottomDock(false);
    }
    this.activeTab = tabIndex;
    this.tabsController.changeIndex(tabIndex);
  }

  openEmailDetail(emailId: string): void {
    this.detailEmailId = emailId;
    this.navStack.pushPathByName('emailDetail', '');
  }

  openContactDetail(contactId: string): void {
    this.detailContactId = contactId;
    this.navStack.pushPathByName('contactDetail', '');
  }

  openComposeNew(): void {
    this.store.prepareNewCompose();
    this.navStack.pushPathByName('compose', '');
  }

  openComposeTo(emailAddress: string): void {
    this.store.prepareNewCompose();
    this.store.composePrefill.recipients = [emailAddress];
    this.navStack.pushPathByName('compose', '');
  }

  openReply(emailId: string, draftBody: string = ''): void {
    const email = this.store.getEmailById(emailId);
    if (email !== null) {
      this.store.prepareReply(email, draftBody);
      this.navStack.pushPathByName('compose', '');
    }
  }

  openReplyAll(emailId: string, draftBody: string = ''): void {
    const email = this.store.getEmailById(emailId);
    if (email !== null) {
      this.store.prepareReplyAll(email, draftBody);
      this.navStack.pushPathByName('compose', '');
    }
  }

  openForward(emailId: string): void {
    const email = this.store.getEmailById(emailId);
    if (email !== null) {
      this.store.prepareForward(email);
      this.navStack.pushPathByName('compose', '');
    }
  }

  openDrafts(): void {
    this.navStack.pushPathByName('drafts', '');
  }

  openOnboarding(): void {
    this.navStack.pushPathByName('onboarding', '');
  }

  @Builder
  dockItem(tabIndex: number, tabLabel: string, tabIcon: string, tabFilledIcon: string) {
    Column({ space: 2 }) {
      Stack() {
        LinenIcon({
          iconName: tabIndex === this.activeTab ? tabFilledIcon : tabIcon,
          iconSize: 21,
          iconColor: tabIndex === this.activeTab ? LinenColors.primary : LinenColors.onSurfaceVariant
        })
        if (tabIndex === 0 && this.store.unreadCount > 0) {
          Text(this.store.unreadCount > 99 ? '99+' : String(this.store.unreadCount))
            .fontSize(9.5)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onPrimary)
            .textAlign(TextAlign.Center)
            .constraintSize({ minWidth: 16, minHeight: 15 })
            .padding({ left: 4, right: 4, top: 1, bottom: 1 })
            .borderRadius(LinenRadii.badge)
            .backgroundColor(LinenColors.primary)
            .offset({ x: 13, y: -8 })
        }
      }
      .width(28)
      .height(22)

      Text(tabLabel)
        .fontSize(10.5)
        .fontWeight(tabIndex === this.activeTab ? FontWeight.Medium : FontWeight.Normal)
        .fontColor(tabIndex === this.activeTab ? LinenColors.primary : LinenColors.onSurfaceVariant)
        .maxLines(1)
    }
    .layoutWeight(1)
    .height(48)
    .justifyContent(FlexAlign.Center)
    .borderRadius(LinenRadii.dockActive)
    .backgroundColor(tabIndex === this.activeTab ? LinenColors.surfaceLow : Color.Transparent)
    .onClick(() => {
      this.switchTab(tabIndex);
    })
  }

  @Builder
  floatingBottomDock() {
    Column() {
      Row({ space: 4 }) {
        this.dockItem(0, '邮件', 'mail', 'mailFilled')
        this.dockItem(1, '联系人', 'group', 'groupFilled')
        this.dockItem(2, '设置', 'sliders', 'slidersFilled')
        this.dockItem(3, '账户', 'account', 'accountFilled')
      }
      .width('100%')
      .height(60)
      .padding({ left: 6, right: 6 })
      .alignItems(VerticalAlign.Center)
      .borderRadius(LinenRadii.dock)
      .backgroundColor('#E6FFFFFF')
      .backgroundBlurStyle(BlurStyle.Thin)
      .border({ width: 0.5, color: '#73DDC1B3' })
      .shadow({
        radius: 24,
        color: 'rgba(45,34,29,0.08)',
        offsetX: 0,
        offsetY: 8
      })
    }
    .width('100%')
    .padding({ left: 16, right: 16, bottom: this.store.bottomSafeAreaVp + 8 })
    .hitTestBehavior(HitTestMode.Transparent)
  }

  @Builder
  pageMap(name: string) {
    if (name === 'emailDetail') {
      EmailDetailView({
        detailEmailId: this.detailEmailId,
        onClose: () => {
          this.navStack.pop();
        },
        onReply: (emailId: string, draftBody: string) => this.openReply(emailId, draftBody),
        onReplyAll: (emailId: string, draftBody: string) => this.openReplyAll(emailId, draftBody),
        onForward: (emailId: string) => this.openForward(emailId)
      })
    } else if (name === 'compose') {
      ComposeView({
        onClose: () => {
          this.navStack.pop();
        }
      })
    } else if (name === 'drafts') {
      DraftsView({
        onClose: () => {
          this.navStack.pop();
        },
        onResumeDraft: (draftId: string) => {
          const draft = this.store.getDraftById(draftId);
          if (draft !== null) {
            this.store.prepareDraft(draft);
            this.navStack.pushPathByName('compose', '');
          }
        },
        onOpenCompose: () => this.openComposeNew()
      })
    } else if (name === 'contactDetail') {
      ContactDetailView({
        detailContactId: this.detailContactId,
        onClose: () => {
          this.navStack.pop();
        },
        onComposeTo: (emailAddress: string) => this.openComposeTo(emailAddress),
        onOpenEmail: (emailId: string) => this.openEmailDetail(emailId)
      })
    } else if (name === 'onboarding') {
      OnboardingView({
        onClose: () => {
          this.navStack.pop();
        }
      })
    }
  }

  @Builder
  bootstrapLoadingView() {
    Column({ space: 14 }) {
      Image($r('app.media.startIcon'))
        .width(68)
        .height(68)
        .borderRadius(16)
        .objectFit(ImageFit.Cover)

      Text('素笺 LinenMail')
        .fontSize(20)
        .fontWeight(FontWeight.Bold)
        .fontColor(LinenColors.onSurface)

      Text('正在启动素笺本地加密内核...')
        .fontSize(13)
        .fontColor(LinenColors.onSurfaceVariant)
    }
    .width('100%')
    .height('100%')
    .justifyContent(FlexAlign.Center)
    .backgroundColor(LinenColors.background)
  }

  @Builder
  bootstrapErrorView() {
    Column({ space: 12 }) {
      Stack() {
        LinenIcon({ iconName: 'shield', iconSize: 28, iconColor: LinenColors.error })
      }
      .width(60)
      .height(60)
      .borderRadius(18)
      .backgroundColor(LinenColors.surfaceLow)

      Text('本地加密内核初始化失败')
        .fontSize(18)
        .fontWeight(FontWeight.Bold)
        .fontColor(LinenColors.onSurface)

      Text(this.store.lastError.length > 0 ? this.store.lastError : '请检查应用沙盒存储空间后重试')
        .fontSize(12.5)
        .lineHeight(19)
        .fontColor(LinenColors.onSurfaceVariant)
        .textAlign(TextAlign.Center)
        .padding({ left: 28, right: 28 })

      Row({ space: 6 }) {
        LinenIcon({ iconName: 'sync', iconSize: 15, iconColor: LinenColors.onPrimary })
        Text('重试初始化')
          .fontSize(13.5)
          .fontWeight(FontWeight.Medium)
          .fontColor(LinenColors.onPrimary)
      }
      .height(42)
      .padding({ left: 22, right: 24 })
      .borderRadius(LinenRadii.button)
      .backgroundColor(LinenColors.primary)
      .margin({ top: 6 })
      .onClick(() => {
        this.store.retryBootstrapNative();
      })
    }
    .width('100%')
    .height('100%')
    .justifyContent(FlexAlign.Center)
    .backgroundColor(LinenColors.background)
  }

  build() {
    Stack() {
      if (this.store.bootstrapping) {
        this.bootstrapLoadingView()
      } else if (this.store.bootstrapFailed) {
        this.bootstrapErrorView()
      } else {
        Navigation(this.navStack) {
          Stack({ alignContent: Alignment.Bottom }) {
            Tabs({ index: this.activeTab, controller: this.tabsController }) {
              TabContent() {
                InboxView({
                  onOpenEmail: (emailId: string) => this.openEmailDetail(emailId),
                  onOpenCompose: () => this.openComposeNew(),
                  onOpenDrafts: () => this.openDrafts(),
                  onOpenAccounts: () => {
                    this.switchTab(3);
                  },
                  onRegisterBackHandler: (handler: () => boolean) => {
                    this.inboxBackHandler = handler;
                  }
                })
              }

              TabContent() {
                ContactsView({
                  onOpenContact: (contactId: string) => this.openContactDetail(contactId),
                  onComposeTo: (emailAddress: string) => this.openComposeTo(emailAddress)
                })
              }

              TabContent() {
                SystemSettingsView({
                  onOpenAccountPage: () => {
                    this.switchTab(3);
                  },
                  onRegisterBackHandler: (handler: () => boolean) => {
                    this.settingsBackHandler = handler;
                  }
                })
              }

              TabContent() {
                AccountView({
                  onOpenOnboarding: () => this.openOnboarding(),
                  onOpenSystemSettings: () => {
                    this.switchTab(2);
                  },
                  onOpenContacts: () => {
                    this.switchTab(1);
                  },
                  onRegisterBackHandler: (handler: () => boolean) => {
                    this.accountBackHandler = handler;
                  }
                })
              }
            }
            .barHeight(0)
            .animationDuration(180)
            .scrollable(false)
            .onChange((index: number) => {
              this.activeTab = index;
            })
            .width('100%')
            .height('100%')

            if (!this.store.hideBottomDock) {
              Column()
                .width('100%')
                .height(this.store.bottomSafeAreaVp + 88)
                .hitTestBehavior(HitTestMode.None)
                .linearGradient({
                  direction: GradientDirection.Bottom,
                  colors: [['#00FFF8F6', 0.0], ['#D9FFF8F6', 0.58], ['#FFFFF8F6', 1.0]]
                })

              this.floatingBottomDock()
            }
          }
          .width('100%')
          .height('100%')
        }
        .hideTitleBar(true)
        .hideToolBar(true)
        .mode(NavigationMode.Stack)
        .navDestination(this.pageMap)
        .width('100%')
        .height('100%')
        .backgroundColor(LinenColors.background)
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor(LinenColors.background)
  }
}


