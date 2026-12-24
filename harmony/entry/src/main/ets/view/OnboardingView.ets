import { LinenColors, LinenRadii } from '../theme/LinenTheme';
import { LinenIcon } from '../common/LinenIcon';
import { showLinenToast } from '../common/LinenToast';
import { ProviderPreset } from '../model/LinenModels';
import { buildProviderPresets } from '../data/LinenSeedData';
import { LinenStore } from '../store/LinenStore';
import {
  AccountConfigInputDto,
  TestConnectionInputDto,
  TestConnectionResultDto
} from '../service/LinenNativeDtos';
import { extractErrorMessage } from '../service/LinenNativeBridge';

@ComponentV2
export struct OnboardingView {
  private store: LinenStore = LinenStore.shared();
  private presets: ProviderPreset[] = buildProviderPresets();
  @Local providerId: string = 'qq';
  @Local emailText: string = '';
  @Local labelText: string = '';
  @Local authCodeText: string = '';
  @Local imapHost: string = 'imap.qq.com';
  @Local imapPortText: string = '993';
  @Local smtpHost: string = 'smtp.qq.com';
  @Local smtpPortText: string = '465';
  @Local advancedOpen: boolean = false;
  @Local testing: boolean = false;
  @Local saving: boolean = false;
  @Local testFinished: boolean = false;
  @Local testSucceeded: boolean = false;
  @Local testMessage: string = '';
  @Event onClose: () => void = () => {
  };

  aboutToDisappear(): void {
    this.authCodeText = '';
    this.testFinished = false;
    this.testMessage = '';
  }

  get activePreset(): ProviderPreset {
    const found = this.presets.find((item: ProviderPreset): boolean => item.id === this.providerId);
    return found ?? this.presets[0];
  }

  petShowToast(message: string): void {
    showLinenToast(this.getUIContext(), message, 1800);
  }

  presetIconName(presetId: string): string {
    if (presetId === 'custom') {
      return 'cloud';
    }
    return 'mail';
  }

  selectProvider(preset: ProviderPreset): void {
    this.providerId = preset.id;
    this.testFinished = false;
    if (preset.id === 'custom') {
      this.advancedOpen = true;
    } else {
      this.imapHost = preset.imapHost;
      this.imapPortText = `${preset.imapPort}`;
      this.smtpHost = preset.smtpHost;
      this.smtpPortText = `${preset.smtpPort}`;
    }
  }

  parsePort(raw: string, fallback: number): number {
    const parsed: number = Number(raw.trim());
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 65535) {
      return fallback;
    }
    return Math.floor(parsed);
  }

  handleClosePage(): void {
    this.authCodeText = '';
    this.onClose();
  }

  handleTest(): void {
    if (this.testing) {
      return;
    }
    if (this.emailText.trim().length === 0 || this.authCodeText.trim().length === 0) {
      this.petShowToast('请先填写邮箱地址与授权码');
      return;
    }
    this.testing = true;
    this.testFinished = false;

    const input: TestConnectionInputDto = {
      email: this.emailText.trim(),
      authCode: this.authCodeText.trim(),
      imapHost: this.imapHost.trim(),
      imapPort: this.parsePort(this.imapPortText, 993),
      smtpHost: this.smtpHost.trim(),
      smtpPort: this.parsePort(this.smtpPortText, 465)
    };

    this.store.testAccountConnectionNative(input).then((res: TestConnectionResultDto) => {
      this.testing = false;
      this.testFinished = true;
      this.testSucceeded = res.success;
      const imapTag: string = res.imapOk ? 'IMAP 通过' : 'IMAP 失败';
      const smtpTag: string = res.smtpOk ? 'SMTP 通过' : 'SMTP 失败';
      this.testMessage = `${imapTag} · ${smtpTag} · ${res.latencyMs} ms\n${res.message}`;
    }).catch((err: Object) => {
      this.testing = false;
      this.testFinished = true;
      this.testSucceeded = false;
      this.testMessage = extractErrorMessage(err, '连接握手测试失败');
    });
  }

  handleSave(): void {
    if (this.saving) {
      return;
    }
    const cleanEmail: string = this.emailText.trim();
    const cleanAuth: string = this.authCodeText.trim();
    if (cleanEmail.length === 0) {
      this.petShowToast('请填写邮箱地址');
      return;
    }
    if (cleanAuth.length === 0) {
      this.petShowToast('请填写邮箱授权码');
      return;
    }
    this.saving = true;

    const cleanLabel: string = this.labelText.trim().length > 0
      ? this.labelText.trim()
      : this.activePreset.providerName;

    const input: AccountConfigInputDto = {
      id: null,
      email: cleanEmail,
      badgeChar: cleanLabel.substring(0, 1).toUpperCase(),
      label: cleanLabel,
      provider: this.activePreset.providerName,
      imapHost: this.imapHost.trim(),
      imapPort: this.parsePort(this.imapPortText, 993),
      smtpHost: this.smtpHost.trim(),
      smtpPort: this.parsePort(this.smtpPortText, 465),
      authCode: cleanAuth,
      isDefault: this.store.accounts.length === 0
    };

    this.store.saveAccountNative(input).then(() => {
      this.saving = false;
      this.authCodeText = '';
      this.emailText = '';
      this.labelText = '';
      this.petShowToast(this.store.nativeReady ? '账户已加密保存，正在同步收件箱' : '账户已添加（预览模式）');
      if (this.store.nativeReady) {
        this.store.syncAllNative(false).catch(() => {
          // Background initial sync errors are stored on store.lastError
        });
      }
      this.onClose();
    }).catch((err: Object) => {
      this.saving = false;
      this.petShowToast(extractErrorMessage(err, '保存账户失败'));
    });
  }

  @Builder
  providerCard(preset: ProviderPreset) {
    Column({ space: 6 }) {
      LinenIcon({
        iconName: this.presetIconName(preset.id),
        iconSize: 19,
        iconColor: this.providerId === preset.id ? LinenColors.primary : LinenColors.onSurfaceVariant
      })
      Text(preset.providerName)
        .fontSize(12)
        .fontWeight(this.providerId === preset.id ? FontWeight.Bold : FontWeight.Medium)
        .fontColor(this.providerId === preset.id ? LinenColors.primary : LinenColors.onSurface)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
    }
    .layoutWeight(1)
    .height(64)
    .justifyContent(FlexAlign.Center)
    .padding({ left: 6, right: 6 })
    .borderRadius(LinenRadii.button)
    .backgroundColor(this.providerId === preset.id ? LinenColors.surfaceLow : LinenColors.surfaceLowest)
    .border({
      width: this.providerId === preset.id ? 1.2 : 0.5,
      color: this.providerId === preset.id ? LinenColors.primary : '#55DDC1B3'
    })
    .onClick(() => {
      this.selectProvider(preset);
    })
  }

  @Builder
  hairlineDivider() {
    Row()
      .width('100%')
      .height(0.5)
      .backgroundColor('#40DDC1B3')
  }

  build() {
    NavDestination() {
      Column() {
        // 44vp Top Bar
        Row() {
          Stack() {
            LinenIcon({ iconName: 'back', iconSize: 20, iconColor: LinenColors.onSurface })
          }
          .width(36)
          .height(36)
          .borderRadius(LinenRadii.button)
          .onClick(() => {
            this.handleClosePage();
          })

          Text('添加邮箱账户')
            .fontSize(16.5)
            .fontWeight(FontWeight.Bold)
            .fontColor(LinenColors.onSurface)
            .textAlign(TextAlign.Center)
            .layoutWeight(1)

          Row().width(36).height(36)
        }
        .width('100%')
        .height(44)
        .padding({ left: 10, right: 10 })
        .margin({ top: this.store.topSafeAreaVp })
        .alignItems(VerticalAlign.Center)

        Scroll() {
          Column({ space: 14 }) {
            // 2x3 Provider Preset Grid (12vp Light White Cards, Selected Terracotta Border + Soft Warm Bg)
            Column({ space: 8 }) {
              Text('选择邮箱服务商')
                .fontSize(12)
                .fontWeight(FontWeight.Medium)
                .fontColor(LinenColors.onSurfaceVariant)
                .padding({ left: 4 })
                .width('100%')

              if (this.presets.length >= 6) {
                Column({ space: 8 }) {
                  Row({ space: 8 }) {
                    this.providerCard(this.presets[0])
                    this.providerCard(this.presets[1])
                    this.providerCard(this.presets[2])
                  }
                  .width('100%')

                  Row({ space: 8 }) {
                    this.providerCard(this.presets[3])
                    this.providerCard(this.presets[4])
                    this.providerCard(this.presets[5])
                  }
                  .width('100%')
                }
                .width('100%')
              }

              Text(this.activePreset.hint)
                .fontSize(11.5)
                .lineHeight(17)
                .fontColor(LinenColors.onSurfaceVariant)
                .padding({ left: 4, right: 4 })
                .width('100%')
            }
            .width('100%')

            // Grouped White Card: Email + Auth Code + Optional Label
            Column({ space: 12 }) {
              Column({ space: 6 }) {
                Text('邮箱地址')
                  .fontSize(12.5)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onSurface)
                  .width('100%')
                TextInput({ text: this.emailText, placeholder: 'name@example.com' })
                  .type(InputType.Email)
                  .fontSize(14)
                  .fontColor(LinenColors.onSurface)
                  .placeholderColor(LinenColors.outline)
                  .height(44)
                  .padding({ left: 12, right: 12 })
                  .borderRadius(LinenRadii.button)
                  .backgroundColor(LinenColors.surfaceLow)
                  .onChange((val: string) => {
                    this.emailText = val;
                  })
              }
              .width('100%')

              this.hairlineDivider()

              Column({ space: 6 }) {
                Text('授权码 / 应用专用密码')
                  .fontSize(12.5)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onSurface)
                  .width('100%')
                TextInput({ text: this.authCodeText, placeholder: '输入 16 位 IMAP/SMTP 授权码' })
                  .type(InputType.Password)
                  .fontSize(14)
                  .fontColor(LinenColors.onSurface)
                  .placeholderColor(LinenColors.outline)
                  .height(44)
                  .padding({ left: 12, right: 12 })
                  .borderRadius(LinenRadii.button)
                  .backgroundColor(LinenColors.surfaceLow)
                  .onChange((val: string) => {
                    this.authCodeText = val;
                  })
                Text('授权码仅加密保存于本机凭据库，提交或关闭后自动清零，绝不明文回显。')
                  .fontSize(11)
                  .lineHeight(16)
                  .fontColor(LinenColors.onSurfaceVariant)
                  .width('100%')
              }
              .width('100%')

              this.hairlineDivider()

              Column({ space: 6 }) {
                Text('账户备注名（选填）')
                  .fontSize(12.5)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(LinenColors.onSurface)
                  .width('100%')
                TextInput({
                  text: this.labelText,
                  placeholder: `默认显示「${this.activePreset.providerName}」`
                })
                  .fontSize(14)
                  .fontColor(LinenColors.onSurface)
                  .placeholderColor(LinenColors.outline)
                  .height(44)
                  .padding({ left: 12, right: 12 })
                  .borderRadius(LinenRadii.button)
                  .backgroundColor(LinenColors.surfaceLow)
                  .onChange((val: string) => {
                    this.labelText = val;
                  })
              }
              .width('100%')
            }
            .width('100%')
            .padding(14)
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#50DDC1B3' })

            // Collapsible IMAP / SMTP Advanced Config Card
            Column({ space: 10 }) {
              Row({ space: 8 }) {
                Column({ space: 2 }) {
                  Text('IMAP / SMTP 服务器高级配置')
                    .fontSize(13.5)
                    .fontWeight(FontWeight.Medium)
                    .fontColor(LinenColors.onSurface)
                  Text(`${this.imapHost}:${this.imapPortText} · ${this.smtpHost}:${this.smtpPortText}`)
                    .fontSize(11.5)
                    .fontColor(LinenColors.onSurfaceVariant)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)

                LinenIcon({
                  iconName: this.advancedOpen ? 'chevronUp' : 'chevronDown',
                  iconSize: 16,
                  iconColor: LinenColors.onSurfaceVariant
                })
              }
              .width('100%')
              .onClick(() => {
                this.advancedOpen = !this.advancedOpen;
              })

              if (this.advancedOpen) {
                this.hairlineDivider()

                Row({ space: 8 }) {
                  Column({ space: 4 }) {
                    Text('IMAP 服务器')
                      .fontSize(11.5)
                      .fontColor(LinenColors.onSurfaceVariant)
                    TextInput({ text: this.imapHost, placeholder: 'imap.example.com' })
                      .fontSize(13)
                      .fontColor(LinenColors.onSurface)
                      .height(40)
                      .padding({ left: 10, right: 10 })
                      .borderRadius(LinenRadii.button)
                      .backgroundColor(LinenColors.surfaceLow)
                      .onChange((val: string) => {
                        this.imapHost = val;
                      })
                  }
                  .alignItems(HorizontalAlign.Start)
                  .layoutWeight(2)

                  Column({ space: 4 }) {
                    Text('SSL 端口')
                      .fontSize(11.5)
                      .fontColor(LinenColors.onSurfaceVariant)
                    TextInput({ text: this.imapPortText, placeholder: '993' })
                      .type(InputType.Number)
                      .fontSize(13)
                      .fontColor(LinenColors.onSurface)
                      .height(40)
                      .padding({ left: 10, right: 10 })
                      .borderRadius(LinenRadii.button)
                      .backgroundColor(LinenColors.surfaceLow)
                      .onChange((val: string) => {
                        this.imapPortText = val;
                      })
                  }
                  .alignItems(HorizontalAlign.Start)
                  .layoutWeight(1)
                }
                .width('100%')

                Row({ space: 8 }) {
                  Column({ space: 4 }) {
                    Text('SMTP 服务器')
                      .fontSize(11.5)
                      .fontColor(LinenColors.onSurfaceVariant)
                    TextInput({ text: this.smtpHost, placeholder: 'smtp.example.com' })
                      .fontSize(13)
                      .fontColor(LinenColors.onSurface)
                      .height(40)
                      .padding({ left: 10, right: 10 })
                      .borderRadius(LinenRadii.button)
                      .backgroundColor(LinenColors.surfaceLow)
                      .onChange((val: string) => {
                        this.smtpHost = val;
                      })
                  }
                  .alignItems(HorizontalAlign.Start)
                  .layoutWeight(2)

                  Column({ space: 4 }) {
                    Text('发信端口')
                      .fontSize(11.5)
                      .fontColor(LinenColors.onSurfaceVariant)
                    TextInput({ text: this.smtpPortText, placeholder: '465' })
                      .type(InputType.Number)
                      .fontSize(13)
                      .fontColor(LinenColors.onSurface)
                      .height(40)
                      .padding({ left: 10, right: 10 })
                      .borderRadius(LinenRadii.button)
                      .backgroundColor(LinenColors.surfaceLow)
                      .onChange((val: string) => {
                        this.smtpPortText = val;
                      })
                  }
                  .alignItems(HorizontalAlign.Start)
                  .layoutWeight(1)
                }
                .width('100%')
              }
            }
            .width('100%')
            .padding(14)
            .borderRadius(LinenRadii.card)
            .backgroundColor(LinenColors.surfaceLowest)
            .border({ width: 0.5, color: '#50DDC1B3' })

            if (this.testFinished) {
              Row({ space: 8 }) {
                LinenIcon({
                  iconName: this.testSucceeded ? 'check' : 'info',
                  iconSize: 16,
                  iconColor: this.testSucceeded ? LinenColors.secondary : LinenColors.error
                })
                Text(this.testMessage)
                  .fontSize(12)
                  .lineHeight(18)
                  .fontColor(this.testSucceeded ? LinenColors.onSurface : LinenColors.error)
                  .layoutWeight(1)
              }
              .width('100%')
              .padding(12)
              .borderRadius(LinenRadii.button)
              .backgroundColor(this.testSucceeded ? '#E4F0EE' : '#FDECEB')
              .alignItems(VerticalAlign.Top)
            }
          }
          .width('100%')
          .padding({ left: 16, right: 16, top: 8, bottom: 24 })
          .alignItems(HorizontalAlign.Start)
        }
        .layoutWeight(1)
        .scrollBar(BarState.Off)
        .edgeEffect(EdgeEffect.Spring)
        .align(Alignment.Top)

        // Bottom Elevated Dual 12vp Buttons (Test Connection + Save & Connect)
        Row({ space: 10 }) {
          Row({ space: 6 }) {
            LinenIcon({ iconName: 'sync', iconSize: 15, iconColor: LinenColors.onSurface })
            Text(this.testing ? '测试中...' : '测试连接')
              .fontSize(13.5)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onSurface)
          }
          .layoutWeight(2)
          .height(48)
          .justifyContent(FlexAlign.Center)
          .borderRadius(LinenRadii.button)
          .backgroundColor(LinenColors.surfaceLowest)
          .border({ width: 0.8, color: '#99DDC1B3' })
          .onClick(() => {
            this.handleTest();
          })

          Row({ space: 6 }) {
            LinenIcon({ iconName: 'check', iconSize: 16, iconColor: LinenColors.onPrimary })
            Text(this.saving ? '正在连接...' : '保存并连接账户')
              .fontSize(14)
              .fontWeight(FontWeight.Medium)
              .fontColor(LinenColors.onPrimary)
          }
          .layoutWeight(3)
          .height(48)
          .justifyContent(FlexAlign.Center)
          .borderRadius(LinenRadii.button)
          .backgroundColor(this.saving ? '#B57B52' : LinenColors.primary)
          .onClick(() => {
            this.handleSave();
          })
        }
        .width('100%')
        .padding({ left: 16, right: 16, top: 12, bottom: this.store.bottomSafeAreaVp + 14 })
        .backgroundColor('#F5FFF8F6')
        .border({ width: { top: 0.5 }, color: '#45DDC1B3' })
      }
      .width('100%')
      .height('100%')
      .backgroundColor(LinenColors.background)
    }
    .hideTitleBar(true)
    .backgroundColor(LinenColors.background)
  }
}
