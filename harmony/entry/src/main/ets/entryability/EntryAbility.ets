import { AbilityConstant, ConfigurationConstant, UIAbility, Want } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { window } from '@kit.ArkUI';
import { LinenStore } from '../store/LinenStore';

const DOMAIN: number = 0x4C4D;
const TAG: string = 'LinenEntryAbility';

export default class EntryAbility extends UIAbility {
  private mainWindow: window.Window | null = null;

  private convertPxToVp(win: window.Window, px: number): number {
    if (px <= 0) {
      return 0;
    }
    try {
      return win.getUIContext().px2vp(px);
    } catch (_err) {
      return Math.round(px / 3);
    }
  }

  private syncWindowAvoidAreas(win: window.Window): void {
    const store: LinenStore = LinenStore.shared();
    try {
      const sysArea: window.AvoidArea = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_SYSTEM);
      const navArea: window.AvoidArea = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR);
      store.updateSafeArea(
        this.convertPxToVp(win, sysArea.topRect.height),
        this.convertPxToVp(win, navArea.bottomRect.height)
      );
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'Failed to query avoid areas: %{public}s', String(err));
    }
  }

  onCreate(_want: Want, _launchParam: AbilityConstant.LaunchParam): void {
    hilog.info(DOMAIN, TAG, '%{public}s', 'Ability onCreate');
    const store: LinenStore = LinenStore.shared();
    store.setAbilityContext(this.context);
    const filesDir: string = this.context.filesDir;
    store.bootstrapNative(filesDir).then((ready: boolean) => {
      hilog.info(DOMAIN, TAG, 'Native Rust engine bootstrap complete: ready=%{public}s', String(ready));
    }).catch((err: Object) => {
      hilog.warn(DOMAIN, TAG, 'Native Rust engine bootstrap exception: %{public}s', String(err));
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

      try {
        const mainWin: window.Window = windowStage.getMainWindowSync();
        this.mainWindow = mainWin;
        mainWin.setWindowLayoutFullScreen(true).then(() => {
          this.syncWindowAvoidAreas(mainWin);
        }).catch((fullErr: Object) => {
          hilog.warn(DOMAIN, TAG, 'setWindowLayoutFullScreen warning: %{public}s', String(fullErr));
        });
        mainWin.setWindowSystemBarProperties({
          statusBarColor: '#00FFF8F6',
          statusBarContentColor: '#231914',
          navigationBarColor: '#00FFF8F6',
          navigationBarContentColor: '#231914'
        }).catch((barErr: Object) => {
          hilog.warn(DOMAIN, TAG, 'setWindowSystemBarProperties warning: %{public}s', String(barErr));
        });

        this.syncWindowAvoidAreas(mainWin);

        mainWin.on('avoidAreaChange', (data: window.AvoidAreaOptions) => {
          const store: LinenStore = LinenStore.shared();
          if (data.type === window.AvoidAreaType.TYPE_SYSTEM) {
            store.updateTopSafeArea(this.convertPxToVp(mainWin, data.area.topRect.height));
          } else if (data.type === window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR) {
            store.updateBottomSafeArea(this.convertPxToVp(mainWin, data.area.bottomRect.height));
          }
        });
      } catch (winErr) {
        hilog.warn(DOMAIN, TAG, 'Fullscreen window setup warning: %{public}s', String(winErr));
      }
    });

    try {
      this.context.getApplicationContext().setColorMode(ConfigurationConstant.ColorMode.COLOR_MODE_LIGHT);
    } catch (err) {
      hilog.error(DOMAIN, TAG, 'Failed to set colorMode. Cause: %{public}s', JSON.stringify(err));
    }
  }

  onWindowStageDestroy(): void {
    hilog.info(DOMAIN, TAG, '%{public}s', 'Ability onWindowStageDestroy');
    if (this.mainWindow !== null) {
      try {
        this.mainWindow.off('avoidAreaChange');
      } catch (_err) {
        // Ignore teardown listener error
      }
      this.mainWindow = null;
    }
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