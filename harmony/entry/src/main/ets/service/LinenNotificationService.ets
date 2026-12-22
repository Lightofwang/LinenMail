import { notificationManager } from '@kit.NotificationKit';
import { common } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { LinenNativeBridge } from './LinenNativeBridge';
import { SyncedMailNotificationDto, SyncOutcomeDto } from './LinenNativeDtos';

const LOG_DOMAIN: number = 0x4C4D;
const LOG_TAG: string = 'LinenNotification';

export class LinenNotificationService {
  private static nextId: number = 1001;

  static async isEnabled(): Promise<boolean> {
    try {
      return await notificationManager.isNotificationEnabled();
    } catch (_err) {
      return false;
    }
  }

  static async requestEnable(context: common.UIAbilityContext): Promise<boolean> {
    try {
      const enabled: boolean = await notificationManager.isNotificationEnabled();
      if (enabled) {
        return true;
      }
      await notificationManager.requestEnableNotification(context);
      return await notificationManager.isNotificationEnabled();
    } catch (err) {
      hilog.warn(LOG_DOMAIN, LOG_TAG, 'Notification permission prompt skipped: %{public}s', String(err));
      return false;
    }
  }

  static async notifySyncOutcome(outcome: SyncOutcomeDto): Promise<number> {
    if (!outcome.notifyEnabled) {
      return 0;
    }
    if (outcome.incomingNotifications.length === 0) {
      return 0;
    }
    if (LinenNativeBridge.isInQuietHours(outcome.quietNightMode)) {
      hilog.info(LOG_DOMAIN, LOG_TAG, 'Quiet night mode active; suppressing %{public}d mail alerts',
        outcome.incomingNotifications.length);
      return 0;
    }

    const enabled: boolean = await LinenNotificationService.isEnabled();
    if (!enabled) {
      return 0;
    }

    const list: SyncedMailNotificationDto[] = outcome.incomingNotifications;
    if (list.length === 1) {
      const item: SyncedMailNotificationDto = list[0];
      const title: string = item.sender.length > 0 ? item.sender : item.senderEmail;
      const body: string = item.preview.length > 0 ? `${item.subject} — ${item.preview}` : item.subject;
      const published: boolean = await LinenNotificationService.publishBasic(title, body, item.ruleName ?? '新邮件');
      return published ? 1 : 0;
    }

    const first: SyncedMailNotificationDto = list[0];
    const title: string = `收到 ${list.length} 封新邮件`;
    const summary: string = `${first.sender}：${first.subject} 等 ${list.length} 封`;
    const published: boolean = await LinenNotificationService.publishBasic(title, summary, '素笺收件箱');
    return published ? list.length : 0;
  }

  private static async publishBasic(title: string, text: string, additionalText: string): Promise<boolean> {
    try {
      const content: notificationManager.NotificationBasicContent = {
        title: title,
        text: text,
        additionalText: additionalText
      };
      const notificationContent: notificationManager.NotificationContent = {
        notificationContentType: notificationManager.ContentType.NOTIFICATION_CONTENT_BASIC_TEXT,
        normal: content
      };
      const request: notificationManager.NotificationRequest = {
        id: LinenNotificationService.nextId,
        notificationSlotType: notificationManager.SlotType.CONTENT_INFORMATION,
        content: notificationContent
      };
      LinenNotificationService.nextId += 1;
      await notificationManager.publish(request);
      return true;
    } catch (err) {
      hilog.error(LOG_DOMAIN, LOG_TAG, 'Failed to publish mail notification: %{public}s', String(err));
      return false;
    }
  }
}
