import { LinenColors } from '../theme/LinenTheme';
import { LinenIcon } from './LinenIcon';

@ComponentV2
export struct LinenAvatar {
  @Param avatarLabel: string = '';
  @Param avatarSize: number = 42;
  @Param paletteIndex: number = 0;
  @Param isSelf: boolean = false;

  get avatarBackground(): string {
    if (this.isSelf) {
      return LinenColors.primaryContainer;
    }
    return LinenColors.mintAvatar;
  }

  get avatarForeground(): string {
    if (this.isSelf) {
      return LinenColors.onPrimary;
    }
    return LinenColors.mintAvatarText;
  }

  get avatarText(): string {
    if (this.avatarLabel.length === 0) {
      return '邮';
    }
    return this.avatarLabel.substring(0, 1);
  }

  build() {
    Stack() {
      Text(this.avatarText)
        .fontSize(this.avatarSize * 0.4)
        .fontWeight(FontWeight.Medium)
        .fontColor(this.avatarForeground)
    }
    .width(this.avatarSize)
    .height(this.avatarSize)
    .borderRadius(this.avatarSize / 2)
    .backgroundColor(this.avatarBackground)
  }
}

@ComponentV2
export struct LinenFilterChip {
  @Param chipLabel: string = '';
  @Param chipSelected: boolean = false;
  @Event onChipTap: () => void = () => {
  };

  build() {
    Text(this.chipLabel)
      .fontSize(12.5)
      .fontWeight(this.chipSelected ? FontWeight.Bold : FontWeight.Medium)
      .fontColor(this.chipSelected ? LinenColors.onSurface : LinenColors.onSurfaceVariant)
      .padding({ left: 13, right: 13, top: 7, bottom: 7 })
      .borderRadius(999)
      .backgroundColor(this.chipSelected ? LinenColors.surfaceHighest : LinenColors.surfaceLow)
      .margin({ right: 8 })
      .onClick(() => this.onChipTap())
  }
}

@ComponentV2
export struct LinenTagPill {
  @Param tagText: string = '';
  @Param tagColor: string = LinenColors.primary;
  @Param tagTextColor: string = LinenColors.primary;
  @Param tagFontSize: number = 10.5;

  build() {
    Text(this.tagText)
      .fontSize(this.tagFontSize)
      .fontColor(this.tagTextColor)
      .padding({ left: 7, right: 7, top: 3, bottom: 3 })
      .borderRadius(7)
      .backgroundColor(this.tagColor)
  }
}

@ComponentV2
export struct LinenIconButton {
  @Param buttonIcon: string = 'more';
  @Param buttonSize: number = 36;
  @Param buttonIconSize: number = 20;
  @Param buttonColor: string = LinenColors.onSurfaceVariant;
  @Param buttonBackground: ResourceColor = Color.Transparent;
  @Event onButtonTap: () => void = () => {
  };

  build() {
    Stack() {
      LinenIcon({ iconName: this.buttonIcon, iconSize: this.buttonIconSize, iconColor: this.buttonColor })
    }
    .width(this.buttonSize)
    .height(this.buttonSize)
    .borderRadius(this.buttonSize / 2)
    .backgroundColor(this.buttonBackground)
    .onClick(() => this.onButtonTap())
  }
}

@ComponentV2
export struct LinenBadge {
  @Param badgeCount: number = 0;
  @Param badgeFill: string = LinenColors.secondary;
  @Param badgeTextColor: string = LinenColors.onPrimary;

  build() {
    Text(this.badgeCount > 99 ? '99+' : `${this.badgeCount}`)
      .fontSize(9.5)
      .fontColor(this.badgeTextColor)
      .fontWeight(FontWeight.Medium)
      .textAlign(TextAlign.Center)
      .constraintSize({ minWidth: 16 })
      .height(16)
      .padding({ left: 4, right: 4 })
      .borderRadius(8)
      .backgroundColor(this.badgeFill)
  }
}

@ComponentV2
export struct LinenEmptyState {
  @Param emptyIcon: string = 'mail';
  @Param emptyTitle: string = '这里空空如也';
  @Param emptyHint: string = '';

  build() {
    Column({ space: 10 }) {
      Stack() {
        LinenIcon({ iconName: this.emptyIcon, iconSize: 28, iconColor: LinenColors.outline })
      }
      .width(64)
      .height(64)
      .borderRadius(32)
      .backgroundColor(LinenColors.surfaceLow)

      Text(this.emptyTitle)
        .fontSize(15)
        .fontWeight(FontWeight.Medium)
        .fontColor(LinenColors.onSurface)

      if (this.emptyHint.length > 0) {
        Text(this.emptyHint)
          .fontSize(12.5)
          .fontColor(LinenColors.onSurfaceVariant)
          .textAlign(TextAlign.Center)
          .lineHeight(19)
      }
    }
    .width('100%')
    .padding({ top: 56, bottom: 40, left: 24, right: 24 })
  }
}

@ComponentV2
export struct LinenSettingRow {
  @Param rowIcon: string = 'sliders';
  @Param rowTitle: string = '';
  @Param rowSubtitle: string = '';
  @Param rowKind: string = 'nav';
  @Param rowValue: string = '';
  @Param rowSwitchOn: boolean = false;
  @Param rowIconColor: string = LinenColors.primary;
  @Param rowDivider: boolean = true;
  @Event onRowTap: () => void = () => {
  };
  @Event onSwitchChange: (nextOn: boolean) => void = () => {
  };

  build() {
    Column() {
      Row({ space: 10 }) {
        Stack() {
          LinenIcon({ iconName: this.rowIcon, iconSize: 17, iconColor: this.rowIconColor })
        }
        .width(30)
        .height(30)
        .borderRadius(9)
        .backgroundColor(LinenColors.surfaceLow)

        Column({ space: 2 }) {
          Text(this.rowTitle)
            .fontSize(14)
            .fontWeight(FontWeight.Medium)
            .fontColor(LinenColors.onSurface)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          if (this.rowSubtitle.length > 0) {
            Text(this.rowSubtitle)
              .fontSize(11.5)
              .fontColor(LinenColors.onSurfaceVariant)
              .maxLines(2)
              .lineHeight(16)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
          }
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)

        if (this.rowKind === 'switch') {
          Toggle({ type: ToggleType.Switch, isOn: this.rowSwitchOn })
            .selectedColor(LinenColors.primary)
            .onChange((nextOn: boolean) => this.onSwitchChange(nextOn))
        } else if (this.rowKind === 'value') {
          Text(this.rowValue)
            .fontSize(12)
            .fontColor(LinenColors.onSurfaceVariant)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          LinenIcon({ iconName: 'chevronRight', iconSize: 15, iconColor: LinenColors.outline })
        } else if (this.rowKind === 'nav') {
          LinenIcon({ iconName: 'chevronRight', iconSize: 15, iconColor: LinenColors.outline })
        }
      }
      .width('100%')
      .padding({ left: 12, right: 12, top: 10, bottom: 10 })
      .onClick(() => this.onRowTap())

      if (this.rowDivider) {
        Divider()
          .strokeWidth(0.5)
          .color(LinenColors.outlineVariant)
          .opacity(0.5)
          .margin({ left: 52, right: 12 })
      }
    }
  }
}

@ComponentV2
export struct LinenSectionTitle {
  @Param sectionText: string = '';
  @Param sectionTrailing: string = '';

  build() {
    Row() {
      Text(this.sectionText)
        .fontSize(12)
        .fontWeight(FontWeight.Bold)
        .fontColor(LinenColors.onSurfaceVariant)
        .letterSpacing(0.6)
        .layoutWeight(1)
      if (this.sectionTrailing.length > 0) {
        Text(this.sectionTrailing)
          .fontSize(11)
          .fontColor(LinenColors.outline)
      }
    }
    .width('100%')
  }
}
