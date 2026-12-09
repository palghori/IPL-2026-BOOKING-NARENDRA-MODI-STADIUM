import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BLOCKS,
  TOTAL_BOWL_SEATS,
  generateSeatsForBlock,
  getTierElevation,
  isInitiallyTaken,
} from '../shared/stadium-config.js';

const COLOR_AVAILABLE = new THREE.Color('#2563eb');
const COLOR_TAKEN = new THREE.Color('#dc2626');
const COLOR_SELECTED = new THREE.Color('#f97316');
const COLOR_DIMMED = new THREE.Color('#64748b');
const COLOR_HOVER_STAND = new THREE.Color('#38bdf8');
const COLOR_HOVER_BLOCK = new THREE.Color('#fbbf24');
const COLOR_HOVER_SEAT = new THREE.Color('#fb923c');

/**
 * Creates a ~12-triangle low-poly stadium chair (seat pan + tilted backrest)
 * for distant GPU instancing across all 64 blocks.
 */
function createLowPolySeatGeometry() {
  // Seat pan: 2 tris top + 4 tris front/sides (~6 tris)
  const pan = new THREE.BoxGeometry(0.48, 0.08, 0.44);
  pan.translate(0, 0.24, 0.04);

  const back = new THREE.BoxGeometry(0.48, 0.48, 0.08);
  back.rotateX(-0.14);
  back.translate(0, 0.50, -0.18);

  const merged = mergeGeometries([pan, back], false);
  pan.dispose();
  back.dispose();
  merged.scale(0.82, 0.92, 0.82);
  merged.computeVertexNormals();
  return merged;
}

/**
 * Creates a higher-detail contoured stadium chair with armrests & headrest lip
 * used exclusively for the zoomed-in active block.
 */
function createHighDetailSeatGeometry() {
  const parts = [];

  // Rounded ergonomic seat cushion
  const cushion = new RoundedBoxGeometry(0.50, 0.11, 0.46, 3, 0.035);
  cushion.translate(0, 0.25, 0.05);
  parts.push(cushion);

  // Rounded reclined backrest
  const back = new RoundedBoxGeometry(0.49, 0.56, 0.095, 3, 0.032);
  back.rotateX(-0.16);
  back.translate(0, 0.52, -0.17);
  parts.push(back);

  // Rounded armrests + support stanchions
  for (const side of [-1, 1]) {
    const arm = new RoundedBoxGeometry(0.065, 0.055, 0.39, 2, 0.018);
    arm.translate(side * 0.265, 0.42, 0.02);
    parts.push(arm);

    const post = new RoundedBoxGeometry(0.05, 0.18, 0.06, 2, 0.012);
    post.translate(side * 0.265, 0.32, -0.08);
    parts.push(post);
  }

  // Pedestal base
  const leg = new THREE.CylinderGeometry(0.05, 0.075, 0.22, 8);
  leg.translate(0, 0.11, 0);
  parts.push(leg);

  // Normalize all parts to non-indexed so RoundedBoxGeometry + CylinderGeometry merge cleanly
  const normalized = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  const merged = mergeGeometries(normalized, false);
  for (const p of parts) p.dispose();
  for (const p of normalized) p.dispose();
  merged.scale(0.82, 0.92, 0.82);
  merged.computeVertexNormals();
  return merged;
}

/**
 * Builds an invisible sloped wedge proxy matching a block's tier area
 * for gap-free hover/click picking in AERIAL and STAND modes.
 */
function createBlockHitProxy(block) {
  const halfArc = ((block.arcDeg * Math.PI) / 180) * 0.5;
  const center = (block.centerAngleDeg * Math.PI) / 180;
  const segs = 4;
  const positions = [];
  const indices = [];

  for (let rStep = 0; rStep <= 1; rStep++) {
    const r = rStep === 0 ? block.rMin - 0.5 : block.rMax + 0.5;
    const y = getTierElevation(block.tier, r) + 0.35;
    for (let aStep = 0; aStep <= segs; aStep++) {
      const theta = center - halfArc + (aStep / segs) * (2 * halfArc);
      positions.push(r * Math.sin(theta), y, -r * Math.cos(theta));
    }
  }

  const rowLen = segs + 1;
  for (let aStep = 0; aStep < segs; aStep++) {
    const i0 = aStep;
    const i1 = aStep + 1;
    const i2 = rowLen + aStep;
    const i3 = rowLen + aStep + 1;
    indices.push(i0, i2, i1, i1, i2, i3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeBoundingSphere();

  const mat = new THREE.MeshBasicMaterial({
    visible: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData = { blockId: block.id, standId: block.standId, block };
  return mesh;
}

export class StadiumSeatManager {
  constructor(scene, { clearCoatSeats = false } = {}) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'StadiumSeatsGroup';
    this.scene.add(this.group);

    this.lowPolyGeo = createLowPolySeatGeometry();
    this.highDetailGeo = createHighDetailSeatGeometry();

    this.distantMat = clearCoatSeats
      ? new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.34,
          metalness: 0.08,
        })
      : new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.detailMat = clearCoatSeats
      ? new THREE.MeshPhysicalMaterial({
          color: 0xffffff,
          roughness: 0.28,
          metalness: 0.06,
          clearcoat: 0.85,
          clearcoatRoughness: 0.18,
        })
      : new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.48,
          metalness: 0.08,
        });

    this.takenFlags = new Uint8Array(TOTAL_BOWL_SEATS);
    this.blockRecords = [];
    this.blockById = new Map();
    this.blockMeshes = [];
    this.hitProxies = [];

    this.activeDetailMesh = null;
    this.activeBlockId = null;
    this.selectedSeatIndex = null;
    this.hoveredStandId = null;
    this.hoveredBlockId = null;
    this.hoveredSeatLocalIdx = null;

    this._buildAllBlocks();
  }

  _buildAllBlocks() {
    const dummy = new THREE.Object3D();

    for (const block of BLOCKS) {
      const seats = generateSeatsForBlock(block);
      const mesh = new THREE.InstancedMesh(this.lowPolyGeo, this.distantMat, seats.length);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.frustumCulled = true;

      const box = new THREE.Box3();
      const pt = new THREE.Vector3();

      for (let i = 0; i < seats.length; i++) {
        const s = seats[i];
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(0, s.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, COLOR_AVAILABLE);
        pt.set(s.x, s.y + 0.5, s.z);
        box.expandByPoint(pt);
      }

      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.boundingBox = box.expandByScalar(1.0);
      mesh.boundingSphere = new THREE.Sphere();
      mesh.boundingBox.getBoundingSphere(mesh.boundingSphere);

      mesh.userData = { block, blockId: block.id, standId: block.standId };
      this.group.add(mesh);
      this.blockMeshes.push(mesh);

      const proxy = createBlockHitProxy(block);
      this.group.add(proxy);
      this.hitProxies.push(proxy);

      const record = { block, seats, mesh, proxy };
      this.blockRecords.push(record);
      this.blockById.set(block.id, record);
    }
  }

  /**
   * Applies taken-seat bitmap from backend (/api/matches/:id/seats-taken?compact=1 or full)
   */
  applyTakenData(data) {
    this.takenFlags.fill(0);
    if (data && Number.isInteger(data.matchNo) && Array.isArray(data.overrideIndices)) {
      const matchNo = data.matchNo;
      for (let i = 0; i < this.takenFlags.length; i++) {
        if (isInitiallyTaken(matchNo, i)) this.takenFlags[i] = 1;
      }
      for (const idx of data.overrideIndices) {
        if (idx >= 0 && idx < this.takenFlags.length) this.takenFlags[idx] = 1;
      }
    } else if (data && Array.isArray(data.takenIndices)) {
      for (const idx of data.takenIndices) {
        if (idx >= 0 && idx < this.takenFlags.length) this.takenFlags[idx] = 1;
      }
    }
    this.refreshAllColors();
  }

  applyTakenIndices(takenIndices) {
    this.applyTakenData({ takenIndices });
  }

  markSeatTaken(seatIndex) {
    if (seatIndex >= 0 && seatIndex < this.takenFlags.length) {
      this.takenFlags[seatIndex] = 1;
    }
    this.refreshAllColors();
  }

  setHoveredStand(standId) {
    if (this.hoveredStandId === standId) return;
    const prev = this.hoveredStandId;
    this.hoveredStandId = standId;
    for (const rec of this.blockRecords) {
      if (rec.block.standId === prev || rec.block.standId === standId) {
        this._paintBlockMesh(rec);
      }
    }
  }

  setHoveredBlock(blockId) {
    if (this.hoveredBlockId === blockId) return;
    const prev = this.hoveredBlockId;
    this.hoveredBlockId = blockId;
    if (prev && this.blockById.has(prev)) this._paintBlockMesh(this.blockById.get(prev));
    if (blockId && this.blockById.has(blockId)) this._paintBlockMesh(this.blockById.get(blockId));
  }

  /**
   * Swaps a block to the rounded high-detail InstancedMesh when entering BLOCK/SEAT mode.
   */
  activateBlockDetail(blockId) {
    this.deactivateBlockDetail();
    const rec = this.blockById.get(blockId);
    if (!rec) return;

    this.activeBlockId = blockId;
    rec.mesh.visible = false;

    const detail = new THREE.InstancedMesh(this.highDetailGeo, this.detailMat, rec.seats.length);
    detail.castShadow = true;
    detail.receiveShadow = true;
    detail.frustumCulled = false;

    const matrix = new THREE.Matrix4();
    for (let i = 0; i < rec.seats.length; i++) {
      rec.mesh.getMatrixAt(i, matrix);
      detail.setMatrixAt(i, matrix);
    }
    detail.instanceMatrix.needsUpdate = true;
    detail.userData = { block: rec.block, seats: rec.seats };
    this.group.add(detail);
    this.activeDetailMesh = detail;

    this._paintActiveDetail();
  }

  deactivateBlockDetail() {
    if (this.activeDetailMesh) {
      this.group.remove(this.activeDetailMesh);
      this.activeDetailMesh.dispose();
      this.activeDetailMesh = null;
    }
    if (this.activeBlockId && this.blockById.has(this.activeBlockId)) {
      const rec = this.blockById.get(this.activeBlockId);
      rec.mesh.visible = true;
      this._paintBlockMesh(rec);
    }
    this.activeBlockId = null;
    this.hoveredSeatLocalIdx = null;
  }

  setSelectedSeat(seatIndex) {
    this.selectedSeatIndex = seatIndex;
    this._paintActiveDetail();
    if (this.activeBlockId && this.blockById.has(this.activeBlockId)) {
      this._paintBlockMesh(this.blockById.get(this.activeBlockId));
    }
  }

  setHoveredSeatLocal(localIdx) {
    if (this.hoveredSeatLocalIdx === localIdx) return;
    this.hoveredSeatLocalIdx = localIdx;
    this._paintActiveDetail();
  }

  refreshAllColors() {
    for (const rec of this.blockRecords) {
      this._paintBlockMesh(rec);
    }
    this._paintActiveDetail();
  }

  _paintBlockMesh(rec) {
    const { block, seats, mesh } = rec;
    const isStandHover = this.hoveredStandId === block.standId;
    const isBlockHover = this.hoveredBlockId === block.id;

    for (let i = 0; i < seats.length; i++) {
      const seatIdx = seats[i].seatIndex;
      if (seatIdx === this.selectedSeatIndex) {
        mesh.setColorAt(i, COLOR_SELECTED);
      } else if (this.takenFlags[seatIdx]) {
        mesh.setColorAt(i, COLOR_TAKEN);
      } else if (isBlockHover) {
        mesh.setColorAt(i, COLOR_HOVER_BLOCK);
      } else if (isStandHover) {
        mesh.setColorAt(i, COLOR_HOVER_STAND);
      } else {
        mesh.setColorAt(i, COLOR_AVAILABLE);
      }
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  _paintActiveDetail() {
    if (!this.activeDetailMesh || !this.activeBlockId) return;
    const rec = this.blockById.get(this.activeBlockId);
    if (!rec) return;

    const hasSelection = this.selectedSeatIndex !== null;
    const { seats } = rec;

    for (let i = 0; i < seats.length; i++) {
      const seatIdx = seats[i].seatIndex;
      if (seatIdx === this.selectedSeatIndex) {
        this.activeDetailMesh.setColorAt(i, COLOR_SELECTED);
      } else if (hasSelection) {
        this.activeDetailMesh.setColorAt(i, COLOR_DIMMED);
      } else if (this.takenFlags[seatIdx]) {
        this.activeDetailMesh.setColorAt(i, COLOR_TAKEN);
      } else if (i === this.hoveredSeatLocalIdx) {
        this.activeDetailMesh.setColorAt(i, COLOR_HOVER_SEAT);
      } else {
        this.activeDetailMesh.setColorAt(i, COLOR_AVAILABLE);
      }
    }
    if (this.activeDetailMesh.instanceColor) {
      this.activeDetailMesh.instanceColor.needsUpdate = true;
    }
  }

  getSeatByGlobalIndex(seatIndex) {
    const rec = this.blockRecords.find(
      (r) => seatIndex >= r.block.seatStartIndex && seatIndex < r.block.seatStartIndex + r.block.seatCount
    );
    if (!rec) return null;
    const seat = rec.seats[seatIndex - rec.block.seatStartIndex];
    return { block: rec.block, seat };
  }

  prewarm(renderer, scene, camera) {
    // Compile both distant and high-detail seat materials before hiding preloader
    const dummy = new THREE.InstancedMesh(this.highDetailGeo, this.detailMat, 1);
    dummy.position.set(0, -500, 0);
    dummy.frustumCulled = false;
    scene.add(dummy);
    renderer.compile(scene, camera);
    scene.remove(dummy);
    dummy.dispose();
  }

  getBlockCenterPose(blockId) {
    const rec = this.blockById.get(blockId);
    if (!rec) return null;
    const { block } = rec;
    const midR = (block.rMin + block.rMax) * 0.5;
    const midY = getTierElevation(block.tier, midR);
    const rad = (block.centerAngleDeg * Math.PI) / 180;
    return {
      x: midR * Math.sin(rad),
      y: midY,
      z: -midR * Math.cos(rad),
      rad,
      block,
    };
  }
}
