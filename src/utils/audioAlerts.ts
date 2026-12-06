import type {
  AudioAlertPreset,
  AudioAlertsConfig,
  EventSeverity,
  SeverityAudioRule,
} from '../types';

export const DEFAULT_AUDIO_ALERTS: AudioAlertsConfig = {
  masterEnabled: true,
  cooldownSeconds: 5,
  severities: {
    alert: {
      enabled: true,
      preset: 'siren',
      volume: 0.85,
    },
    warning: {
      enabled: true,
      preset: 'chime',
      volume: 0.7,
    },
    nominal: {
      enabled: false,
      preset: 'beep',
      volume: 0.45,
    },
  },
};

const VALID_PRESETS: AudioAlertPreset[] = ['siren', 'chime', 'beep', 'custom'];

function normalizeRule(
  raw: Partial<SeverityAudioRule> | undefined,
  fallback: SeverityAudioRule,
): SeverityAudioRule {
  const preset =
    raw?.preset && VALID_PRESETS.includes(raw.preset) ? raw.preset : fallback.preset;
  const volume =
    typeof raw?.volume === 'number' && Number.isFinite(raw.volume)
      ? Math.max(0, Math.min(1, raw.volume))
      : fallback.volume;
  const customAudioDataUrl =
    typeof raw?.customAudioDataUrl === 'string' &&
    raw.customAudioDataUrl.startsWith('data:audio/')
      ? raw.customAudioDataUrl
      : undefined;
  const customFileName =
    typeof raw?.customFileName === 'string' && raw.customFileName.trim()
      ? raw.customFileName.trim().slice(0, 120)
      : undefined;

  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : fallback.enabled,
    preset: preset === 'custom' && !customAudioDataUrl ? fallback.preset : preset,
    customFileName,
    customAudioDataUrl,
    volume,
  };
}

export function normalizeAudioAlerts(
  raw?: Partial<AudioAlertsConfig> | null,
): AudioAlertsConfig {
  return {
    masterEnabled:
      typeof raw?.masterEnabled === 'boolean'
        ? raw.masterEnabled
        : DEFAULT_AUDIO_ALERTS.masterEnabled,
    cooldownSeconds:
      typeof raw?.cooldownSeconds === 'number' && Number.isFinite(raw.cooldownSeconds)
        ? Math.max(0, Math.min(120, Math.round(raw.cooldownSeconds)))
        : DEFAULT_AUDIO_ALERTS.cooldownSeconds,
    severities: {
      alert: normalizeRule(raw?.severities?.alert, DEFAULT_AUDIO_ALERTS.severities.alert),
      warning: normalizeRule(
        raw?.severities?.warning,
        DEFAULT_AUDIO_ALERTS.severities.warning,
      ),
      nominal: normalizeRule(
        raw?.severities?.nominal,
        DEFAULT_AUDIO_ALERTS.severities.nominal,
      ),
    },
  };
}

const MAX_AUDIO_FILE_BYTES = 2 * 1024 * 1024;
const ALLOWED_AUDIO_EXT = /\.(mp3|wav|ogg|m4a|aac|webm|flac)$/i;

export async function validateAndReadAudioFile(
  file: File,
): Promise<{ customFileName: string; customAudioDataUrl: string }> {
  const isAudioMime = file.type.startsWith('audio/');
  const isAudioExt = ALLOWED_AUDIO_EXT.test(file.name);
  if (!isAudioMime && !isAudioExt) {
    throw new Error(
      'Unsupported file type. Select an audio file (.mp3, .wav, .ogg, .m4a, .aac, .webm, or .flac).',
    );
  }
  if (file.size > MAX_AUDIO_FILE_BYTES) {
    throw new Error('Audio file exceeds the 2 MB limit. Choose a shorter alert clip.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
        // Normalize generic application/octet-stream if extension matched audio
        const normalized = reader.result.startsWith('data:audio/')
          ? reader.result
          : reader.result.replace(/^data:[^;]*;/, 'data:audio/mpeg;');
        resolve(normalized);
      } else {
        reject(new Error('Could not read audio file data.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read selected audio file.'));
    reader.readAsDataURL(file);
  });

  return {
    customFileName: file.name.slice(0, 120),
    customAudioDataUrl: dataUrl,
  };
}

let sharedAudioCtx: AudioContext | null = null;
let activeCustomAudio: HTMLAudioElement | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function playSynthesizedTone(preset: Exclude<AudioAlertPreset, 'custom'>, volume: number) {
  const ctx = getAudioContext();
  if (!ctx) return;

  const gainLevel = Math.max(0.02, Math.min(1, volume)) * 0.35;
  const now = ctx.currentTime;

  const scheduleBeep = (
    startOffset: number,
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
  ) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now + startOffset);
    if (freqEnd !== freqStart) {
      osc.frequency.linearRampToValueAtTime(freqEnd, now + startOffset + duration);
    }
    gain.gain.setValueAtTime(0.0001, now + startOffset);
    gain.gain.exponentialRampToValueAtTime(gainLevel, now + startOffset + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + startOffset);
    osc.stop(now + startOffset + duration + 0.02);
  };

  if (preset === 'siren') {
    scheduleBeep(0.0, 880, 1180, 0.18, 'sawtooth');
    scheduleBeep(0.2, 1180, 760, 0.2, 'sawtooth');
    scheduleBeep(0.42, 880, 1180, 0.18, 'sawtooth');
  } else if (preset === 'chime') {
    scheduleBeep(0.0, 660, 660, 0.14, 'triangle');
    scheduleBeep(0.16, 880, 880, 0.22, 'triangle');
  } else {
    scheduleBeep(0.0, 784, 784, 0.11, 'sine');
  }
}

export async function playSeverityAlertAudio(
  config: AudioAlertsConfig | undefined,
  severity: EventSeverity,
  forcePreview = false,
): Promise<void> {
  const normalized = normalizeAudioAlerts(config);
  if (!forcePreview && !normalized.masterEnabled) return;

  const rule = normalized.severities[severity];
  if (!forcePreview && !rule.enabled) return;

  const volume = Math.max(0, Math.min(1, rule.volume));
  if (volume <= 0) return;

  if (rule.preset === 'custom' && rule.customAudioDataUrl) {
    try {
      if (activeCustomAudio) {
        activeCustomAudio.pause();
        activeCustomAudio.currentTime = 0;
      }
      const audio = new Audio(rule.customAudioDataUrl);
      audio.volume = volume;
      activeCustomAudio = audio;
      await audio.play();
      return;
    } catch {
      // Fallback to built-in tone if browser blocks or fails custom media decode
    }
  }

  const fallbackPreset: Exclude<AudioAlertPreset, 'custom'> =
    rule.preset === 'custom'
      ? severity === 'alert'
        ? 'siren'
        : severity === 'warning'
        ? 'chime'
        : 'beep'
      : rule.preset;

  playSynthesizedTone(fallbackPreset, volume);
}
