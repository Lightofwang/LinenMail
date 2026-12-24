import { LinenColors, LinenRadii } from '../theme/LinenTheme';
import { LinenIcon } from '../common/LinenIcon';
import { LinenAvatar } from '../common/LinenWidgets';
import { ContactItem } from '../model/LinenModels';
import { LinenStore } from '../store/LinenStore';

@ComponentV2
export struct ContactsView {
  private store: LinenStore = LinenStore.shared();
  @Local query: string = '';
  @Local searching: boolean = false;
  @Local filterKey: string = 'all';
  @Event onOpenContact: (contactId: string) => void = () => {
  };
  @Event onComposeTo: (emailAddress: string) => void = () => {
  };

  matchesQuery(item: ContactItem): boolean {
    const term = this.query.trim().toLowerCase();
    if (term.length === 0) {
      return true;
    }
    return item.name.toLowerCase().indexOf(term) >= 0
      || item.emailAddress.toLowerCase().indexOf(term) >= 0
      || item.role.toLowerCase().indexOf(term) >= 0
      || item.initials.toLowerCase().indexOf(term) >= 0;
  }

  visibleContacts(): ContactItem[] {
    const result: ContactItem[] = [];
    for (let i = 0; i < this.store.contacts.length; i++) {
      const item = this.store.contacts[i];
      if (!this.matchesQuery(item)) {
        continue;
      }
      if (this.filterKey === 'starred' && !item.starred) {
        continue;
      }
      if (this.filterKey === 'team' && item.group !== 'team') {
        continue;
      }
      result.push(item);
    }
    return result;
  }

  rowMeta(item: ContactItem): string {
    if (item.attachments.length > 0) {
      return `${item.attachments.length} 个附件`;
    }
    if (item.threads.length > 0) {
      return `${item.threads.length} 封邮件`;
    }
    return '0 个附件';
  }

  @Builder
  filterChip(label: string, key: string) {
    Text(label)
      .fontSize(12.5)
      .fontWeight(this.filterKey === key ? FontWeight.Medium : FontWeight.Normal)
      .fontColor(this.filterKey === key ? LinenColors.primary : LinenColors.onSurfaceVariant)
      .height(30)
      .padding({ left: 11, right: 11 })
      .borderRadius(LinenRadii.chip)
      .backgroundColor(this.filterKey === key ? LinenColors.surfaceLow : Color.Transparent)
      .border({
        width: 0.5,
        color: this.filterKey === key ? '#40903F00' : Color.Transparent
      })
      .onClick(() => {
        this.filterKey = key;
      })
  }

  @Builder
  contactRow(item: ContactItem) {
    Row({ space: 10 }) {
      LinenAvatar({
        avatarLabel: item.initials,
        avatarSize: 44,
        paletteIndex: item.initials.length > 0 ? item.initials.charCodeAt(0) % 5 : 0
      })

      Column({ space: 3 }) {
        Row({ space: 4 }) {
          Text(item.name)
            .fontSize(14)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          if (item.starred) {
            LinenIcon({ iconName: 'starFilled', iconSize: 12, iconColor: LinenColors.primary })
          }
        }
        .width('100%')

        Text(item.role.length > 0 ? item.role : item.emailAddress)
          .fontSize(11.5)
          .fontColor(LinenColors.onSurfaceVariant)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)

      Column({ space: 3 }) {
        Text(this.rowMeta(item))
          .fontSize(10)
          .fontColor(LinenColors.onSurfaceVariant)
        Text(item.lastActive)
          .fontSize(10)
          .fontColor(LinenColors.outline)
      }
      .alignItems(HorizontalAlign.End)
    }
    .width('100%')
    .padding({ left: 10, right: 10, top: 10, bottom: 10 })
    .borderRadius(12)
    .backgroundColor(LinenColors.surfaceLowest)
    .onClick(() => this.onOpenContact(item.id))
  }

  build() {
    Column() {
      if (this.searching) {
        Row({ space: 8 }) {
          Row({ space: 6 }) {
            LinenIcon({ iconName: 'search', iconSize: 17, iconColor: LinenColors.onSurfaceVariant })
            TextInput({ text: this.query, placeholder: '搜索姓名、拼音首字母、邮箱...' })
              .fontSize(13.5)
              .fontColor(LinenColors.onSurface)
              .placeholderColor(LinenColors.onSurfaceVariant)
              .height(36)
              .padding(0)
              .backgroundColor(Color.Transparent)
              .layoutWeight(1)
              .onChange((value: string) => {
                this.query = value;
              })
            if (this.query.length > 0) {
              LinenIcon({ iconName: 'close', iconSize: 15, iconColor: LinenColors.onSurfaceVariant })
                .onClick(() => {
                  this.query = '';
                })
            }
          }
          .padding({ left: 12, right: 10 })
          .height(38)
          .borderRadius(LinenRadii.button)
          .backgroundColor(LinenColors.surfaceLowest)
          .layoutWeight(1)

          Text('取消')
            .fontSize(13.5)
            .fontWeight(FontWeight.Medium)
            .fontColor(LinenColors.primary)
            .onClick(() => {
              this.searching = false;
              this.query = '';
            })
        }
        .width('100%')
        .height(44)
        .padding({ left: 14, right: 14 })
        .margin({ top: 4 })
      } else {
        Row({ space: 6 }) {
          LinenIcon({ iconName: 'groupFilled', iconSize: 20, iconColor: LinenColors.primary })
          Text('联系人')
            .fontSize(19)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
          Text(`${this.visibleContacts().length}`)
            .fontSize(12)
            .fontColor(LinenColors.outline)
            .margin({ left: 2 })
          Blank()
          Stack() {
            LinenIcon({ iconName: 'search', iconSize: 21, iconColor: LinenColors.onSurfaceVariant })
          }
          .width(36)
          .height(36)
          .borderRadius(18)
          .onClick(() => {
            this.searching = true;
          })
        }
        .width('100%')
        .height(44)
        .padding({ left: 14, right: 10 })
        .margin({ top: 4 })
      }

      Row({ space: 6 }) {
        this.filterChip('全部联系人', 'all')
        this.filterChip('星标常用', 'starred')
        this.filterChip('企业 · 团队', 'team')
      }
      .width('100%')
      .height(34)
      .padding({ left: 14, right: 14 })
      .margin({ top: 4, bottom: 4 })
      .alignItems(VerticalAlign.Center)

      List({ space: 8 }) {
        ForEach(this.visibleContacts(), (item: ContactItem) => {
          ListItem() {
            this.contactRow(item)
          }
        }, (item: ContactItem): string => item.id)

        if (this.visibleContacts().length === 0) {
          ListItem() {
            Column({ space: 8 }) {
              LinenIcon({ iconName: 'group', iconSize: 40, iconColor: LinenColors.outline })
              Text(this.query.length > 0
                ? `未找到与「${this.query}」匹配的联系人（支持拼音首字母检索）`
                : '暂无联系人，可前往「账户与管理」同步企业通讯录或导入 VCF / CSV')
                .fontSize(12)
                .lineHeight(18)
                .fontColor(LinenColors.onSurfaceVariant)
                .textAlign(TextAlign.Center)
            }
            .width('100%')
            .padding({ top: 60 })
          }
        }

        ListItem() {
          Column()
            .width('100%')
            .height(this.store.bottomSafeAreaVp + 96)
        }
      }
      .width('100%')
      .layoutWeight(1)
      .padding({ left: 12, right: 12, top: 2 })
      .scrollBar(BarState.Off)
    }
    .width('100%')
    .height('100%')
    .padding({ top: this.store.topSafeAreaVp })
    .backgroundColor(LinenColors.background)
  }
}
