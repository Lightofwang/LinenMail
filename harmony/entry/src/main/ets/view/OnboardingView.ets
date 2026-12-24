import { LinenColors } from '../theme/LinenTheme';
import { LinenIcon } from '../common/LinenIcon';
import { showLinenToast } from '../common/LinenToast';
import { LinenIconButton } from '../common/LinenWidgets';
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

  get activePreset(): ProviderPreset {
    const found = this.presets.find((item: ProviderPreset): boolean => item.id === this.providerId);
    return found ?? this.presets[0];
  }

  petShowToast(message: string): void {
    showLinenToast(this.getUIContext(), message, 1600);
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

  parsePort(raw: string, fallback: number): number {
    const parsed: number = Number(raw.trim());
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 65535) {
      return fallback;
    }
    return Math.floor(parsed);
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

    const input: AccountConfigInputDto = {
      id: null,
      email: cleanEmail,
      badgeChar: cleanEmail.substring(0, 1).toUpperCase(),
      label: this.activePreset.providerName,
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
        .type(fieldKind === 'auth' ? InputType.Password : InputType.Normal)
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

              Text(this.store.nativeReady
                ? '使用 Rust 原生 TLS 协议栈直连邮箱服务器，授权码通过 AES-256-GCM 仅保存在本机沙盒。'
                : '当前为示例预览模式；加载 liblinenmail_ohos.so 后将自动启用 Rust 原生 TLS 加密收发。')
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
              Text('授权码通过 AES-256-GCM 本地加密保存，绝不经由任何第三方服务器中转')
                .fontSize(9.5)
                .fontColor(LinenColors.outline)
                .layoutWeight(1)
            }
            .width('100%')
            .padding({ left: 4, top: 2 })

            Row() {
              Text(this.saving ? '正在加密保存...' : '保存并开始使用')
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
      .padding({ top: this.store.topSafeAreaVp, bottom: this.store.bottomSafeAreaVp })
      .backgroundColor(LinenColors.background)
    }
    .hideTitleBar(true)
    .backgroundColor(LinenColors.background)
  }
}
