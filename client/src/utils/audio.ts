import type { CallEvent, StationMeta } from '../types';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  return audioCtx;
}

export async function unlockAudio(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return false;
    }
  }
  return ctx.state === 'running';
}

export async function playCallChime(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;

  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return false;
    }
  }
  if (ctx.state !== 'running') {
    return false;
  }

  const now = ctx.currentTime;
  const notes = [
    { freq: 659.25, start: 0, duration: 0.28 }, // Mi5
    { freq: 880.0, start: 0.22, duration: 0.45 }, // Lá5
  ];

  for (const note of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(note.freq, now + note.start);

    gain.gain.setValueAtTime(0.001, now + note.start);
    gain.gain.exponentialRampToValueAtTime(0.28, now + note.start + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + note.start + note.duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + note.start);
    osc.stop(now + note.start + note.duration + 0.02);
  }

  return true;
}

function formatCodeForSpeech(code: string): string {
  const [prefix, numStr] = code.split('-');
  const num = Number.parseInt(numStr || '', 10);
  if (prefix && !Number.isNaN(num)) {
    return `${prefix} ${num}`;
  }
  return code.replace('-', ' ');
}

export function speakCallAnnouncement(callEvent: CallEvent, stationMeta?: StationMeta): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

  try {
    window.speechSynthesis.cancel();
    const tipo = callEvent.ticket_type === 'preferential' ? 'preferencial' : 'comum';
    const spokenCode = formatCodeForSpeech(callEvent.ticket_code);
    const stationName = stationMeta?.name || callEvent.station;
    const text = `Senha ${tipo}, ${spokenCode}. Comparecer à ${stationName}, ${callEvent.counter_name}.`;

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'pt-BR';
    utterance.rate = 0.96;
    utterance.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices();
    const ptVoice =
      voices.find((v) => v.lang.toLowerCase() === 'pt-br') ||
      voices.find((v) => v.lang.toLowerCase().startsWith('pt'));
    if (ptVoice) {
      utterance.voice = ptVoice;
    }

    window.speechSynthesis.speak(utterance);
  } catch {
    // speech synthesis can fail silently on restricted environments
  }
}
