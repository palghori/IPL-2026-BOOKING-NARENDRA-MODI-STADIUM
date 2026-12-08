import assert from 'node:assert/strict';
import test from 'node:test';
import { CadenceQualityController } from '../public/js/performance.js';

test('CadenceQualityController respects 30fps iOS Low Power Mode & steps down only after 2 slow windows', () => {
  const events = [];
  const ctrl = new CadenceQualityController({
    dprMax: 2.0,
    dprMin: 1.5,
    shadowMapSize: 4096,
    enableAO: true,
    onDisableAO: () => events.push('ao-off'),
    onStepDownDpr: (dpr) => events.push(`dpr-${dpr}`),
    onShrinkShadows: (sz) => events.push(`shadow-${sz}`),
  });

  // Simulate iOS Low Power Mode: 33.3ms rAF cadence, 26ms frame work (under 33.3*1.35 = 45ms budget)
  for (let i = 0; i < 60; i++) ctrl.recordRafInterval(33.3);
  for (let i = 0; i < 100; i++) ctrl.recordRenderedFrame(26);
  assert.equal(events.length, 0, 'Should NOT step down during 30fps Low Power Mode');

  // Switch to 60Hz cadence (16.6ms -> budget = 22.4ms)
  for (let i = 0; i < 60; i++) ctrl.recordRafInterval(16.67);

  // One slow window (45 frames @ 28ms) must not step down yet
  for (let i = 0; i < 45; i++) ctrl.recordRenderedFrame(28);
  assert.equal(events.length, 0);

  // Second consecutive slow window disables AO first
  for (let i = 0; i < 45; i++) ctrl.recordRenderedFrame(28);
  assert.deepEqual(events, ['ao-off']);

  // Next 2 slow windows step down DPR smoothly and clamp at 1.5x minimum for phones
  for (let w = 0; w < 10; w++) {
    for (let i = 0; i < 45; i++) ctrl.recordRenderedFrame(28);
  }
  assert.ok(ctrl.currentDpr >= 1.5, `DPR must never drop below 1.5 on phones (got ${ctrl.currentDpr})`);
  assert.ok(events.some((e) => e.startsWith('shadow-')));
});
