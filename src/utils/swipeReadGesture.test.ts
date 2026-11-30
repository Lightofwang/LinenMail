import assert from 'node:assert/strict';
import {
  clampSwipeOffset,
  resolveSwipeAxis,
  shouldCommitSwipeRead,
  SWIPE_MAX_OFFSET_PX,
  SWIPE_TRIGGER_THRESHOLD_PX,
} from './swipeReadGesture';

function runTest(name: string, fn: () => void) {
  fn();
  console.log(`  ✓ ${name}`);
}

console.log('swipeReadGesture.test.ts');

runTest('stays pending for tiny touch jitter', () => {
  assert.equal(resolveSwipeAxis(4, 3, 'pending'), 'pending');
  assert.equal(resolveSwipeAxis(-8, 5, 'pending'), 'pending');
});

runTest('locks to vertical when scrolling up or down', () => {
  assert.equal(resolveSwipeAxis(4, 14, 'pending'), 'vertical');
  assert.equal(resolveSwipeAxis(12, -16, 'pending'), 'vertical');
  assert.equal(resolveSwipeAxis(50, 2, 'vertical'), 'vertical');
});

runTest('locks to horizontal when dragging decisively sideways', () => {
  assert.equal(resolveSwipeAxis(18, 4, 'pending'), 'horizontal');
  assert.equal(resolveSwipeAxis(-20, -6, 'pending'), 'horizontal');
  assert.equal(resolveSwipeAxis(2, 40, 'horizontal'), 'horizontal');
});

runTest('clamps swipe offset with rubber-band resistance beyond threshold', () => {
  assert.equal(clampSwipeOffset(40), 40);
  assert.equal(clampSwipeOffset(-SWIPE_TRIGGER_THRESHOLD_PX), -SWIPE_TRIGGER_THRESHOLD_PX);

  const dampedRight = clampSwipeOffset(SWIPE_TRIGGER_THRESHOLD_PX + 40);
  assert.ok(dampedRight > SWIPE_TRIGGER_THRESHOLD_PX && dampedRight < SWIPE_MAX_OFFSET_PX);

  assert.equal(clampSwipeOffset(400), SWIPE_MAX_OFFSET_PX);
  assert.equal(clampSwipeOffset(-400), -SWIPE_MAX_OFFSET_PX);
});

runTest('commits swipe read toggle only for horizontal drags past threshold', () => {
  assert.equal(shouldCommitSwipeRead(SWIPE_TRIGGER_THRESHOLD_PX, 'horizontal'), true);
  assert.equal(shouldCommitSwipeRead(-SWIPE_TRIGGER_THRESHOLD_PX, 'horizontal'), true);
  assert.equal(shouldCommitSwipeRead(SWIPE_TRIGGER_THRESHOLD_PX - 1, 'horizontal'), false);
  assert.equal(shouldCommitSwipeRead(SWIPE_TRIGGER_THRESHOLD_PX + 10, 'vertical'), false);
  assert.equal(shouldCommitSwipeRead(SWIPE_TRIGGER_THRESHOLD_PX + 10, 'pending'), false);
});

console.log('All 5 swipeReadGesture tests passed.');
