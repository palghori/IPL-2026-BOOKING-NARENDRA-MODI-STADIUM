import * as THREE from 'three';

const IMPOSTOR_ANGLES = 8;

/**
 * Bakes a 3D multi-branch botanical tree into an 8-angle horizontal impostor sprite atlas
 * using an offscreen WebGLRenderTarget, then renders ~2,800 park trees in 1 InstancedMesh draw call.
 */
function bakeTreeImpostorAtlas(renderer, sunDir) {
  const tileSize = 160;
  const atlasW = tileSize * IMPOSTOR_ANGLES;
  const atlasH = tileSize;

  const rt = new THREE.WebGLRenderTarget(atlasW, atlasH, {
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    generateMipmaps: true,
  });

  const bakeScene = new THREE.Scene();
  const bakeCam = new THREE.OrthographicCamera(-4.6, 4.6, 8.6, -0.6, 0.5, 40);

  const bakeSun = new THREE.DirectionalLight('#fff6e5', 2.4);
  bakeSun.position.copy(sunDir).multiplyScalar(20);
  bakeScene.add(bakeSun);
  bakeScene.add(new THREE.HemisphereLight('#cbe7ff', '#2a3b24', 0.9));

  // Procedural botanical 3D tree
  const tree = new THREE.Group();
  const barkMat = new THREE.MeshStandardMaterial({ color: '#5c4033', roughness: 0.92 });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.44, 3.8, 7), barkMat);
  trunk.position.y = 1.9;
  tree.add(trunk);

  // Branch limbs
  for (let b = 0; b < 5; b++) {
    const a = (b / 5) * Math.PI * 2 + 0.3;
    const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.16, 2.4, 5), barkMat);
    limb.position.set(Math.cos(a) * 0.7, 3.6, Math.sin(a) * 0.7);
    limb.rotation.z = -Math.cos(a) * 0.55;
    limb.rotation.x = Math.sin(a) * 0.55;
    tree.add(limb);
  }

  // Multi-tone organic foliage canopy lobes
  const leafPalette = ['#2d5a27', '#356b2c', '#3d7a31', '#254b20', '#458336'];
  const leafMats = leafPalette.map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.88, flatShading: true })
  );
  const blobGeo = new THREE.IcosahedronGeometry(1.15, 1);

  let seed = 1337;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 28; i++) {
    const phi = rand() * Math.PI * 2;
    const rad = Math.pow(rand(), 0.6) * 2.55;
    const h = 3.5 + rand() * 3.8;
    const sc = 0.75 + rand() * 0.85;
    const lobe = new THREE.Mesh(blobGeo, leafMats[i % leafMats.length]);
    lobe.position.set(Math.cos(phi) * rad, h, Math.sin(phi) * rad);
    lobe.scale.set(sc * 1.12, sc * 0.88, sc * 1.12);
    lobe.rotation.set(rand() * 2, rand() * 2, rand() * 2);
    tree.add(lobe);
  }
  bakeScene.add(tree);

  // Render 8 azimuth angles into atlas tiles
  const prevTarget = renderer.getRenderTarget();
  const prevClearColor = new THREE.Color();
  renderer.getClearColor(prevClearColor);
  const prevClearAlpha = renderer.getClearAlpha();
  const prevAutoClear = renderer.autoClear;

  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.autoClear = false;
  renderer.setScissorTest(true);

  for (let i = 0; i < IMPOSTOR_ANGLES; i++) {
    const theta = (i / IMPOSTOR_ANGLES) * Math.PI * 2;
    bakeCam.position.set(Math.sin(theta) * 16, 4.0, Math.cos(theta) * 16);
    bakeCam.lookAt(0, 4.0, 0);
    bakeCam.updateMatrixWorld(true);

    const x0 = i * tileSize;
    renderer.setViewport(x0, 0, tileSize, tileSize);
    renderer.setScissor(x0, 0, tileSize, tileSize);
    renderer.render(bakeScene, bakeCam);
  }

  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, window.innerWidth, window.innerHeight);
  renderer.autoClear = prevAutoClear;
  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevClearColor, prevClearAlpha);

  blobGeo.dispose();
  for (const m of leafMats) m.dispose();
  barkMat.dispose();

  return rt;
}

/**
 * Populates ~2,800 multi-angle impostor trees across the park surrounding Narendra Modi Stadium.
 */
export function buildImpostorParkTrees(scene, renderer, sunDir, { count = 2800 } = {}) {
  const atlasRT = bakeTreeImpostorAtlas(renderer, sunDir);

  const quadGeo = new THREE.PlaneGeometry(9.2, 9.2);
  quadGeo.translate(0, 4.3, 0); // Pivot at trunk base

  const treeMat = new THREE.ShaderMaterial({
    uniforms: {
      uAtlas: { value: atlasRT.texture },
      uNumAngles: { value: IMPOSTOR_ANGLES },
      uFogColor: { value: new THREE.Color('#c7d8e8') },
      uFogDensity: { value: 0.00062 },
    },
    transparent: false,
    alphaTest: 0.38,
    side: THREE.DoubleSide,
    vertexShader: `
      attribute float aYawOffset;
      attribute vec3 aTint;
      varying vec2 vUv;
      varying vec3 vTint;
      varying float vFogDepth;
      uniform float uNumAngles;

      void main() {
        vTint = aTint;

        // World position of this tree instance
        vec4 worldCenter = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 toCam = cameraPosition - worldCenter.xyz;
        float horizLen = max(0.001, length(toCam.xz));
        vec3 forward = vec3(toCam.x / horizLen, 0.0, toCam.z / horizLen);
        vec3 right = vec3(forward.z, 0.0, -forward.x);

        // Extract instance scale from instanceMatrix
        float sx = length(vec3(instanceMatrix[0][0], instanceMatrix[0][1], instanceMatrix[0][2]));
        float sy = length(vec3(instanceMatrix[1][0], instanceMatrix[1][1], instanceMatrix[1][2]));

        // Billboard vertex around Y axis
        vec3 worldPos = worldCenter.xyz + right * (position.x * sx) + vec3(0.0, position.y * sy, 0.0);

        // Pick closest baked angle slice
        float viewAngle = atan(toCam.x, toCam.z) + aYawOffset;
        float normAngle = fract(viewAngle / 6.28318530718);
        float sliceIdx = floor(normAngle * uNumAngles + 0.5);
        sliceIdx = mod(sliceIdx, uNumAngles);

        vUv = vec2((sliceIdx + uv.x) / uNumAngles, uv.y);

        vec4 mvPosition = viewMatrix * vec4(worldPos, 1.0);
        vFogDepth = -mvPosition.z;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform sampler2D uAtlas;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec2 vUv;
      varying vec3 vTint;
      varying float vFogDepth;

      void main() {
        vec4 tex = texture2D(uAtlas, vUv);
        if (tex.a < 0.38) discard;
        vec3 col = tex.rgb * vTint;
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  // Scatter trees naturally across park quadrants avoiding cardinal asphalt avenues & diagonal walkways
  const positions = [];
  let seed = 4242;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  while (positions.length < count) {
    const r = 220 + Math.sqrt(rand()) * 440;
    const angle = rand() * Math.PI * 2;
    const x = r * Math.sin(angle);
    const z = -r * Math.cos(angle);

    // Keep clear of 4 cardinal roads (|x| < 16 or |z| < 16) and diagonal footpaths
    if (Math.abs(x) < 16 || Math.abs(z) < 16) continue;
    if (Math.abs(Math.abs(x) - Math.abs(z)) < 9) continue;

    positions.push({
      x,
      z,
      scale: 0.72 + rand() * 0.78,
      yawOffset: rand() * Math.PI * 2,
      tint: [0.85 + rand() * 0.25, 0.88 + rand() * 0.22, 0.82 + rand() * 0.22],
    });
  }

  const instancedTrees = new THREE.InstancedMesh(quadGeo, treeMat, positions.length);
  instancedTrees.frustumCulled = false;

  const yawOffsets = new Float32Array(positions.length);
  const tints = new Float32Array(positions.length * 3);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < positions.length; i++) {
    const t = positions[i];
    dummy.position.set(t.x, -0.22, t.z);
    dummy.scale.set(t.scale, t.scale, t.scale);
    dummy.updateMatrix();
    instancedTrees.setMatrixAt(i, dummy.matrix);
    yawOffsets[i] = t.yawOffset;
    tints[i * 3] = t.tint[0];
    tints[i * 3 + 1] = t.tint[1];
    tints[i * 3 + 2] = t.tint[2];
  }

  instancedTrees.instanceMatrix.needsUpdate = true;
  quadGeo.setAttribute('aYawOffset', new THREE.InstancedBufferAttribute(yawOffsets, 1));
  quadGeo.setAttribute('aTint', new THREE.InstancedBufferAttribute(tints, 3));
  instancedTrees.name = 'ImpostorParkTrees';

  scene.add(instancedTrees);
  return { instancedTrees, atlasRT };
}
