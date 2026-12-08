import * as THREE from 'three';
import { CSS3DObject, CSS3DRenderer } from 'three/addons/renderers/CSS3DRenderer.js';
import { CRICKET_SHORTS_PLAYLIST, RING_PORTRAIT_PLAYLIST } from './playlist-config.js';

let ytApiPromise = null;
function loadYouTubeApi() {
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise((resolve) => {
    if (window.YT && window.YT.Player) {
      resolve(window.YT);
      return;
    }
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevReady?.();
      resolve(window.YT);
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => resolve(null);
    document.head.appendChild(script);
    setTimeout(() => {
      if (!window.YT || !window.YT.Player) resolve(null);
    }, 5000);
  });
  return ytApiPromise;
}

function createHolePunchMaterial() {
  return new THREE.ShaderMaterial({
    blending: THREE.NoBlending,
    depthTest: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    vertexShader: `
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      void main() {
        gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0);
      }
    `,
  });
}

function createBrandedPlaceholderTexture(title, subtitle, accentColor = '#38bdf8') {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#091124');
  grad.addColorStop(0.55, '#13254b');
  grad.addColorStop(1, '#0b132b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle broadcast diagonal stripes
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  for (let i = -512; i < 1024; i += 48) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 24, 0);
    ctx.lineTo(i - 220, 512);
    ctx.lineTo(i - 244, 512);
    ctx.closePath();
    ctx.fill();
  }

  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 8;
  ctx.strokeRect(18, 18, 476, 476);

  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('IPL 2026 · AHMEDABAD', 256, 170);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 42px system-ui, sans-serif';
  ctx.fillText(title, 256, 255);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 24px system-ui, sans-serif';
  ctx.fillText(subtitle, 256, 315);

  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.roundRect(186, 358, 140, 40, 20);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText('● LIVE FEED', 256, 385);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Manages:
 *  - 2 giant overhead screens above the pitch (3 YouTube Shorts side-by-side each = 6 panels)
 *  - 8 portrait hospitality-ring screens (2 per stand = 8 panels)
 * Composited via CSS3DRenderer behind transparent holes punched in the WebGL canvas.
 */
export class LiveScreenManager {
  constructor(scene, cssContainer, { maxLiveScreens = 6, onScreenStateChanged = null } = {}) {
    this.scene = scene;
    this.onScreenStateChanged = onScreenStateChanged;
    this.cssScene = new THREE.Scene();
    this.cssRenderer = new CSS3DRenderer();
    this.cssRenderer.setSize(window.innerWidth, window.innerHeight);
    this.cssRenderer.domElement.style.position = 'absolute';
    this.cssRenderer.domElement.style.inset = '0';
    this.cssRenderer.domElement.style.pointerEvents = 'none';
    cssContainer.appendChild(this.cssRenderer.domElement);

    this.maxLiveScreens = maxLiveScreens;
    this.soundEnabled = false;
    this.screens = [];
    this.ytReady = null;
    this.activeUnmutedId = null;
    this.lastPlayerSpawnAt = 0;

    this.holeMat = createHolePunchMaterial();
    this.frameMat = new THREE.MeshStandardMaterial({
      color: '#0f172a',
      metalness: 0.75,
      roughness: 0.35,
    });

    this._buildScreens();
  }

  _createScreenSlot({ id, position, lookAtTarget, worldW, worldH, playlist, label, subtitle }) {
    const group = new THREE.Group();
    group.position.copy(position);
    group.lookAt(lookAtTarget);

    // Steel backing housing
    const housing = new THREE.Mesh(
      new THREE.BoxGeometry(worldW + 0.5, worldH + 0.5, 0.35),
      this.frameMat
    );
    housing.position.z = -0.22;
    group.add(housing);

    // Branded static placeholder visible until video is actually playing
    const placeholderTex = createBrandedPlaceholderTexture(label, subtitle);
    const placeholderMat = new THREE.MeshBasicMaterial({ map: placeholderTex });
    const placeholderMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(worldW, worldH),
      placeholderMat
    );
    placeholderMesh.position.z = 0.02;
    group.add(placeholderMesh);

    // Transparent WebGL hole-punch plane (enabled when player is actively playing)
    const holeMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(worldW, worldH),
      this.holeMat
    );
    holeMesh.position.z = 0.02;
    holeMesh.visible = false;
    group.add(holeMesh);

    this.scene.add(group);

    // Matching CSS3D DOM wrapper
    const pxW = 360;
    const pxH = Math.round((pxW * worldH) / worldW);
    const el = document.createElement('div');
    el.className = 'stadium-screen-slot';
    el.style.width = `${pxW}px`;
    el.style.height = `${pxH}px`;
    el.style.background = '#091124';
    el.style.overflow = 'hidden';

    const playerHost = document.createElement('div');
    playerHost.id = `yt-host-${id}`;
    playerHost.style.width = '100%';
    playerHost.style.height = '100%';
    el.appendChild(playerHost);

    const cssObj = new CSS3DObject(el);
    cssObj.position.copy(position);
    cssObj.lookAt(lookAtTarget);
    const scale = worldW / pxW;
    cssObj.scale.set(scale, scale, scale);
    cssObj.visible = false;
    this.cssScene.add(cssObj);

    const slot = {
      id,
      position: position.clone(),
      playlist,
      playlistIdx: Math.floor(Math.random() * playlist.length),
      placeholderMesh,
      holeMesh,
      cssObj,
      el,
      playerHost,
      player: null,
      isPlaying: false,
      desiredLive: false,
    };
    this.screens.push(slot);
    return slot;
  }

  _buildScreens() {
    // 1. Two giant overhead pitch-edge screens (each showing 3 YouTube Shorts side-by-side)
    const overheadAngles = [0, 180]; // North & South ends above the pitch
    overheadAngles.forEach((deg, gIdx) => {
      const rad = (deg * Math.PI) / 180;
      const r = 92;
      const y = 51.5;
      const cx = r * Math.sin(rad);
      const cz = -r * Math.cos(rad);
      const center = new THREE.Vector3(cx, y, cz);
      const lookTarget = new THREE.Vector3(0, 14, 0);

      // Compute horizontal tangent right vector so 3 portrait shorts sit cleanly side-by-side
      const dirToCenter = lookTarget.clone().sub(center).normalize();
      const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dirToCenter).normalize();

      // Overhead suspension truss bar
      const barGroup = new THREE.Group();
      barGroup.position.copy(center);
      barGroup.lookAt(lookTarget);
      const truss = new THREE.Mesh(new THREE.BoxGeometry(24.5, 0.8, 0.8), this.frameMat);
      truss.position.set(0, 6.9, -0.3);
      barGroup.add(truss);
      this.scene.add(barGroup);

      for (let panel = -1; panel <= 1; panel++) {
        const panelPos = center.clone().addScaledVector(right, panel * 7.8);
        this._createScreenSlot({
          id: `giant-${gIdx}-${panel + 1}`,
          position: panelPos,
          lookAtTarget: lookTarget,
          worldW: 7.2,
          worldH: 12.6,
          playlist: CRICKET_SHORTS_PLAYLIST,
          label: `TITANS CAM ${gIdx * 3 + panel + 2}`,
          subtitle: 'Narendra Modi Stadium',
        });
      }
    });

    // 2. Eight portrait screens on the hospitality ring (2 per stand, right beside the seats)
    const standRingAngles = [
      -18, 18,   // North Stand
      72, 108,   // East Stand
      162, 198,  // South Pavilion
      252, 288,  // West Stand
    ];

    standRingAngles.forEach((deg, idx) => {
      const rad = (deg * Math.PI) / 180;
      const r = 98.8;
      const y = 25.0;
      const pos = new THREE.Vector3(r * Math.sin(rad), y, -r * Math.cos(rad));
      const lookTarget = new THREE.Vector3(0, 10, 0);

      this._createScreenSlot({
        id: `ring-${idx}`,
        position: pos,
        lookAtTarget: lookTarget,
        worldW: 4.4,
        worldH: 7.6,
        playlist: RING_PORTRAIT_PLAYLIST,
        label: `RING LIVE ${idx + 1}`,
        subtitle: 'IPL 2026 Hospitality',
      });
    });
  }

  setMaxLiveScreens(count) {
    this.maxLiveScreens = count;
  }

  setSoundEnabled(enabled) {
    this.soundEnabled = enabled;
    this._syncAudio();
  }

  _syncAudio() {
    let nearestId = null;
    if (this.soundEnabled) {
      const playing = this.screens.filter((s) => s.player && s.isPlaying);
      if (playing.length > 0) {
        playing.sort((a, b) => (a._lastDist ?? 9999) - (b._lastDist ?? 9999));
        nearestId = playing[0].id;
      }
    }
    this.activeUnmutedId = nearestId;

    for (const s of this.screens) {
      if (!s.player || typeof s.player.mute !== 'function') continue;
      try {
        if (s.id === nearestId) {
          s.player.unMute();
          s.player.setVolume(80);
        } else {
          s.player.mute();
        }
      } catch {
        // Ignore YT bridge race errors
      }
    }
  }

  async updateNearestScreens(camera, now = performance.now()) {
    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);

    const ranked = this.screens
      .map((s) => {
        const toScreen = s.position.clone().sub(camera.position);
        const dist = toScreen.length();
        s._lastDist = dist;
        const inFront = toScreen.normalize().dot(camDir) > 0.1;
        // Hysteresis bonus (-35m) prevents ping-ponging screens on small camera shifts
        const hysteresis = s.desiredLive ? -35 : 0;
        return { screen: s, score: (inFront ? dist : dist + 800) + hysteresis };
      })
      .sort((a, b) => a.score - b.score);

    const activeIds = new Set(ranked.slice(0, this.maxLiveScreens).map((x) => x.screen.id));
    let spawnedThisTick = false;

    for (const s of this.screens) {
      const shouldBeLive = activeIds.has(s.id);
      if (shouldBeLive && !s.desiredLive) {
        // Stagger new YouTube player spawns ~1s apart so main thread stays smooth
        if (!spawnedThisTick && now - this.lastPlayerSpawnAt >= 950) {
          s.desiredLive = true;
          this.lastPlayerSpawnAt = now;
          spawnedThisTick = true;
          this._ensurePlayer(s);
        }
      } else if (!shouldBeLive && s.desiredLive) {
        s.desiredLive = false;
        this._teardownPlayer(s);
      }
    }

    this._syncAudio();
  }

  async _ensurePlayer(slot) {
    if (slot.player) return;
    if (!this.ytReady) this.ytReady = loadYouTubeApi();
    const YT = await this.ytReady;
    if (!YT || !slot.desiredLive || slot.player) return;

    slot.cssObj.visible = true;
    const videoId = slot.playlist[slot.playlistIdx % slot.playlist.length];

    try {
      slot.player = new YT.Player(slot.playerHost, {
        videoId,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 1,
          mute: 1,
          controls: 0,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          loop: 1,
          playlist: slot.playlist.join(','),
        },
        events: {
          onReady: (e) => {
            e.target.mute();
            e.target.playVideo();
          },
          onStateChange: (e) => {
            if (e.data === YT.PlayerState.PLAYING) {
              slot.isPlaying = true;
              slot.placeholderMesh.visible = false;
              slot.holeMesh.visible = true;
              this._syncAudio();
              this.onScreenStateChanged?.();
            } else if (e.data === YT.PlayerState.PAUSED) {
              // Never stay paused
              e.target.playVideo();
            } else if (e.data === YT.PlayerState.ENDED) {
              slot.playlistIdx = (slot.playlistIdx + 1) % slot.playlist.length;
              e.target.loadVideoById(slot.playlist[slot.playlistIdx]);
            }
          },
          onError: () => {
            // Skip broken video gracefully, keep placeholder visible
            slot.isPlaying = false;
            slot.holeMesh.visible = false;
            slot.placeholderMesh.visible = true;
            slot.playlistIdx = (slot.playlistIdx + 1) % slot.playlist.length;
            if (slot.player && typeof slot.player.loadVideoById === 'function') {
              slot.player.loadVideoById(slot.playlist[slot.playlistIdx]);
            }
          },
        },
      });
    } catch {
      slot.isPlaying = false;
      slot.holeMesh.visible = false;
      slot.placeholderMesh.visible = true;
    }
  }

  _teardownPlayer(slot) {
    slot.isPlaying = false;
    slot.holeMesh.visible = false;
    slot.placeholderMesh.visible = true;
    slot.cssObj.visible = false;
    if (slot.player && typeof slot.player.destroy === 'function') {
      try {
        slot.player.destroy();
      } catch {
        // Ignore YT teardown errors
      }
    }
    slot.player = null;
  }

  setSize(w, h) {
    this.cssRenderer.setSize(w, h);
  }

  render(camera) {
    this.cssRenderer.render(this.cssScene, camera);
  }
}
