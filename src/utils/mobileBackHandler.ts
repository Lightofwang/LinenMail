import { useEffect, useRef } from 'react';
import { AppRoute } from '../types/mail';

type BackInterceptor = () => boolean;

const interceptorStack: BackInterceptor[] = [];

/**
 * Registers a LIFO back-gesture interceptor (e.g. for modals, bottom sheets,
 * drawers, or expanded search bars). Returning `true` consumes the back event.
 */
export function registerMobileBackInterceptor(handler: BackInterceptor): () => void {
  interceptorStack.push(handler);
  return () => {
    const idx = interceptorStack.lastIndexOf(handler);
    if (idx !== -1) {
      interceptorStack.splice(idx, 1);
    }
  };
}

/**
 * Invokes registered back interceptors from newest to oldest.
 * Returns `true` if any active overlay consumed the back gesture.
 */
export function dispatchMobileBackInterceptors(): boolean {
  for (let i = interceptorStack.length - 1; i >= 0; i -= 1) {
    try {
      if (interceptorStack[i]()) {
        return true;
      }
    } catch {
      // Ignore interceptor runtime errors so back navigation never gets stuck
    }
  }
  return false;
}

/**
 * React hook that automatically intercepts Android back gestures while a local
 * modal, bottom sheet, or drawer is open.
 */
export function useMobileBackHandler(enabled: boolean, onBack: () => void): void {
  const callbackRef = useRef(onBack);
  callbackRef.current = onBack;

  useEffect(() => {
    if (!enabled) return;
    return registerMobileBackInterceptor(() => {
      callbackRef.current();
      return true;
    });
  }, [enabled]);
}

export interface AndroidBackContext {
  overlayHandled: boolean;
  activeRoute: AppRoute;
  mobileDetailOpen: boolean;
  hasSearchQuery: boolean;
  activeFolder: string;
  hasTagFilter: boolean;
  nowMs: number;
  lastExitAttemptMs: number;
  exitWindowMs?: number;
}

export type AndroidBackDecision =
  | { type: 'overlay-handled'; result: 'handled' }
  | { type: 'close-compose'; result: 'handled' }
  | { type: 'close-detail'; result: 'handled' }
  | { type: 'clear-search'; result: 'handled' }
  | { type: 'reset-to-inbox-folder'; result: 'handled' }
  | { type: 'switch-to-inbox-tab'; result: 'handled' }
  | { type: 'prompt-exit'; result: 'handled' }
  | { type: 'exit-app'; result: 'exit' };

export const ANDROID_EXIT_DOUBLE_BACK_WINDOW_MS = 2000;

/**
 * Pure state-machine resolver implementing standard Android mobile App back-gesture
 * semantics (overlay -> secondary screen -> search -> sub-folder -> home tab -> double-back exit).
 */
export function resolveAndroidBackAction(ctx: AndroidBackContext): AndroidBackDecision {
  if (ctx.overlayHandled) {
    return { type: 'overlay-handled', result: 'handled' };
  }
  if (ctx.activeRoute === 'compose') {
    return { type: 'close-compose', result: 'handled' };
  }
  if (ctx.mobileDetailOpen) {
    return { type: 'close-detail', result: 'handled' };
  }
  if (ctx.hasSearchQuery) {
    return { type: 'clear-search', result: 'handled' };
  }
  if (ctx.activeRoute === 'inbox' && (ctx.activeFolder !== 'inbox' || ctx.hasTagFilter)) {
    return { type: 'reset-to-inbox-folder', result: 'handled' };
  }
  if (
    ctx.activeRoute === 'contacts' ||
    ctx.activeRoute === 'system-settings' ||
    ctx.activeRoute === 'account' ||
    ctx.activeRoute === 'drafts'
  ) {
    return { type: 'switch-to-inbox-tab', result: 'handled' };
  }
  if (ctx.activeRoute === 'onboarding') {
    return { type: 'exit-app', result: 'exit' };
  }

  const windowMs = ctx.exitWindowMs ?? ANDROID_EXIT_DOUBLE_BACK_WINDOW_MS;
  if (ctx.lastExitAttemptMs > 0 && ctx.nowMs - ctx.lastExitAttemptMs <= windowMs) {
    return { type: 'exit-app', result: 'exit' };
  }
  return { type: 'prompt-exit', result: 'handled' };
}
