import { LinenColors } from '../theme/LinenTheme';
import { LinenIcon } from '../common/LinenIcon';
import { LinenIconButton } from '../common/LinenWidgets';
import { ProviderPreset } from '../model/LinenModels';
import { buildProviderPresets } from '../data/LinenSeedData';
import { LinenStore } from '../store/LinenStore';

@ComponentV2
export struct OnboardingView {
  private store: LinenStore = LinenStore.shared();
  private presets: ProviderPreset[] = buildProviderPresets();
  @Local providerId: string = 'qq';
  @Local emailText: string = '';
  @Local authCodeText: string = '';
  @Local imapHost: string = 'imap.qq.com';
  @Local imapPortText: string = '993';
  @Local smtpHost: string = 'smtp.qq.com';
  @Local smtpPortText: string = '465';
  @Local advancedOpen: boolean = false;
  @Local testing: boolean = false;
  @Local testFinished: boolean = false;
  @Local testSucceeded: boolean = false;
  @Local testMessage: string = '';
  @Event onClose: () => void = () => {
  };

  get activePreset(): ProviderPreset {
    const found = this.presets.find((item: ProviderPreset): boolean => item.id === this.providerId);
    return found ?? this.presets[0];
  }

  petShowToast(message: string): void {
    this.getUIContext().getPromptAction().showToast({ message: message, duration: 1600 });
  }

  selectProvider(preset: ProviderPreset): void {
    this.providerId = preset.id;
    if (preset.id !== 'custom') {
      this.imapHost = preset.imapHost;
      this.imapPortText = `${preset.imapPort}`;
      this.smtpHost = preset.smtpHost;
      this.smtpPortText = `${preset.smtpPort}`;
    }
  }

  handleTest(): void {
    if (this.emailText.trim().length === 0 || this.authCodeText.trim().length === 0) {
      this.petShowToast('请先填写邮箱地址与授权码');
      return;
    }
    this.testing = true;
    this.testFinished = false;
    setTimeout(() => {
      this.testing = false;
      this.testFinished = true;
      this.testSucceeded = true;
      this.testMessage = `IMAP 握手成功 · SMTP 握手成功 · 往返延迟 186 ms（本地模拟）`;
    }, 1100);
  }

  handleSave(): void {
    if (this.emailText.trim().length === 0) {
      this.petShowToast('请填写邮箱地址');
      return;
    }
    if (this.authCodeText.trim().length === 0) {
      this.petShowToast('请填写邮箱授权码');
      return;
    }
    this.store.addAccount(
      this.emailText.trim(),
      this.activePreset.providerName,
      this.imapHost,
      this.smtpHost,
      Number(this.smtpPortText)
    );
    this.petShowToast('账户已添加（阶段一为本地配置，真实握手在阶段二）');
    this.onClose();
  }

  @Builder
  providerChip(preset: ProviderPreset) {
    Text(preset.providerName)
      .fontSize(12)
      .fontWeight(this.providerId === preset.id ? FontWeight.Bold : FontWeight.Normal)
      .fontColor(this.providerId === preset.id ? LinenColors.onPrimary : LinenColors.onSurfaceVariant)
      .padding({ left: 12, right: 12, top: 8, bottom: 8 })
      .borderRadius(14)
      .backgroundColor(this.providerId === preset.id ? LinenColors.primary : LinenColors.surfaceLowest)
      .margin({ right: 7, bottom: 7 })
      .onClick(() => this.selectProvider(preset))
  }

  @Builder
  fieldRow(fieldLabel: string, fieldHint: string, fieldValue: string, fieldKind: string) {
    Row({ space: 8 }) {
      Text(fieldLabel)
        .fontSize(12.5)
        .fontColor(LinenColors.onSurfaceVariant)
        .width(62)
      TextInput({ text: fieldValue, placeholder: fieldHint })
        .fontSize(13)
        .fontColor(LinenColors.onSurface)
        .placeholderColor(LinenColors.outline)
        .backgroundColor(Color.Transparent)
        .padding(0)
        .height(36)
        .layoutWeight(1)
        .type(fieldKind === 'password' ? InputType.Password : InputType.Normal)
        .onChange((value: string) => this.updateField(fieldKind, value))
    }
    .width('100%')
    .height(42)
    .padding({ left: 12, right: 12 })
    .borderRadius(13)
    .backgroundColor(LinenColors.surfaceLowest)
  }

  updateField(fieldKind: string, value: string): void {
    if (fieldKind === 'email') {
      this.emailText = value;
    } else if (fieldKind === 'auth') {
      this.authCodeText = value;
    } else if (fieldKind === 'imap') {
      this.imapHost = value;
    } else if (fieldKind === 'imapPort') {
      this.imapPortText = value;
    } else if (fieldKind === 'smtp') {
      this.smtpHost = value;
    } else if (fieldKind === 'smtpPort') {
      this.smtpPortText = value;
    }
  }

  build() {
    NavDestination() {
      Column() {
        Row({ space: 4 }) {
          LinenIconButton({
            buttonIcon: 'back',
            buttonSize: 36,
            buttonIconSize: 20,
            onButtonTap: () => this.onClose()
          })
          Text('添加邮箱账户')
            .fontSize(16)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
            .layoutWeight(1)
          Text('帮助')
            .fontSize(12)
            .fontColor(LinenColors.primary)
            .padding({ right: 8 })
            .onClick(() => this.petShowToast('请前往邮箱网页端开启 IMAP/SMTP 并生成授权码'))
        }
        .width('100%')
        .height(52)
        .padding({ left: 4, right: 8 })

        Scroll() {
          Column({ space: 12 }) {
            Column({ space: 8 }) {
              Row({ space: 8 }) {
                Stack() {
                  LinenIcon({ iconName: 'mailFilled', iconSize: 20, iconColor: LinenColors.onPrimary })
                }
                .width(38)
                .height(38)
                .borderRadius(12)
                .backgroundColor(LinenColors.primaryContainer)

                Column({ space: 2 }) {
                  Text('连接你的邮箱')
                    .fontSize(18)
                    .fontWeight(FontWeight.Bold)
                    .fontColor(LinenColors.onSurface)
                  Text('IMAP 收信 · SMTP 发信 · 全链路 SSL/TLS')
                    .fontSize(11)
                    .fontColor(LinenColors.onSurfaceVariant)
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)
              }
              .width('100%')

              Text('阶段一接入本地配置与握手模拟，阶段二将使用 TCP + TLS 原生协议栈完成真实收发。')
                .fontSize(10.5)
                .lineHeight(16)
                .fontColor(LinenColors.outline)
                .width('100%')
            }
            .width('100%')
            .padding(14)
            .borderRadius(18)
            .backgroundColor(LinenColors.surfaceLow)
            .alignItems(HorizontalAlign.Start)

            Column({ space: 8 }) {
              Text('选择邮箱服务商')
                .fontSize(12)
                .fontWeight(FontWeight.Bold)
                .fontColor(LinenColors.onSurfaceVariant)
                .width('100%')
              Flex({ wrap: FlexWrap.Wrap }) {
                ForEach(this.presets, (preset: ProviderPreset) => {
                  this.providerChip(preset)
                }, (preset: ProviderPreset): string => preset.id)
              }
              .width('100%')
            }
            .width('100%')
            .padding(12)
            .borderRadius(16)
            .backgroundColor(LinenColors.surfaceLowest)
            .alignItems(HorizontalAlign.Start)

            Column({ space: 8 }) {
              this.fieldRow('邮箱地址', 'name@example.com', this.emailText, 'email')
              this.fieldRow('授权码', '邮箱客户端授权密码', this.authCodeText, 'auth')

              Row({ space: 6 }) {
                LinenIcon({ iconName: 'info', iconSize: 13, iconColor: LinenColors.primary })
                Text(this.activePreset.hint)
                  .fontSize(10)
                  .lineHeight(15)
                  .fontColor(LinenColors.onSurfaceVariant)
                  .layoutWeight(1)
              }
              .width('100%')
              .padding({ left: 4 })
              .alignItems(VerticalAlign.Top)
            }
            .width('100%')
            .padding(10)
            .borderRadius(16)
            .backgroundColor(LinenColors.surfaceLow)
            .alignItems(HorizontalAlign.Start)

            Column({ space: 8 }) {
              Row({ space: 6 }) {
                Text('服务器设置')
                  .fontSize(12)
                  .fontWeight(FontWeight.Bold)
                  .fontColor(LinenColors.onSurfaceVariant)
                  .layoutWeight(1)
                Text(this.advancedOpen ? '收起' : '展开')
                  .fontSize(11)
                  .fontColor(LinenColors.primary)
                LinenIcon({
                  iconName: this.advancedOpen ? 'chevronUp' : 'chevronDown',
                  iconSize: 13,
                  iconColor: LinenColors.primary
                })
              }
              .width('100%')
              .onClick(() => {
                this.advancedOpen = !this.advancedOpen;
              })

              if (this.advancedOpen) {
                this.fieldRow('IMAP', 'imap.example.com', this.imapHost, 'imap')
                this.fieldRow('IMAP 端口', '993', this.imapPortText, 'imapPort')
                this.fieldRow('SMTP', 'smtp.example.com', this.smtpHost, 'smtp')
                this.fieldRow('SMTP 端口', '465 / 587', this.smtpPortText, 'smtpPort')
              }
            }
            .width('100%')
            .padding(12)
            .borderRadius(16)
            .backgroundColor(LinenColors.surfaceLowest)
            .alignItems(HorizontalAlign.Start)

            Row({ space: 5 }) {
              LinenIcon({ iconName: 'sync', iconSize: 15, iconColor: LinenColors.primary })
              Text(this.testing ? '正在握手测试...' : '测试 IMAP / SMTP 连接')
                .fontSize(13)
                .fontColor(LinenColors.primary)
            }
            .width('100%')
            .height(42)
            .justifyContent(FlexAlign.Center)
            .borderRadius(21)
            .backgroundColor(LinenColors.surfaceLow)
            .onClick(() => this.handleTest())

            if (this.testFinished) {
              Row({ space: 8 }) {
                LinenIcon({
                  iconName: this.testSucceeded ? 'check' : 'info',
                  iconSize: 16,
                  iconColor: this.testSucceeded ? LinenColors.secondary : LinenColors.error
                })
                Text(this.testMessage)
                  .fontSize(11)
                  .lineHeight(16)
                  .fontColor(this.testSucceeded ? LinenColors.secondary : LinenColors.error)
                  .layoutWeight(1)
              }
              .width('100%')
              .padding(11)
              .borderRadius(13)
              .backgroundColor(this.testSucceeded ? LinenColors.secondaryContainer : LinenColors.surfaceContainer)
              .alignItems(VerticalAlign.Top)
            }

            Row({ space: 6 }) {
              LinenIcon({ iconName: 'lock', iconSize: 12, iconColor: LinenColors.outline })
              Text('授权码仅保存在本机，阶段二将使用 AES-256-GCM 加密存储')
                .fontSize(9.5)
                .fontColor(LinenColors.outline)
                .layoutWeight(1)
            }
            .width('100%')
            .padding({ left: 4, top: 2 })

            Row() {
              Text('保存并开始使用')
                .fontSize(14)
                .fontWeight(FontWeight.Medium)
                .fontColor(LinenColors.onPrimary)
            }
            .width('100%')
            .height(46)
            .justifyContent(FlexAlign.Center)
            .borderRadius(23)
            .backgroundColor(LinenColors.primary)
            .margin({ top: 2, bottom: 24 })
            .onClick(() => this.handleSave())
          }
          .width('100%')
          .padding({ left: 14, right: 14 })
          .alignItems(HorizontalAlign.Start)
        }
        .layoutWeight(1)
        .scrollBar(BarState.Off)
        .edgeEffect(EdgeEffect.Spring)
        .align(Alignment.Top)
      }
      .width('100%')
      .height('100%')
      .backgroundColor(LinenColors.background)
    }
    .hideTitleBar(true)
    .backgroundColor(LinenColors.background)
  }
}
