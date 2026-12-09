import * as THREE from 'three';
import { SKYBOX_SUITES } from '../shared/stadium-config.js';

/**
 * Builds the 3D South Pavilion Hospitality Skyboxes (4th & 5th Floor Birla Estates Suites)
 * with glass viewing panels, warm lounge lighting, and cognac leather armchairs.
 */
export class SkyboxManager {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'SouthPavilionSkyboxes';
    this.scene.add(this.group);

    this.suiteMap = new Map();
    this._buildSkyboxes();
  }

  _createLeatherArmchair(leatherMat, cushionMat, frameMat) {
    const chair = new THREE.Group();

    const base = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.28, 0.78), leatherMat);
    base.position.set(0, 0.28, 0);
    chair.add(base);

    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.13, 0.66), cushionMat);
    cushion.position.set(0, 0.44, 0.04);
    chair.add(cushion);

    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.68, 0.18), leatherMat);
    backrest.rotation.x = -0.15;
    backrest.position.set(0, 0.72, -0.32);
    chair.add(backrest);

    for (const s of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34, 0.72), leatherMat);
      arm.position.set(s * 0.41, 0.50, 0.02);
      chair.add(arm);
    }

    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.16, 10), frameMat);
    pedestal.position.set(0, 0.08, 0);
    chair.add(pedestal);

    return { chair, cushion };
  }

  _buildSkyboxes() {
    const floorMat = new THREE.MeshStandardMaterial({ color: '#1e1b18', roughness: 0.75 });
    const wallMat = new THREE.MeshStandardMaterial({ color: '#27272a', roughness: 0.6, metalness: 0.2 });
    const ceilingMat = new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.8 });
    const leatherMat = new THREE.MeshStandardMaterial({ color: '#7c2d12', roughness: 0.38, metalness: 0.06 });
    const frameMat = new THREE.MeshStandardMaterial({ color: '#d4af37', roughness: 0.3, metalness: 0.8 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#bae6fd',
      transparent: true,
      opacity: 0.22,
      roughness: 0.08,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });

    this.availCushionMat = new THREE.MeshStandardMaterial({ color: '#2563eb', roughness: 0.42, metalness: 0.08 });
    this.takenCushionMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.42, metalness: 0.08 });

    for (const suite of SKYBOX_SUITES) {
      const rad = (suite.angleDeg * Math.PI) / 180;
      const sx = suite.radius * Math.sin(rad);
      const sz = -suite.radius * Math.cos(rad);
      const sy = suite.elevation;

      const boxGroup = new THREE.Group();
      boxGroup.position.set(sx, sy, sz);
      boxGroup.lookAt(0, sy, 0);

      // Floor deck (11.4m wide to fit 6 spacious armchairs)
      const floor = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.45, 6.4), floorMat);
      floor.position.set(0, -0.22, 0);
      floor.receiveShadow = true;
      boxGroup.add(floor);

      // Rear structural piers & cantilevered support beams anchoring into upper rim
      const rearPlinth = new THREE.Mesh(new THREE.BoxGeometry(11.0, 3.2, 2.2), wallMat);
      rearPlinth.position.set(0, -1.9, -2.0);
      boxGroup.add(rearPlinth);

      // Ceiling slab
      const ceiling = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.25, 6.4), ceilingMat);
      ceiling.position.set(0, 3.6, 0);
      boxGroup.add(ceiling);

      // Side & back walls
      for (const side of [-1, 1]) {
        const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.2, 3.6, 6.4), wallMat);
        sideWall.position.set(side * 5.6, 1.8, 0);
        boxGroup.add(sideWall);
      }
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(11.4, 3.6, 0.25), wallMat);
      backWall.position.set(0, 1.8, -3.1);
      boxGroup.add(backWall);

      // Front glass balustrade & upper panoramic pane
      const railGlass = new THREE.Mesh(new THREE.PlaneGeometry(11.0, 1.15), glassMat);
      railGlass.position.set(0, 0.62, 3.12);
      boxGroup.add(railGlass);

      const topGlass = new THREE.Mesh(new THREE.PlaneGeometry(11.0, 2.25), glassMat);
      topGlass.position.set(0, 2.4, 3.12);
      boxGroup.add(topGlass);

      const railBar = new THREE.Mesh(new THREE.BoxGeometry(11.1, 0.08, 0.12), frameMat);
      railBar.position.set(0, 1.22, 3.12);
      boxGroup.add(railBar);

      // 6 front-row leather armchairs facing the pitch (Blue = available, Red = booked)
      const chairOffsets = [-3.75, -2.25, -0.75, 0.75, 2.25, 3.75];
      const cushions = [];
      let featuredChairPos = new THREE.Vector3(0.75, 0, 1.6);
      chairOffsets.forEach((cx, idx) => {
        const { chair, cushion } = this._createLeatherArmchair(leatherMat, this.availCushionMat, frameMat);
        chair.position.set(cx, 0, 1.6);
        boxGroup.add(chair);
        cushions.push(cushion);
        if (idx === 3) featuredChairPos.copy(chair.position);
      });

      // Warm lounge light
      const light = new THREE.PointLight('#fde68a', 3.5, 14, 1.5);
      light.position.set(0, 3.1, 0.5);
      boxGroup.add(light);

      // World poses for camera flight & eye-level view
      boxGroup.updateMatrixWorld(true);

      const interiorCameraLocal = new THREE.Vector3(3.7, 2.25, -1.9);
      const interiorTargetLocal = new THREE.Vector3(-0.2, 0.95, 4.5);
      const eyeLocal = new THREE.Vector3(featuredChairPos.x, 1.32, featuredChairPos.z + 0.15);

      const cameraPos = interiorCameraLocal.clone().applyMatrix4(boxGroup.matrixWorld);
      const cameraTarget = interiorTargetLocal.clone().applyMatrix4(boxGroup.matrixWorld);
      const eyePos = eyeLocal.clone().applyMatrix4(boxGroup.matrixWorld);

      this.group.add(boxGroup);
      this.suiteMap.set(suite.id, {
        suite,
        group: boxGroup,
        cushions,
        cameraPos,
        cameraTarget,
        eyePos,
      });
    }
  }

  updateSuiteAvailability(skyboxes) {
    if (!Array.isArray(skyboxes)) return;
    for (const s of skyboxes) {
      const data = this.suiteMap.get(s.id);
      if (!data) continue;
      const bookedCount = Number(s.bookedSeats || 0);
      data.cushions.forEach((cushion, idx) => {
        cushion.material = idx < bookedCount ? this.takenCushionMat : this.availCushionMat;
      });
    }
  }

  setVisible(visible) {
    this.group.visible = Boolean(visible);
  }

  getSuiteData(skyboxId) {
    return this.suiteMap.get(skyboxId) || this.suiteMap.get(SKYBOX_SUITES[0].id);
  }
}
