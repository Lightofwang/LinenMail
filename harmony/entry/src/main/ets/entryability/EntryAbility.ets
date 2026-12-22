import { AbilityConstant, ConfigurationConstant, UIAbility, Want } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { window } from '@kit.ArkUI';
import { LinenStore } from '../store/LinenStore';

const DOMAIN: number = 0x4C4D;
const TAG: string = 'LinenEntryAbility';

export default class EntryAbility extends UIAbility {
  onCreate(_want: Want, _launchParam: AbilityConstant.LaunchParam): void {
    hilog.info(DOMAIN, TAG, '%{public}s', 'Ability onCreate');
    const store: LinenStore = LinenStore.shared();
    store.setAbilityContext(this.context);
    const filesDir: string = this.context.filesDir;
    store.bootstrapNative(filesDir).then((ready: boolean) => {
      hilog.info(DOMAIN, TAG, 'Native Rust engine bootstrap complete: ready=%{public}s', String(ready));
    }).catch((err: Object) => {
      hilog.warn(DOMAIN, TAG, 'Native Rust engine fallback to preview mode: %{public}s', String(err));
    });
  }

  onDestroy(): void {
    hilog.info(DOMAIN, TAG, '%{public}s', 'Ability onDestroy');
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    hilog.info(DOMAIN, TAG, '%{public}s', 'Ability onWindowStageCreate');

    windowStage.loadContent('pages/Index', (err) => {
      if (err.code) {
        hilog.error(DOMAIN, TAG, 'Failed to load the content. Cause: %{public}s', JSON.stringify(err));
        return;
      }
      hilog.info(DOMAIN, TAG, 'Succeeded in loading the content.');
    });

    try {
      this.context.getApplicationContext().setColorMode(ConfigurationConstant.ColorMode.COLOR_MODE_LIGHT);
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'Failed to set colorMode. Cause: %{public}s', JSON.stringify(err));
    }

    try {
      windowStage.getMainWindowSync().setWindowBackgroundColor('#FFF8F6');
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'Failed to set window background. Cause: %{public}s', JSON.stringify(err));
    }
  }

  onWindowStageDestroy(): void {
    hilog.info(DOMAIN, TAG, '%{public}s', 'Ability onWindowStageDestroy');
  }

  onForeground(): void {
    hilog.info(DOMAIN, TAG, '%{public}s', 'Ability onForeground');
    const store: LinenStore = LinenStore.shared();
    if (store.nativeReady && store.accounts.length > 0 && store.settings.syncFrequency !== '手动') {
      store.syncAllNative(true).catch((err: Object) => {
        hilog.warn(DOMAIN, TAG, 'Foreground silent sync warning: %{public}s', String(err));
      });
    }
  }

  onBackground(): void {
    hilog.info(DOMAIN, TAG, '%{public}s', 'Ability onBackground');
  }
}