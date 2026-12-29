import { LinenColors } from '../theme/LinenTheme';

@ComponentV2
export struct LinenIcon {
  @Param iconName: string = 'mail';
  @Param iconSize: number = 22;
  @Param iconColor: string = LinenColors.onSurfaceVariant;

  tintMatrix(): number[] {
    let value = this.iconColor;
    if (value.indexOf('#') === 0) {
      value = value.substring(1);
    }
    if (value.length === 8) {
      value = value.substring(2);
    }
    if (value.length !== 6) {
      value = '564338';
    }
    const red = parseInt(value.substring(0, 2), 16) / 255;
    const green = parseInt(value.substring(2, 4), 16) / 255;
    const blue = parseInt(value.substring(4, 6), 16) / 255;
    return [
      0, 0, 0, 0, red,
      0, 0, 0, 0, green,
      0, 0, 0, 0, blue,
      0, 0, 0, 1, 0
    ];
  }

  @Builder
  iconImage(iconSource: Resource) {
    Image(iconSource)
      .width(this.iconSize)
      .height(this.iconSize)
      .objectFit(ImageFit.Contain)
      .interpolation(ImageInterpolation.High)
      .syncLoad(true)
      .colorFilter(new ColorFilter(this.tintMatrix()))
  }

  @Builder
  iconFilledImage(iconSource: Resource) {
    Image(iconSource)
      .width(this.iconSize)
      .height(this.iconSize)
      .objectFit(ImageFit.Contain)
      .interpolation(ImageInterpolation.High)
      .syncLoad(true)
      .fillColor(this.iconColor)
  }

  build() {
    if (this.iconName === 'mail') {
      this.iconImage($r('app.media.ic_mail'))
    } else if (this.iconName === 'mailFilled') {
      this.iconFilledImage($r('app.media.ic_mail_filled'))
    } else if (this.iconName === 'inbox') {
      this.iconFilledImage($r('app.media.ic_inbox'))
    } else if (this.iconName === 'search') {
      this.iconImage($r('app.media.ic_search'))
    } else if (this.iconName === 'compose') {
      this.iconImage($r('app.media.ic_compose'))
    } else if (this.iconName === 'group') {
      this.iconImage($r('app.media.ic_group'))
    } else if (this.iconName === 'groupFilled') {
      this.iconFilledImage($r('app.media.ic_group_filled'))
    } else if (this.iconName === 'sliders') {
      this.iconImage($r('app.media.ic_sliders'))
    } else if (this.iconName === 'slidersFilled') {
      this.iconFilledImage($r('app.media.ic_sliders_filled'))
    } else if (this.iconName === 'account') {
      this.iconImage($r('app.media.ic_account'))
    } else if (this.iconName === 'accountFilled') {
      this.iconFilledImage($r('app.media.ic_account_filled'))
    } else if (this.iconName === 'sync') {
      this.iconImage($r('app.media.ic_sync'))
    } else if (this.iconName === 'chevronDown') {
      this.iconImage($r('app.media.ic_chevron_down'))
    } else if (this.iconName === 'chevronUp') {
      this.iconImage($r('app.media.ic_chevron_up'))
    } else if (this.iconName === 'chevronRight') {
      this.iconImage($r('app.media.ic_chevron_right'))
    } else if (this.iconName === 'star') {
      this.iconImage($r('app.media.ic_star'))
    } else if (this.iconName === 'starFilled') {
      this.iconFilledImage($r('app.media.ic_star_filled'))
    } else if (this.iconName === 'paperclip') {
      this.iconImage($r('app.media.ic_paperclip'))
    } else if (this.iconName === 'more') {
      this.iconImage($r('app.media.ic_more'))
    } else if (this.iconName === 'back') {
      this.iconImage($r('app.media.ic_back'))
    } else if (this.iconName === 'close') {
      this.iconImage($r('app.media.ic_close'))
    } else if (this.iconName === 'send') {
      this.iconImage($r('app.media.ic_send'))
    } else if (this.iconName === 'trash') {
      this.iconImage($r('app.media.ic_trash'))
    } else if (this.iconName === 'archive') {
      this.iconImage($r('app.media.ic_archive'))
    } else if (this.iconName === 'reply') {
      this.iconImage($r('app.media.ic_reply'))
    } else if (this.iconName === 'replyAll') {
      this.iconImage($r('app.media.ic_reply_all'))
    } else if (this.iconName === 'forward') {
      this.iconImage($r('app.media.ic_forward'))
    } else if (this.iconName === 'folder') {
      this.iconImage($r('app.media.ic_folder'))
    } else if (this.iconName === 'folderPlus') {
      this.iconImage($r('app.media.ic_folder_plus'))
    } else if (this.iconName === 'plus') {
      this.iconImage($r('app.media.ic_plus'))
    } else if (this.iconName === 'check') {
      this.iconImage($r('app.media.ic_check'))
    } else if (this.iconName === 'download') {
      this.iconImage($r('app.media.ic_download'))
    } else if (this.iconName === 'sparkle') {
      this.iconImage($r('app.media.ic_sparkle'))
    } else if (this.iconName === 'shield') {
      this.iconImage($r('app.media.ic_shield'))
    } else if (this.iconName === 'clock') {
      this.iconImage($r('app.media.ic_clock'))
    } else if (this.iconName === 'draft') {
      this.iconImage($r('app.media.ic_draft'))
    } else if (this.iconName === 'file') {
      this.iconImage($r('app.media.ic_file'))
    } else if (this.iconName === 'image') {
      this.iconImage($r('app.media.ic_image'))
    } else if (this.iconName === 'bell') {
      this.iconImage($r('app.media.ic_bell'))
    } else if (this.iconName === 'translate') {
      this.iconImage($r('app.media.ic_translate'))
    } else if (this.iconName === 'pencil') {
      this.iconImage($r('app.media.ic_pencil'))
    } else if (this.iconName === 'info') {
      this.iconImage($r('app.media.ic_info'))
    } else if (this.iconName === 'tag') {
      this.iconImage($r('app.media.ic_tag'))
    } else if (this.iconName === 'lock') {
      this.iconImage($r('app.media.ic_lock'))
    } else if (this.iconName === 'logout') {
      this.iconImage($r('app.media.ic_logout'))
    } else if (this.iconName === 'usersThree') {
      this.iconImage($r('app.media.ic_users_three'))
    } else if (this.iconName === 'funnel') {
      this.iconImage($r('app.media.ic_funnel'))
    } else if (this.iconName === 'bellOff') {
      this.iconImage($r('app.media.ic_bell_off'))
    } else if (this.iconName === 'play') {
      this.iconImage($r('app.media.ic_play'))
    } else if (this.iconName === 'upload') {
      this.iconImage($r('app.media.ic_upload'))
    } else if (this.iconName === 'cloud') {
      this.iconImage($r('app.media.ic_cloud'))
    } else if (this.iconName === 'arrowUp') {
      this.iconImage($r('app.media.ic_arrow_up'))
    } else if (this.iconName === 'doneAll') {
      this.iconImage($r('app.media.ic_done_all'))
    } else if (this.iconName === 'checklist') {
      this.iconImage($r('app.media.ic_checklist'))
    } else {
      this.iconImage($r('app.media.ic_info'))
    }
  }
}
