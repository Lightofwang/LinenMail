import { LinenColors } from '../theme/LinenTheme';
import { LinenIcon } from '../common/LinenIcon';
import { LinenAvatar } from '../common/LinenWidgets';
import { AccountItem } from '../model/LinenModels';
import { LinenStore } from '../store/LinenStore';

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

  aboutToAppear(): void {
    this.signatureDraft = this.store.profile.signature;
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
    this.getUIContext().getPromptAction().showToast({ message: message, duration: 1600 });
  }

  jumpTo(index: number): void {
    const navIds: string[] = ['accounts', 'contacts', 'signature', 'security'];
    this.activeNav = navIds[index];
    const offset = this.sectionOffsets[index];
    this.scroller.scrollTo({ xOffset: 0, yOffset: offset > 8 ? offset - 8 : 0 });
  }

  deleteAccount(accountId: string): void {
    const next: AccountItem[] = [];
    for (let i = 0; i < this.store.accounts.length; i++) {
      if (this.store.accounts[i].id !== accountId) {
        next.push(this.store.accounts[i]);
      }
    }
    this.store.accounts = next;
    this.petShowToast('已移除该邮箱账户');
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
    .onClick(onTap)
  }

  @Builder
  navRow(index: number, iconName: string, label: string) {
    Row({ space: 10 }) {
      LinenIcon({
        iconName: iconName,
        iconSize: 18,
        iconColor: this.activeNav === label ? LinenColors.primary : LinenColors.onSurfaceVariant
      })
      Text(label)
        .fontSize(13)
        .fontColor(this.activeNav === label ? LinenColors.primary : LinenColors.onSurface)
        .layoutWeight(1)
      LinenIcon({ iconName: 'chevronRight', iconSize: 15, iconColor: LinenColors.outline })
    }
    .width('100%')
    .height(38)
    .padding({ left: 8, right: 6 })
    .borderRadius(9)
    .backgroundColor(this.activeNav === label ? LinenColors.surfaceLow : Color.Transparent)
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
          .onClick(() => this.deleteAccount(account.id))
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

  build() {
    Column() {
      Row({ space: 8 }) {
        LinenIcon({ iconName: 'account', iconSize: 20, iconColor: LinenColors.primary })
        Text('账户与管理')
          .fontSize(19)
          .fontWeight(FontWeight.Bold)
          .fontColor(LinenColors.onSurface)
          .layoutWeight(1)
        LinenIcon({ iconName: 'check', iconSize: 15, iconColor: LinenColors.secondary })
        Text('更改自动生效')
          .fontSize(11)
          .fontColor(LinenColors.secondary)
      }
      .width('100%')
      .padding({ left: 16, right: 16, top: 8, bottom: 8 })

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
            .onClick(() => this.petShowToast('编辑个人资料 · 阶段二接入表单'))
          }
          .width('100%')
          .padding({ top: 16, bottom: 16 })
          .borderRadius(14)
          .backgroundColor(LinenColors.surfaceLowest)

          Column({ space: 2 }) {
            this.navRow(0, 'mail', '关联邮箱账户')
            this.navRow(1, 'group', '通讯录同步与导入')
            this.navRow(2, 'pencil', '默认邮件签名')
            this.navRow(3, 'shield', '安全与设备管理')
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
              this.pillButton('添加关联邮箱', 'plus', false, () => {
                this.petShowToast('添加关联邮箱 · 阶段二接入表单');
              })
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
          .onAreaChange((oldArea: Area, newArea: Area) => {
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
              this.pillButton('同步企业通讯录', 'sync', true, () => {
                this.petShowToast('同步企业通讯录 · 阶段二接入 CardDAV');
              })
              Row() {
              }
              .width(8)
              .height(8)
              this.pillButton('导入 VCF / CSV', 'upload', false, () => {
                this.petShowToast('导入 VCF / CSV · 阶段二接入文件选择');
              })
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
          .onAreaChange((oldArea: Area, newArea: Area) => {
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
          }
          .width('100%')
          .padding(14)
          .borderRadius(14)
          .backgroundColor(LinenColors.surfaceLowest)
          .alignItems(HorizontalAlign.Start)
          .onAreaChange((oldArea: Area, newArea: Area) => {
            this.sectionOffsets[2] = Number(newArea.position.y);
          })

          Column({ space: 10 }) {
            this.sectionTitle('安全与设备管理', '')
            this.footnote('运行环境：素笺 HarmonyOS 客户端（本地加密存储）')
            Divider().strokeWidth(0.5).color(LinenColors.outlineVariant).opacity(0.6)

            Column({ space: 8 }) {
              Row({ space: 6 }) {
                LinenIcon({ iconName: 'lock', iconSize: 16, iconColor: LinenColors.onSurface })
                Text('配置一键加密备份与恢复')
                  .fontSize(13.5)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onSurface)
              }
              this.footnote('一键加密导出所有邮箱账号与授权码、AI 模型与 API Key、CardDAV 通讯录配置、标签、筛选规则、联系人与偏好设置，跨设备换机时可一键迁移恢复。不包含历史邮件正文与附件。')
              Flex({ wrap: FlexWrap.Wrap }) {
                this.pillButton('导出加密备份', 'download', true, () => {
                  this.petShowToast('导出加密备份 · 阶段二接入');
                })
                Row() {
                }
                .width(8)
                .height(8)
                this.pillButton('从备份恢复配置', 'upload', false, () => {
                  this.petShowToast('从备份恢复配置 · 阶段二接入');
                })
              }
              .width('100%')
            }
            .width('100%')
            .padding(11)
            .borderRadius(12)
            .backgroundColor(LinenColors.surfaceLow)
            .alignItems(HorizontalAlign.Start)

            this.footnote('隐私保护说明：你的邮箱授权码、API Key 与 CardDAV 凭据仅在本地加密存储，零云端中转；导出备份时由你自定义的独立口令二次加密。')
          }
          .width('100%')
          .padding(14)
          .borderRadius(14)
          .backgroundColor(LinenColors.surfaceLowest)
          .alignItems(HorizontalAlign.Start)
          .onAreaChange((oldArea: Area, newArea: Area) => {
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
    .backgroundColor(LinenColors.background)
  }
}


