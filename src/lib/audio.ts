import { getStoredBoolean, SETTINGS_KEYS } from "@/lib/settings";

type MusicMode = "none" | "home" | "game" | "boss";

interface AudioSingletonState {
  audioCtx: AudioContext | null;
  masterGain: GainNode | null;
  musicBus: GainNode | null;
  sfxBus: GainNode | null;
  settingsListenerBound: boolean;
}

const AUDIO_SINGLETON_KEY = "__echoDodgeAudioSingleton__";

const getAudioSingleton = (): AudioSingletonState => {
  const globalRef = globalThis as typeof globalThis & {
    [AUDIO_SINGLETON_KEY]?: AudioSingletonState;
  };

  if (!globalRef[AUDIO_SINGLETON_KEY]) {
    globalRef[AUDIO_SINGLETON_KEY] = {
      audioCtx: null,
      masterGain: null,
      musicBus: null,
      sfxBus: null,
      settingsListenerBound: false,
    };
  }

  return globalRef[AUDIO_SINGLETON_KEY]!;
};

const logAudioError = (scope: string, error: unknown, details?: Record<string, unknown>) => {
  console.error(`Audio error in ${scope}`, {
    error,
    details,
  });
};

const safeAudio = <T>(scope: string, fn: () => T, fallback: T): T => {
  try {
    return fn();
  } catch (error) {
    logAudioError(scope, error);
    return fallback;
  }
};

const safeAudioVoid = (scope: string, fn: () => void, details?: Record<string, unknown>) => {
  try {
    fn();
  } catch (error) {
    logAudioError(scope, error, details);
  }
};

let loopTimer: number | null = null;
let continueLoopTimer: number | null = null;
let currentMode: MusicMode = "none";
let homeStep = 0;
let gameStep = 0;
let gameplayWave = 1;
let continueStep = 0;
let bossStep = 0;

const NOTE_FREQ: Record<string, number> = {
  C2: 65.41,
  D2: 73.42,
  E2: 82.41,
  F2: 87.31,
  G2: 98.0,
  A2: 110.0,
  B2: 123.47,
  C3: 130.81,
  D3: 146.83,
  E3: 164.81,
  F3: 174.61,
  G3: 196.0,
  A3: 220.0,
  B3: 246.94,
  C4: 261.63,
  D4: 293.66,
  E4: 329.63,
  F4: 349.23,
  G4: 392.0,
  A4: 440.0,
  B4: 493.88,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  G5: 783.99,
};

const HOME_BASS: (keyof typeof NOTE_FREQ)[] = ["C2", "C2", "G2", "A2", "F2", "G2", "C2", "G2"];
const HOME_LEAD: (keyof typeof NOTE_FREQ | null)[] = ["E4", "G4", null, "A4", "G4", "E4", "D4", null];

const GAME_BASS: (keyof typeof NOTE_FREQ)[] = [
  "C2", "C2", "G2", "C2", "D2", "D2", "A2", "D2", "E2", "E2", "B2", "E2", "F2", "F2", "C3", "F2",
];

const GAME_LEAD: (keyof typeof NOTE_FREQ | null)[] = [
  "C4", null, "E4", "G4", "A4", "G4", "E4", "D4", "E4", null, "G4", "A4", "B4", "A4", "G4", "E4",
];

const BOSS_BASS: (keyof typeof NOTE_FREQ)[] = ["C2", "C2", "C2", "G2", "C2", "D2", "D2", "G2"];
const BOSS_LEAD: (keyof typeof NOTE_FREQ | null)[] = ["C4", null, "D4", null, "F4", "G4", "A4", null];

const isMusicEnabled = () => getStoredBoolean(SETTINGS_KEYS.musicEnabled, true);
const isSfxEnabled = () => getStoredBoolean(SETTINGS_KEYS.sfxEnabled, true);

const getAudio = () => safeAudio<{ ctx: AudioContext; music: GainNode; sfx: GainNode } | null>("getAudio", () => {
  const singleton = getAudioSingleton();

  if (!singleton.audioCtx) {
    const AudioCtor =
      typeof window !== "undefined"
        ? window.AudioContext ?? ((window as Window & typeof globalThis & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ?? null)
        : null;

    if (!AudioCtor) return null;

    singleton.audioCtx = new AudioCtor();
    singleton.masterGain = singleton.audioCtx.createGain();
    singleton.musicBus = singleton.audioCtx.createGain();
    singleton.sfxBus = singleton.audioCtx.createGain();

    singleton.masterGain.gain.value = 0.78;
    singleton.musicBus.gain.value = 0.52;
    singleton.sfxBus.gain.value = 0.72;

    singleton.musicBus.connect(singleton.masterGain);
    singleton.sfxBus.connect(singleton.masterGain);
    singleton.masterGain.connect(singleton.audioCtx.destination);
  }

  if (!singleton.audioCtx || !singleton.musicBus || !singleton.sfxBus) return null;
  return { ctx: singleton.audioCtx, music: singleton.musicBus, sfx: singleton.sfxBus };
}, null);

const ensureRunning = () => {
  safeAudioVoid("ensureRunning", () => {
    const audio = getAudio();
    if (!audio) return;
    if (audio.ctx.state !== "running") {
      void audio.ctx.resume().catch((error) => {
        logAudioError("ensureRunning.resume", error);
      });
    }
  });
};

const stopLoopTimer = () => {
  safeAudioVoid("stopLoopTimer", () => {
    if (loopTimer !== null) {
      clearTimeout(loopTimer);
      loopTimer = null;
    }
  });
};

const stopContinueLoopTimer = () => {
  safeAudioVoid("stopContinueLoopTimer", () => {
    if (continueLoopTimer !== null) {
      clearTimeout(continueLoopTimer);
      continueLoopTimer = null;
    }
  });
};

const scheduleContinueCountdownLoop = () => {
  safeAudioVoid("scheduleContinueCountdownLoop", () => {
    const audio = getAudio();
    if (!audio) return;
    if (!isMusicEnabled()) return;

    const { ctx, music } = audio;
    const t = ctx.currentTime + 0.01;
    const isEven = continueStep % 2 === 0;

    fmNote(isEven ? NOTE_FREQ.E2 : NOTE_FREQ.F2, t, 0.24, music, {
      carrierType: "square",
      modType: "triangle",
      modRatio: 1,
      modDepth: 68,
      gain: 0.12,
      attack: 0.002,
      release: 0.08,
      pan: -0.08,
    });

    fmNote(isEven ? NOTE_FREQ.B3 : NOTE_FREQ.A3, t + 0.08, 0.2, music, {
      carrierType: "sawtooth",
      modType: "sine",
      modRatio: 2.2,
      modDepth: 48,
      gain: 0.09,
      attack: 0.004,
      release: 0.1,
      pan: 0.08,
    });

    noiseBurst(t + 0.02, 0.08, music, 0.03);

    continueStep += 1;
    continueLoopTimer = window.setTimeout(scheduleContinueCountdownLoop, 460);
  });
};

const fmNote = (
  frequency: number,
  startTime: number,
  duration: number,
  output: GainNode,
  options: {
    carrierType?: OscillatorType;
    modType?: OscillatorType;
    modRatio?: number;
    modDepth?: number;
    gain?: number;
    attack?: number;
    release?: number;
    pan?: number;
  } = {},
) => {
  safeAudioVoid("fmNote", () => {
    const audio = getAudio();
    if (!audio) return;
    const { ctx } = audio;

    const carrier = ctx.createOscillator();
    const modulator = ctx.createOscillator();
    const modGain = ctx.createGain();
    const amp = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const panner = ctx.createStereoPanner();

    carrier.type = options.carrierType ?? "sawtooth";
    modulator.type = options.modType ?? "sine";
    carrier.frequency.setValueAtTime(frequency, startTime);
    modulator.frequency.setValueAtTime(frequency * (options.modRatio ?? 2.0), startTime);
    modGain.gain.setValueAtTime((options.modDepth ?? 36) * (frequency / 220), startTime);

    filter.type = "lowpass";
    filter.frequency.setValueAtTime(Math.min(6500, frequency * 14), startTime);
    filter.Q.setValueAtTime(0.8, startTime);

    panner.pan.setValueAtTime(options.pan ?? 0, startTime);

    const attack = options.attack ?? 0.01;
    const release = options.release ?? 0.12;
    const gainValue = options.gain ?? 0.12;

    amp.gain.setValueAtTime(0.0001, startTime);
    amp.gain.exponentialRampToValueAtTime(gainValue, startTime + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, startTime + duration + release);

    modulator.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(filter);
    filter.connect(panner);
    panner.connect(amp);
    amp.connect(output);

    carrier.start(startTime);
    modulator.start(startTime);
    carrier.stop(startTime + duration + release + 0.03);
    modulator.stop(startTime + duration + release + 0.03);
  }, { frequency, startTime, duration });
};

const noiseBurst = (startTime: number, duration: number, output: GainNode, gain = 0.1) => {
  safeAudioVoid("noiseBurst", () => {
    const audio = getAudio();
    if (!audio) return;
    const { ctx } = audio;

    const sampleRate = ctx.sampleRate;
    const bufferSize = Math.floor(sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, sampleRate);
    const data = buffer.getChannelData(0);

    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const bandpass = ctx.createBiquadFilter();
    bandpass.type = "bandpass";
    bandpass.frequency.setValueAtTime(1200, startTime);
    bandpass.Q.setValueAtTime(1.8, startTime);

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, startTime);
    amp.gain.exponentialRampToValueAtTime(gain, startTime + 0.01);
    amp.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    source.connect(bandpass);
    bandpass.connect(amp);
    amp.connect(output);

    source.start(startTime);
    source.stop(startTime + duration + 0.02);
  }, { startTime, duration, gain });
};

const scheduleHomeLoop = () => {
  safeAudioVoid("scheduleHomeLoop", () => {
    if (currentMode !== "home") return;

    const audio = getAudio();
    if (!audio) return;
    const { ctx, music } = audio;

    const stepDur = 0.38;
    const step = homeStep % HOME_BASS.length;

    if (isMusicEnabled()) {
      const t = ctx.currentTime + 0.02;
      const bassFreq = NOTE_FREQ[HOME_BASS[step]];
      fmNote(bassFreq, t, stepDur * 0.9, music, {
        carrierType: "square",
        modType: "triangle",
        modRatio: 1.5,
        modDepth: 52,
        gain: 0.12,
        attack: 0.008,
        release: 0.08,
        pan: -0.1,
      });

      const leadKey = HOME_LEAD[step];
      if (leadKey) {
        fmNote(NOTE_FREQ[leadKey], t, stepDur * 0.75, music, {
          carrierType: "sawtooth",
          modType: "sine",
          modRatio: 2.5,
          modDepth: 32,
          gain: 0.08,
          attack: 0.02,
          release: 0.16,
          pan: 0.12,
        });
      }
    }

    homeStep = (homeStep + 1) % HOME_BASS.length;
    loopTimer = window.setTimeout(scheduleHomeLoop, stepDur * 1000);
  });
};

const waveToBpm = (wave: number) => {
  const clamped = Math.max(1, Math.min(6, wave));
  return 112 + (clamped - 1) * 12;
};

const scheduleGameplayLoop = () => {
  safeAudioVoid("scheduleGameplayLoop", () => {
    if (currentMode !== "game") return;

    const audio = getAudio();
    if (!audio) return;
    const { ctx, music } = audio;

    const bpm = waveToBpm(gameplayWave);
    const stepDur = (60 / bpm) / 2;
    const step = gameStep % GAME_BASS.length;

    if (isMusicEnabled()) {
      const t = ctx.currentTime + 0.02;
      const bass = NOTE_FREQ[GAME_BASS[step]];
      fmNote(bass, t, stepDur * 0.86, music, {
        carrierType: "square",
        modType: "sawtooth",
        modRatio: 1.0,
        modDepth: 64,
        gain: 0.14,
        attack: 0.004,
        release: 0.06,
        pan: -0.08,
      });

      const leadKey = GAME_LEAD[step];
      if (leadKey) {
        fmNote(NOTE_FREQ[leadKey], t, stepDur * 0.7, music, {
          carrierType: "sawtooth",
          modType: "triangle",
          modRatio: 2,
          modDepth: 42,
          gain: 0.095,
          attack: 0.01,
          release: 0.1,
          pan: 0.1,
        });
      }

      if (step % 4 === 0) {
        noiseBurst(t, 0.06, music, 0.03);
      }
    }

    gameStep = (gameStep + 1) % GAME_BASS.length;
    loopTimer = window.setTimeout(scheduleGameplayLoop, stepDur * 1000);
  });
};

const scheduleBossLoop = () => {
  safeAudioVoid("scheduleBossLoop", () => {
    if (currentMode !== "boss") return;

    const audio = getAudio();
    if (!audio) return;
    const { ctx, music } = audio;
    const stepDur = 0.2;
    const step = bossStep % BOSS_BASS.length;

    if (isMusicEnabled()) {
      const t = ctx.currentTime + 0.02;
      fmNote(NOTE_FREQ[BOSS_BASS[step]], t, stepDur * 0.9, music, {
        carrierType: "square",
        modType: "sawtooth",
        modRatio: 0.8,
        modDepth: 88,
        gain: 0.17,
        attack: 0.002,
        release: 0.05,
        pan: -0.06,
      });

      const lead = BOSS_LEAD[step];
      if (lead) {
        fmNote(NOTE_FREQ[lead], t, stepDur * 0.72, music, {
          carrierType: "sawtooth",
          modType: "triangle",
          modRatio: 2.4,
          modDepth: 54,
          gain: 0.12,
          attack: 0.006,
          release: 0.09,
          pan: 0.08,
        });
      }

      noiseBurst(t, 0.05, music, 0.045);
    }

    bossStep = (bossStep + 1) % BOSS_BASS.length;
    loopTimer = window.setTimeout(scheduleBossLoop, stepDur * 1000);
  });
};

const onSettingsChanged = (event: Event) => {
  safeAudioVoid("onSettingsChanged", () => {
    const detail = (event as CustomEvent<{ key?: string; value?: boolean }>).detail;
    if (!detail || detail.key !== SETTINGS_KEYS.musicEnabled) return;

    if (!detail.value) {
      stopAllMusic();
      return;
    }

    if (currentMode === "home") startHomeMusic();
    if (currentMode === "game") startGameplayMusic(gameplayWave);
    if (currentMode === "boss") {
      ensureRunning();
      stopLoopTimer();
      scheduleBossLoop();
    }
  });
};

if (typeof window !== "undefined") {
  const singleton = getAudioSingleton();
  if (!singleton.settingsListenerBound) {
    safeAudioVoid("bindSettingsListener", () => {
      window.addEventListener("echo-dodge-settings-change", onSettingsChanged as EventListener);
      singleton.settingsListenerBound = true;
    });
  }
}

export const primeAudio = () => {
  safeAudioVoid("primeAudio", () => {
    ensureRunning();
  });
};

export const stopAllMusic = () => {
  safeAudioVoid("stopAllMusic", () => {
    stopLoopTimer();
    stopContinueLoopTimer();
  });
};

export const startContinueCountdownMusic = () => {
  safeAudioVoid("startContinueCountdownMusic", () => {
    currentMode = "none";
    continueStep = 0;
    ensureRunning();
    stopLoopTimer();
    stopContinueLoopTimer();
    scheduleContinueCountdownLoop();
  });
};

export const stopContinueCountdownMusic = () => {
  safeAudioVoid("stopContinueCountdownMusic", () => {
    stopContinueLoopTimer();
  });
};

export const startHomeMusic = () => {
  safeAudioVoid("startHomeMusic", () => {
    currentMode = "home";
    homeStep = 0;
    ensureRunning();
    stopLoopTimer();
    scheduleHomeLoop();
  });
};

export const startGameplayMusic = (wave: number) => {
  safeAudioVoid("startGameplayMusic", () => {
    currentMode = "game";
    gameplayWave = Math.max(1, wave);
    gameStep = 0;
    ensureRunning();
    stopLoopTimer();
    scheduleGameplayLoop();
  }, { wave });
};

export const startBossMusic = () => {
  safeAudioVoid("startBossMusic", () => {
    currentMode = "boss";
    bossStep = 0;
    ensureRunning();
    stopLoopTimer();
    scheduleBossLoop();
  });
};

export const updateGameplayMusicWave = (wave: number) => {
  safeAudioVoid("updateGameplayMusicWave", () => {
    gameplayWave = Math.max(1, wave);
  }, { wave });
};

export const playWaveTransitionSting = () => {
  safeAudioVoid("playWaveTransitionSting", () => {
    if (!isMusicEnabled()) return;
    ensureRunning();
    const audio = getAudio();
    if (!audio) return;
    const { ctx, music } = audio;
    const t = ctx.currentTime + 0.01;
    fmNote(NOTE_FREQ.C3, t, 0.35, music, { modRatio: 1, modDepth: 70, gain: 0.12, carrierType: "square" });
    fmNote(NOTE_FREQ.G3, t + 0.18, 0.38, music, { modRatio: 1.5, modDepth: 64, gain: 0.11, carrierType: "square" });
    fmNote(NOTE_FREQ.C4, t + 0.36, 0.9, music, { modRatio: 2.1, modDepth: 58, gain: 0.1, carrierType: "sawtooth", release: 0.28 });
    noiseBurst(t + 0.05, 0.22, music, 0.04);
  });
};

export const playGameOverJingle = () => {
  safeAudioVoid("playGameOverJingle", () => {
    if (!isMusicEnabled()) return;
    ensureRunning();
    const audio = getAudio();
    if (!audio) return;
    const { ctx, music } = audio;
    const t = ctx.currentTime + 0.01;
    const notes: (keyof typeof NOTE_FREQ)[] = ["E4", "D4", "C4", "A3", "F3"];
    notes.forEach((n, i) => {
      fmNote(NOTE_FREQ[n], t + i * 0.16, 0.24, music, {
        carrierType: "triangle",
        modType: "sine",
        modRatio: 2,
        modDepth: 40,
        gain: 0.11,
        release: 0.14,
      });
    });
  });
};

export const playHighScoreJingle = () => {
  safeAudioVoid("playHighScoreJingle", () => {
    if (!isMusicEnabled()) return;
    ensureRunning();
    const audio = getAudio();
    if (!audio) return;
    const { ctx, music } = audio;
    const t = ctx.currentTime + 0.01;
    const notes: (keyof typeof NOTE_FREQ)[] = ["C4", "E4", "G4", "C5", "E5"];
    notes.forEach((n, i) => {
      fmNote(NOTE_FREQ[n], t + i * 0.11, 0.18, music, {
        carrierType: "sawtooth",
        modType: "triangle",
        modRatio: 2.6,
        modDepth: 34,
        gain: 0.09,
        release: 0.1,
      });
    });
  });
};

export const playBossVictoryJingle = () => {
  safeAudioVoid("playBossVictoryJingle", () => {
    if (!isMusicEnabled()) return;
    ensureRunning();
    const audio = getAudio();
    if (!audio) return;
    const { ctx, music } = audio;
    const t = ctx.currentTime + 0.01;
    const notes: (keyof typeof NOTE_FREQ)[] = ["C4", "E4", "G4", "C5", "G4", "E5"];
    notes.forEach((n, i) => {
      fmNote(NOTE_FREQ[n], t + i * 0.12, 0.2, music, {
        carrierType: "triangle",
        modType: "sine",
        modRatio: 2.2,
        modDepth: 40,
        gain: 0.11,
        release: 0.12,
      });
    });
  });
};

export const playMoveSfx = () => {
  safeAudioVoid("playMoveSfx", () => {
    if (!isSfxEnabled()) return;
    ensureRunning();
    const audio = getAudio();
    if (!audio) return;
    const { ctx, sfx } = audio;
    const t = ctx.currentTime + 0.001;
    fmNote(NOTE_FREQ.C4, t, 0.045, sfx, {
      carrierType: "square",
      modType: "sine",
      modRatio: 3,
      modDepth: 20,
      gain: 0.07,
      attack: 0.002,
      release: 0.03,
    });
  });
};

export const playShootSfx = () => {
  safeAudioVoid("playShootSfx", () => {
    if (!isSfxEnabled()) return;
    ensureRunning();
    const audio = getAudio();
    if (!audio) return;
    const { ctx, sfx } = audio;
    const t = ctx.currentTime + 0.001;
    fmNote(NOTE_FREQ.G3, t, 0.07, sfx, {
      carrierType: "square",
      modType: "sawtooth",
      modRatio: 6,
      modDepth: 55,
      gain: 0.08,
      attack: 0.001,
      release: 0.05,
    });
  });
};

export const playGhostDestroySfx = () => {
  safeAudioVoid("playGhostDestroySfx", () => {
    if (!isSfxEnabled()) return;
    ensureRunning();
    const audio = getAudio();
    if (!audio) return;
    const { ctx, sfx } = audio;
    const t = ctx.currentTime + 0.001;
    fmNote(NOTE_FREQ.C5, t, 0.06, sfx, {
      carrierType: "triangle",
      modType: "sine",
      modRatio: 4,
      modDepth: 75,
      gain: 0.09,
      attack: 0.001,
      release: 0.06,
    });
    noiseBurst(t, 0.08, sfx, 0.06);
  });
};

export const playShieldWhooshSfx = () => {
  safeAudioVoid("playShieldWhooshSfx", () => {
    if (!isSfxEnabled()) return;
    ensureRunning();
    const audio = getAudio();
    if (!audio) return;
    const { ctx, sfx } = audio;
    const t = ctx.currentTime + 0.001;
    fmNote(NOTE_FREQ.A3, t, 0.22, sfx, {
      carrierType: "sawtooth",
      modType: "triangle",
      modRatio: 0.5,
      modDepth: 90,
      gain: 0.1,
      attack: 0.004,
      release: 0.12,
    });
    noiseBurst(t, 0.2, sfx, 0.04);
  });
};

export const playDeathImpactSfx = () => {
  safeAudioVoid("playDeathImpactSfx", () => {
    if (!isSfxEnabled()) return;
    ensureRunning();
    const audio = getAudio();
    if (!audio) return;
    const { ctx, sfx } = audio;
    const t = ctx.currentTime + 0.001;
    fmNote(NOTE_FREQ.E3, t, 0.2, sfx, {
      carrierType: "square",
      modType: "sawtooth",
      modRatio: 1,
      modDepth: 80,
      gain: 0.12,
      attack: 0.001,
      release: 0.18,
    });
    noiseBurst(t, 0.24, sfx, 0.09);
  });
};
