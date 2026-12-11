import {
  TextToSpeechEventType,
  type AudioGuide,
  type TextToSpeech,
  type TextToSpeechEvent,
} from "@roku-sdk/interfaces";

export interface SpeechLogEntry {
  id: number;
  source: "audioGuide" | "textToSpeech";
  type: "say" | "silence" | "flush";
  utteranceId?: number;
  text?: string;
  durationMs?: number;
  flushSpeech?: boolean;
  dontRepeat?: boolean;
  timestamp: number;
}

export type SpeechLogListener = (entry: SpeechLogEntry) => void;

export interface SpeechShimOptions {
  enabled?: boolean;
  rate?: number;
  pitch?: number;
  volume?: number;
  language?: string;
  voice?: string;
  availableLanguages?: string[];
  availableVoices?: string[];
}

export interface SpeechRuntimeHandle {
  audioGuide: AudioGuide;
  textToSpeech: TextToSpeech;
  getSpeechLog: () => SpeechLogEntry[];
  clearSpeechLog: () => void;
  subscribeSpeechLog: (listener: SpeechLogListener) => () => void;
  setTtsEnabled: (enabled: boolean) => void;
}

const DEFAULT_AVAILABLE_LANGUAGES = [
  "en-US",
  "en-GB",
  "es-ES",
  "es-MX",
  "fr-FR",
  "de-DE",
  "pt-BR",
];

function formatDuration(seconds: number, abbreviate: boolean): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  if (abbreviate) {
    const parts: string[] = [];
    if (hours > 0) parts.push(`${hours}h`);
    if (minutes > 0) parts.push(`${minutes}m`);
    if (secs > 0 || parts.length === 0) parts.push(`${secs}s`);
    return parts.join(" ");
  }

  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours} ${hours === 1 ? "hour" : "hours"}`);
  if (minutes > 0) parts.push(`${minutes} ${minutes === 1 ? "minute" : "minutes"}`);
  if (secs > 0 || parts.length === 0) parts.push(`${secs} ${secs === 1 ? "second" : "seconds"}`);
  return parts.join(" ");
}

function formatPrice(text: string): string {
  const trimmed = text.trim();
  const usdMatch = trimmed.match(/^\$(\d+)(?:\.(\d{1,2}))?$/);
  if (usdMatch) {
    const dollars = Number.parseInt(usdMatch[1], 10);
    const cents = usdMatch[2] ? Number.parseInt(usdMatch[2].padEnd(2, "0"), 10) : 0;
    const dollarPart =
      dollars > 0 ? `${dollars} ${dollars === 1 ? "dollar" : "dollars"}` : "";
    const centPart = cents > 0 ? `${cents} ${cents === 1 ? "cent" : "cents"}` : "";
    if (dollarPart && centPart) {
      return `${dollarPart} and ${centPart}`;
    }
    return dollarPart || centPart || "0 dollars";
  }
  return trimmed;
}

function formatTimeRange(text: string): string {
  const trimmed = text.trim();
  return trimmed.replace(/\s*[-–—]\s*/, " to ");
}

export function createSpeechShims(options: SpeechShimOptions = {}): SpeechRuntimeHandle {
  const log: SpeechLogEntry[] = [];
  const listeners = new Set<SpeechLogListener>();
  let nextLogId = 1;

  const record = (entry: Omit<SpeechLogEntry, "id" | "timestamp">): SpeechLogEntry => {
    const full: SpeechLogEntry = {
      ...entry,
      id: nextLogId++,
      timestamp: Date.now(),
    };
    log.push(full);
    if (log.length > 200) {
      log.splice(0, log.length - 200);
    }
    for (const listener of listeners) {
      try {
        listener(full);
      } catch {
        // Keep speech log observers isolated from app speech calls.
      }
    }
    return full;
  };

  // AudioGuide state
  let agNextUtteranceId = 0;
  let agLastSpokenText: string | null = null;
  let agLastUtteranceId = -1;

  const audioGuide: AudioGuide = {
    say: (text: string, flushSpeech: boolean, dontRepeat: boolean): number => {
      if (dontRepeat && agLastSpokenText !== null && text === agLastSpokenText) {
        return agLastUtteranceId;
      }
      if (flushSpeech) {
        agLastSpokenText = null;
      }
      const utteranceId = agNextUtteranceId++;
      agLastSpokenText = text;
      agLastUtteranceId = utteranceId;
      record({
        source: "audioGuide",
        type: "say",
        utteranceId,
        text,
        flushSpeech,
        dontRepeat,
      });
      return utteranceId;
    },
    flush: (): void => {
      agLastSpokenText = null;
      record({
        source: "audioGuide",
        type: "flush",
      });
    },
    silence: (duration: number): number => {
      const utteranceId = agNextUtteranceId++;
      record({
        source: "audioGuide",
        type: "silence",
        utteranceId,
        durationMs: duration,
      });
      return utteranceId;
    },
    speakDuration: formatDuration,
    speakPrice: formatPrice,
    speakTimeRange: formatTimeRange,
  };

  // TextToSpeech state (defaults verified on Roku OS 16.0.4)
  let ttsEnabled = options.enabled ?? true;
  let ttsRate = options.rate ?? 0;
  let ttsPitch = options.pitch ?? 130;
  let ttsVolume = options.volume ?? 100;
  let ttsLanguage = options.language ?? "en-US";
  let ttsVoice = options.voice ?? "";
  const availableLanguages = options.availableLanguages
    ? [...options.availableLanguages]
    : [...DEFAULT_AVAILABLE_LANGUAGES];
  const availableVoices = options.availableVoices ? [...options.availableVoices] : [""];

  let ttsNextUtteranceId = 0;
  let ttsEventHandler: ((event: TextToSpeechEvent) => void) | null = null;
  const pendingUtterances = new Set<number>();

  const emitTtsEvent = (event: TextToSpeechEvent) => {
    try {
      ttsEventHandler?.(event);
    } catch {
      // Keep TTS event dispatch isolated from handler errors.
    }
  };

  const scheduleUtteranceLifecycle = (utteranceId: number) => {
    pendingUtterances.add(utteranceId);
    queueMicrotask(() => {
      if (!pendingUtterances.has(utteranceId)) {
        return;
      }
      emitTtsEvent({ subtype: TextToSpeechEventType.Saying, utteranceId });
      queueMicrotask(() => {
        if (!pendingUtterances.has(utteranceId)) {
          return;
        }
        pendingUtterances.delete(utteranceId);
        emitTtsEvent({ subtype: TextToSpeechEventType.Said, utteranceId });
      });
    });
  };

  const textToSpeech: TextToSpeech = {
    say: (text: string): number => {
      const utteranceId = ttsNextUtteranceId++;
      record({
        source: "textToSpeech",
        type: "say",
        utteranceId,
        text,
      });
      scheduleUtteranceLifecycle(utteranceId);
      return utteranceId;
    },
    flush: (): void => {
      const flushedIds = Array.from(pendingUtterances);
      pendingUtterances.clear();
      record({
        source: "textToSpeech",
        type: "flush",
      });
      for (const utteranceId of flushedIds) {
        emitTtsEvent({ subtype: TextToSpeechEventType.Flushed, utteranceId });
      }
    },
    silence: (duration: number): number => {
      const utteranceId = ttsNextUtteranceId++;
      record({
        source: "textToSpeech",
        type: "silence",
        utteranceId,
        durationMs: duration,
      });
      scheduleUtteranceLifecycle(utteranceId);
      return utteranceId;
    },
    isEnabled: () => ttsEnabled,
    setRate: (rate: number) => {
      ttsRate = rate;
      emitTtsEvent({ subtype: TextToSpeechEventType.Rate, rate });
    },
    getRate: () => ttsRate,
    setPitch: (pitch: number) => {
      ttsPitch = pitch;
    },
    getPitch: () => ttsPitch,
    setVolume: (volume: number) => {
      ttsVolume = volume;
      emitTtsEvent({ subtype: TextToSpeechEventType.Volume, volume });
    },
    getVolume: () => ttsVolume,
    setLanguage: (language: string) => {
      ttsLanguage = language;
      emitTtsEvent({ subtype: TextToSpeechEventType.Language, language });
    },
    getLanguage: () => ttsLanguage,
    getAvailableLanguages: () => [...availableLanguages],
    setVoice: (voice: string) => {
      ttsVoice = voice;
      emitTtsEvent({ subtype: TextToSpeechEventType.Voice, voice });
    },
    getVoice: () => ttsVoice,
    getAvailableVoices: () => [...availableVoices],
    setEventHandler: (handler) => {
      ttsEventHandler = handler;
    },
  };

  return {
    audioGuide,
    textToSpeech,
    getSpeechLog: () => log.map((entry) => ({ ...entry })),
    clearSpeechLog: () => {
      log.length = 0;
    },
    subscribeSpeechLog: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setTtsEnabled: (enabled) => {
      ttsEnabled = enabled;
      emitTtsEvent({ subtype: TextToSpeechEventType.Enabled, enabled });
    },
  };
}
