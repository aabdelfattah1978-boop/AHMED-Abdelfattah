export type PpeItemKey =
  | 'hardhat'
  | 'safety_vest'
  | 'gloves'
  | 'safety_shoes'
  | 'mask'
  | 'ear_protection'
  | 'safety_glasses';

export type OshaWorkCategory = 'cold_work' | 'hot_work';

export interface OshaPpeRuleSpec {
  id: PpeItemKey;
  policyKey:
    | 'requireHardhat'
    | 'requireVest'
    | 'requireGloves'
    | 'requireSafetyShoes'
    | 'requireMask'
    | 'requireEarProtection'
    | 'requireSafetyGlasses';
  label: string;
  shortLabel: string;
  detectedLabel: string;
  missingLabel: string;
  oshaStandard: string;
  coldWorkNote: string;
  hotWorkNote: string;
  description: string;
}

export const OSHA_PPE_CATALOG: OshaPpeRuleSpec[] = [
  {
    id: 'hardhat',
    policyKey: 'requireHardhat',
    label: 'Safety Hardhat',
    shortLabel: 'Hardhat',
    detectedLabel: 'hardhat',
    missingLabel: 'missing_hardhat',
    oshaStandard: 'OSHA 29 CFR 1910.135 / 1926.100',
    coldWorkNote: 'Class G/E impact & overhead protection for rigging, lifting, and maintenance.',
    hotWorkNote: 'Welding-compatible shell or ANSI welding helmet against slag, sparks & overhead hazards.',
    description: 'Head protection against falling objects, impact, and sparks.',
  },
  {
    id: 'safety_vest',
    policyKey: 'requireVest',
    label: 'High-Visibility Vest',
    shortLabel: 'Safety Vest',
    detectedLabel: 'safety_vest',
    missingLabel: 'missing_vest',
    oshaStandard: 'OSHA 29 CFR 1926.201 / ANSI ISEA 107',
    coldWorkNote: 'Mandatory hi-vis vest in crane, forklift, loading bay, and vehicle zones.',
    hotWorkNote: 'Flame-resistant (FR) hi-vis garment required around open sparks and molten metal.',
    description: 'High-visibility or flame-resistant outer vest for worker visibility.',
  },
  {
    id: 'gloves',
    policyKey: 'requireGloves',
    label: 'Gloves',
    shortLabel: 'Gloves',
    detectedLabel: 'gloves',
    missingLabel: 'missing_gloves',
    oshaStandard: 'OSHA 29 CFR 1910.138',
    coldWorkNote: 'Cut-resistant, mechanical impact, or chemical nitrile gloves for tools & handling.',
    hotWorkNote: 'Insulated leather welding/heat-resistant gloves required for torch, arc, or grinding sparks.',
    description: 'Hand protection matched to mechanical, chemical, or thermal hot-work hazards.',
  },
  {
    id: 'safety_shoes',
    policyKey: 'requireSafetyShoes',
    label: 'Safety Shoes',
    shortLabel: 'Safety Shoes',
    detectedLabel: 'safety_shoes',
    missingLabel: 'missing_safety_shoes',
    oshaStandard: 'OSHA 29 CFR 1910.136 / ASTM F2413',
    coldWorkNote: 'Steel/composite-toe & puncture-resistant boots for heavy tools, rigging & bays.',
    hotWorkNote: 'Heat-resistant leather metatarsal / steel-toe boots preventing molten spatter entry.',
    description: 'Protective footwear with toe cap, slip-resistant sole, and spatter/EH rating.',
  },
  {
    id: 'mask',
    policyKey: 'requireMask',
    label: 'Mask',
    shortLabel: 'Mask',
    detectedLabel: 'mask',
    missingLabel: 'missing_mask',
    oshaStandard: 'OSHA 29 CFR 1910.134 / 1926.353',
    coldWorkNote: 'N95 particulate or chemical cartridge respirator for dust, paint, and solvents.',
    hotWorkNote: 'Welding fume / P100 half-mask respirator when cutting, brazing, or welding metals.',
    description: 'Respiratory protection against particulates, vapors, and hot-work metal fumes.',
  },
  {
    id: 'ear_protection',
    policyKey: 'requireEarProtection',
    label: 'Ear Noise Protection',
    shortLabel: 'Ear Protection',
    detectedLabel: 'ear_protection',
    missingLabel: 'missing_ear_protection',
    oshaStandard: 'OSHA 29 CFR 1910.95',
    coldWorkNote: 'Earplugs or earmuffs mandatory in compressor, pneumatic, and >= 85 dBA areas.',
    hotWorkNote: 'Hearing protection required during grinding, plasma cutting, chipping, and arc gouging.',
    description: 'Earplugs or acoustic earmuffs for high-decibel industrial equipment.',
  },
  {
    id: 'safety_glasses',
    policyKey: 'requireSafetyGlasses',
    label: 'Safety Glass',
    shortLabel: 'Safety Glass',
    detectedLabel: 'safety_glasses',
    missingLabel: 'missing_safety_glasses',
    oshaStandard: 'OSHA 29 CFR 1910.133 / ANSI Z87.1',
    coldWorkNote: 'Impact-rated side-shield safety glasses or chemical splash goggles.',
    hotWorkNote: 'Shaded welding goggles, face shield + safety glasses against UV/IR & flying sparks.',
    description: 'Eye and face protection against flying particles, splashes, and hot-work radiation.',
  },
];

export interface OshaWorkMissionSpec {
  id: string;
  name: string;
  workCategory: OshaWorkCategory;
  oshaReference: string;
  equipmentUsed: string;
  requiredPpe: PpeItemKey[];
  preWorkChecklistNote: string;
}

export const OSHA_WORK_MISSIONS: OshaWorkMissionSpec[] = [
  // OSHA Hot Work Missions
  {
    id: 'hot-welding',
    name: 'Welding & Oxy-Fuel Cutting',
    workCategory: 'hot_work',
    oshaReference: 'OSHA 29 CFR 1910.252 / 1926.352-353 (Hot Work)',
    equipmentUsed: 'Arc Welder, MIG/TIG Torch, Oxy-Acetylene Cutter',
    requiredPpe: [
      'hardhat',
      'safety_glasses',
      'mask',
      'gloves',
      'safety_shoes',
      'ear_protection',
      'safety_vest',
    ],
    preWorkChecklistNote:
      'Hot Work Permit: Verify leather welding gloves, fume mask, safety glasses/shield, ear protection, hardhat, FR vest, and safety shoes before striking arc.',
  },
  {
    id: 'hot-grinding',
    name: 'Grinding & Abrasive Spark Work',
    workCategory: 'hot_work',
    oshaReference: 'OSHA 29 CFR 1910.252 & 1910.95 / 1910.133 (Hot Work)',
    equipmentUsed: 'Angle Grinder, Chop Saw, Abrasive Cut-Off Wheel',
    requiredPpe: [
      'hardhat',
      'safety_glasses',
      'ear_protection',
      'gloves',
      'safety_shoes',
      'mask',
      'safety_vest',
    ],
    preWorkChecklistNote:
      'Hot Work Permit: Sparks & >90 dBA noise require safety glasses, ear protection, leather gloves, dust/fume mask, hardhat, and steel-toe safety shoes.',
  },
  {
    id: 'hot-electrical',
    name: 'Live Electrical Panel / Arc-Flash Work',
    workCategory: 'hot_work',
    oshaReference: 'OSHA 29 CFR 1910.335 & 1910.137 (Energized / Hot Work)',
    equipmentUsed: 'Switchgear, MCC Cabinet, Voltage Tester, Thermal Camera',
    requiredPpe: [
      'hardhat',
      'safety_glasses',
      'gloves',
      'safety_shoes',
      'ear_protection',
      'safety_vest',
    ],
    preWorkChecklistNote:
      'Energized Hot Work: Class E hardhat, ANSI safety glasses, insulated gloves, EH safety shoes, and hearing protection required prior to panel entry.',
  },
  // OSHA Cold Work Missions
  {
    id: 'cold-mechanical',
    name: 'Mechanical & Piping Maintenance',
    workCategory: 'cold_work',
    oshaReference: 'OSHA 29 CFR 1910.132 / 1910.136 / 1910.138 (Cold Work)',
    equipmentUsed: 'Torque Wrenches, Valve Tools, Hoists, Hand Tools',
    requiredPpe: ['hardhat', 'safety_vest', 'gloves', 'safety_shoes', 'safety_glasses'],
    preWorkChecklistNote:
      'Cold Work Permit: Verify hardhat, hi-vis vest, cut/impact gloves, steel-toe safety shoes, and safety glasses before starting mechanical work.',
  },
  {
    id: 'cold-rigging',
    name: 'Forklift, Crane & Loading Bay Operations',
    workCategory: 'cold_work',
    oshaReference: 'OSHA 29 CFR 1910.178 / 1910.132-136 (Cold Work)',
    equipmentUsed: 'Forklift, Overhead Crane, Pallet Jack, Slings',
    requiredPpe: [
      'hardhat',
      'safety_vest',
      'gloves',
      'safety_shoes',
      'safety_glasses',
      'ear_protection',
    ],
    preWorkChecklistNote:
      'Cold Work Logistics: Hi-vis vest, hardhat, safety shoes, rigging gloves, safety glasses, and ear protection in bay noise zones.',
  },
  {
    id: 'cold-chemical',
    name: 'Chemical Handling, Painting & Dust Work',
    workCategory: 'cold_work',
    oshaReference: 'OSHA 29 CFR 1910.134 / 1910.133 / 1910.138 (Cold Work)',
    equipmentUsed: 'Airless Sprayer, Solvent Drum, Sandblaster, Transfer Pump',
    requiredPpe: [
      'mask',
      'gloves',
      'safety_glasses',
      'safety_shoes',
      'hardhat',
      'safety_vest',
    ],
    preWorkChecklistNote:
      'Cold Work Chemical/Dust: Respirator mask, chemical gloves, splash safety glasses, safety shoes, hardhat, and vest mandatory before opening drums.',
  },
  {
    id: 'cold-highnoise',
    name: 'High-Noise Compressor / Turbine Area (>85 dBA)',
    workCategory: 'cold_work',
    oshaReference: 'OSHA 29 CFR 1910.95 & 1910.132 (Cold Work Hearing Conservation)',
    equipmentUsed: 'Air Compressor, Diesel Generator, Pneumatic Hammer',
    requiredPpe: [
      'ear_protection',
      'hardhat',
      'safety_glasses',
      'safety_shoes',
      'gloves',
      'safety_vest',
    ],
    preWorkChecklistNote:
      'Cold Work High-Noise: Ear noise protection mandatory before entering >= 85 dBA equipment enclosure along with full basic PPE.',
  },
];

export function getMissionById(missionId?: string): OshaWorkMissionSpec {
  return (
    OSHA_WORK_MISSIONS.find((m) => m.id === missionId) ??
    OSHA_WORK_MISSIONS.find((m) => m.id === 'cold-mechanical')!
  );
}
