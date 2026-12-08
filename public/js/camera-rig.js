import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Manages smooth eased camera flights and mode-specific Orbit / First-Person Look controls.
 */
export class CameraRig {
  constructor(camera, domElement, onCameraChange) {
    this.camera = camera;
    this.domElement = domElement;
    this.onCameraChange = onCameraChange;

    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 420;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.35;
    this.controls.addEventListener('change', () => this.onCameraChange?.());

    this.mode = 'AERIAL';
    this.flight = null;

    // First-person look state (VIEW mode)
    this.fpState = {
      active: false,
      yaw: 0,
      pitch: 0,
      baseYaw: 0,
      dragging: false,
      lastX: 0,
      lastY: 0,
      pinchDist: 0,
    };

    this._bindFirstPersonEvents();
  }

  _bindFirstPersonEvents() {
    const el = this.domElement;

    el.addEventListener('pointerdown', (e) => {
      if (!this.fpState.active) return;
      this.fpState.dragging = true;
      this.fpState.lastX = e.clientX;
      this.fpState.lastY = e.clientY;
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.fpState.active || !this.fpState.dragging) return;
      const dx = e.clientX - this.fpState.lastX;
      const dy = e.clientY - this.fpState.lastY;
      this.fpState.lastX = e.clientX;
      this.fpState.lastY = e.clientY;

      this.fpState.yaw = THREE.MathUtils.clamp(
        this.fpState.yaw - dx * 0.004,
        this.fpState.baseYaw - 1.15,
        this.fpState.baseYaw + 1.15
      );
      this.fpState.pitch = THREE.MathUtils.clamp(this.fpState.pitch - dy * 0.004, -0.55, 0.65);
      this._applyFirstPersonOrientation();
      this.onCameraChange?.();
    });

    window.addEventListener('pointerup', () => {
      this.fpState.dragging = false;
    });

    el.addEventListener(
      'wheel',
      (e) => {
        if (!this.fpState.active) return;
        e.preventDefault();
        this.camera.fov = THREE.MathUtils.clamp(this.camera.fov + e.deltaY * 0.03, 28, 72);
        this.camera.updateProjectionMatrix();
        this.onCameraChange?.();
      },
      { passive: false }
    );

    // Touch pinch-to-zoom in VIEW mode
    el.addEventListener(
      'touchstart',
      (e) => {
        if (!this.fpState.active || e.touches.length !== 2) return;
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        this.fpState.pinchDist = Math.hypot(dx, dy);
      },
      { passive: true }
    );

    el.addEventListener(
      'touchmove',
      (e) => {
        if (!this.fpState.active || e.touches.length !== 2) return;
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        const delta = this.fpState.pinchDist - dist;
        this.fpState.pinchDist = dist;
        this.camera.fov = THREE.MathUtils.clamp(this.camera.fov + delta * 0.14, 28, 72);
        this.camera.updateProjectionMatrix();
        this.onCameraChange?.();
      },
      { passive: false }
    );
  }

  _applyFirstPersonOrientation() {
    const euler = new THREE.Euler(this.fpState.pitch, this.fpState.yaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(euler);
  }

  isFlying() {
    return this.flight !== null;
  }

  flyTo({ position, target, duration = 1100, mode = this.mode, fov = 52, onComplete }) {
    this.mode = mode;
    this.fpState.active = false;
    this.controls.enabled = false;
    this.controls.autoRotate = false;

    this.flight = {
      startPos: this.camera.position.clone(),
      endPos: position.clone(),
      startTarget: this.controls.target.clone(),
      endTarget: target.clone(),
      startFov: this.camera.fov,
      endFov: fov,
      startTime: performance.now(),
      duration,
      onComplete,
    };
    this.onCameraChange?.();
  }

  enterAerial(immediate = false) {
    const pos = new THREE.Vector3(165, 132, 185);
    const target = new THREE.Vector3(0, 12, 0);
    if (immediate) {
      this.mode = 'AERIAL';
      this.fpState.active = false;
      this.camera.position.copy(pos);
      this.camera.fov = 50;
      this.camera.updateProjectionMatrix();
      this.controls.target.copy(target);
      this.controls.enabled = true;
      this.controls.autoRotate = true;
      this.controls.minDistance = 120;
      this.controls.maxDistance = 360;
      this.controls.maxPolarAngle = Math.PI * 0.45;
      this.controls.update();
      return;
    }

    this.flyTo({
      position: pos,
      target,
      duration: 1200,
      mode: 'AERIAL',
      fov: 50,
      onComplete: () => {
        this.controls.enabled = true;
        this.controls.autoRotate = true;
        this.controls.minDistance = 120;
        this.controls.maxDistance = 360;
        this.controls.maxPolarAngle = Math.PI * 0.45;
      },
    });
  }

  enterStand(centerAngleDeg) {
    const rad = (centerAngleDeg * Math.PI) / 180;
    // Stand position is at (sin, 0, -cos); place camera on opposite inner half looking across at the stand
    const standFocus = new THREE.Vector3(112 * Math.sin(rad), 24, -112 * Math.cos(rad));
    const camPos = new THREE.Vector3(-42 * Math.sin(rad), 78, 42 * Math.cos(rad));

    this.flyTo({
      position: camPos,
      target: standFocus,
      duration: 1100,
      mode: 'STAND',
      fov: 52,
      onComplete: () => {
        this.controls.enabled = true;
        this.controls.minDistance = 35;
        this.controls.maxDistance = 240;
        this.controls.maxPolarAngle = Math.PI * 0.49;
      },
    });
  }

  enterBlock(blockPose) {
    const { x, y, z, rad } = blockPose;
    const inwardX = -Math.sin(rad);
    const inwardZ = Math.cos(rad);
    const camPos = new THREE.Vector3(x + inwardX * 26, y + 14, z + inwardZ * 26);
    const target = new THREE.Vector3(x, y + 1.5, z);

    this.flyTo({
      position: camPos,
      target,
      duration: 1000,
      mode: 'BLOCK',
      fov: 48,
      onComplete: () => {
        this.controls.enabled = true;
        this.controls.minDistance = 8;
        this.controls.maxDistance = 95;
        this.controls.maxPolarAngle = Math.PI * 0.49;
      },
    });
  }

  enterSeat(seat) {
    const inwardX = Math.sin(seat.yaw);
    const inwardZ = Math.cos(seat.yaw);
    const camPos = new THREE.Vector3(seat.x + inwardX * 4.5, seat.y + 2.4, seat.z + inwardZ * 4.5);
    const target = new THREE.Vector3(seat.x, seat.y + 0.55, seat.z);

    this.flyTo({
      position: camPos,
      target,
      duration: 850,
      mode: 'SEAT',
      fov: 45,
      onComplete: () => {
        this.controls.enabled = true;
        this.controls.minDistance = 2.5;
        this.controls.maxDistance = 30;
      },
    });
  }

  enterSkybox(suiteData) {
    this.flyTo({
      position: suiteData.cameraPos,
      target: suiteData.cameraTarget,
      duration: 1050,
      mode: 'SKYBOX',
      fov: 54,
      onComplete: () => {
        this.controls.enabled = true;
        this.controls.minDistance = 2;
        this.controls.maxDistance = 18;
      },
    });
  }

  enterView(eyePos, lookTarget = new THREE.Vector3(0, 1.0, 0)) {
    this.flyTo({
      position: eyePos,
      target: lookTarget,
      duration: 950,
      mode: 'VIEW',
      fov: 56,
      onComplete: () => {
        const dir = lookTarget.clone().sub(eyePos).normalize();
        const yaw = Math.atan2(-dir.x, -dir.z);
        const pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -0.95, 0.95));
        this.fpState.active = true;
        this.fpState.baseYaw = yaw;
        this.fpState.yaw = yaw;
        this.fpState.pitch = pitch;
        this._applyFirstPersonOrientation();
      },
    });
  }

  update(now = performance.now()) {
    if (this.flight) {
      const elapsed = now - this.flight.startTime;
      const rawT = Math.min(1, elapsed / this.flight.duration);
      const t = easeInOutCubic(rawT);

      this.camera.position.lerpVectors(this.flight.startPos, this.flight.endPos, t);
      this.controls.target.lerpVectors(this.flight.startTarget, this.flight.endTarget, t);
      this.camera.fov = THREE.MathUtils.lerp(this.flight.startFov, this.flight.endFov, t);
      this.camera.updateProjectionMatrix();
      this.camera.lookAt(this.controls.target);

      if (rawT >= 1) {
        const cb = this.flight.onComplete;
        this.flight = null;
        cb?.();
      }
      return true;
    }

    if (this.controls.enabled && !this.fpState.active) {
      return this.controls.update();
    }
    return false;
  }
}
