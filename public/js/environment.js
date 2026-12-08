import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

function loadTextureWebP(loader, url, repeatX, repeatY, isColor = true, anisotropy = 8) {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (tex) => {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX, repeatY);
        tex.anisotropy = anisotropy;
        tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        resolve(tex);
      },
      undefined,
      reject
    );
  });
}

/**
 * Sets up Poly Haven CC0 HDRI sky & IBL, aligns the directional sun with the HDRI sun pixel,
 * adds cantilever roof-truss ribs for real-time striped shadows across the seats,
 * and constructs the surrounding Motera park (paving plaza, asphalt roads, grass parkland).
 */
export async function buildPhotorealEnvironment(
  scene,
  renderer,
  { useSmallSky = false, shadowMapSize = 2048, isHQ = false } = {}
) {
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const texLoader = new THREE.TextureLoader();

  // 1. Load HDRI Sky + sun direction + Poly Haven PBR park textures in parallel
  const skyUrl = useSmallSky ? '/assets/env/sky_1k.hdr' : '/assets/env/sky_2k.hdr';
  const rgbeLoader = new RGBELoader();

  const [
    hdrTex,
    sunJson,
    grassDiff,
    grassNor,
    asphaltDiff,
    asphaltNor,
    pavingDiff,
    pavingNor,
  ] = await Promise.all([
    rgbeLoader.loadAsync(skyUrl),
    fetch('/assets/env/sun.json').then((r) => r.json()).catch(() => ({ x: -0.374, y: 0.743, z: -0.555 })),
    loadTextureWebP(texLoader, '/assets/env/grass_diff.webp', 48, 48, true, maxAniso),
    loadTextureWebP(texLoader, '/assets/env/grass_nor.webp', 48, 48, false, maxAniso),
    loadTextureWebP(texLoader, '/assets/env/asphalt_diff.webp', 36, 4, true, maxAniso),
    loadTextureWebP(texLoader, '/assets/env/asphalt_nor.webp', 36, 4, false, maxAniso),
    loadTextureWebP(texLoader, '/assets/env/paving_diff.webp', 28, 28, true, maxAniso),
    loadTextureWebP(texLoader, '/assets/env/paving_nor.webp', 28, 28, false, maxAniso),
  ]);

  hdrTex.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envMap = pmrem.fromEquirectangular(hdrTex).texture;

  scene.environment = envMap;
  scene.background = hdrTex;
  scene.backgroundBlurriness = isHQ ? 0.0 : 0.02;
  scene.environmentIntensity = isHQ ? 1.15 : 0.85;
  scene.fog = new THREE.FogExp2('#c7d8e8', isHQ ? 0.00048 : 0.00062);

  // 2. Align Directional Sun Light with the photographed sun in the HDRI
  const sunDir = new THREE.Vector3(sunJson.x, sunJson.y, sunJson.z).normalize();
  const sunLight = new THREE.DirectionalLight('#fff4e0', isHQ ? 3.35 : 3.0);
  sunLight.position.copy(sunDir).multiplyScalar(340);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  sunLight.shadow.camera.near = 60;
  sunLight.shadow.camera.far = 720;
  const frustumHalf = isHQ ? 164 : 175;
  sunLight.shadow.camera.left = -frustumHalf;
  sunLight.shadow.camera.right = frustumHalf;
  sunLight.shadow.camera.top = frustumHalf;
  sunLight.shadow.camera.bottom = -frustumHalf;
  sunLight.shadow.bias = isHQ ? -0.00028 : -0.00045;
  sunLight.shadow.normalBias = isHQ ? 0.025 : 0.04;
  scene.add(sunLight);

  const hemiFill = new THREE.HemisphereLight('#bfe0ff', '#3a4a38', isHQ ? 0.72 : 0.55);
  scene.add(hemiFill);

  if (isHQ) {
    // Subtle opposite sky-bounce rim fill for shaded stands in HQ mode
    const rimFill = new THREE.DirectionalLight('#d8ecff', 0.65);
    rimFill.position.set(-sunDir.x * 260, 140, -sunDir.z * 260);
    scene.add(rimFill);
  }

  // 3. Cantilever Stadium Roof Trusses (throw real-time shadow stripes across the seats)
  const trussGroup = new THREE.Group();
  trussGroup.name = 'RoofTrusses';
  const trussMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    metalness: 0.72,
    roughness: 0.36,
  });

  const radialBeamGeo = new THREE.BoxGeometry(0.65, 1.35, 44);
  const purlinRingGeo = new THREE.TorusGeometry(118, 0.35, 6, 72);
  const innerRingGeo = new THREE.TorusGeometry(103, 0.42, 6, 72);

  for (let i = 0; i < 64; i++) {
    const angle = (i / 64) * Math.PI * 2;
    const beam = new THREE.Mesh(radialBeamGeo, trussMat);
    const midR = 123;
    beam.position.set(midR * Math.sin(angle), 53.6, -midR * Math.cos(angle));
    beam.rotation.y = -angle;
    beam.rotation.x = 0.11; // Subtle upward cantilever toward inner pitch rim
    beam.castShadow = true;
    beam.receiveShadow = true;
    trussGroup.add(beam);
  }

  for (const [geo, yPos] of [[purlinRingGeo, 53.8], [innerRingGeo, 51.9]]) {
    const ring = new THREE.Mesh(geo, trussMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = yPos;
    ring.castShadow = true;
    trussGroup.add(ring);
  }
  scene.add(trussGroup);

  // 4. Motera Stadium Park, Concourse Plaza & Approach Roads
  const parkGroup = new THREE.Group();
  parkGroup.name = 'StadiumParkland';

  // Vast grass park ground
  const grassMat = new THREE.MeshStandardMaterial({
    map: grassDiff,
    normalMap: grassNor,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.92,
    metalness: 0.0,
    color: '#7da86b',
  });
  const grassDisk = new THREE.Mesh(new THREE.CircleGeometry(720, 72), grassMat);
  grassDisk.rotation.x = -Math.PI / 2;
  grassDisk.position.y = -0.22;
  grassDisk.receiveShadow = true;
  parkGroup.add(grassDisk);

  // Concrete paved concourse plaza surrounding the stadium bowl
  const pavingMat = new THREE.MeshStandardMaterial({
    map: pavingDiff,
    normalMap: pavingNor,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 0.84,
    metalness: 0.04,
  });
  const plazaRing = new THREE.Mesh(new THREE.RingGeometry(142, 188, 72), pavingMat);
  plazaRing.rotation.x = -Math.PI / 2;
  plazaRing.position.y = -0.14;
  plazaRing.receiveShadow = true;
  parkGroup.add(plazaRing);

  // Perimeter asphalt ring road + 4 cardinal approach avenues
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: asphaltDiff,
    normalMap: asphaltNor,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.88,
    metalness: 0.05,
  });
  const ringRoad = new THREE.Mesh(new THREE.RingGeometry(190, 212, 80), asphaltMat);
  ringRoad.rotation.x = -Math.PI / 2;
  ringRoad.position.y = -0.10;
  ringRoad.receiveShadow = true;
  parkGroup.add(ringRoad);

  // Dashed lane marking along the ring road
  const laneLine = new THREE.Mesh(
    new THREE.RingGeometry(200.6, 201.3, 96),
    new THREE.MeshBasicMaterial({ color: '#e2e8f0', transparent: true, opacity: 0.55 })
  );
  laneLine.rotation.x = -Math.PI / 2;
  laneLine.position.y = -0.07;
  parkGroup.add(laneLine);

  const aveMat = asphaltMat.clone();
  aveMat.map = asphaltDiff.clone();
  aveMat.map.repeat.set(2, 22);
  aveMat.map.needsUpdate = true;

  for (const deg of [0, 90, 180, 270]) {
    const rad = (deg * Math.PI) / 180;
    const roadLen = 460;
    const midR = 210 + roadLen * 0.5;
    const ave = new THREE.Mesh(new THREE.PlaneGeometry(18, roadLen), aveMat);
    ave.rotation.x = -Math.PI / 2;
    ave.rotation.z = -rad;
    ave.position.set(midR * Math.sin(rad), -0.11, -midR * Math.cos(rad));
    ave.receiveShadow = true;
    parkGroup.add(ave);
  }

  // Secondary pedestrian walkways branching diagonally across the park
  const pathMat = pavingMat;
  for (const deg of [45, 135, 225, 315]) {
    const rad = (deg * Math.PI) / 180;
    const pathLen = 360;
    const midR = 186 + pathLen * 0.5;
    const walkway = new THREE.Mesh(new THREE.PlaneGeometry(6.5, pathLen), pathMat);
    walkway.rotation.x = -Math.PI / 2;
    walkway.rotation.z = -rad;
    walkway.position.set(midR * Math.sin(rad), -0.13, -midR * Math.cos(rad));
    walkway.receiveShadow = true;
    parkGroup.add(walkway);
  }

  scene.add(parkGroup);

  return {
    sunLight,
    sunDir,
    envMap,
    hdrTex,
    trussGroup,
    parkGroup,
    rebuildLighting(targetRenderer) {
      const p = new THREE.PMREMGenerator(targetRenderer);
      p.compileEquirectangularShader();
      const refreshed = p.fromEquirectangular(hdrTex).texture;
      scene.environment = refreshed;
      p.dispose();
    },
  };
}
