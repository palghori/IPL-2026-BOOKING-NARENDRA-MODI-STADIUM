/**
 * Device detection & quality preset selector (Prompt 3).
 * Supports ?mobile, ?desktop, and ?hq query parameter overrides.
 * Weak-device detection applies strictly to low-RAM/low-core Android phones;
 * iPhones hide navigator.deviceMemory and are never marked low-end.
 */
export function detectDevicePreset(search = window.location.search, nav = navigator, win = window) {
  const params = new URLSearchParams(search);
  const forceMobile = params.has('mobile');
  const forceDesktop = params.has('desktop');
  const isHQ = params.has('hq');

  const ua = nav.userAgent || '';
  const isIOS =
    /iPad|iPhone|iPod/i.test(ua) ||
    (nav.platform === 'MacIntel' && (nav.maxTouchPoints || 0) > 1);
  const isAndroid = /Android/i.test(ua);

  const coarsePointer =
    typeof win.matchMedia === 'function' && win.matchMedia('(pointer: coarse)').matches;
  const narrowScreen = (win.innerWidth || 1280) <= 900;

  let isMobile = isIOS || isAndroid || (coarsePointer && narrowScreen);
  if (forceMobile) isMobile = true;
  if (forceDesktop) isMobile = false;

  const mem = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;
  const cores = typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null;

  // Never mark iOS / iPhone as low-end (Prompt 3)
  const isLowEnd =
    isMobile &&
    !isIOS &&
    !forceMobile &&
    isAndroid &&
    ((mem !== null && mem <= 3) || (cores !== null && cores <= 4));

  if (isHQ) {
    return {
      profile: isMobile ? 'mobile-hq' : 'hq',
      isMobile,
      isLowEnd: false,
      isHQ: true,
      dprMax: 2.0,
      dprMin: isMobile ? 1.5 : 1.0,
      antialias: true,
      shadowMapSize: 4096,
      useSmallSky: false,
      glbUrl: isMobile ? '/assets/stadium-mobile.glb' : '/assets/stadium-desktop.glb',
      maxLiveScreens: 14, // All 6 giant + 8 ring screens live
      treeCount: isMobile ? 2200 : 2800,
      enableAO: true,
      clearCoatSeats: true,
      blurPanels: !isMobile,
    };
  }

  if (isMobile) {
    return {
      profile: isLowEnd ? 'mobile-low' : 'mobile',
      isMobile: true,
      isLowEnd,
      isHQ: false,
      dprMax: isLowEnd ? 1.75 : 2.0,
      dprMin: 1.5, // Never drop below 1.5x on phones
      antialias: true,
      shadowMapSize: isLowEnd ? 1024 : 2048,
      useSmallSky: isLowEnd, // ~4.4 MB total first load on weak Android
      glbUrl: '/assets/stadium-mobile.glb',
      maxLiveScreens: 3,
      treeCount: isLowEnd ? 1200 : 1800,
      enableAO: false,
      clearCoatSeats: false,
      blurPanels: false, // Solid panels with no blur on phones
    };
  }

  return {
    profile: 'desktop',
    isMobile: false,
    isLowEnd: false,
    isHQ: false,
    dprMax: 1.5,
    dprMin: 1.0,
    antialias: true,
    shadowMapSize: 2048,
    useSmallSky: false,
    glbUrl: '/assets/stadium-desktop.glb',
    maxLiveScreens: 6,
    treeCount: 2800,
    enableAO: false,
    clearCoatSeats: false,
    blurPanels: true, // Glass blur panels on laptops
  };
}
