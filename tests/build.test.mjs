import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { buildDist } from '../scripts/build-dist.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

test('buildDist copies only minimal runtime assets & Cloudflare _headers into dist/', () => {
  const result = buildDist();
  assert.ok(fs.existsSync(path.join(ROOT, 'dist/index.html')));
  assert.ok(fs.existsSync(path.join(ROOT, 'dist/shared/stadium-config.js')));
  assert.ok(fs.existsSync(path.join(ROOT, 'dist/vendor/three/build/three.module.js')));
  assert.ok(fs.existsSync(path.join(ROOT, 'dist/assets/stadium-desktop.glb')));
  assert.ok(fs.existsSync(path.join(ROOT, 'dist/assets/stadium-mobile.glb')));
  assert.ok(fs.existsSync(path.join(ROOT, 'dist/assets/env/sky_2k.hdr')));
  assert.ok(fs.existsSync(path.join(ROOT, 'dist/assets/env/sky_1k.hdr')));

  const headers = fs.readFileSync(path.join(ROOT, 'dist/_headers'), 'utf-8');
  assert.ok(headers.includes('max-age=31536000, immutable'));
  assert.ok(!fs.existsSync(path.join(ROOT, 'dist/assets/raw')));
  assert.ok(result.totalMB < 22, `Expected compact dist size under 22 MB, got ${result.totalMB} MB`);
});
