import assert from 'node:assert/strict';
import test from 'node:test';
import { detectDevicePreset } from '../public/js/device-preset.js';

const mockWin = (innerWidth, coarse = false) => ({
  innerWidth,
  matchMedia: () => ({ matches: coarse }),
});

test('detectDevicePreset matches Prompt 3 desktop, mobile, iPhone, weak Android, and ?hq rules', () => {
  const desktop = detectDevicePreset('', { userAgent: 'Mozilla/5.0 Macintosh', hardwareConcurrency: 8 }, mockWin(1440, false));
  assert.equal(desktop.profile, 'desktop');
  assert.equal(desktop.dprMax, 1.5);
  assert.equal(desktop.maxLiveScreens, 6);
  assert.equal(desktop.blurPanels, true);
  assert.equal(desktop.useSmallSky, false);

  const iphone = detectDevicePreset('', { userAgent: 'Mozilla/5.0 iPhone CPU iPhone OS 18_0', hardwareConcurrency: 2 }, mockWin(390, true));
  assert.equal(iphone.profile, 'mobile');
  assert.equal(iphone.isLowEnd, false); // iPhones are never marked low-end
  assert.equal(iphone.dprMax, 2.0);
  assert.equal(iphone.dprMin, 1.5);
  assert.equal(iphone.shadowMapSize, 2048);
  assert.equal(iphone.useSmallSky, false);
  assert.equal(iphone.maxLiveScreens, 3);
  assert.equal(iphone.blurPanels, false);

  const weakAndroid = detectDevicePreset('', { userAgent: 'Mozilla/5.0 Linux; Android 13', deviceMemory: 2, hardwareConcurrency: 4 }, mockWin(360, true));
  assert.equal(weakAndroid.profile, 'mobile-low');
  assert.equal(weakAndroid.isLowEnd, true);
  assert.equal(weakAndroid.useSmallSky, true);

  const forcedMobile = detectDevicePreset('?mobile', { userAgent: 'Mozilla/5.0 Macintosh', hardwareConcurrency: 12 }, mockWin(1440, false));
  assert.equal(forcedMobile.isMobile, true);
  assert.equal(forcedMobile.maxLiveScreens, 3);

  const forcedDesktop = detectDevicePreset('?desktop', { userAgent: 'Mozilla/5.0 iPhone' }, mockWin(390, true));
  assert.equal(forcedDesktop.isMobile, false);
  assert.equal(forcedDesktop.maxLiveScreens, 6);

  const hq = detectDevicePreset('?hq', { userAgent: 'Mozilla/5.0 Macintosh', hardwareConcurrency: 12 }, mockWin(1440, false));
  assert.equal(hq.profile, 'hq');
  assert.equal(hq.shadowMapSize, 4096);
  assert.equal(hq.enableAO, true);
  assert.equal(hq.clearCoatSeats, true);
  assert.equal(hq.maxLiveScreens, 14);
});
