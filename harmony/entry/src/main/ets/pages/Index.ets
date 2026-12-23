import { LinenColors } from '../theme/LinenTheme';
import { LinenIcon } from '../common/LinenIcon';
import { LinenBadge } from '../common/LinenWidgets';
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

interface LinenTabSpec {
  tabIndex: number;
  tabLabel: string;
  tabIcon: string;
  tabFilledIcon: string;
  tabBadge: number;
}

@Entry
@ComponentV2
struct Index {
  private store: LinenStore = LinenStore.shared();
  @Local navStack: NavPathStack = new NavPathStack();
  @Local activeTab: number = 0;
  @Local detailEmailId: string = '';
  @Local detailContactId: string = '';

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
  tabItem($$: LinenTabSpec) {
    Column({ space: 3 }) {
      Stack() {
        LinenIcon({
          iconName: $$.tabIndex === this.activeTab ? $$.tabFilledIcon : $$.tabIcon,
          iconSize: 23,
          iconColor: $$.tabIndex === this.activeTab ? LinenColors.primary : LinenColors.onSurfaceVariant
        })
        if ($$.tabBadge > 0) {
          Column() {
            LinenBadge({ badgeCount: $$.tabBadge })
          }
          .offset({ x: 13, y: -9 })
        }
      }
      .width(28)
      .height(24)

      Text($$.tabLabel)
        .fontSize(11)
        .fontWeight($$.tabIndex === this.activeTab ? FontWeight.Medium : FontWeight.Normal)
        .fontColor($$.tabIndex === this.activeTab ? LinenColors.primary : LinenColors.onSurfaceVariant)
    }
    .width('100%')
    .height(56)
    .justifyContent(FlexAlign.Center)
    .border({
      width: { top: 0.5 },
      color: '#8CDDC1B3'
    })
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
      .borderRadius(21)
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
          Tabs({ barPosition: BarPosition.End, index: this.activeTab }) {
            TabContent() {
              InboxView({
                onOpenEmail: (emailId: string) => this.openEmailDetail(emailId),
                onOpenCompose: () => this.openComposeNew(),
                onOpenDrafts: () => this.openDrafts(),
                onOpenAccounts: () => {
                  this.activeTab = 3;
                }
              })
            }
            .tabBar(this.tabItem({
              tabIndex: 0,
              tabLabel: '邮件',
              tabIcon: 'mail',
              tabFilledIcon: 'mailFilled',
              tabBadge: this.store.unreadCount
            }))

            TabContent() {
              ContactsView({
                onOpenContact: (contactId: string) => this.openContactDetail(contactId),
                onComposeTo: (emailAddress: string) => this.openComposeTo(emailAddress)
              })
            }
            .tabBar(this.tabItem({
              tabIndex: 1,
              tabLabel: '联系人',
              tabIcon: 'group',
              tabFilledIcon: 'groupFilled',
              tabBadge: 0
            }))

            TabContent() {
              SystemSettingsView({
                onOpenAccountPage: () => {
                  this.activeTab = 3;
                }
              })
            }
            .tabBar(this.tabItem({
              tabIndex: 2,
              tabLabel: '设置',
              tabIcon: 'sliders',
              tabFilledIcon: 'slidersFilled',
              tabBadge: 0
            }))

            TabContent() {
              AccountView({
                onOpenOnboarding: () => this.openOnboarding(),
                onOpenSystemSettings: () => {
                  this.activeTab = 2;
                },
                onOpenContacts: () => {
                  this.activeTab = 1;
                }
              })
            }
            .tabBar(this.tabItem({
              tabIndex: 3,
              tabLabel: '账户',
              tabIcon: 'account',
              tabFilledIcon: 'accountFilled',
              tabBadge: 0
            }))
          }
          .barHeight(56)
          .barBackgroundColor('#FFFBF9')
          .animationDuration(180)
          .scrollable(true)
          .onChange((index: number) => {
            this.activeTab = index;
          })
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


