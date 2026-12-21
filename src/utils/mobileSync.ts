import { AppRoute } from '../types/mail';

export const FOREGROUND_SYNC_COOLDOWN_MS = 20_000;

export interface ForegroundSyncCheck {
  lastAttemptAt: number;
  now: number;
  syncing: boolean;
  hasAccounts: boolean;
  visibilityState: DocumentVisibilityState | 'visible' | 'hidden';
  cooldownMs?: number;
}

/**
 * Pure guard for pure-local foreground-triggered sync (app launch & foreground resume).
 * Prevents redundant IMAP connections when switching apps rapidly while ensuring
 * immediate incremental sync whenever the user returns to LinenMail.
 */
export function shouldTriggerForegroundSync(input: ForegroundSyncCheck): boolean {
  if (input.visibilityState !== 'visible') return false;
  if (input.syncing) return false;
  if (!input.hasAccounts) return false;
  const cooldown = input.cooldownMs ?? FOREGROUND_SYNC_COOLDOWN_MS;
  if (input.lastAttemptAt <= 0) return true;
  return input.now - input.lastAttemptAt >= cooldown;
}

/**
 * Detects mobile operating systems (Android / iOS / HarmonyOS) from the user agent string.
 */
export function isMobileUserAgent(userAgent?: string): boolean {
  const ua =
    userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');
  return /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|OpenHarmony/i.test(ua);
}

/**
 * Determines whether the mobile bottom navigation bar should be displayed.
 * Hidden during full-screen drill-down reading, compose, or onboarding.
 */
export function shouldShowMobileBottomNav(
  route: AppRoute,
  mobileDetailOpen: boolean
): boolean {
  if (route === 'compose' || route === 'onboarding') return false;
  if (
    mobileDetailOpen &&
    (route === 'inbox' || route === 'drafts' || route === 'contacts')
  ) {
    return false;
  }
  return true;
}
