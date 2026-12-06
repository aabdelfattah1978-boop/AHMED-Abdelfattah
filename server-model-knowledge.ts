import type {
  AiModelProfile,
  DetectionBox,
  DetectionEvent,
  EventSeverity,
  LearnedSiteRule,
  PlateReadRecord,
  SafetyPlaybook,
} from './src/types.ts';

export const DEFAULT_AI_MODEL_PROFILES: AiModelProfile[] = [
  {
    id: 'mod-yolov8s',
    name: 'YOLOv8s · Ultralytics Spatial Detector',
    family: 'yolo',
    sourceFormat: 'Ultralytics YOLOv8 ONNX / COCO-80',
    version: '8.2.0',
    installed: true,
    activeInEnsemble: true,
    classes: ['person', 'vehicle', 'car', 'truck', 'forklift', 'pallet', 'bicycle', 'motorcycle'],
    defaultConfidence: 0.45,
    promptGuidance:
      'Prioritize tight bounding boxes on human silhouettes, industrial forklifts, delivery vehicles, and pallets across wide-angle bay views.',
    falsePositiveGuardrails:
      'Ignore static printed safety posters, wall reflections, and parked mannequins outside active traffic lanes.',
    learnedFrom: 'Ultralytics YOLOv8s COCO + Industrial Warehouse Benchmark',
    installedAt: new Date(Date.now() - 86400_000 * 10).toISOString(),
  },
  {
    id: 'mod-rtdetr-l',
    name: 'RT-DETR-L · Real-Time Detection Transformer',
    family: 'rtdetr',
    sourceFormat: 'Baidu / HuggingFace RT-DETR PyTorch',
    version: '1.4.0',
    installed: true,
    activeInEnsemble: true,
    classes: ['person', 'forklift', 'equipment', 'vehicle_accident', 'slip_fall', 'accident'],
    defaultConfidence: 0.5,
    promptGuidance:
      'Use global self-attention context to resolve overlapping workers near racking, forklift collisions, fallen personnel, or abnormal posture.',
    falsePositiveGuardrails:
      'Distinguish crouched maintenance technicians intentionally inspecting floor equipment from accidental slip-and-fall incidents.',
    learnedFrom: 'Apache-2.0 RT-DETR-L Heavy Occlusion Safety Weights',
    installedAt: new Date(Date.now() - 86400_000 * 9).toISOString(),
  },
  {
    id: 'mod-firenet-v2',
    name: 'FireNet-v2 · Flame & Smoke Spectral Model',
    family: 'fire_smoke',
    sourceFormat: 'FireNet CNN + Temporal Smoke Spec',
    version: '2.3.1',
    installed: true,
    activeInEnsemble: true,
    classes: ['FIRE', 'SMOKE', 'open_flame', 'lighter_flame', 'embers', 'dense_smoke', 'cigarette_smoke'],
    defaultConfidence: 0.35,
    promptGuidance:
      'Emit exact label "FIRE" for active flames, lighter/match flames, sparks, or glowing embers and exact label "SMOKE" for rising grey/white/black combustion smoke, haze, or cigarette/vape smoke plumes.',
    falsePositiveGuardrails:
      'Do NOT confuse high-visibility orange vests, warning amber beacons, or sunset glare with fire or smoke.',
    learnedFrom: 'FireNet-v2 + BowFire & BoWFire-Smoke Industrial Dataset',
    installedAt: new Date(Date.now() - 86400_000 * 7).toISOString(),
  },
  {
    id: 'mod-ppe-safetynet',
    name: 'PPE-SafetyNet v3 · HSE Compliance Ontology',
    family: 'ppe',
    sourceFormat: 'Roboflow / OpenHSE PPE Taxonomy',
    version: '3.1.0',
    installed: true,
    activeInEnsemble: true,
    classes: [
      'hardhat',
      'safety_vest',
      'mask',
      'gloves',
      'missing_hardhat',
      'missing_vest',
      'missing_mask',
      'missing_gloves',
    ],
    defaultConfidence: 0.48,
    promptGuidance:
      'Inspect head and torso of every visible worker. Verify rigid hardhats (distinct from caps/hoods) and reflective high-vis vests.',
    falsePositiveGuardrails:
      'When head or torso is occluded beyond 70% by foreground cargo, avoid asserting missing PPE without clear visibility.',
    learnedFrom: 'SHWD + Construction-PPE-v3 Cross-Site Weights',
    installedAt: new Date(Date.now() - 86400_000 * 6).toISOString(),
  },
  {
    id: 'mod-paddle-anpr',
    name: 'PaddleOCR PP-OCRv4 · Bilingual ANPR',
    family: 'anpr',
    sourceFormat: 'PaddleOCR Server Recognition + Plate Grammar',
    version: '4.0.2',
    installed: true,
    activeInEnsemble: true,
    classes: ['license_plate', 'car', 'suv', 'van', 'truck'],
    defaultConfidence: 0.6,
    promptGuidance:
      'Read Latin alphanumeric and Arabic/Egyptian vehicle plates cleanly, preserving exact digit order and separating regional text.',
    falsePositiveGuardrails:
      'Ignore trailer company phone numbers, dock door numbers (Bay 10-13), or cargo container serial stencils.',
    learnedFrom: 'PaddleOCR PP-OCRv4 + MENA/EU Plate Grammar Rules',
    installedAt: new Date(Date.now() - 86400_000 * 5).toISOString(),
  },
  {
    id: 'mod-insightface',
    name: 'InsightFace ArcFace-R100 · Roster Matcher',
    family: 'face',
    sourceFormat: 'InsightFace ONNX / 512-d ArcFace Embedding Spec',
    version: '1.9.0',
    installed: true,
    activeInEnsemble: true,
    classes: ['face', 'enrolled_employee', 'watchlist_person'],
    defaultConfidence: 0.55,
    promptGuidance:
      'Match clear frontal/three-quarter faces against enrolled employee portrait references, factoring eyeglasses and facial hair invariance.',
    falsePositiveGuardrails:
      'Never report a match when face width is smaller than ~24px, heavily backlit, or turned more than 75 degrees away.',
    learnedFrom: 'InsightFace buffalo_l ArcFace Verification Spec',
    installedAt: new Date(Date.now() - 86400_000 * 4).toISOString(),
  },
  {
    id: 'mod-smoke-vape-micro',
    name: 'MicroSmoke-ResNet · Cigarette & Vape Classifier',
    family: 'ppe',
    sourceFormat: 'PyTorch Action + Hand-to-Mouth Classifier',
    version: '1.3.0',
    installed: true,
    activeInEnsemble: true,
    classes: ['CIGARETTE', 'SMOKING', 'smoking', 'cigarette', 'cigar', 'e_cigarette', 'vape_plume'],
    defaultConfidence: 0.4,
    promptGuidance:
      'Detect lit or unlit cigarettes, cigars, e-cigarettes, vapes, lighters, hand-to-mouth smoking posture, and thin exhaled cigarette smoke plumes. Emit "CIGARETTE" when a cigarette/cigar is visible and "SMOKING" for smoking behavior.',
    falsePositiveGuardrails:
      'Distinguish mobile phone calls, drinking water bottles, or holding pens/radios from cigarettes unless a cigarette stick, glowing tip, or smoke plume is visible.',
    learnedFrom: 'Smoking-Action-10k + Workplace Policy Taxonomy',
    installedAt: new Date(Date.now() - 86400_000 * 4).toISOString(),
  },
  {
    id: 'mod-thermal-perimeter',
    name: 'Thermal-IR Night Perimeter Intrusion Model',
    family: 'yolo',
    sourceFormat: 'FLIR / Hikvision Thermal Monochrome Spec',
    version: '2.0.4',
    installed: false,
    activeInEnsemble: false,
    classes: ['person', 'vehicle', 'perimeter_breach', 'heat_anomaly'],
    defaultConfidence: 0.42,
    promptGuidance:
      'Analyze low-light, monochrome IR night-vision, and thermal frames by heat signature and gait silhouette across fence lines.',
    falsePositiveGuardrails:
      'Filter out small animals, swaying tree branches, and warm HVAC exhaust vents.',
    learnedFrom: 'FLIR ADAS Thermal + ONVIF IR Perimeter Benchmark',
    installedAt: '',
  },
];

export const DEFAULT_LEARNED_SITE_MEMORY: LearnedSiteRule[] = [
  {
    id: 'lrn-dock-vest-glare',
    streamId: 'cam-dock-01',
    streamName: 'Loading Bay Apron',
    targetLabel: 'FIRE',
    feedbackType: 'false_positive_suppression',
    visualCue: 'High-visibility orange safety vests or amber forklift strobe reflections near Bay 12',
    actionGuidance:
      'Do NOT classify fluorescent orange PPE vests or rotating amber forklift strobes as FIRE unless genuine flames or smoke plumes are present.',
    confidenceAdjustment: -0.15,
    hitCount: 3,
    active: true,
    createdAt: new Date(Date.now() - 86400_000 * 3).toISOString(),
  },
  {
    id: 'lrn-dock-hardhat-rule',
    streamId: 'all',
    streamName: 'All Cameras',
    targetLabel: 'missing_hardhat',
    feedbackType: 'site_policy_rule',
    visualCue: 'Baseball caps, beanies, or bare heads inside active forklift loading zones',
    actionGuidance:
      'Soft cloth caps and hoodies do NOT satisfy industrial hardhat policy; flag as missing_hardhat when inside operational bays.',
    confidenceAdjustment: 0.1,
    hitCount: 5,
    active: true,
    createdAt: new Date(Date.now() - 86400_000 * 2).toISOString(),
  },
];

export const DEFAULT_SAFETY_PLAYBOOKS: SafetyPlaybook[] = [
  {
    id: 'pbk-fire-human',
    name: 'Fire / Smoke + Personnel Proximity Escalation',
    description:
      'Cross-correlates FireNet-v2 flame/smoke detections with YOLOv8 person tracking in the same frame to trigger immediate emergency evacuation alert.',
    requiredSignals: ['FIRE|SMOKE', 'person'],
    matchMode: 'all',
    escalateSeverity: 'alert',
    outputLabel: 'CRITICAL_FIRE_WITH_PERSONNEL',
    autoNotifyEmail: true,
    enabled: true,
    triggerCount: 0,
    lastTriggeredAt: null,
    createdAt: new Date(Date.now() - 86400_000 * 5).toISOString(),
  },
  {
    id: 'pbk-ppe-zone-breach',
    name: 'Restricted Zone Unprotected Worker',
    description:
      'Combines PPE-SafetyNet violations with active ROI exclusion zones to escalate unprotected entry inside heavy equipment corridors.',
    requiredSignals: ['missing_hardhat|missing_vest', 'zone_violation'],
    matchMode: 'all',
    escalateSeverity: 'alert',
    outputLabel: 'PPE_RESTRICTED_ZONE_BREACH',
    autoNotifyEmail: false,
    enabled: true,
    triggerCount: 1,
    lastTriggeredAt: new Date(Date.now() - 86400_000).toISOString(),
    createdAt: new Date(Date.now() - 86400_000 * 4).toISOString(),
  },
  {
    id: 'pbk-blocked-plate-gate',
    name: 'Blocked Vehicle Watchlist Intrusion',
    description:
      'Links PaddleOCR ANPR blocked-plate reads to immediate perimeter alert logging for gate security dispatch.',
    requiredSignals: ['plate_blocked'],
    matchMode: 'any',
    escalateSeverity: 'alert',
    outputLabel: 'WATCHLIST_VEHICLE_BREACH',
    autoNotifyEmail: false,
    enabled: true,
    triggerCount: 0,
    lastTriggeredAt: null,
    createdAt: new Date(Date.now() - 86400_000 * 3).toISOString(),
  },
  {
    id: 'pbk-cigarette-ignition-hazard',
    name: 'Cigarette / Smoking + Smoke / Flame Escalation',
    description:
      'Cross-correlates MicroSmoke-ResNet cigarette or smoking detections with FireNet-v2 smoke or flame cues to escalate critical ignition hazard alarms.',
    requiredSignals: ['cigarette|smoking|cigar|vape', 'fire|smoke'],
    matchMode: 'all',
    escalateSeverity: 'alert',
    outputLabel: 'CRITICAL_IGNITION_SMOKING_HAZARD',
    autoNotifyEmail: true,
    enabled: true,
    triggerCount: 0,
    lastTriggeredAt: null,
    createdAt: new Date(Date.now() - 86400_000 * 2).toISOString(),
  },
];

export function buildEnsembleVisionContext(params: {
  models: AiModelProfile[];
  siteMemory: LearnedSiteRule[];
  streamId: string;
  dbInsights?: Array<{ summary: string; keyFindings: string[] }>;
}): {
  extraTargetClasses: string[];
  modelContextLines: string[];
  siteMemoryLines: string[];
} {
  const activeModels = params.models.filter((m) => m.installed && m.activeInEnsemble);
  const classSet = new Set<string>();
  const modelContextLines: string[] = [];

  for (const m of activeModels.slice(0, 8)) {
    for (const c of m.classes) classSet.add(c);
    modelContextLines.push(
      `Model [${m.name} v${m.version}]: ${m.promptGuidance} Guardrail: ${m.falsePositiveGuardrails}`,
    );
  }

  const relevantMemory = params.siteMemory.filter(
    (r) => r.active && (r.streamId === 'all' || r.streamId === params.streamId),
  );
  const siteMemoryLines = relevantMemory.slice(0, 12).map((r) => {
    const tag =
      r.feedbackType === 'false_positive_suppression'
        ? 'SUPPRESS_FALSE_POSITIVE'
        : r.feedbackType === 'confirmed_pattern'
        ? 'CONFIRMED_PATTERN'
        : 'SITE_POLICY';
    return `- [${tag} on ${r.streamName} · target "${r.targetLabel}"] Visual cue: ${r.visualCue}. Rule: ${r.actionGuidance}`;
  });

  for (const ins of (params.dbInsights ?? []).slice(0, 2)) {
    if (ins.summary) {
      siteMemoryLines.push(`- [LLM_DATABASE_INSIGHT] ${ins.summary}`);
    }
  }

  return {
    extraTargetClasses: Array.from(classSet),
    modelContextLines,
    siteMemoryLines,
  };
}

export function evaluateSafetyPlaybooks(params: {
  playbooks: SafetyPlaybook[];
  detections: DetectionBox[];
  plateMatches: PlateReadRecord[];
  streamId: string;
  streamName: string;
}): {
  triggeredPlaybookEvents: DetectionEvent[];
  triggeredPlaybookIds: string[];
} {
  const signalTokens = new Set<string>();

  for (const d of params.detections) {
    signalTokens.add(d.label.toLowerCase());
    signalTokens.add(d.label.toUpperCase());
    if (d.category) signalTokens.add(d.category.toLowerCase());
    if (d.zoneViolation) signalTokens.add('zone_violation');
    if (d.isViolation) signalTokens.add('violation');
  }
  for (const p of params.plateMatches) {
    if (p.status === 'blocked') signalTokens.add('plate_blocked');
    if (p.status === 'unknown') signalTokens.add('plate_unknown');
  }

  const matchesTokenExpr = (expr: string): boolean => {
    const alternatives = expr
      .split('|')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    if (alternatives.length === 0) return false;
    return alternatives.some(
      (alt) => signalTokens.has(alt) || signalTokens.has(alt.toUpperCase()),
    );
  };

  const triggeredPlaybookEvents: DetectionEvent[] = [];
  const triggeredPlaybookIds: string[] = [];
  const nowIso = new Date().toISOString();

  for (const pb of params.playbooks) {
    if (!pb.enabled || pb.requiredSignals.length === 0) continue;
    const matched =
      pb.matchMode === 'all'
        ? pb.requiredSignals.every(matchesTokenExpr)
        : pb.requiredSignals.some(matchesTokenExpr);
    if (!matched) continue;

    triggeredPlaybookIds.push(pb.id);
    const hasFireSignal = pb.requiredSignals.some(
      (s) => s.toLowerCase().includes('fire') || s.toLowerCase().includes('smoke'),
    );
    const sev: EventSeverity =
      pb.escalateSeverity === 'alert' || pb.escalateSeverity === 'warning'
        ? pb.escalateSeverity
        : 'nominal';

    triggeredPlaybookEvents.push({
      id: `evt-pbk-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: nowIso,
      streamId: params.streamId,
      streamName: params.streamName,
      label: pb.outputLabel || pb.name,
      confidence: 0.96,
      severity: sev,
      category: hasFireSignal ? 'fire_smoke' : 'intrusion',
      zoneName: `Playbook: ${pb.name}`,
      summary: `Safety Playbook "${pb.name}" triggered (${pb.requiredSignals.join(
        pb.matchMode === 'all' ? ' + ' : ' OR ',
      )}).`,
      source: 'vision-inference',
      bbox: params.detections[0]?.bbox ?? [0.15, 0.15, 0.85, 0.85],
    });
  }

  return { triggeredPlaybookEvents, triggeredPlaybookIds };
}
