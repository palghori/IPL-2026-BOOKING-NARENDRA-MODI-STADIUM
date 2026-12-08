import * as THREE from 'three';

/**
 * Installs a broadcast cricket-stadium colour grade directly inside Three.js's
 * CustomToneMapping shader chunk (zero post-processing cost, works in standard
 * WebGLRenderer and ?hq EffectComposer OutputPass alike):
 *  - Khronos Neutral PBR tone compression
 *  - Contrast S-curve
 *  - ~1.30 saturation keeping whites and greys clean
 *  - Deep vivid emerald grass greens (preventing yellow-lime washout) & rich reds
 */
export function installStadiumColorGrade(renderer, exposure = 1.08) {
  const originalChunk = THREE.ShaderChunk.tonemapping_pars_fragment;

  const customFn = /* glsl */ `
vec3 CustomToneMapping( vec3 color ) {
  // 1. Neutral PBR tone compression (preserves clean whites & greys)
  vec3 c = NeutralToneMapping( color );

  // 2. Contrast S-curve
  vec3 sCurve = c * c * ( 3.0 - 2.0 * c );
  c = mix( c, sCurve, 0.28 );

  // 3. ~1.30 broadcast saturation around luminance (zero hue/neutral drift on greys)
  float luma = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = mix( vec3( luma ), c, 1.30 );

  // 4. Deepen vivid outfield grass greens (suppress yellow-lime cast) & keep reds punchy
  float greenExcess = max( 0.0, c.g - max( c.r, c.b ) );
  c.r -= greenExcess * 0.14;
  c.b += greenExcess * 0.04;

  return clamp( c, 0.0, 1.0 );
}
`;

  if (!originalChunk.includes('mix( vec3( luma ), c, 1.30 )')) {
    THREE.ShaderChunk.tonemapping_pars_fragment = originalChunk.replace(
      'vec3 CustomToneMapping( vec3 color ) { return color; }',
      customFn
    );
  }

  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.toneMappingExposure = exposure;
}
