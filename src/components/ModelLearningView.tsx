import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpenCheck,
  Brain,
  CheckCircle2,
  Cpu,
  Download,
  Layers,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Workflow,
} from 'lucide-react';
import type {
  AiModelProfile,
  CameraStream,
  DbLearningInsight,
  EventSeverity,
  LearnedRuleType,
  LearnedSiteRule,
  SafetyPlaybook,
} from '../types';

interface ModelLearningViewProps {
  streams: CameraStream[];
  onStateChanged: () => Promise<void>;
}

type LabTab = 'models' | 'memory' | 'playbooks';

const SAMPLE_YOLO_SPEC = `model: yolov11-industrial-hazmat
format: Ultralytics YAML
nc: 5
names:
  0: chemical_drum
  1: liquid_spill
  2: forklift
  3: missing_goggles
  4: welding_spark
notes: Detect industrial drum leaks, reflective floor liquid spills, eye protection violations, and active welding sparks.`;

const SAMPLE_ROBOFLOW_SPEC = `Roboflow PPE & Crane Safety v4
Classes: crane_hook, suspended_load, worker_under_load, safety_harness, missing_harness
Guidance: Alert immediately if a person stands beneath a suspended crane load or lacks fall arrest harness at elevation.`;

export function ModelLearningView({ streams, onStateChanged }: ModelLearningViewProps) {
  const [activeSubTab, setActiveSubTab] = useState<LabTab>('models');
  const [models, setModels] = useState<AiModelProfile[]>([]);
  const [memory, setMemory] = useState<LearnedSiteRule[]>([]);
  const [playbooks, setPlaybooks] = useState<SafetyPlaybook[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Distill / Install External Model form
  const [specName, setSpecName] = useState('');
  const [specText, setSpecText] = useState('');
  const [learningModel, setLearningModel] = useState(false);

  // Add Learned Site Rule form
  const [ruleStreamId, setRuleStreamId] = useState('all');
  const [ruleLabel, setRuleLabel] = useState('');
  const [ruleType, setRuleType] = useState<LearnedRuleType>('false_positive_suppression');
  const [ruleCue, setRuleCue] = useState('');
  const [ruleGuidance, setRuleGuidance] = useState('');
  const [addingRule, setAddingRule] = useState(false);

  // Add Safety Playbook form
  const [pbName, setPbName] = useState('');
  const [pbDescription, setPbDescription] = useState('');
  const [pbSignals, setPbSignals] = useState('FIRE|SMOKE, person');
  const [pbMatchMode, setPbMatchMode] = useState<'all' | 'any'>('all');
  const [pbSeverity, setPbSeverity] = useState<EventSeverity>('alert');
  const [pbOutputLabel, setPbOutputLabel] = useState('');
  const [addingPlaybook, setAddingPlaybook] = useState(false);

  // LLM Database Learning quick scan state
  const [dbScanBusy, setDbScanBusy] = useState(false);
  const [latestDbInsight, setLatestDbInsight] = useState<DbLearningInsight | null>(null);

  const loadLabData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [mRes, lRes, pRes] = await Promise.all([
        fetch('/api/v1/models'),
        fetch('/api/v1/learning/memory'),
        fetch('/api/v1/playbooks'),
      ]);
      if (!mRes.ok || !lRes.ok || !pRes.ok) {
        throw new Error('Failed to load AI Model Lab & SQLite learning tables.');
      }
      const [mData, lData, pData] = await Promise.all([
        mRes.json(),
        lRes.json(),
        pRes.json(),
      ]);
      setModels(Array.isArray(mData) ? mData : []);
      setMemory(Array.isArray(lData) ? lData : []);
      setPlaybooks(Array.isArray(pData) ? pData : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load Model Lab.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLabData();
  }, [loadLabData]);

  const metrics = useMemo(() => {
    const installed = models.filter((m) => m.installed);
    const activeEnsemble = installed.filter((m) => m.activeInEnsemble);
    const uniqueClasses = new Set<string>();
    for (const m of activeEnsemble) {
      for (const c of m.classes) uniqueClasses.add(c);
    }
    return {
      installedCount: installed.length,
      totalModels: models.length,
      classCount: uniqueClasses.size,
      activeRules: memory.filter((r) => r.active).length,
      activePlaybooks: playbooks.filter((p) => p.enabled).length,
    };
  }, [models, memory, playbooks]);

  const handleLearnExternalModel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!specText.trim()) return;
    setLearningModel(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/v1/models/learn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: specName.trim() || undefined,
          specText: specText.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as AiModelProfile & { error?: string };
      if (!res.ok || !data.id) {
        throw new Error(data.error || `Failed to learn model specification (HTTP ${res.status})`);
      }
      setSpecName('');
      setSpecText('');
      setNotice(
        `Learned & installed "${data.name}" (${data.classes.length} classes) into sentinelvision.db.`,
      );
      await loadLabData();
      await onStateChanged();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to distill external model spec.');
    } finally {
      setLearningModel(false);
    }
  };

  const handlePatchModel = async (
    id: string,
    patch: { installed?: boolean; activeInEnsemble?: boolean },
  ) => {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/models/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = (await res.json().catch(() => ({}))) as AiModelProfile & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update model profile.');
      }
      setModels((prev) => prev.map((m) => (m.id === id ? data : m)));
      await onStateChanged();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to update model profile.');
    }
  };

  const handleDeleteModel = async (m: AiModelProfile) => {
    setError(null);
    try {
      const res = await fetch(`/api/v1/models/${encodeURIComponent(m.id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Failed to remove model profile.');
      setModels((prev) => prev.filter((item) => item.id !== m.id));
      setNotice(`Removed model profile "${m.name}".`);
      await onStateChanged();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to delete model profile.');
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleLabel.trim() || !ruleCue.trim() || !ruleGuidance.trim()) return;
    setAddingRule(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/v1/learning/memory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          streamId: ruleStreamId,
          targetLabel: ruleLabel.trim(),
          feedbackType: ruleType,
          visualCue: ruleCue.trim(),
          actionGuidance: ruleGuidance.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as LearnedSiteRule & { error?: string };
      if (!res.ok || !data.id) {
        throw new Error(data.error || 'Failed to add learned site rule.');
      }
      setRuleLabel('');
      setRuleCue('');
      setRuleGuidance('');
      setMemory((prev) => [data, ...prev]);
      setNotice(`Saved adaptive rule for "${data.targetLabel}" into sentinelvision.db.`);
      await onStateChanged();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to add learned rule.');
    } finally {
      setAddingRule(false);
    }
  };

  const handleToggleRule = async (rule: LearnedSiteRule) => {
    try {
      const res = await fetch(`/api/v1/learning/memory/${encodeURIComponent(rule.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !rule.active }),
      });
      if (res.ok) {
        const updated = (await res.json()) as LearnedSiteRule;
        setMemory((prev) => prev.map((r) => (r.id === rule.id ? updated : r)));
        await onStateChanged();
      }
    } catch {
      // ignore transient toggle error
    }
  };

  const handleDeleteRule = async (id: string) => {
    try {
      const res = await fetch(`/api/v1/learning/memory/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setMemory((prev) => prev.filter((r) => r.id !== id));
        await onStateChanged();
      }
    } catch {
      // ignore
    }
  };

  const handleCreatePlaybook = async (e: React.FormEvent) => {
    e.preventDefault();
    const signals = pbSignals
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!pbName.trim() || signals.length === 0) return;
    setAddingPlaybook(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/v1/playbooks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: pbName.trim(),
          description: pbDescription.trim() || undefined,
          requiredSignals: signals,
          matchMode: pbMatchMode,
          escalateSeverity: pbSeverity,
          outputLabel: pbOutputLabel.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as SafetyPlaybook & { error?: string };
      if (!res.ok || !data.id) {
        throw new Error(data.error || 'Failed to create safety playbook.');
      }
      setPbName('');
      setPbDescription('');
      setPbOutputLabel('');
      setPlaybooks((prev) => [data, ...prev]);
      setNotice(`Created compound safety playbook "${data.name}".`);
      await onStateChanged();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to create safety playbook.');
    } finally {
      setAddingPlaybook(false);
    }
  };

  const handleTogglePlaybook = async (pb: SafetyPlaybook) => {
    try {
      const res = await fetch(`/api/v1/playbooks/${encodeURIComponent(pb.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !pb.enabled }),
      });
      if (res.ok) {
        const updated = (await res.json()) as SafetyPlaybook;
        setPlaybooks((prev) => prev.map((p) => (p.id === pb.id ? updated : p)));
        await onStateChanged();
      }
    } catch {
      // ignore
    }
  };

  const handleDeletePlaybook = async (id: string) => {
    try {
      const res = await fetch(`/api/v1/playbooks/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setPlaybooks((prev) => prev.filter((p) => p.id !== id));
        await onStateChanged();
      }
    } catch {
      // ignore
    }
  };

  const handleRunDbLlmLearn = async () => {
    setDbScanBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/v1/database/learn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          objective:
            'Discover false-positive suppressions, high-frequency alert trends, and missing camera rules across sentinelvision.db',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as DbLearningInsight & { error?: string };
      if (!res.ok || !data.id) {
        throw new Error(data.error || `LLM Database scan failed (HTTP ${res.status})`);
      }
      setLatestDbInsight(data);
      setNotice(
        `LLM analyzed sentinelvision.db (${data.queriesExecuted} queries) and proposed ${data.recommendedRules.length} new rule(s).`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to run LLM Database Learning.');
    } finally {
      setDbScanBusy(false);
    }
  };

  const handleInstallDbInsightRules = async () => {
    if (!latestDbInsight) return;
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/database/learn/insights/${encodeURIComponent(latestDbInsight.id)}/apply`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: 'all' }),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        insight?: DbLearningInsight;
        addedRules?: number;
        addedPlaybooks?: number;
        error?: string;
      };
      if (!res.ok || !data.insight) {
        throw new Error(data.error || 'Failed to apply LLM learned rules.');
      }
      setLatestDbInsight(data.insight);
      setNotice(
        `Installed ${data.addedRules ?? 0} AI rule(s) and ${data.addedPlaybooks ?? 0} playbook(s) from LLM database scan.`,
      );
      await loadLabData();
      await onStateChanged();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to apply LLM database recommendations.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Unboxed Summary Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 bg-[#111827] border border-slate-800 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-800">
        <div className="px-5 py-3.5">
          <div className="text-xs text-slate-400">Installed Model Packs</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-sky-300 mt-0.5">
            {metrics.installedCount} / {metrics.totalModels}
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-xs text-slate-400">Active Ensemble Classes</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-100 mt-0.5">
            {metrics.classCount}
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-xs text-slate-400">Learned Site Memory Rules</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-emerald-400 mt-0.5">
            {metrics.activeRules}
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-xs text-slate-400">Active Safety Playbooks</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-amber-400 mt-0.5">
            {metrics.activePlaybooks}
          </div>
        </div>
      </section>

      {/* Toolbar & Sub-View Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 bg-[#111827] border border-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveSubTab('models')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              activeSubTab === 'models'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Cpu className="w-3.5 h-3.5 text-sky-400" />
            External Model Packs ({models.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('memory')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              activeSubTab === 'memory'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Brain className="w-3.5 h-3.5 text-emerald-400" />
            Site Learning Memory ({memory.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('playbooks')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              activeSubTab === 'playbooks'
                ? 'bg-slate-800 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Workflow className="w-3.5 h-3.5 text-amber-400" />
            Safety Playbooks ({playbooks.length})
          </button>
        </div>

        <button
          type="button"
          onClick={() => void loadLabData()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#111827] border border-slate-800 hover:bg-slate-800 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Sync from SQLite
        </button>
      </div>

      {error && (
        <div className="p-3 bg-red-950/35 border border-red-800/60 rounded text-xs text-red-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 bg-emerald-950/30 border border-emerald-800/60 rounded text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {/* TAB 1: EXTERNAL MODEL KNOWLEDGE INSTALLER & ENSEMBLE */}
      {activeSubTab === 'models' && (
        <div className="space-y-6">
          {/* Distill & Learn from Other Models Form */}
          <section className="sv-panel rounded-lg p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1 max-w-3xl">
                <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-sky-400" />
                  Learn &amp; Install Knowledge From External AI Models
                </h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Paste any YOLO data.yaml, HuggingFace model config, Roboflow class list, or model card description. SentinelVision distills its target classes, detection guidance, and false-positive guardrails directly into SQLite and injects active models into live camera analysis.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSpecName('YOLOv11 Industrial Hazmat & Spill');
                    setSpecText(SAMPLE_YOLO_SPEC);
                  }}
                  className="px-2.5 py-1 text-[11px] text-slate-300 bg-[#0B0F17] border border-slate-800 hover:border-sky-500/60 rounded cursor-pointer whitespace-nowrap"
                >
                  Load Sample YOLO YAML
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSpecName('Roboflow Overhead Crane Safety v4');
                    setSpecText(SAMPLE_ROBOFLOW_SPEC);
                  }}
                  className="px-2.5 py-1 text-[11px] text-slate-300 bg-[#0B0F17] border border-slate-800 hover:border-sky-500/60 rounded cursor-pointer whitespace-nowrap"
                >
                  Load Sample Crane Spec
                </button>
              </div>
            </div>

            <form onSubmit={handleLearnExternalModel} className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  type="text"
                  placeholder="Optional Model Name (e.g. Custom Hazmat YOLOv11)"
                  value={specName}
                  onChange={(e) => setSpecName(e.target.value)}
                  className="px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100 focus:outline-none focus:border-sky-500"
                />
                <div className="md:col-span-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={learningModel || !specText.trim()}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {learningModel ? 'Learning Model Spec...' : 'Learn & Install Model Into SQLite'}
                  </button>
                </div>
              </div>
              <textarea
                rows={4}
                required
                placeholder="Paste YOLO data.yaml, HuggingFace config.json, ONNX class taxonomy, or plain-text capabilities from another vision model..."
                value={specText}
                onChange={(e) => setSpecText(e.target.value)}
                className="w-full p-3 text-xs font-mono bg-[#0B0F17] border border-slate-800 rounded-md text-slate-200 focus:outline-none focus:border-sky-500"
              />
            </form>
          </section>

          {/* Model Knowledge Registry Cards */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {models.map((m) => (
              <div
                key={m.id}
                className="sv-panel rounded-lg p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                        <span className="font-mono uppercase text-sky-300">{m.family}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">v{m.version}</span>
                        <span aria-hidden="true">·</span>
                        <span>{m.sourceFormat}</span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-100 truncate">{m.name}</h3>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void handlePatchModel(m.id, {
                            installed: !m.installed,
                            activeInEnsemble: !m.installed,
                          })
                        }
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer whitespace-nowrap ${
                          m.installed
                            ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-700/60 hover:bg-emerald-900/50'
                            : 'bg-sky-600 text-white hover:bg-sky-500'
                        }`}
                      >
                        {m.installed ? 'Installed' : 'Install Pack'}
                      </button>
                      {!m.id.startsWith('mod-yolov8') && !m.id.startsWith('mod-firenet') && (
                        <button
                          type="button"
                          aria-label={`Remove ${m.name}`}
                          onClick={() => void handleDeleteModel(m)}
                          className="p-1.5 text-slate-400 hover:text-red-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed">{m.promptGuidance}</p>

                  <div className="text-[11px] text-slate-400 leading-relaxed">
                    <span className="text-slate-300 font-medium">Guardrail:</span>{' '}
                    {m.falsePositiveGuardrails}
                  </div>

                  <div className="text-[11px] font-mono text-slate-400">
                    Classes ({m.classes.length}):{' '}
                    <span className="text-slate-200">{m.classes.join(', ')}</span>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between gap-3 text-xs">
                  <span className="text-[11px] text-slate-400 truncate">
                    Origin: {m.learnedFrom} · Min Conf {(m.defaultConfidence * 100).toFixed(0)}%
                  </span>
                  {m.installed && (
                    <label className="inline-flex items-center gap-2 text-[11px] text-slate-200 cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={m.activeInEnsemble}
                        onChange={() =>
                          void handlePatchModel(m.id, { activeInEnsemble: !m.activeInEnsemble })
                        }
                        className="accent-sky-500"
                      />
                      Active in Live Ensemble
                    </label>
                  )}
                </div>
              </div>
            ))}
          </section>
        </div>
      )}

      {/* TAB 2: ADAPTIVE SITE LEARNING MEMORY */}
      {activeSubTab === 'memory' && (
        <div className="space-y-6">
          <section className="sv-panel rounded-lg p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1 max-w-2xl">
                <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-sky-400" />
                  Auto-Learn Rules From SQLite Database (LLM)
                </h2>
                <p className="text-xs text-slate-400">
                  Run Gemini over your live sentinelvision.db incident history to automatically propose false-positive suppressions and site rules.
                </p>
              </div>
              <button
                type="button"
                disabled={dbScanBusy}
                onClick={() => void handleRunDbLlmLearn()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Brain className="w-3.5 h-3.5" />
                {dbScanBusy ? 'LLM Learning SQLite...' : 'Scan Database & Propose Rules'}
              </button>
            </div>

            {latestDbInsight && (
              <div className="p-4 bg-[#0B0F17] border border-slate-800 rounded-md space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-emerald-300">
                    {latestDbInsight.summary}
                  </span>
                  {(latestDbInsight.recommendedRules.some((r) => !r.applied) ||
                    latestDbInsight.recommendedPlaybooks.some((p) => !p.applied)) && (
                    <button
                      type="button"
                      onClick={() => void handleInstallDbInsightRules()}
                      className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded cursor-pointer whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      Install All Proposed Rules
                    </button>
                  )}
                </div>
                {latestDbInsight.recommendedRules.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {latestDbInsight.recommendedRules.map((r, idx) => (
                      <div key={idx} className="p-2.5 bg-[#111827] border border-slate-800 rounded text-xs">
                        <div className="font-mono text-[11px] text-sky-300">
                          {r.targetLabel} · {r.streamId} {r.applied ? '(Installed)' : ''}
                        </div>
                        <div className="text-slate-200 mt-0.5">{r.actionGuidance}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="sv-panel rounded-lg p-6 space-y-4">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <BookOpenCheck className="w-4 h-4 text-emerald-400" />
                Teach Site-Specific Visual Memory
              </h2>
              <p className="text-xs text-slate-400">
                Rules stored here are persisted in SQLite (learned_site_memory) and injected into Gemini Vision prompts for the selected camera. You can also create rules in one click from any row in Incidents.
              </p>
            </div>

            <form onSubmit={handleCreateRule} className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <select
                  aria-label="Target Camera"
                  value={ruleStreamId}
                  onChange={(e) => setRuleStreamId(e.target.value)}
                  className="px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100"
                >
                  <option value="all">All Cameras</option>
                  {streams.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Feedback Type"
                  value={ruleType}
                  onChange={(e) => setRuleType(e.target.value as LearnedRuleType)}
                  className="px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100"
                >
                  <option value="false_positive_suppression">Suppress False Positive</option>
                  <option value="confirmed_pattern">Confirm True Pattern</option>
                  <option value="site_policy_rule">Custom Site Policy Rule</option>
                </select>
                <input
                  type="text"
                  required
                  placeholder="Target Label (e.g. FIRE, missing_hardhat)"
                  value={ruleLabel}
                  onChange={(e) => setRuleLabel(e.target.value)}
                  className="px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded text-slate-100"
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Visual Cue (e.g. Orange forklift beacon reflection on wet floor)"
                  value={ruleCue}
                  onChange={(e) => setRuleCue(e.target.value)}
                  className="px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100"
                />
                <input
                  type="text"
                  required
                  placeholder="AI Instruction (e.g. Ignore reflections unless smoke plume rises)"
                  value={ruleGuidance}
                  onChange={(e) => setRuleGuidance(e.target.value)}
                  className="px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={addingRule}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {addingRule ? 'Saving Rule...' : 'Save Lesson to SQLite'}
                </button>
              </div>
            </form>
          </section>

          <section className="sv-panel rounded-lg overflow-hidden">
            {memory.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No learned site rules yet. Add one above or mark an incident in the Incidents tab to teach SentinelVision.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] text-slate-400 bg-[#0B0F17]">
                    <th className="py-2.5 px-4 font-medium">Camera</th>
                    <th className="py-2.5 px-4 font-medium">Type</th>
                    <th className="py-2.5 px-4 font-medium">Target</th>
                    <th className="py-2.5 px-4 font-medium">Visual Cue &amp; Guidance</th>
                    <th className="py-2.5 px-4 font-medium text-right">Hits</th>
                    <th className="py-2.5 px-4 font-medium text-right">Status</th>
                    <th className="py-2.5 px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {memory.map((rule) => (
                    <tr key={rule.id} className="hover:bg-slate-800/30">
                      <td className="py-2.5 px-4 text-slate-200 whitespace-nowrap">
                        {rule.streamName}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        {rule.feedbackType === 'false_positive_suppression' ? (
                          <span className="text-amber-300 font-medium">Suppress False Positive</span>
                        ) : rule.feedbackType === 'confirmed_pattern' ? (
                          <span className="text-emerald-400 font-medium">Confirmed Pattern</span>
                        ) : (
                          <span className="text-sky-300 font-medium">Site Policy</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-100 whitespace-nowrap">
                        {rule.targetLabel}
                      </td>
                      <td className="py-2.5 px-4 text-slate-300 max-w-md">
                        <div className="font-medium text-slate-200">{rule.visualCue}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">{rule.actionGuidance}</div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-200">
                        {rule.hitCount}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void handleToggleRule(rule)}
                          className={`px-2 py-0.5 text-[11px] font-medium rounded cursor-pointer ${
                            rule.active
                              ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-700/60'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {rule.active ? 'Active' : 'Paused'}
                        </button>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          aria-label={`Delete rule ${rule.id}`}
                          onClick={() => void handleDeleteRule(rule.id)}
                          className="p-1 text-slate-400 hover:text-red-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: COMPOUND SAFETY PLAYBOOKS */}
      {activeSubTab === 'playbooks' && (
        <div className="space-y-6">
          <section className="sv-panel rounded-lg p-6 space-y-4">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <Layers className="w-4 h-4 text-amber-400" />
                Cross-Model Compound Safety Playbooks
              </h2>
              <p className="text-xs text-slate-400">
                Fuse outputs across FireNet, YOLOv8, PPE-SafetyNet, ROI Zones, and PaddleOCR ANPR in the same camera frame to generate automated high-priority alerts.
              </p>
            </div>

            <form onSubmit={handleCreatePlaybook} className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Playbook Name (e.g. Smoking Near Fuel Dock)"
                  value={pbName}
                  onChange={(e) => setPbName(e.target.value)}
                  className="px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100"
                />
                <input
                  type="text"
                  required
                  placeholder="Comma-separated signals (e.g. smoking, vehicle)"
                  value={pbSignals}
                  onChange={(e) => setPbSignals(e.target.value)}
                  className="px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded text-slate-100"
                />
                <input
                  type="text"
                  placeholder="Output Alert Label (e.g. FUEL_DOCK_SMOKING)"
                  value={pbOutputLabel}
                  onChange={(e) => setPbOutputLabel(e.target.value)}
                  className="px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded text-slate-100"
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <input
                  type="text"
                  placeholder="Description / Operational Escalation Note"
                  value={pbDescription}
                  onChange={(e) => setPbDescription(e.target.value)}
                  className="md:col-span-2 px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100"
                />
                <select
                  aria-label="Signal Match Mode"
                  value={pbMatchMode}
                  onChange={(e) => setPbMatchMode(e.target.value as 'all' | 'any')}
                  className="px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100"
                >
                  <option value="all">Match ALL Signals (AND)</option>
                  <option value="any">Match ANY Signal (OR)</option>
                </select>
                <select
                  aria-label="Escalation Severity"
                  value={pbSeverity}
                  onChange={(e) => setPbSeverity(e.target.value as EventSeverity)}
                  className="px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded text-slate-100"
                >
                  <option value="alert">Escalate as Alert</option>
                  <option value="warning">Escalate as Warning</option>
                  <option value="nominal">Log as Nominal</option>
                </select>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={addingPlaybook}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {addingPlaybook ? 'Saving Playbook...' : 'Create Safety Playbook'}
                </button>
              </div>
            </form>
          </section>

          <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {playbooks.map((pb) => (
              <div
                key={pb.id}
                className="sv-panel rounded-lg p-5 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 text-[11px] text-slate-400">
                        <span className="font-mono uppercase text-amber-300">
                          {pb.matchMode === 'all' ? 'AND RULE' : 'OR RULE'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-red-300">
                          {pb.escalateSeverity === 'alert' ? (
                            <ShieldAlert className="w-3 h-3" />
                          ) : (
                            <CheckCircle2 className="w-3 h-3 text-amber-300" />
                          )}
                          {pb.escalateSeverity.toUpperCase()}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          Triggered {pb.triggerCount}x
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-slate-100 truncate">{pb.name}</h3>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleTogglePlaybook(pb)}
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                          pb.enabled
                            ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-700/60'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {pb.enabled ? 'Enabled' : 'Disabled'}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete playbook ${pb.name}`}
                        onClick={() => void handleDeletePlaybook(pb.id)}
                        className="p-1 text-slate-400 hover:text-red-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed">{pb.description}</p>
                </div>

                <div className="pt-2.5 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                  <span>Signals: {pb.requiredSignals.join(pb.matchMode === 'all' ? ' + ' : ' OR ')}</span>
                  <span className="text-sky-300">Emits: {pb.outputLabel}</span>
                </div>
              </div>
            ))}
          </section>
        </div>
      )}
    </div>
  );
}
