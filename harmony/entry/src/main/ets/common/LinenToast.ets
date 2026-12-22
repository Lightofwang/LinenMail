import { UIContext } from '@kit.ArkUI';
import { hilog } from '@kit.PerformanceAnalysisKit';

const LOG_DOMAIN: number = 0x4C4D;
const LOG_TAG: string = 'LinenToast';

export function showLinenToast(uiContext: UIContext, message: string, durationMs?: number): void {
  if (message.trim().length === 0) {
    return;
  }
  try {
    uiContext.getPromptAction().showToast({
      message: message,
      duration: durationMs ?? 1800
    });
  } catch (err) {
    hilog.warn(LOG_DOMAIN, LOG_TAG, 'showToast skipped: %{public}s', String(err));
  }
}
