import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  SKYBOX_SUITES,
  STANDS,
  formatInr,
} from '../shared/stadium-config.js';
import {
  confirmBooking,
  fetchBlockSeats,
  fetchMatchSummary,
  fetchMatches,
  fetchTakenSeats,
  holdSeat,
  releaseSeatHold,
} from './api.js';
import { CameraRig } from './camera-rig.js';
import { installStadiumColorGrade } from './color-grade.js';
import { detectDevicePreset } from './device-preset.js';
import { buildPhotorealEnvironment } from './environment.js';
import {
  CadenceQualityController,
  readRenderTargetToDataUrlAsync,
} from './performance.js';
import { generateTicketQrSvg } from './qr.js';
import { LiveScreenManager } from './screens.js';
import { StadiumSeatManager } from './seats.js';
import { SkyboxManager } from './skybox.js';
import { buildImpostorParkTrees } from './trees.js';

class StadiumBookingApp {
  constructor() {
    this.preset = detectDevicePreset();
    document.body.classList.add(this.preset.isMobile ? 'mode-mobile' : 'mode-desktop');
    if (this.preset.isHQ) document.body.classList.add('mode-hq');

    this.canvas = document.getElementById('webgl-canvas');
    this.cssLayer = document.getElementById('css3d-layer');
    this.loadingOverlay = document.getElementById('loading-overlay');
    this.loadingBar = document.getElementById('loading-bar');
    this.loadingStatus = document.getElementById('loading-status');

    this.matchSelect = document.getElementById('match-select');
    this.btnBack = document.getElementById('btn-back');
    this.btnRefresh = document.getElementById('btn-refresh');
    this.breadcrumbsEl = document.getElementById('breadcrumbs');
    this.hoverChip = document.getElementById('hover-chip');
    this.standQuickbar = document.getElementById('stand-quickbar');

    this.seatCard = document.getElementById('seat-card');
    this.seatPreviewImg = document.getElementById('seat-preview-img');
    this.cardKicker = document.getElementById('card-kicker');
    this.cardTitle = document.getElementById('card-title');
    this.cardMeta = document.getElementById('card-meta');
    this.cardPrice = document.getElementById('card-price');
    this.cardActionsSeat = document.getElementById('card-actions-seat');
    this.cardActionsSkybox = document.getElementById('card-actions-skybox');
    this.btnUpgrade = document.getElementById('btn-upgrade');
    this.btnKeepSeat = document.getElementById('btn-keep-seat');
    this.skyboxSelect = document.getElementById('skybox-select');
    this.btnSkyboxView = document.getElementById('btn-skybox-view');
    this.btnSkyboxBook = document.getElementById('btn-skybox-book');
    this.btnSkyboxBack = document.getElementById('btn-skybox-back');

    this.viewHud = document.getElementById('view-hud');
    this.btnChooseAnother = document.getElementById('btn-choose-another');
    this.btnConfirmOpen = document.getElementById('btn-confirm-open');

    this.ticketModal = document.getElementById('ticket-modal');
    this.btnModalClose = document.getElementById('btn-modal-close');
    this.bookingForm = document.getElementById('booking-form');
    this.checkoutSummary = document.getElementById('checkout-summary');
    this.skyboxQtyGroup = document.getElementById('skybox-qty-group');
    this.skyboxAvailBadge = document.getElementById('skybox-avail-badge');
    this.skyboxQtyInput = document.getElementById('skybox-qty');
    this.btnQtyMinus = document.getElementById('btn-qty-minus');
    this.btnQtyPlus = document.getElementById('btn-qty-plus');
    this.btnSubmitBooking = document.getElementById('btn-submit-booking');
    this.checkoutError = document.getElementById('checkout-error');
    this.ticketConfirmed = document.getElementById('ticket-confirmed');
    this.btnDoneAerial = document.getElementById('btn-done-aerial');

    // App State
    this.holdToken = crypto.randomUUID ? crypto.randomUUID() : `hold-${Date.now()}`;
    this.matches = [];
    this.currentMatchId = null;
    this.summary = null;
    this.mode = 'AERIAL';
    this.selectedStandId = null;
    this.selectedBlockId = null;
    this.selectedSeat = null;
    this.selectedSkybox = null;
    this.isInSkyboxView = false;

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = { x: 0, y: 0 };
    this.isPointerDown = false;
    this.pendingTap = null; // Mobile tap-to-preview state

    // Render-on-demand & telemetry state (Prompt 4)
    this.dirty = true;
    this.shadowsStale = true;
    this.lastDrawAt = 0;
    this.lastScreenUpdateAt = 0;
    this.lastCameraMoveAt = performance.now();
    this.lastRafAt = performance.now();
    this.renderedFrames = 0;
    this.shadowBakes = 0;
    this.lastViewport = {
      w: window.innerWidth,
      h: window.innerHeight,
      dpr: Math.min(window.devicePixelRatio || 1, this.preset.dprMax),
    };

    this._initThree();
    this._bindEvents();
    this._exposeTelemetry();
  }

  _initThree() {
    this.scene = new THREE.Scene();
    this.scene.background = null; // Transparent so CSS3DRenderer shows through screen holes

    this.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.5, 1600);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: this.preset.antialias,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.preset.dprMax));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false; // Cached shadows: only re-bake when marked stale
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    installStadiumColorGrade(this.renderer, 1.08);

    // Offscreen target for rendering "Your view" ticket preview
    this.previewTarget = new THREE.WebGLRenderTarget(420, 220);
    this.previewCamera = new THREE.PerspectiveCamera(58, 420 / 220, 0.4, 900);

    this._addCricketPitchAccents();

    this.cameraRig = new CameraRig(this.camera, this.canvas, () => {
      this.lastCameraMoveAt = performance.now();
      this.markDirty();
    });
    this.seatManager = new StadiumSeatManager(this.scene, {
      clearCoatSeats: this.preset.clearCoatSeats,
    });
    this.skyboxManager = new SkyboxManager(this.scene);
    this.screenManager = new LiveScreenManager(this.scene, this.cssLayer, {
      maxLiveScreens: this.preset.maxLiveScreens,
      onScreenStateChanged: () => this.markDirty(),
    });

    this.composer = null;
    this.gtaoPass = null;
    if (this.preset.enableAO) {
      this._initHQPostProcessing();
    }

    this.qualityController = new CadenceQualityController({
      dprMax: this.preset.dprMax,
      dprMin: this.preset.dprMin,
      shadowMapSize: this.preset.shadowMapSize,
      enableAO: this.preset.enableAO,
      onDisableAO: () => {
        if (this.gtaoPass) this.gtaoPass.enabled = false;
        this.markDirty();
      },
      onStepDownDpr: (newDpr) => {
        const applied = Math.min(window.devicePixelRatio || 1, newDpr);
        this.renderer.setPixelRatio(applied);
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        if (this.composer) {
          this.composer.setPixelRatio(applied);
          this.composer.setSize(window.innerWidth, window.innerHeight);
        }
        this.lastViewport.dpr = applied;
        this.markDirty();
      },
      onShrinkShadows: (newSize) => {
        if (this.envRig?.sunLight) {
          this.envRig.sunLight.shadow.mapSize.set(newSize, newSize);
          this.envRig.sunLight.shadow.map?.dispose();
          this.envRig.sunLight.shadow.map = null;
          this.markShadowsStale();
        }
      },
    });
  }

  markDirty() {
    this.dirty = true;
  }

  markShadowsStale() {
    this.shadowsStale = true;
    this.dirty = true;
  }

  _initHQPostProcessing() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const rt = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      samples: 4, // 4x MSAA preserves razor-sharp edges & eliminates seat moire
    });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.preset.dprMax));
    this.composer.setSize(w, h);

    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);

    // Smooth, noise-free Ground-Truth Ambient Occlusion tuned for stadium scale
    this.gtaoPass = new GTAOPass(this.scene, this.camera, w, h);
    this.gtaoPass.blendIntensity = 0.42;
    this.gtaoPass.updateGtaoMaterial({
      radius: 1.2,
      distanceExponent: 1.6,
      thickness: 2.0,
      scale: 1.0,
      samples: 16,
    });
    this.composer.addPass(this.gtaoPass);

    // Subtle broadcast bloom on floodlights, scoreboards, and sun highlights
    const bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.16, 0.35, 0.94);
    this.composer.addPass(bloomPass);

    const outputPass = new OutputPass();
    this.composer.addPass(outputPass);
  }

  _addCricketPitchAccents() {
    // 30-yard cricket fielding circle & boundary rope accents on the pitch
    const circlePts = [];
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      circlePts.push(new THREE.Vector3(27.4 * Math.cos(a), 0.22, 27.4 * Math.sin(a)));
    }
    const innerCircle = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(circlePts),
      new THREE.LineBasicMaterial({ color: '#f8fafc', transparent: true, opacity: 0.75 })
    );
    this.scene.add(innerCircle);

    const boundaryPts = [];
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      boundaryPts.push(new THREE.Vector3(76 * Math.cos(a), 0.25, 76 * Math.sin(a)));
    }
    const boundaryRope = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(boundaryPts),
      new THREE.LineBasicMaterial({ color: '#fbbf24' })
    );
    this.scene.add(boundaryRope);

    // Cricket stumps at North (-10.06m) & South (+10.06m) ends of the 22-yard pitch
    const stumpMat = new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.4 });
    const stumpGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.72, 6);
    for (const zEnd of [-10.06, 10.06]) {
      for (const xOff of [-0.11, 0, 0.11]) {
        const stump = new THREE.Mesh(stumpGeo, stumpMat);
        stump.position.set(xOff, 0.52, zEnd);
        this.scene.add(stump);
      }
    }
  }

  async start() {
    const defaultMatchId = 'match-33';
    this._setProgress(20, 'Loading stadium, HDRI sky & match data…');
    const [{ matches }, , envRig, defaultSummary, defaultTaken] = await Promise.all([
      fetchMatches(),
      this._loadStadiumModel(),
      buildPhotorealEnvironment(this.scene, this.renderer, {
        useSmallSky: this.preset.useSmallSky,
        shadowMapSize: this.preset.shadowMapSize,
        isHQ: this.preset.isHQ,
      }),
      fetchMatchSummary(defaultMatchId),
      fetchTakenSeats(defaultMatchId, { compact: true }),
    ]);
    this.envRig = envRig;
    buildImpostorParkTrees(this.scene, this.renderer, envRig.sunDir, {
      count: this.preset.treeCount,
    });
    this.matches = matches;

    this.matchSelect.replaceChildren(
      ...matches.map((m) => {
        const opt = document.createElement('option');
        opt.value = m.id;
        opt.textContent = `Match ${m.matchNo} · ${m.shortDate} · ${m.homeShort} vs ${m.awayShort} (${m.timeIst})`;
        return opt;
      })
    );

    const defaultMatch = matches.find((m) => m.id === defaultMatchId) || matches[0];
    this.matchSelect.value = defaultMatch.id;

    this._setProgress(82, 'Syncing 132,000 stadium seats…');
    if (defaultMatch.id === defaultMatchId) {
      this.currentMatchId = defaultMatchId;
      this.summary = defaultSummary;
      this.seatManager.applyTakenData(defaultTaken);
      this.skyboxManager.updateSuiteAvailability(defaultSummary.skyboxes);
      this._renderStandQuickbar();
    } else {
      await this.loadMatch(defaultMatch.id);
    }

    this._setProgress(94, 'Pre-compiling shaders & caching shadows…');
    this.camera.position.set(240, 210, 270);
    this.cameraRig.controls.target.set(0, 12, 0);
    this.cameraRig.controls.update();
    this.seatManager.prewarm(this.renderer, this.scene, this.camera);
    this.markShadowsStale();
    this._drawFrameNow(performance.now());

    this._setProgress(100, 'Ready!');
    this._updateUiForMode();

    setTimeout(() => {
      this.loadingOverlay.classList.add('fade-out');
      this.cameraRig.enterAerial(false);
    }, 220);

    this._animate();
  }

  _setProgress(pct, label) {
    const scale = Math.max(0.05, Math.min(1, pct / 100));
    this.loadingBar.style.transform = `scaleX(${scale})`;
    if (label) this.loadingStatus.textContent = label;
  }

  _loadStadiumModel() {
    const loader = new GLTFLoader();
    const url = this.preset.glbUrl;
    return new Promise((resolve, reject) => {
      loader.load(
        url,
        (gltf) => {
          const root = gltf.scene;
          root.traverse((obj) => {
            if (obj.isMesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
            }
          });
          this.scene.add(root);
          resolve(root);
        },
        (xhr) => {
          if (xhr.total) {
            const pct = 25 + Math.round((xhr.loaded / xhr.total) * 45);
            this._setProgress(pct, 'Loading Narendra Modi Stadium 3D model…');
          }
        },
        reject
      );
    });
  }

  async loadMatch(matchId) {
    this.currentMatchId = matchId;
    const [summary, takenData] = await Promise.all([
      fetchMatchSummary(matchId),
      fetchTakenSeats(matchId),
    ]);
    this.summary = summary;
    this.seatManager.applyTakenData(takenData);
    this.skyboxManager.updateSuiteAvailability(summary.skyboxes);
    this._renderStandQuickbar();
    this._goAerial(true);
  }

  _renderStandQuickbar() {
    if (!this.summary) return;
    this.standQuickbar.replaceChildren(
      ...this.summary.stands.map((s) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'stand-pill';
        btn.dataset.stand = s.id;

        const nameSpan = document.createElement('span');
        nameSpan.textContent = s.name;

        const priceSpan = document.createElement('span');
        priceSpan.className = 'price-tag';
        priceSpan.textContent = `from ${formatInr(s.minPriceInr)}`;

        btn.append(nameSpan, priceSpan);
        return btn;
      })
    );
  }

  _bindEvents() {
    const handleResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, this.qualityController.currentDpr);
      if (w === this.lastViewport.w && h === this.lastViewport.h && dpr === this.lastViewport.dpr) {
        return;
      }
      this.lastViewport = { w, h, dpr };
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w, h);
      this.screenManager.setSize(w, h);
      if (this.composer) {
        this.composer.setPixelRatio(dpr);
        this.composer.setSize(w, h);
      }
      this._drawFrameNow(performance.now());
    };
    window.addEventListener('resize', handleResize);

    // Prevent black screens on tab switch, page restore, or focus regain
    const redrawNow = () => {
      if (!document.hidden) this._drawFrameNow(performance.now());
    };
    document.addEventListener('visibilitychange', redrawNow);
    window.addEventListener('pageshow', redrawNow);
    window.addEventListener('focus', redrawNow);

    // WebGL context loss & restoration recovery
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.envRig?.rebuildLighting(this.renderer);
      this.markShadowsStale();
      this._drawFrameNow(performance.now());
    });

    this.matchSelect.addEventListener('change', (e) => {
      this._releaseActiveHold();
      this.loadMatch(e.target.value);
    });

    this.btnBack.addEventListener('click', () => this.stepBack());

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!this.ticketModal.classList.contains('hidden')) {
          this.ticketModal.classList.add('hidden');
        } else {
          this.stepBack();
        }
      }
    });

    this.btnRefresh.addEventListener('click', () => {
      this._releaseActiveHold();
      this.loadingOverlay.classList.remove('fade-out');
      this.loadingOverlay.classList.add('instant');
      this._setProgress(15, 'Reloading Narendra Modi Stadium…');
      requestAnimationFrame(() => window.location.reload());
    });

    this.breadcrumbsEl.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-step]');
      if (!btn) return;
      const step = btn.dataset.step;
      if (step === 'AERIAL') this._goAerial();
      else if (step === 'STAND' && this.selectedStandId) this.goStand(this.selectedStandId);
      else if (step === 'BLOCK' && this.selectedBlockId) this.goBlock(this.selectedBlockId);
    });

    this.standQuickbar.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-stand]');
      if (btn) this.goStand(btn.dataset.stand);
    });

    // Pointer Hover & Click Picking on WebGL Canvas
    this.canvas.addEventListener('pointerdown', (e) => {
      this.isPointerDown = true;
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.preset.isMobile || e.pointerType === 'touch') return;
      if (this.cameraRig.isFlying() || this.mode === 'VIEW' || this.mode === 'SEAT' || this.mode === 'SKYBOX') {
        this._hideHoverChip();
        return;
      }
      this._handleHover(e.clientX, e.clientY);
    });

    this.canvas.addEventListener('pointerup', (e) => {
      this.isPointerDown = false;
      const moved = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      if (moved > 8 || this.cameraRig.isFlying()) return;
      this._handleClick(e.clientX, e.clientY, this.preset.isMobile || e.pointerType === 'touch');
    });

    this.canvas.addEventListener('pointercancel', () => {
      this.isPointerDown = false;
    });

    // Seat Card Actions
    this.btnUpgrade.addEventListener('click', () => this.goSkybox());
    this.btnKeepSeat.addEventListener('click', () => {
      this.isInSkyboxView = false;
      this.goViewFromSeat();
    });
    this.btnSkyboxView.addEventListener('click', () => {
      this.isInSkyboxView = true;
      this.goViewFromSkybox();
    });
    this.btnSkyboxBook.addEventListener('click', () => {
      this.isInSkyboxView = true;
      this._openCheckoutModal();
    });
    this.skyboxSelect.addEventListener('change', (e) => {
      this.goSkybox(e.target.value);
    });
    this.btnSkyboxBack.addEventListener('click', () => {
      this.selectedSkybox = null;
      this.isInSkyboxView = false;
      if (this.selectedSeat) this.goSeat(this.selectedSeat);
      else this._goAerial();
    });

    this.skyboxQtyInput.addEventListener('input', () => this._syncCheckoutQuantityUi());
    this.btnQtyMinus.addEventListener('click', () => {
      const cur = parseInt(this.skyboxQtyInput.value, 10) || 1;
      this.skyboxQtyInput.value = String(Math.max(1, cur - 1));
      this._syncCheckoutQuantityUi();
    });
    this.btnQtyPlus.addEventListener('click', () => {
      const cur = parseInt(this.skyboxQtyInput.value, 10) || 1;
      this.skyboxQtyInput.value = String(Math.min(6, cur + 1));
      this._syncCheckoutQuantityUi();
    });

    // First-person View Actions
    this.btnChooseAnother.addEventListener('click', () => {
      this._releaseActiveHold();
      if (this.selectedBlockId) this.goBlock(this.selectedBlockId);
      else this._goAerial();
    });
    this.btnConfirmOpen.addEventListener('click', () => this._openCheckoutModal());

    // Checkout & QR Modal
    this.btnModalClose.addEventListener('click', () => this.ticketModal.classList.add('hidden'));
    this.bookingForm.addEventListener('submit', (e) => this._submitBooking(e));
    this.btnDoneAerial.addEventListener('click', () => {
      this.ticketModal.classList.add('hidden');
      this._goAerial();
    });
  }

  _updatePointer(clientX, clientY) {
    this.pointer.x = (clientX / window.innerWidth) * 2 - 1;
    this.pointer.y = -(clientY / window.innerHeight) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

  _handleHover(clientX, clientY) {
    this._updatePointer(clientX, clientY);
    this.markDirty();

    if (this.mode === 'AERIAL') {
      const hits = this.raycaster.intersectObjects(this.seatManager.hitProxies, false);
      if (hits.length > 0) {
        const standId = hits[0].object.userData.standId;
        this.seatManager.setHoveredStand(standId);
        const stand = this.summary.stands.find((s) => s.id === standId);
        this._showHoverChip(
          clientX,
          clientY,
          `${stand.name} · ${stand.availableSeats.toLocaleString('en-IN')} left · from ${formatInr(stand.minPriceInr)}`
        );
        this.canvas.style.cursor = 'pointer';
        return;
      }
      this.seatManager.setHoveredStand(null);
      this._hideHoverChip();
      this.canvas.style.cursor = 'grab';
      return;
    }

    if (this.mode === 'STAND') {
      const standProxies = this.seatManager.hitProxies.filter(
        (p) => p.userData.standId === this.selectedStandId
      );
      const hits = this.raycaster.intersectObjects(standProxies, false);
      if (hits.length > 0) {
        const blockId = hits[0].object.userData.blockId;
        this.seatManager.setHoveredBlock(blockId);
        const b = this.summary.blocks.find((x) => x.id === blockId);
        const stand = this.summary.stands.find((s) => s.id === b.standId);
        this._showHoverChip(
          clientX,
          clientY,
          `${stand.name} · ${b.tierLabel} · ${b.name} · ${b.availableSeats} left · ${formatInr(b.priceInr)}`
        );
        this.canvas.style.cursor = 'pointer';
        return;
      }
      this.seatManager.setHoveredBlock(null);
      this._hideHoverChip();
      this.canvas.style.cursor = 'grab';
      return;
    }

    if (this.mode === 'BLOCK' && this.seatManager.activeDetailMesh) {
      const hits = this.raycaster.intersectObject(this.seatManager.activeDetailMesh, false);
      if (hits.length > 0 && hits[0].instanceId !== undefined) {
        const idx = hits[0].instanceId;
        const seat = this.seatManager.activeDetailMesh.userData.seats[idx];
        const taken = this.seatManager.takenFlags[seat.seatIndex] === 1;
        this.seatManager.setHoveredSeatLocal(taken ? null : idx);
        this._showHoverChip(
          clientX,
          clientY,
          taken
            ? `Row ${seat.row} · Seat ${seat.seatNumber} · Taken`
            : `Row ${seat.row} · Seat ${seat.seatNumber} · ${formatInr(seat.priceInr)}`
        );
        this.canvas.style.cursor = taken ? 'not-allowed' : 'pointer';
        return;
      }
      this.seatManager.setHoveredSeatLocal(null);
      this._hideHoverChip();
      this.canvas.style.cursor = 'grab';
    }
  }

  async _handleClick(clientX, clientY, isTap = false) {
    this._updatePointer(clientX, clientY);

    if (this.mode === 'AERIAL') {
      const hits = this.raycaster.intersectObjects(this.seatManager.hitProxies, false);
      if (hits.length > 0) {
        const standId = hits[0].object.userData.standId;
        if (isTap && (!this.pendingTap || this.pendingTap.kind !== 'stand' || this.pendingTap.id !== standId)) {
          this.pendingTap = { kind: 'stand', id: standId };
          this.seatManager.setHoveredStand(standId);
          const stand = this.summary.stands.find((s) => s.id === standId);
          this._showHoverChip(
            clientX,
            clientY,
            `${stand.name} · ${stand.availableSeats.toLocaleString('en-IN')} left · from ${formatInr(stand.minPriceInr)} · Tap again to enter`,
            true
          );
          return;
        }
        this.pendingTap = null;
        this.goStand(standId);
      } else if (isTap) {
        this.pendingTap = null;
        this.seatManager.setHoveredStand(null);
        this._hideHoverChip();
      }
      return;
    }

    if (this.mode === 'STAND') {
      const standProxies = this.seatManager.hitProxies.filter(
        (p) => p.userData.standId === this.selectedStandId
      );
      const hits = this.raycaster.intersectObjects(standProxies, false);
      if (hits.length > 0) {
        const blockId = hits[0].object.userData.blockId;
        if (isTap && (!this.pendingTap || this.pendingTap.kind !== 'block' || this.pendingTap.id !== blockId)) {
          this.pendingTap = { kind: 'block', id: blockId };
          this.seatManager.setHoveredBlock(blockId);
          const b = this.summary.blocks.find((x) => x.id === blockId);
          const stand = this.summary.stands.find((s) => s.id === b.standId);
          this._showHoverChip(
            clientX,
            clientY,
            `${stand.name} · ${b.tierLabel} · ${b.name} · ${b.availableSeats} left · ${formatInr(b.priceInr)} · Tap again`,
            true
          );
          return;
        }
        this.pendingTap = null;
        this.goBlock(blockId);
      } else if (isTap) {
        this.pendingTap = null;
        this.seatManager.setHoveredBlock(null);
        this._hideHoverChip();
      }
      return;
    }

    if (this.mode === 'BLOCK' && this.seatManager.activeDetailMesh) {
      const hits = this.raycaster.intersectObject(this.seatManager.activeDetailMesh, false);
      if (hits.length > 0 && hits[0].instanceId !== undefined) {
        const idx = hits[0].instanceId;
        const seat = this.seatManager.activeDetailMesh.userData.seats[idx];
        if (this.seatManager.takenFlags[seat.seatIndex] === 1) {
          if (isTap) {
            this._showHoverChip(clientX, clientY, `Row ${seat.row} · Seat ${seat.seatNumber} · Taken`, true);
          }
          return;
        }
        if (isTap && (!this.pendingTap || this.pendingTap.kind !== 'seat' || this.pendingTap.id !== seat.seatIndex)) {
          this.pendingTap = { kind: 'seat', id: seat.seatIndex };
          this.seatManager.setHoveredSeatLocal(idx);
          this._showHoverChip(
            clientX,
            clientY,
            `Row ${seat.row} · Seat ${seat.seatNumber} · ${formatInr(seat.priceInr)} · Tap again to pick`,
            true
          );
          return;
        }
        this.pendingTap = null;
        try {
          await holdSeat(this.currentMatchId, seat.seatIndex, this.holdToken);
          this.goSeat(seat);
        } catch (err) {
          this._showHoverChip(clientX, clientY, err.message, isTap);
        }
      } else if (isTap) {
        this.pendingTap = null;
        this.seatManager.setHoveredSeatLocal(null);
        this._hideHoverChip();
      }
    }
  }

  _showHoverChip(x, y, text, mobilePinned = false) {
    this.hoverChip.textContent = text;
    this.hoverChip.classList.toggle('mobile-pinned', mobilePinned);
    if (!mobilePinned) {
      this.hoverChip.style.left = `${Math.min(window.innerWidth - 220, Math.max(12, x))}px`;
      this.hoverChip.style.top = `${Math.max(70, y)}px`;
    }
    this.hoverChip.classList.remove('hidden');
  }

  _hideHoverChip() {
    this.hoverChip.classList.add('hidden');
  }

  async _releaseActiveHold() {
    if (this.selectedSeat && this.currentMatchId) {
      const seatIndex = this.selectedSeat.seatIndex;
      this.selectedSeat = null;
      this.seatManager.setSelectedSeat(null);
      try {
        await releaseSeatHold(this.currentMatchId, seatIndex, this.holdToken);
      } catch {
        // Ignore expired hold cleanup
      }
    }
  }

  _goAerial(immediate = false) {
    this._releaseActiveHold();
    this.mode = 'AERIAL';
    this.selectedStandId = null;
    this.selectedBlockId = null;
    this.selectedSkybox = null;
    this.isInSkyboxView = false;
    this.seatManager.setHoveredStand(null);
    this.seatManager.setHoveredBlock(null);
    this.seatManager.deactivateBlockDetail();
    this._hideHoverChip();
    this.cameraRig.enterAerial(immediate);
    this.markShadowsStale();
    this._updateUiForMode();
  }

  goStand(standId) {
    this._releaseActiveHold();
    const stand = STANDS.find((s) => s.id === standId);
    if (!stand) return;
    this.mode = 'STAND';
    this.selectedStandId = standId;
    this.selectedBlockId = null;
    this.selectedSkybox = null;
    this.seatManager.setHoveredStand(standId);
    this.seatManager.setHoveredBlock(null);
    this.seatManager.deactivateBlockDetail();
    this._hideHoverChip();
    this.cameraRig.enterStand(stand.centerAngleDeg);
    this.markShadowsStale();
    this._updateUiForMode();
  }

  async goBlock(blockId) {
    this._releaseActiveHold();
    const pose = this.seatManager.getBlockCenterPose(blockId);
    if (!pose) return;

    this.mode = 'BLOCK';
    this.selectedBlockId = blockId;
    this.selectedStandId = pose.block.standId;
    this.selectedSkybox = null;
    this.seatManager.setHoveredStand(null);
    this.seatManager.setHoveredBlock(null);
    this.seatManager.activateBlockDetail(blockId);
    this._hideHoverChip();
    this.cameraRig.enterBlock(pose);
    this.markShadowsStale();
    this._updateUiForMode();

    // Sync latest live holds/bookings from backend for this block
    try {
      const { seats } = await fetchBlockSeats(this.currentMatchId, blockId);
      for (const s of seats) {
        this.seatManager.takenFlags[s.seatIndex] = s.status === 'available' ? 0 : 1;
      }
      this.seatManager.refreshAllColors();
    } catch {
      // Non-fatal fallback to match bitmap
    }
  }

  goSeat(seat) {
    this.mode = 'SEAT';
    this.selectedSeat = seat;
    this.selectedSkybox = null;
    this.isInSkyboxView = false;
    this.seatManager.setSelectedSeat(seat.seatIndex);
    this._hideHoverChip();
    this.cameraRig.enterSeat(seat);

    const block = this.summary.blocks.find((b) => b.id === seat.blockId);
    const stand = this.summary.stands.find((s) => s.id === seat.standId);
    const upgradeSuite = SKYBOX_SUITES[0];
    const diff = Math.max(0, upgradeSuite.priceInr - seat.priceInr);

    this.cardKicker.textContent = `${stand.name.toUpperCase()} · ${block.tierLabel.toUpperCase()}`;
    this.cardTitle.textContent = `${block.name} · Row ${seat.row} · Seat ${seat.seatNumber}`;
    this.cardMeta.textContent = `${seat.gate} · ${block.category}`;
    this.cardPrice.textContent = formatInr(seat.priceInr);
    this.btnUpgrade.textContent = `Upgrade · +${formatInr(diff)}`;

    this.skyboxSelect.classList.add('hidden');
    this.cardActionsSeat.classList.remove('hidden');
    this.cardActionsSkybox.classList.add('hidden');

    this._renderSeatPreview(new THREE.Vector3(seat.x, seat.y + 1.15, seat.z));
    this._updateUiForMode();
  }

  _getLiveSkybox(skyboxId) {
    const id = skyboxId || SKYBOX_SUITES[0].id;
    return this.summary?.skyboxes?.find((s) => s.id === id) || SKYBOX_SUITES[0];
  }

  goSkybox(skyboxId = null) {
    this.mode = 'SKYBOX';
    const targetId =
      skyboxId ||
      this.selectedSkybox?.id ||
      this.summary?.skyboxes?.find((s) => s.availableSeats > 0)?.id ||
      SKYBOX_SUITES[0].id;

    const suiteData = this.skyboxManager.getSuiteData(targetId);
    const liveSuite = this._getLiveSkybox(targetId);
    this.selectedSkybox = liveSuite;
    this.isInSkyboxView = true;

    this.cameraRig.enterSkybox(suiteData);
    this.skyboxManager.updateSuiteAvailability(this.summary?.skyboxes);

    // Populate suite picker showing live availability per match
    if (this.summary?.skyboxes) {
      this.skyboxSelect.replaceChildren(
        ...this.summary.skyboxes.map((s) => {
          const opt = document.createElement('option');
          opt.value = s.id;
          opt.textContent = `${s.name} · ${s.availableSeats}/${s.totalSeats} left · ${formatInr(s.priceInr)}`;
          return opt;
        })
      );
      this.skyboxSelect.value = targetId;
      this.skyboxSelect.classList.remove('hidden');
    }

    this.cardKicker.textContent = `SOUTH PAVILION · VIP HOSPITALITY`;
    this.cardTitle.textContent = liveSuite.name;
    this.cardMeta.textContent = `${liveSuite.floor} · ${liveSuite.availableSeats} of ${liveSuite.totalSeats} seats left`;
    this.cardPrice.textContent = `${formatInr(liveSuite.priceInr)} / seat`;

    this.btnSkyboxBook.disabled = liveSuite.availableSeats <= 0;
    this.btnSkyboxBook.textContent =
      liveSuite.availableSeats <= 0 ? 'Sold Out' : `Book Skybox (${liveSuite.availableSeats} left)`;

    this.cardActionsSeat.classList.add('hidden');
    this.cardActionsSkybox.classList.remove('hidden');

    this._renderSeatPreview(suiteData.eyePos);
    this._updateUiForMode();
  }

  goViewFromSeat() {
    if (!this.selectedSeat) return;
    this.mode = 'VIEW';
    const eye = new THREE.Vector3(this.selectedSeat.x, this.selectedSeat.y + 1.15, this.selectedSeat.z);
    this.cameraRig.enterView(eye, new THREE.Vector3(0, 1.0, 0));
    this._updateUiForMode();
  }

  goViewFromSkybox() {
    const suiteData = this.skyboxManager.getSuiteData(this.selectedSkybox?.id || SKYBOX_SUITES[0].id);
    this.mode = 'VIEW';
    this.cameraRig.enterView(suiteData.eyePos, new THREE.Vector3(0, 1.0, 0));
    this._updateUiForMode();
  }

  stepBack() {
    if (this.mode === 'VIEW') {
      if (this.isInSkyboxView && this.selectedSkybox) this.goSkybox();
      else if (this.selectedSeat) this.goSeat(this.selectedSeat);
      else this._goAerial();
    } else if (this.mode === 'SKYBOX') {
      if (this.selectedSeat) this.goSeat(this.selectedSeat);
      else this._goAerial();
    } else if (this.mode === 'SEAT') {
      this._releaseActiveHold();
      this.goBlock(this.selectedBlockId);
    } else if (this.mode === 'BLOCK') {
      this.goStand(this.selectedStandId);
    } else if (this.mode === 'STAND') {
      this._goAerial();
    }
  }

  async _renderSeatPreview(eyePos) {
    // Render crisp "Your view" thumbnail into offscreen target and read back asynchronously
    const prevTarget = this.renderer.getRenderTarget();
    const prevClearAlpha = this.renderer.getClearAlpha();

    this.previewCamera.position.copy(eyePos);
    this.previewCamera.lookAt(0, 1.0, 0);
    this.previewCamera.updateProjectionMatrix();

    this.renderer.setRenderTarget(this.previewTarget);
    this.renderer.setClearColor('#1e3a5f', 1);
    this.renderer.clear();
    this.renderer.render(this.scene, this.previewCamera);

    this.renderer.setRenderTarget(prevTarget);
    this.renderer.setClearColor(0x000000, prevClearAlpha);

    try {
      this.seatPreviewImg.src = await readRenderTargetToDataUrlAsync(this.renderer, this.previewTarget);
    } catch {
      // Non-fatal if context lost during preview readback
    }
  }

  _syncCheckoutQuantityUi() {
    if (!this.isInSkyboxView || !this.selectedSkybox) return;
    const liveBox = this._getLiveSkybox(this.selectedSkybox.id);
    this.selectedSkybox = liveBox;
    const avail = liveBox.availableSeats;
    const total = liveBox.totalSeats || 6;

    this.skyboxAvailBadge.textContent =
      avail > 0 ? `${avail} of ${total} seats available` : `Sold out (0 of ${total})`;
    this.skyboxAvailBadge.classList.toggle('sold-out', avail <= 0);

    const rawQty = parseInt(this.skyboxQtyInput.value, 10);
    const qty = Number.isFinite(rawQty) ? rawQty : 0;

    if (avail <= 0) {
      this.checkoutError.textContent = `All ${total} seats in ${liveBox.name} are sold out for this match.`;
      this.checkoutError.classList.remove('hidden');
      this.btnSubmitBooking.disabled = true;
      this.btnSubmitBooking.textContent = 'Sold Out';
      return;
    }

    if (qty < 1) {
      this.checkoutError.textContent = 'Please select at least 1 skybox seat.';
      this.checkoutError.classList.remove('hidden');
      this.btnSubmitBooking.disabled = true;
      return;
    }

    if (qty > avail) {
      this.checkoutError.textContent = `Only ${avail} seat${avail === 1 ? '' : 's'} available in ${liveBox.name} for this match.`;
      this.checkoutError.classList.remove('hidden');
      this.btnSubmitBooking.disabled = true;
      this.btnSubmitBooking.textContent = `Only ${avail} Seat${avail === 1 ? '' : 's'} Available`;
      return;
    }

    this.checkoutError.classList.add('hidden');
    this.btnSubmitBooking.disabled = false;
    this.btnSubmitBooking.textContent = `Confirm ${qty} Skybox Seat${qty === 1 ? '' : 's'} · ${formatInr(liveBox.priceInr * qty)}`;
  }

  _openCheckoutModal() {
    const match = this.summary.match;
    this.bookingForm.classList.remove('hidden');
    this.ticketConfirmed.classList.add('hidden');
    this.checkoutError.classList.add('hidden');

    if (this.isInSkyboxView && this.selectedSkybox) {
      const liveBox = this._getLiveSkybox(this.selectedSkybox.id);
      this.selectedSkybox = liveBox;
      this.skyboxQtyGroup.classList.remove('hidden');
      this.skyboxQtyInput.value = liveBox.availableSeats > 0 ? '1' : '0';
      this.checkoutSummary.textContent = `${match.title} · ${liveBox.name} · ${formatInr(liveBox.priceInr)} / seat`;
      this._syncCheckoutQuantityUi();
    } else if (this.selectedSeat) {
      this.skyboxQtyGroup.classList.add('hidden');
      this.btnSubmitBooking.disabled = false;
      this.btnSubmitBooking.textContent = 'Issue QR Ticket & Mark Seat Taken';
      const block = this.summary.blocks.find((b) => b.id === this.selectedSeat.blockId);
      this.checkoutSummary.textContent = `${match.title} · ${block.name} · Row ${this.selectedSeat.row}, Seat ${this.selectedSeat.seatNumber} · ${formatInr(this.selectedSeat.priceInr)}`;
    }

    this.ticketModal.classList.remove('hidden');
  }

  async _submitBooking(e) {
    e.preventDefault();
    this.checkoutError.classList.add('hidden');

    const fanName = document.getElementById('fan-name').value.trim();
    const fanEmail = document.getElementById('fan-email').value.trim();

    try {
      const payload = {
        holdToken: this.holdToken,
        fanName,
        fanEmail,
      };
      if (this.isInSkyboxView && this.selectedSkybox) {
        const qty = parseInt(this.skyboxQtyInput.value, 10) || 1;
        payload.skyboxId = this.selectedSkybox.id;
        payload.skyboxQuantity = qty;
        if (this.selectedSeat) payload.seatIndex = this.selectedSeat.seatIndex;
      } else if (this.selectedSeat) {
        payload.seatIndex = this.selectedSeat.seatIndex;
      }

      const ticket = await confirmBooking(this.currentMatchId, payload);

      if (ticket.isSkybox && this.summary?.skyboxes) {
        const box = this.summary.skyboxes.find((s) => s.id === ticket.skyboxId);
        if (box) {
          box.bookedSeats = ticket.skyboxBookedSeats;
          box.availableSeats = ticket.skyboxAvailableSeats;
          box.status = box.availableSeats > 0 ? 'available' : 'sold_out';
        }
        this.skyboxManager.updateSuiteAvailability(this.summary.skyboxes);
        this.markDirty();
      } else if (!ticket.isSkybox && Number.isInteger(ticket.seatIndex)) {
        // Update local seat state immediately so booked seat turns red
        this.seatManager.markSeatTaken(ticket.seatIndex);
        this.selectedSeat = null;
        this.seatManager.setSelectedSeat(null);
        this.markDirty();
      }

      document.getElementById('ticket-code').textContent = ticket.bookingCode;
      document.getElementById('ticket-match').textContent = ticket.match.title;
      document.getElementById('ticket-datetime').textContent = `${ticket.match.date} · ${ticket.match.timeIst} · Narendra Modi Stadium`;
      document.getElementById('t-seat-label').textContent = ticket.seatLabel;
      document.getElementById('t-gate').textContent = ticket.gate;
      document.getElementById('t-fan').textContent = ticket.fanName;
      document.getElementById('t-price').textContent = formatInr(ticket.priceInr);
      document.getElementById('ticket-qr-svg').innerHTML = generateTicketQrSvg(ticket.qrPayload, 132);

      this.bookingForm.classList.add('hidden');
      this.ticketConfirmed.classList.remove('hidden');
    } catch (err) {
      this.checkoutError.textContent = err.message;
      this.checkoutError.classList.remove('hidden');
    }
  }

  _updateUiForMode() {
    this.skyboxManager.setVisible(this.mode !== 'BLOCK' && this.mode !== 'SEAT');
    this.btnBack.classList.toggle('hidden', this.mode === 'AERIAL');
    this.standQuickbar.classList.toggle('hidden', this.mode !== 'AERIAL');
    this.seatCard.classList.toggle('hidden', this.mode !== 'SEAT' && this.mode !== 'SKYBOX');
    this.viewHud.classList.toggle('hidden', this.mode !== 'VIEW');

    // Breadcrumbs
    const crumbs = [{ step: 'AERIAL', label: 'Stadium' }];
    if (this.selectedStandId && this.summary) {
      const st = this.summary.stands.find((s) => s.id === this.selectedStandId);
      if (st) crumbs.push({ step: 'STAND', label: st.name });
    }
    if (this.selectedBlockId && this.summary) {
      const bl = this.summary.blocks.find((b) => b.id === this.selectedBlockId);
      if (bl) crumbs.push({ step: 'BLOCK', label: bl.code });
    }
    if (this.mode === 'SEAT' && this.selectedSeat) {
      crumbs.push({ step: 'SEAT', label: `R${this.selectedSeat.row}·S${this.selectedSeat.seatNumber}` });
    } else if (this.mode === 'SKYBOX' && this.selectedSkybox) {
      crumbs.push({ step: 'SKYBOX', label: 'Birla Skybox' });
    } else if (this.mode === 'VIEW') {
      crumbs.push({ step: 'VIEW', label: 'Your View' });
    }

    this.breadcrumbsEl.replaceChildren(
      ...crumbs.map((c, i) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.step = c.step;
        btn.className = `crumb ${i === crumbs.length - 1 ? 'active' : ''}`;
        btn.textContent = c.label;
        return btn;
      })
    );
  }

  _drawFrameNow(now) {
    const workStart = performance.now();

    if (this.shadowsStale) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowsStale = false;
      this.shadowBakes++;
    }

    this.screenManager.render(this.camera);
    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.dirty = false;
    this.lastDrawAt = now;
    this.renderedFrames++;

    const workMs = performance.now() - workStart;
    this.qualityController.recordRenderedFrame(workMs);
  }

  _exposeTelemetry() {
    window.__STADIUM_PERF__ = {
      getStats: () => ({
        profile: this.preset.profile,
        mode: this.mode,
        renderedFrames: this.renderedFrames,
        shadowBakes: this.shadowBakes,
        ...this.qualityController.getStats(),
      }),
    };
  }

  _animate() {
    requestAnimationFrame(() => this._animate());

    const now = performance.now();
    this.qualityController.recordRafInterval(now - this.lastRafAt);
    this.lastRafAt = now;

    const cameraMoved = this.cameraRig.update(now);
    if (cameraMoved) {
      this.lastCameraMoveAt = now;
      this.dirty = true;
    }

    // Swap live YouTube players only when camera has been still for 1s (2s on phones) with no finger down
    const idleGateMs = this.preset.isMobile ? 2000 : 1000;
    const cameraStillLongEnough = now - this.lastCameraMoveAt >= idleGateMs;
    if (
      !this.cameraRig.isFlying() &&
      !this.isPointerDown &&
      cameraStillLongEnough &&
      now - this.lastScreenUpdateAt > 1500
    ) {
      this.lastScreenUpdateAt = now;
      this.screenManager.updateNearestScreens(this.camera, now);
    }

    // Render on demand: skip draw if idle (1s safety net ensures freshness)
    const safetyRedraw = now - this.lastDrawAt >= 1000;
    if (!this.dirty && !safetyRedraw && !this.cameraRig.isFlying()) {
      return;
    }

    this._drawFrameNow(now);
  }
}

const reportFatal = (err) => {
  console.error('Failed to start Narendra Modi Stadium Booking App:', err);
  const el = document.getElementById('loading-status');
  if (el) el.textContent = `Error loading stadium: ${err?.message || err}`;
};

window.addEventListener('error', (e) => reportFatal(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => reportFatal(e.reason));

try {
  const app = new StadiumBookingApp();
  app.start().catch(reportFatal);
} catch (err) {
  reportFatal(err);
}
