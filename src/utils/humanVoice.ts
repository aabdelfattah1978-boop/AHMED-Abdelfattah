export type PersonAccessStatus = 'authorized' | 'vip' | 'restricted';

const spokenNameCooldownMap = new Map<string, number>();
const cachedVoiceDataUrlMap = new Map<string, string>();
let activeVoiceAudio: HTMLAudioElement | null = null;

function buildHumanGreetingText(name: string, status: PersonAccessStatus = 'authorized'): string {
  const cleanName = name.trim();
  if (status === 'vip') {
    return `Welcome back, ${cleanName}. Great to see you.`;
  }
  if (status === 'restricted') {
    return `Attention, ${cleanName} has been identified on camera.`;
  }
  return `Hello ${cleanName}, welcome!`;
}

function speakWithBrowserFallback(text: string): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const preferred =
      voices.find(
        (v) =>
          /natural|neural|google/i.test(v.name) &&
          /^en/i.test(v.lang),
      ) ||
      voices.find((v) => /samantha|daniel|karen|alex|aria|guy|jenny/i.test(v.name)) ||
      voices.find((v) => /^en/i.test(v.lang)) ||
      voices[0];
    if (preferred) utterance.voice = preferred;
    utterance.rate = 0.98;
    utterance.pitch = 1.02;
    utterance.volume = 1.0;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

let sharedVoiceCtx: AudioContext | null = null;

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedVoiceCtx) {
    sharedVoiceCtx = new AudioCtx();
  }
  return sharedVoiceCtx;
}

async function playAudioDataUrl(dataUrl: string): Promise<boolean> {
  // Prefer unlocked Web AudioContext so async continuous-watch scans can speak reliably
  const ctx = getOrCreateAudioContext();
  if (ctx) {
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const commaIdx = dataUrl.indexOf(',');
      const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
      const bin = window.atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      const audioBuffer = await ctx.decodeAudioData(bytes.buffer.slice(0));
      const src = ctx.createBufferSource();
      src.buffer = audioBuffer;
      src.connect(ctx.destination);
      src.start(0);
      return true;
    } catch {
      // Fall back to HTMLAudioElement
    }
  }

  try {
    if (activeVoiceAudio) {
      activeVoiceAudio.pause();
      activeVoiceAudio.currentTime = 0;
    }
    const audio = new Audio(dataUrl);
    audio.volume = 1.0;
    activeVoiceAudio = audio;
    await audio.play();
    return true;
  } catch {
    return false;
  }
}

/**
 * Unlocks browser speech/audio context during user click gestures (e.g., enabling Webcam).
 */
export function unlockHumanVoiceAudio(): void {
  if (typeof window === 'undefined') return;
  try {
    const ctx = getOrCreateAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }
  } catch {
    // Ignore browser speech unlock errors
  }
}

/**
 * Clears greeting cooldowns for people who are no longer visible in the current camera frame,
 * so the camera immediately greets them again when their face re-appears.
 */
export function resetVoiceGreetingCooldownForAbsent(presentNames: string[]): void {
  const presentSet = new Set(presentNames.map((n) => n.trim().toLowerCase()).filter(Boolean));
  for (const key of Array.from(spokenNameCooldownMap.keys())) {
    if (!presentSet.has(key)) {
      spokenNameCooldownMap.delete(key);
    }
  }
}

/**
 * Automatically announces a recognized person's name in a natural, warm human voice
 * using Gemini Human TTS (with local WAV caching & instant browser speech fallback).
 */
export async function speakPersonNameHumanWay(
  personName: string,
  status: PersonAccessStatus = 'authorized',
  options?: {
    enabled?: boolean;
    force?: boolean;
    cooldownMs?: number;
  },
): Promise<{ spoken: boolean; text: string; source?: 'gemini-tts' | 'browser-speech' }> {
  const cleanName = personName.trim();
  if (!cleanName) return { spoken: false, text: '' };
  if (options?.enabled === false && !options?.force) {
    return { spoken: false, text: '' };
  }

  const cooldownMs = options?.cooldownMs ?? 12_000;
  const key = cleanName.toLowerCase();
  const now = Date.now();
  const lastSpoken = spokenNameCooldownMap.get(key) ?? 0;

  if (!options?.force && now - lastSpoken < cooldownMs) {
    return { spoken: false, text: '' };
  }
  spokenNameCooldownMap.set(key, now);

  const greetingText = buildHumanGreetingText(cleanName, status);
  const cacheKey = `${status}:${key}`;

  const cachedUrl = cachedVoiceDataUrlMap.get(cacheKey);
  if (cachedUrl) {
    const played = await playAudioDataUrl(cachedUrl);
    if (played) {
      return { spoken: true, text: greetingText, source: 'gemini-tts' };
    }
  }

  try {
    const res = await fetch('/api/v1/voice/speak', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        personName: cleanName,
        status,
        text: greetingText,
      }),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        audioBase64?: string;
        mimeType?: string;
        text?: string;
      };
      if (data.audioBase64) {
        const mime = data.mimeType || 'audio/wav';
        const dataUrl = data.audioBase64.startsWith('data:')
          ? data.audioBase64
          : `data:${mime};base64,${data.audioBase64}`;
        if (cachedVoiceDataUrlMap.size >= 60) {
          const oldest = cachedVoiceDataUrlMap.keys().next().value;
          if (oldest) cachedVoiceDataUrlMap.delete(oldest);
        }
        cachedVoiceDataUrlMap.set(cacheKey, dataUrl);
        const played = await playAudioDataUrl(dataUrl);
        if (played) {
          return {
            spoken: true,
            text: data.text || greetingText,
            source: 'gemini-tts',
          };
        }
      }
    }
  } catch {
    // Fall through to natural browser speech fallback
  }

  const spokeFallback = speakWithBrowserFallback(greetingText);
  return {
    spoken: spokeFallback,
    text: greetingText,
    source: spokeFallback ? 'browser-speech' : undefined,
  };
}
