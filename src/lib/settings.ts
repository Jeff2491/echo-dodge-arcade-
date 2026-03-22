export const SETTINGS_KEYS = {
  musicEnabled: "echo-dodge-music-enabled",
  sfxEnabled: "echo-dodge-sfx-enabled",
  fullscreenEnabled: "echo-dodge-fullscreen-enabled",
  particlesEnabled: "echo-dodge-particles-enabled",
  scanlineEnabled: "echo-dodge-scanline-enabled",
  playerTag: "echo-dodge-player-tag",
  bestScore: "echo-dodge-best",
  bestWave: "echo-dodge-best-wave",
  leaderboard: "echo-dodge-leaderboard",
} as const;

export const getStoredBoolean = (key: string, fallback: boolean) => {
  const raw = localStorage.getItem(key);
  if (raw === null) return fallback;
  return raw === "true";
};

export const setStoredBoolean = (key: string, value: boolean) => {
  localStorage.setItem(key, value ? "true" : "false");
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("echo-dodge-settings-change", {
        detail: { key, value },
      }),
    );
  }
};

export const clearSavedProgress = () => {
  localStorage.removeItem(SETTINGS_KEYS.bestScore);
  localStorage.removeItem(SETTINGS_KEYS.bestWave);
  localStorage.removeItem(SETTINGS_KEYS.leaderboard);
  localStorage.removeItem(SETTINGS_KEYS.playerTag);
};
