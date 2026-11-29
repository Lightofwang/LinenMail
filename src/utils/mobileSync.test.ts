import assert from 'node:assert/strict';
import {
  FOREGROUND_SYNC_COOLDOWN_MS,
  isMobileUserAgent,
  shouldShowMobileBottomNav,
  shouldTriggerForegroundSync,
} from './mobileSync';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('mobileSync.test.ts');

test('triggers immediately on first foreground sync when accounts exist', () => {
  assert.equal(
    shouldTriggerForegroundSync({
      lastAttemptAt: 0,
      now: 1000,
      syncing: false,
      hasAccounts: true,
      visibilityState: 'visible',
    }),
    true
  );
});

test('suppresses foreground sync while hidden, syncing, or without accounts', () => {
  assert.equal(
    shouldTriggerForegroundSync({
      lastAttemptAt: 0,
      now: 50_000,
      syncing: false,
      hasAccounts: true,
      visibilityState: 'hidden',
    }),
    false
  );
  assert.equal(
    shouldTriggerForegroundSync({
      lastAttemptAt: 0,
      now: 50_000,
      syncing: true,
      hasAccounts: true,
      visibilityState: 'visible',
    }),
    false
  );
  assert.equal(
    shouldTriggerForegroundSync({
      lastAttemptAt: 0,
      now: 50_000,
      syncing: false,
      hasAccounts: false,
      visibilityState: 'visible',
    }),
    false
  );
});

test('enforces 20-second cooldown debounce between foreground syncs', () => {
  const start = 100_000;
  assert.equal(
    shouldTriggerForegroundSync({
      lastAttemptAt: start,
      now: start + FOREGROUND_SYNC_COOLDOWN_MS - 1,
      syncing: false,
      hasAccounts: true,
      visibilityState: 'visible',
    }),
    false
  );
  assert.equal(
    shouldTriggerForegroundSync({
      lastAttemptAt: start,
      now: start + FOREGROUND_SYNC_COOLDOWN_MS,
      syncing: false,
      hasAccounts: true,
      visibilityState: 'visible',
    }),
    true
  );
});

test('detects Android and iOS user agents accurately without false positives on desktop', () => {
  assert.equal(
    isMobileUserAgent(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36'
    ),
    true
  );
  assert.equal(
    isMobileUserAgent(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'
    ),
    true
  );
  assert.equal(
    isMobileUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36'
    ),
    false
  );
  assert.equal(
    isMobileUserAgent(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 Safari/605.1.15'
    ),
    false
  );
});

test('hides mobile bottom nav during detail drill-down, compose, and onboarding', () => {
  assert.equal(shouldShowMobileBottomNav('inbox', false), true);
  assert.equal(shouldShowMobileBottomNav('inbox', true), false);
  assert.equal(shouldShowMobileBottomNav('drafts', true), false);
  assert.equal(shouldShowMobileBottomNav('contacts', true), false);
  assert.equal(shouldShowMobileBottomNav('compose', false), false);
  assert.equal(shouldShowMobileBottomNav('onboarding', false), false);
  assert.equal(shouldShowMobileBottomNav('system-settings', false), true);
  assert.equal(shouldShowMobileBottomNav('account', false), true);
});

console.log(`All ${passed} mobileSync tests passed.`);
