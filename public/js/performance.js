import * as THREE from 'three';

/**
 * Cadence-aware dynamic quality controller (Prompt 4).
 * Measures the device's natural rAF cadence (e.g. 16.6ms @ 60Hz or 33.3ms @ 30fps Low Power Mode)
 * so capped 30fps devices are never misclassified as slow.
 * Only steps down after two consecutive slow measurement windows.
 */
export class CadenceQualityController {
  constructor({
    dprMax,
    dprMin,
    shadowMapSize,
    enableAO = false,
    onStepDownDpr,
    onDisableAO,
    onShrinkShadows,
  }) {
    this.currentDpr = dprMax;
    this.dprMax = dprMax;
    this.dprMin = dprMin;
    this.currentShadowSize = shadowMapSize;
    this.aoEnabled = enableAO;

    this.onStepDownDpr = onStepDownDpr;
    this.onDisableAO = onDisableAO;
    this.onShrinkShadows = onShrinkShadows;

    this.rafDeltas = [];
    this.renderTimes = [];
    this.consecutiveSlowWindows = 0;
    this.windowSize = 45; // ~0.75-1.5s of rendered frames
    this.steppedDownCount = 0;
    this.stallCount50ms = 0;
    this.lastCadenceMs = 16.67;
  }

  recordRafInterval(deltaMs) {
    if (deltaMs > 4 && deltaMs < 120) {
      this.rafDeltas.push(deltaMs);
      if (this.rafDeltas.length > 60) this.rafDeltas.shift();
      const sorted = [...this.rafDeltas].sort((a, b) => a - b);
      this.lastCadenceMs = sorted[Math.floor(sorted.length * 0.5)] || 16.67;
    }
  }

  recordRenderedFrame(frameWorkMs) {
    if (frameWorkMs > 50) {
      this.stallCount50ms++;
    }
    this.renderTimes.push(frameWorkMs);
    if (this.renderTimes.length < this.windowSize) return null;

    // Evaluate window average against cadence-aware budget
    const avgWork = this.renderTimes.reduce((s, v) => s + v, 0) / this.renderTimes.length;
    this.renderTimes.length = 0;

    // Budget scales with natural cadence so 30fps Low Power Mode (~33ms) stays comfortable
    const budgetMs = Math.max(21, this.lastCadenceMs * 1.35);

    if (avgWork > budgetMs) {
      this.consecutiveSlowWindows++;
      if (this.consecutiveSlowWindows >= 2) {
        this.consecutiveSlowWindows = 0;
        return this._stepDown();
      }
    } else {
      this.consecutiveSlowWindows = 0;
    }
    return null;
  }

  _stepDown() {
    this.steppedDownCount++;

    if (this.aoEnabled) {
      this.aoEnabled = false;
      this.onDisableAO?.();
      return 'disabled-ao';
    }

    if (this.currentDpr > this.dprMin + 0.01) {
      this.currentDpr = Math.max(this.dprMin, Number((this.currentDpr - 0.15).toFixed(2)));
      this.onStepDownDpr?.(this.currentDpr);
      return `dpr:${this.currentDpr}`;
    }

    if (this.currentShadowSize > 1024) {
      this.currentShadowSize = this.currentShadowSize >= 4096 ? 2048 : 1024;
      this.onShrinkShadows?.(this.currentShadowSize);
      return `shadow:${this.currentShadowSize}`;
    }

    return null;
  }

  getStats() {
    return {
      cadenceMs: Number(this.lastCadenceMs.toFixed(2)),
      currentDpr: this.currentDpr,
      currentShadowSize: this.currentShadowSize,
      aoEnabled: this.aoEnabled,
      stallCount50ms: this.stallCount50ms,
      steppedDownCount: this.steppedDownCount,
    };
  }
}

/**
 * Reads pixels from a WebGLRenderTarget asynchronously when WebGL2 PBO + fenceSync is supported,
 * avoiding main-thread GPU pipeline stalls while generating the "Your view" ticket preview.
 */
export async function readRenderTargetToDataUrlAsync(renderer, target) {
  const w = target.width;
  const h = target.height;
  const gl = renderer.getContext();
  const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;

  const pixels = new Uint8Array(w * h * 4);

  if (isWebGL2 && typeof gl.fenceSync === 'function') {
    const props = renderer.properties.get(target);
    const fb = props.__webglFramebuffer;
    if (fb) {
      const prevFb = gl.getParameter(gl.FRAMEBUFFER_BINDING);
      const pbo = gl.createBuffer();
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, pixels.byteLength, gl.STREAM_READ);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, prevFb);

      await new Promise((resolve) => {
        const poll = () => {
          const status = gl.clientWaitSync(sync, 0, 0);
          if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED) {
            gl.deleteSync(sync);
            resolve();
          } else {
            requestAnimationFrame(poll);
          }
        };
        requestAnimationFrame(poll);
      });

      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixels);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.deleteBuffer(pbo);
      return pixelsToFlippedJpegUrl(pixels, w, h);
    }
  }

  // Fallback yield + standard readback
  await new Promise((r) => setTimeout(r, 0));
  renderer.readRenderTargetPixels(target, 0, 0, w, h, pixels);
  return pixelsToFlippedJpegUrl(pixels, w, h);
}

function pixelsToFlippedJpegUrl(pixels, w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const imgData = ctx.createImageData(w, h);
  for (let row = 0; row < h; row++) {
    const srcRow = h - 1 - row;
    imgData.data.set(pixels.subarray(srcRow * w * 4, (srcRow + 1) * w * 4), row * w * 4);
  }
  ctx.putImageData(imgData, 0, 0);
  return c.toDataURL('image/jpeg', 0.86);
}
