export const ARENA_CONFIG = {
  RADIUS: 340,
  RIM_OUTER: 372,
  BLADE_RADIUS: 44, // Exact match to scaled GLB radius (0.95 * 1.39 = 1.32 world units / 0.03)
  MAX_RPM: 4000,
  PEAK_LAUNCH_RPM: 3500,
  ROUND_TIME_SEC: 60,
  LAUNCH_DURATION_MS: 5000,
  POWER_SMASH_DURATION_MS: 7500,
  SHIELD_PARRY_DURATION_MS: 7500,
  CLASH_DURATION_MS: 4500,
  POINTS_TO_WIN: 2,
  MAX_ROUNDS: 3,
  BOWL_GRAVITY: 255,       // Bowl pull so tops naturally orbit & circle
  BASE_MAX_SPEED: 295,     // Calibrated for deliberate, readable duels
  POWER_MOVE_RPM_DAMAGE: 1000, // Perfect Strike shaves -1000 RPM off opponent
  TICK_HZ: 30,
};

export const PLAYER_SLOT_COLORS = ['#FF5722', '#38BDF8', '#22C55E', '#FACC15'];
export const DEFAULT_TOP_ID = 'vanguard-pegasus';
export const DEFAULT_STAGE_ID = 'sanctuary';

// 4 selectable 3D arenas
export const STAGES = [
  {
    id: 'sanctuary',
    name: 'Waterfall Sanctuary',
    tag: 'CLIFFSIDE',
    desc: 'Mossy cliffs, twin falls & glowing lanterns',
    accent: '#22C55E',
    skyDark: '#121619',
    skyLight: '#DCE6E8',
    fogDark: '#15191C',
    fogLight: '#DCE6E8',
    bowlColor: '#252A30',
    rimColor: '#22C55E',
    lightColor: '#FFF0D4',
    ambientColor: '#5B7065',
  },
  {
    id: 'volcano',
    name: 'Volcano Foundry',
    tag: 'MAGMA',
    desc: 'Basalt forge, molten fissures & rising ash',
    accent: '#FF5722',
    skyDark: '#1A0F0C',
    skyLight: '#3D231C',
    fogDark: '#21120E',
    fogLight: '#3D231C',
    bowlColor: '#26201E',
    rimColor: '#FF5722',
    lightColor: '#FFB085',
    ambientColor: '#6E3622',
  },
  {
    id: 'rooftop',
    name: 'Neon Dojo Roof',
    tag: 'RAINY CITY',
    desc: 'Rain-slick slate roof, skyline & amber glow',
    accent: '#38BDF8',
    skyDark: '#0F131A',
    skyLight: '#283242',
    fogDark: '#111620',
    fogLight: '#283242',
    bowlColor: '#1E232B',
    rimColor: '#38BDF8',
    lightColor: '#CBE8FF',
    ambientColor: '#3D4D66',
  },
  {
    id: 'glacier',
    name: 'Glacier Sanctum',
    tag: 'FROST',
    desc: 'Crystal ice spires, crisp sun & falling snow',
    accent: '#A5F3FC',
    skyDark: '#141D26',
    skyLight: '#DAEBF5',
    fogDark: '#182430',
    fogLight: '#DAEBF5',
    bowlColor: '#24313D',
    rimColor: '#A5F3FC',
    lightColor: '#F0F9FF',
    ambientColor: '#6889A3',
  },
];

export function getStageById(id) {
  return STAGES.find((s) => s.id === id) || STAGES[0];
}

export const BLADE_CATEGORIES = [
  { id: 'all', label: 'ALL (10)' },
  { id: 'Attack', label: 'ATTACK' },
  { id: 'Defense', label: 'DEFENSE' },
  { id: 'Stamina', label: 'STAMINA' },
  { id: 'Balance', label: 'BALANCE' },
];

// 10 Original Spin Arena Tops & Pilots (internal IDs match local GLB & portrait filenames)
export const BLADES = [
  {
    id: 'vanguard-pegasus',
    name: 'Gale Strider',
    shortName: 'Strider',
    bladerName: 'KAIRO',
    portraitUrl: '/assets/bladers/vanguard-pegasus.jpg',
    spirit: 'STRIDER · SKY WIND',
    auraType: 'wings',
    class: 'Attack',
    filterGroup: 'Attack',
    stats: { atk: 95, def: 35, stm: 40, wgt: 50 },
    traitName: 'Aero Surge',
    traitDesc: 'High-speed wind dash & crisp knockback',
    abilityName: 'Gale Dive',
    colors: { primary: '#FF5722', secondary: '#7C2D12', core: '#FDFBF7', accent: '#FDFBF7', metal: '#CBD5E1' },
    shape: 'wings',
    blades: 6,
  },
  {
    id: 'titan-aegis',
    name: 'Iron Bastion',
    shortName: 'Bastion',
    bladerName: 'BRAM',
    portraitUrl: '/assets/bladers/titan-aegis.jpg',
    spirit: 'BASTION · BLUE STEEL',
    auraType: 'shield',
    class: 'Defense',
    filterGroup: 'Defense',
    stats: { atk: 30, def: 95, stm: 55, wgt: 85 },
    traitName: 'Steel Bulwark',
    traitDesc: 'Wide parry window & low recoil knockback',
    abilityName: 'Citadel Hold',
    colors: { primary: '#38BDF8', secondary: '#1E3A8A', core: '#E0F2FE', accent: '#FACC15', metal: '#94A3B8' },
    shape: 'shield',
    blades: 8,
  },
  {
    id: 'vortex-serpent',
    name: 'Coil Viper',
    shortName: 'Viper',
    bladerName: 'RENJI',
    portraitUrl: '/assets/bladers/vortex-serpent.jpg',
    spirit: 'VIPER · EMERALD TIDE',
    auraType: 'helix',
    class: 'Stamina',
    filterGroup: 'Stamina',
    stats: { atk: 40, def: 50, stm: 95, wgt: 45 },
    traitName: 'Flywheel Core',
    traitDesc: 'Ultra-low RPM decay & smooth orbit drift',
    abilityName: 'Endless Coil',
    colors: { primary: '#22C55E', secondary: '#14532D', core: '#DCFCE7', accent: '#A3E635', metal: '#CBD5E1' },
    shape: 'spiral',
    blades: 5,
  },
  {
    id: 'blaze-phoenix',
    name: 'Solar Crest',
    shortName: 'Crest',
    bladerName: 'SOLA',
    portraitUrl: '/assets/bladers/blaze-phoenix.jpg',
    spirit: 'SOLAR · EMBER WING',
    auraType: 'flame',
    class: 'Burst',
    filterGroup: 'Attack',
    stats: { atk: 90, def: 40, stm: 45, wgt: 60 },
    traitName: 'Burst Smash',
    traitDesc: 'Blazing rim hits deal bonus integrity damage',
    abilityName: 'Solar Flare',
    colors: { primary: '#F97316', secondary: '#991B1B', core: '#FEF08A', accent: '#FBBF24', metal: '#E2E8F0' },
    shape: 'flame',
    blades: 7,
  },
  {
    id: 'chrono-sphinx',
    name: 'Prism Relic',
    shortName: 'Relic',
    bladerName: 'NOCT',
    portraitUrl: '/assets/bladers/chrono-sphinx.jpg',
    spirit: 'RELIC · DUAL GYRO',
    auraType: 'halo',
    class: 'Balance',
    filterGroup: 'Balance',
    stats: { atk: 65, def: 65, stm: 65, wgt: 65 },
    traitName: 'Dual Gyro',
    traitDesc: 'Balanced tempo with forgiving parry timing',
    abilityName: 'Time Lock',
    colors: { primary: '#A855F7', secondary: '#4C1D95', core: '#F3E8FF', accent: '#FBBF24', metal: '#D4D4D8' },
    shape: 'crown',
    blades: 6,
  },
  {
    id: 'reaper-scythe',
    name: 'Crimson Arc',
    shortName: 'Arc',
    bladerName: 'VEXA',
    portraitUrl: '/assets/bladers/reaper-scythe.jpg',
    spirit: 'ARC · COUNTER EDGE',
    auraType: 'slash',
    class: 'Counter',
    filterGroup: 'Defense',
    stats: { atk: 80, def: 50, stm: 50, wgt: 55 },
    traitName: 'Riposte Edge',
    traitDesc: 'Clean parry reflects 35% spin loss back',
    abilityName: 'Arc Slash',
    colors: { primary: '#EC4899', secondary: '#831843', core: '#FCE7F3', accent: '#F43F5E', metal: '#A1A1AA' },
    shape: 'scythe',
    blades: 4,
  },
  {
    id: 'giga-mammoth',
    name: 'Quake Tusk',
    shortName: 'Tusk',
    bladerName: 'TORG',
    portraitUrl: '/assets/bladers/giga-mammoth.jpg',
    spirit: 'TUSK · IRON RIDGE',
    auraType: 'quake',
    class: 'Heavy',
    filterGroup: 'Defense',
    stats: { atk: 60, def: 85, stm: 35, wgt: 95 },
    traitName: 'Heavy Alloy',
    traitDesc: 'Anchored mass resists ring-out knockback',
    abilityName: 'Ridge Slam',
    colors: { primary: '#D97706', secondary: '#78350F', core: '#FEF3C7', accent: '#F59E0B', metal: '#A8A29E' },
    shape: 'tusk',
    blades: 6,
  },
  {
    id: 'draco-fang',
    name: 'Ember Drake',
    shortName: 'Drake',
    bladerName: 'KAZE',
    portraitUrl: '/assets/bladers/draco-fang.jpg',
    spirit: 'DRAKE · CINDER FANG',
    auraType: 'dragon',
    class: 'Multi-Strike',
    filterGroup: 'Attack',
    stats: { atk: 85, def: 45, stm: 45, wgt: 95 },
    traitName: 'Triple Fang',
    traitDesc: 'Heavy three-blade rim & fierce clash force',
    abilityName: 'Cinder Roar',
    colors: { primary: '#EF4444', secondary: '#7F1D1D', core: '#FEE2E2', accent: '#F97316', metal: '#CBD5E1' },
    shape: 'fang',
    blades: 3,
  },
  {
    id: 'sonic-falcon',
    name: 'Swift Talon',
    shortName: 'Talon',
    bladerName: 'ZEPH',
    portraitUrl: '/assets/bladers/sonic-falcon.jpg',
    spirit: 'TALON · GALE EDGE',
    auraType: 'wings',
    class: 'Speed',
    filterGroup: 'Stamina',
    stats: { atk: 75, def: 35, stm: 60, wgt: 45 },
    traitName: 'Slipstream',
    traitDesc: 'Fastest top speed & brisk Strike charge',
    abilityName: 'Mach Dive',
    colors: { primary: '#06B6D4', secondary: '#155E75', core: '#CFFAFE', accent: '#38BDF8', metal: '#E2E8F0' },
    shape: 'feather',
    blades: 5,
  },
  {
    id: 'apex-chimera',
    name: 'Shift Crown',
    shortName: 'Crown',
    bladerName: 'ORION',
    portraitUrl: '/assets/bladers/apex-chimera.jpg',
    spirit: 'CROWN · PRISM CORE',
    auraType: 'helix',
    class: 'Hybrid',
    filterGroup: 'Balance',
    stats: { atk: 70, def: 60, stm: 65, wgt: 70 },
    traitName: 'Flex Matrix',
    traitDesc: 'Adapts bonus stat to rival weakness',
    abilityName: 'Core Shift',
    colors: { primary: '#F97316', secondary: '#5B21B6', core: '#FFEDD5', accent: '#22C55E', metal: '#D4D4D8' },
    shape: 'chimera',
    blades: 6,
  },
];

export const BLADE_MAP = new Map(BLADES.map((b) => [b.id, b]));

export function getBladeById(id) {
  return BLADE_MAP.get(id) || BLADES[0];
}

export function getBladeDerivedStats(blade, opponentBlade = null) {
  const s = { ...blade.stats };
  if (blade.id === 'apex-chimera' && opponentBlade) {
    if (opponentBlade.stats.def < opponentBlade.stats.atk) s.atk += 10;
    else s.def += 10;
    s.stm += 5;
  }
  const mass = 0.85 + (s.wgt / 100) * 0.95;
  // Calibrated slower & weightier acceleration so players feel momentum and can circle/bait!
  const accel = 360 + (s.atk / 100) * 210 + (blade.id === 'sonic-falcon' ? 95 : 0);
  const maxSpeed = 230 + (s.atk / 100) * 105 + (blade.id === 'vanguard-pegasus' ? 28 : 0) + (blade.id === 'sonic-falcon' ? 35 : 0);
  const rpmDecayPerSec = Math.max(18, 56 - (s.stm / 100) * 30 - (blade.id === 'vortex-serpent' ? 10 : 0));
  const damageResist = 0.62 + (s.def / 100) * 0.45;
  const burstBonus = blade.id === 'blaze-phoenix' ? 1.38 : blade.id === 'draco-fang' ? 1.18 : 1.0;
  const chargeRate = 16 + (blade.id === 'sonic-falcon' ? 7 : 0) + (blade.id === 'chrono-sphinx' ? 4 : 0);
  const parryWindowScale = blade.id === 'titan-aegis' ? 1.35 : blade.id === 'chrono-sphinx' ? 1.15 : 1.0;
  const ringOutResist = blade.id === 'giga-mammoth' ? 0.62 : 1 / mass;

  return {
    stats: s,
    mass,
    accel,
    maxSpeed,
    rpmDecayPerSec,
    damageResist,
    burstBonus,
    chargeRate,
    parryWindowScale,
    ringOutResist,
  };
}
