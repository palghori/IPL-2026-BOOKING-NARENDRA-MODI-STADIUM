/**
 * Shared Narendra Modi Stadium (Ahmedabad) & IPL 2026 Configuration.
 * Used identically by both the Node.js/SQLite backend and the Three.js frontend.
 */

export const STADIUM_META = {
  name: 'Narendra Modi Stadium',
  city: 'Motera, Ahmedabad, Gujarat',
  capacityLabel: '1,32,000 Capacity Bowl',
  currency: '₹',
  currencyCode: 'INR',
};

/**
 * IPL 2026 Ahmedabad Match Schedule & Fixtures (Gujarat Titans Home Matches)
 */
export const IPL_2026_MATCHES = [
  {
    id: 'match-4',
    matchNo: 4,
    date: 'April 4, 2026',
    shortDate: 'Apr 4',
    timeIst: '7:30 PM IST',
    homeTeam: 'Gujarat Titans',
    homeShort: 'GT',
    awayTeam: 'Rajasthan Royals',
    awayShort: 'RR',
    title: 'Gujarat Titans vs Rajasthan Royals',
    isDayMatch: false,
  },
  {
    id: 'match-17',
    matchNo: 17,
    date: 'April 12, 2026',
    shortDate: 'Apr 12',
    timeIst: '3:30 PM IST',
    homeTeam: 'Gujarat Titans',
    homeShort: 'GT',
    awayTeam: 'Lucknow Super Giants',
    awayShort: 'LSG',
    title: 'Gujarat Titans vs Lucknow Super Giants',
    isDayMatch: true,
  },
  {
    id: 'match-25',
    matchNo: 25,
    date: 'April 17, 2026',
    shortDate: 'Apr 17',
    timeIst: '7:30 PM IST',
    homeTeam: 'Gujarat Titans',
    homeShort: 'GT',
    awayTeam: 'Kolkata Knight Riders',
    awayShort: 'KKR',
    title: 'Gujarat Titans vs Kolkata Knight Riders',
    isDayMatch: false,
  },
  {
    id: 'match-33',
    matchNo: 33,
    date: 'April 20, 2026',
    shortDate: 'Apr 20',
    timeIst: '7:30 PM IST',
    homeTeam: 'Gujarat Titans',
    homeShort: 'GT',
    awayTeam: 'Mumbai Indians',
    awayShort: 'MI',
    title: 'Gujarat Titans vs Mumbai Indians',
    isDayMatch: false,
  },
  {
    id: 'match-40',
    matchNo: 40,
    date: 'April 26, 2026',
    shortDate: 'Apr 26',
    timeIst: '7:30 PM IST',
    homeTeam: 'Gujarat Titans',
    homeShort: 'GT',
    awayTeam: 'Chennai Super Kings',
    awayShort: 'CSK',
    title: 'Gujarat Titans vs Chennai Super Kings',
    isDayMatch: false,
  },
  {
    id: 'match-48',
    matchNo: 48,
    date: 'April 30, 2026',
    shortDate: 'Apr 30',
    timeIst: '7:30 PM IST',
    homeTeam: 'Gujarat Titans',
    homeShort: 'GT',
    awayTeam: 'Royal Challengers Bengaluru',
    awayShort: 'RCB',
    title: 'Gujarat Titans vs Royal Challengers Bengaluru',
    isDayMatch: false,
  },
  {
    id: 'match-55',
    matchNo: 55,
    date: 'May 3, 2026',
    shortDate: 'May 3',
    timeIst: '7:30 PM IST',
    homeTeam: 'Gujarat Titans',
    homeShort: 'GT',
    awayTeam: 'Punjab Kings',
    awayShort: 'PBKS',
    title: 'Gujarat Titans vs Punjab Kings',
    isDayMatch: false,
  },
  {
    id: 'match-63',
    matchNo: 63,
    date: 'May 12, 2026',
    shortDate: 'May 12',
    timeIst: '7:30 PM IST',
    homeTeam: 'Gujarat Titans',
    homeShort: 'GT',
    awayTeam: 'Sunrisers Hyderabad',
    awayShort: 'SRH',
    title: 'Gujarat Titans vs Sunrisers Hyderabad',
    isDayMatch: false,
  },
  {
    id: 'match-70',
    matchNo: 70,
    date: 'May 21, 2026',
    shortDate: 'May 21',
    timeIst: '7:30 PM IST',
    homeTeam: 'Gujarat Titans',
    homeShort: 'GT',
    awayTeam: 'Delhi Capitals',
    awayShort: 'DC',
    title: 'Gujarat Titans vs Delhi Capitals',
    isDayMatch: false,
  },
];

/**
 * 4 Cardinal Stands matching Narendra Modi Stadium map orientation:
 * Pitch runs North (-Z) to South (+Z); angle = 0 at North (-Z), clockwise (+X is 90 deg, +Z is 180 deg, -X is 270 deg).
 */
export const STANDS = [
  {
    id: 'north',
    name: 'North Stand',
    subtitle: 'Torrent Group & Corporate End',
    centerAngleDeg: 0,
    gateRange: 'Gates 1–2',
    accentColor: '#38bdf8',
  },
  {
    id: 'east',
    name: 'East Stand',
    subtitle: 'BKT Tyres & Astral End',
    centerAngleDeg: 90,
    gateRange: 'Gates 3–4',
    accentColor: '#fbbf24',
  },
  {
    id: 'south',
    name: 'South Pavilion',
    subtitle: 'Club House, President Gallery & Birla Suites',
    centerAngleDeg: 180,
    gateRange: 'VIP Gate 5',
    accentColor: '#a855f7',
  },
  {
    id: 'west',
    name: 'West Stand',
    subtitle: 'Jio & Grew Solar End',
    centerAngleDeg: 270,
    gateRange: 'Gates 6–7',
    accentColor: '#f43f5e',
  },
];

/**
 * Exact tier surface elevation profile (in meters) measured from stadium-desktop.glb
 * Lower tier = NMD_stD_second_floor_0
 * Upper tier = NMD_stD_One_floor_0
 */
export function getTierElevation(tier, r) {
  if (tier === 'lower') {
    if (r <= 114.85) {
      const t = Math.max(0, Math.min(1, (r - 98.3) / (114.85 - 98.3)));
      return 0.2 + t * (10.1 - 0.2) + 0.28;
    }
    const t = Math.max(0, Math.min(1, (r - 114.85) / (142.55 - 114.85)));
    return 10.1 + t * (23.8 - 10.1) + 0.28;
  }
  const t = Math.max(0, Math.min(1, (r - 100.3) / (141.4 - 100.3)));
  return 26.4 + t * (48.5 - 26.4) + 0.28;
}

/**
 * 32 angular sectors mapped clockwise from North (-45 deg to +315 deg),
 * producing 64 blocks (32 Lower + 32 Upper) faithful to the Narendra Modi Stadium map & INR price tiers.
 */
const SECTOR_DEFINITIONS = [
  // NORTH STAND (sectors 0..7, -45° to +45°)
  { standId: 'north', lower: { code: 'D-1', label: 'Block D · Bay 1-2', category: 'Premium Lower Blocks', priceInr: 1800, gate: 'Gate 1A' }, upper: { code: 'M-1', label: 'Block M · Bay 1-2', category: 'Premium Lower Blocks', priceInr: 1800, gate: 'Gate 1B' } },
  { standId: 'north', lower: { code: 'D-3', label: 'Block D · Bay 3-5', category: 'Premium Lower Blocks', priceInr: 1800, gate: 'Gate 1A' }, upper: { code: 'M-3', label: 'Block M · Bay 3-5', category: 'Premium Lower Blocks', priceInr: 1800, gate: 'Gate 1B' } },
  { standId: 'north', lower: { code: 'N-CORP-W', label: 'North Gallery West', category: 'Gallery Sections', priceInr: 3000, gate: 'Gate 1 VIP' }, upper: { code: 'N-1', label: 'Block N · Bay 1-2', category: 'Premium Lower Blocks', priceInr: 1800, gate: 'Gate 1C' } },
  { standId: 'north', lower: { code: 'E-1', label: 'Block E · Bay 1-3', category: 'Gallery Sections', priceInr: 3000, gate: 'Gate 2A' }, upper: { code: 'N-3', label: 'Block N · Bay 3-4', category: 'Premium Lower Blocks', priceInr: 1800, gate: 'Gate 2A' } },
  { standId: 'north', lower: { code: 'E-4', label: 'Block E · Bay 4-5', category: 'Gallery Sections', priceInr: 3000, gate: 'Gate 2A' }, upper: { code: 'N-5', label: 'Block N · Bay 5-6', category: 'Premium Lower Blocks', priceInr: 1800, gate: 'Gate 2B' } },
  { standId: 'north', lower: { code: 'N-CORP-E', label: 'North Corporate Box', category: 'Gallery Sections', priceInr: 3000, gate: 'Gate 2 VIP' }, upper: { code: 'N-7', label: 'Block N · Bay 7', category: 'Premium Lower Blocks', priceInr: 1800, gate: 'Gate 2B' } },
  { standId: 'north', lower: { code: 'F-1', label: 'Block F · Bay 1-2', category: 'Premium Lower Blocks', priceInr: 1800, gate: 'Gate 2C' }, upper: { code: 'P-1', label: 'Block P · Bay 1-2', category: 'Premium Lower Blocks', priceInr: 1800, gate: 'Gate 2C' } },
  { standId: 'north', lower: { code: 'F-3', label: 'Block F · Bay 3-4', category: 'Premium Lower Blocks', priceInr: 1800, gate: 'Gate 2C' }, upper: { code: 'P-3', label: 'Block P · Bay 3-5', category: 'Premium Lower Blocks', priceInr: 1800, gate: 'Gate 2D' } },

  // EAST STAND (sectors 8..15, +45° to +135°)
  { standId: 'east', lower: { code: 'G-1', label: 'Block G · Bay 1-2', category: 'Premium Lower Blocks', priceInr: 1800, gate: 'Gate 3A' }, upper: { code: 'Q-1', label: 'Block Q · Bay 1-2', category: 'Mid-Tier Lower Blocks', priceInr: 1500, gate: 'Gate 3B' } },
  { standId: 'east', lower: { code: 'G-3', label: 'Block G · Bay 3-4', category: 'Premium Lower Blocks', priceInr: 1800, gate: 'Gate 3A' }, upper: { code: 'Q-3', label: 'Block Q · Bay 3-4', category: 'Mid-Tier Lower Blocks', priceInr: 1500, gate: 'Gate 3B' } },
  { standId: 'east', lower: { code: 'G-5', label: 'Block G · Bay 5-6', category: 'Mid-Tier Lower Blocks', priceInr: 1500, gate: 'Gate 3C' }, upper: { code: 'Q-5', label: 'Block Q · Bay 5-6', category: 'Mid-Tier Lower Blocks', priceInr: 1500, gate: 'Gate 3C' } },
  { standId: 'east', lower: { code: 'G-7', label: 'Block G · Bay 7-9', category: 'Mid-Tier Lower Blocks', priceInr: 1500, gate: 'Gate 3D' }, upper: { code: 'Q-7', label: 'Block Q · Bay 7-8', category: 'Mid-Tier Lower Blocks', priceInr: 1500, gate: 'Gate 3D' } },
  { standId: 'east', lower: { code: 'H-1', label: 'Block H · Bay 1-2', category: 'Mid-Tier Lower Blocks', priceInr: 1500, gate: 'Gate 4A' }, upper: { code: 'R-1', label: 'Block R · Bay 1-2', category: 'Mid-Tier Lower Blocks', priceInr: 1500, gate: 'Gate 4A' } },
  { standId: 'east', lower: { code: 'H-3', label: 'Block H · Bay 3-4', category: 'Mid-Tier Lower Blocks', priceInr: 1500, gate: 'Gate 4B' }, upper: { code: 'R-3', label: 'Block R · Bay 3-4', category: 'General Upper Blocks', priceInr: 1000, gate: 'Gate 4B' } },
  { standId: 'east', lower: { code: 'H-5', label: 'Block H · Bay 5', category: 'Mid-Tier Lower Blocks', priceInr: 1500, gate: 'Gate 4C' }, upper: { code: 'R-5', label: 'Block R · Bay 5-6', category: 'General Upper Blocks', priceInr: 1000, gate: 'Gate 4C' } },
  { standId: 'east', lower: { code: 'S-PREM-E1', label: 'South Premium East · Bay 1-2', category: 'Gallery Sections', priceInr: 3000, gate: 'Gate 4 VIP' }, upper: { code: 'R-7', label: 'Block R · Bay 7-8', category: 'General Upper Blocks', priceInr: 1000, gate: 'Gate 4D' } },

  // SOUTH PAVILION (sectors 16..23, +135° to +225°)
  { standId: 'south', lower: { code: 'S-PREM-E2', label: 'South Premium East · Bay 3-4', category: 'Gallery Sections', priceInr: 3000, gate: 'Gate 5E' }, upper: { code: 'PRES-GAL-E', label: 'President Gallery · Bay 9-10', category: 'President Gallery', priceInr: 10000, gate: 'VIP Gate 5' } },
  { standId: 'south', lower: { code: 'S-CLUB-E', label: 'South Gallery East · Grew Solar', category: 'Gallery Sections', priceInr: 3000, gate: 'Gate 5E' }, upper: { code: 'VIP-GAL-E', label: 'VIP Gallery · Bay 7-8', category: 'VIP Gallery', priceInr: 12000, gate: 'VIP Gate 5' } },
  { standId: 'south', lower: { code: 'S-PREM-C1', label: 'South Premium Centre · Bay 1-2', category: 'President Gallery', priceInr: 10000, gate: 'VIP Gate 5' }, upper: { code: 'PRES-401', label: 'Birla Presidential Suites 4F-E', category: 'Presidential Suites', priceInr: 25000, gate: 'Clubhouse VIP' } },
  { standId: 'south', lower: { code: 'S-PREM-C2', label: 'South Premium Centre · Bay 3-4', category: 'President Gallery', priceInr: 10000, gate: 'VIP Gate 5' }, upper: { code: 'PRES-420', label: 'Birla Presidential Suites 4F-C', category: 'Presidential Suites', priceInr: 25000, gate: 'Clubhouse VIP' } },
  { standId: 'south', lower: { code: 'S-PREM-W1', label: 'South Premium West · Bay 1-2', category: 'VIP Gallery', priceInr: 12000, gate: 'VIP Gate 5' }, upper: { code: 'PREM-520', label: 'Birla Premium Suites 5F-C', category: 'Premium Suites', priceInr: 18000, gate: 'Clubhouse VIP' } },
  { standId: 'south', lower: { code: 'S-PREM-W2', label: 'South Premium West · Bay 3-4', category: 'Gallery Sections', priceInr: 3000, gate: 'Gate 5W' }, upper: { code: 'PREM-501', label: 'Birla Premium Suites 5F-W', category: 'Premium Suites', priceInr: 18000, gate: 'Clubhouse VIP' } },
  { standId: 'south', lower: { code: 'S-CLUB-W', label: 'South Gallery West · Bay 1-2', category: 'Gallery Sections', priceInr: 3000, gate: 'Gate 5W' }, upper: { code: 'PRES-GAL-W', label: 'President Gallery · Bay 1-4', category: 'President Gallery', priceInr: 10000, gate: 'VIP Gate 5' } },
  { standId: 'south', lower: { code: 'A-1', label: 'Block A · Bay 1-2', category: 'Premium Lower Blocks', priceInr: 1800, gate: 'Gate 6A' }, upper: { code: 'J-1', label: 'Block J · Bay 1-2', category: 'General Upper Blocks', priceInr: 1000, gate: 'Gate 6A' } },

  // WEST STAND (sectors 24..31, +225° to +315°)
  { standId: 'west', lower: { code: 'A-3', label: 'Block A · Bay 3-5', category: 'Premium Lower Blocks', priceInr: 1800, gate: 'Gate 6B' }, upper: { code: 'J-3', label: 'Block J · Bay 3-4', category: 'General Upper Blocks', priceInr: 1000, gate: 'Gate 6B' } },
  { standId: 'west', lower: { code: 'B-1', label: 'Block B · Bay 1-2', category: 'Mid-Tier Lower Blocks', priceInr: 1500, gate: 'Gate 6C' }, upper: { code: 'K-1', label: 'Block K · Bay 1-2', category: 'General Upper Blocks', priceInr: 1000, gate: 'Gate 6C' } },
  { standId: 'west', lower: { code: 'B-3', label: 'Block B · Bay 3-5', category: 'Mid-Tier Lower Blocks', priceInr: 1500, gate: 'Gate 6D' }, upper: { code: 'K-3', label: 'Block K · Bay 3-4', category: 'General Upper Blocks', priceInr: 1000, gate: 'Gate 6D' } },
  { standId: 'west', lower: { code: 'C-1', label: 'Block C · Bay 1-3', category: 'Mid-Tier Lower Blocks', priceInr: 1500, gate: 'Gate 7A' }, upper: { code: 'K-5', label: 'Block K · Bay 5-6', category: 'General Upper Blocks', priceInr: 1000, gate: 'Gate 7A' } },
  { standId: 'west', lower: { code: 'C-4', label: 'Block C · Bay 4-5', category: 'Mid-Tier Lower Blocks', priceInr: 1500, gate: 'Gate 7B' }, upper: { code: 'K-7', label: 'Block K · Bay 7-9', category: 'General Upper Blocks', priceInr: 1000, gate: 'Gate 7B' } },
  { standId: 'west', lower: { code: 'C-6', label: 'Block C · Bay 6-7', category: 'Mid-Tier Lower Blocks', priceInr: 1500, gate: 'Gate 7C' }, upper: { code: 'L-1', label: 'Block L · Bay 1-2', category: 'Mid-Tier Lower Blocks', priceInr: 1500, gate: 'Gate 7C' } },
  { standId: 'west', lower: { code: 'C-8', label: 'Jio Block L Lower · Bay 1-2', category: 'Mid-Tier Lower Blocks', priceInr: 1500, gate: 'Gate 7D' }, upper: { code: 'L-3', label: 'Block L · Bay 3-4', category: 'Mid-Tier Lower Blocks', priceInr: 1500, gate: 'Gate 7D' } },
  { standId: 'west', lower: { code: 'D-0', label: 'Astral Pipes Block · Bay 1', category: 'Premium Lower Blocks', priceInr: 1800, gate: 'Gate 7D' }, upper: { code: 'L-5', label: 'Block L · Bay 5', category: 'Mid-Tier Lower Blocks', priceInr: 1500, gate: 'Gate 7D' } },
];

export const SECTOR_COUNT = 32;
export const SECTOR_ARC_DEG = 360 / SECTOR_COUNT; // 11.25 deg
export const AISLE_GAP_DEG = 0.9;
const SEAT_PITCH_M = 0.48;

function getColsForRow(arcDeg, r) {
  const arcLen = r * ((arcDeg * Math.PI) / 180);
  return Math.max(18, Math.floor(arcLen / SEAT_PITCH_M));
}

function buildBlocks() {
  const blocks = [];
  let globalSeatOffset = 0;

  for (let sectorIdx = 0; sectorIdx < SECTOR_COUNT; sectorIdx++) {
    const def = SECTOR_DEFINITIONS[sectorIdx];
    const startAngleDeg = -45 + sectorIdx * SECTOR_ARC_DEG;
    const centerAngleDeg = startAngleDeg + SECTOR_ARC_DEG * 0.5;

    for (const tier of ['lower', 'upper']) {
      const info = def[tier];
      const isLower = tier === 'lower';
      const rows = isLower ? 48 : 44;
      const rMin = isLower ? 100.0 : 102.5;
      const rMax = isLower ? 140.2 : 139.2;

      const blockId = `${tier}-${sectorIdx}-${info.code.toLowerCase()}`;
      const block = {
        id: blockId,
        sectorIdx,
        standId: def.standId,
        tier,
        tierLabel: isLower ? 'Lower Tier' : 'Upper Tier',
        code: info.code,
        name: info.label,
        category: info.category,
        priceInr: info.priceInr,
        gate: info.gate,
        startAngleDeg,
        centerAngleDeg,
        arcDeg: SECTOR_ARC_DEG - AISLE_GAP_DEG,
        rows,
        rMin,
        rMax,
        seatStartIndex: globalSeatOffset,
        seatCount: 0,
      };

      let count = 0;
      for (let rIdx = 0; rIdx < rows; rIdx++) {
        const frac = rIdx / Math.max(1, rows - 1);
        const r = rMin + frac * (rMax - rMin);
        count += getColsForRow(block.arcDeg, r);
      }
      block.seatCount = count;
      globalSeatOffset += count;
      blocks.push(block);
    }
  }

  return { blocks, totalBowlSeats: globalSeatOffset };
}

const built = buildBlocks();
export const BLOCKS = built.blocks;
export const TOTAL_BOWL_SEATS = built.totalBowlSeats;
export const BLOCK_MAP = new Map(BLOCKS.map((b) => [b.id, b]));

/**
 * South Pavilion Hospitality Skyboxes (Upgrade targets)
 * 4th Floor Presidential Suites (₹25,000) & 5th Floor Premium Suites (₹18,000)
 */
export const SKYBOX_SUITES = [
  {
    id: 'skybox-418',
    name: 'Birla Estates Presidential Suite 418',
    floor: '4th Floor · South Pavilion',
    row: 1,
    seatNumber: 6,
    totalSeats: 6,
    gate: 'Clubhouse VIP Lift',
    priceInr: 25000,
    angleDeg: 175,
    radius: 135.2,
    elevation: 49.0,
  },
  {
    id: 'skybox-422',
    name: 'Birla Estates Presidential Suite 422',
    floor: '4th Floor · South Pavilion',
    row: 1,
    seatNumber: 4,
    totalSeats: 6,
    gate: 'Clubhouse VIP Lift',
    priceInr: 25000,
    angleDeg: 185,
    radius: 135.2,
    elevation: 49.0,
  },
  {
    id: 'skybox-518',
    name: 'Birla Estates South Premium Suite 518',
    floor: '5th Floor · South Pavilion',
    row: 1,
    seatNumber: 8,
    totalSeats: 6,
    gate: 'Clubhouse VIP Lift',
    priceInr: 18000,
    angleDeg: 164,
    radius: 135.2,
    elevation: 49.0,
  },
  {
    id: 'skybox-526',
    name: 'Birla Estates South Premium Suite 526',
    floor: '5th Floor · South Pavilion',
    row: 1,
    seatNumber: 2,
    totalSeats: 6,
    gate: 'Clubhouse VIP Lift',
    priceInr: 18000,
    angleDeg: 196,
    radius: 135.2,
    elevation: 49.0,
  },
];

/**
 * Generates exact 3D transforms & metadata for every seat inside a given block.
 * Coordinate system: Three.js Y-up, pitch along Z, North at -Z (angle=0), East at +X (angle=90).
 */
export function generateSeatsForBlock(block) {
  const seats = [];
  const halfArcRad = ((block.arcDeg * Math.PI) / 180) * 0.5;
  const centerRad = (block.centerAngleDeg * Math.PI) / 180;
  let localIdx = 0;

  for (let rIdx = 0; rIdx < block.rows; rIdx++) {
    const frac = rIdx / Math.max(1, block.rows - 1);
    const r = block.rMin + frac * (block.rMax - block.rMin);
    const y = getTierElevation(block.tier, r);
    const cols = getColsForRow(block.arcDeg, r);

    for (let cIdx = 0; cIdx < cols; cIdx++) {
      const t = cols === 1 ? 0.5 : cIdx / (cols - 1);
      const theta = centerRad - halfArcRad + t * (2 * halfArcRad);
      // angle=0 -> -Z (North), angle=90 -> +X (East)
      const x = r * Math.sin(theta);
      const z = -r * Math.cos(theta);
      // Seat faces inward toward pitch center (0, 0, 0)
      const yaw = Math.atan2(-x, -z);
      const seatIndex = block.seatStartIndex + localIdx;

      seats.push({
        seatIndex,
        localIdx,
        id: `${block.id}-r${rIdx + 1}-s${cIdx + 1}`,
        blockId: block.id,
        standId: block.standId,
        tier: block.tier,
        row: rIdx + 1,
        seatNumber: cIdx + 1,
        priceInr: block.priceInr,
        gate: block.gate,
        x,
        y,
        z,
        yaw,
      });
      localIdx++;
    }
  }
  return seats;
}

/**
 * Deterministic pseudo-random (~30%) initial occupancy per match so every match
 * starts with realistic taken seats without storing 9 x 50,000 duplicate rows until modified.
 */
export function isInitiallyTaken(matchNo, seatIndex) {
  let h = (Math.imul(seatIndex, 0x9e3779b1) ^ Math.imul(matchNo, 0x85ebca6b)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return ((h >>> 0) % 100) < 30;
}

export function getInitialSkyboxBooked(matchNo, skyboxIdx) {
  let h = (Math.imul(matchNo, 0x9e3779b1) ^ Math.imul(skyboxIdx + 1, 0x85ebca6b)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  // 0 to 3 seats initially taken out of 6, varying per match and suite
  return (h >>> 0) % 4;
}

export function formatInr(amount) {
  return `₹${Number(amount).toLocaleString('en-IN')}`;
}
