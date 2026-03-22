import { LeaderboardEntry } from "@/lib/leaderboard";

const PROFILES_KEY = "echo-dodge-profiles";
const ACTIVE_PROFILE_KEY = "echo-dodge-active-profile";
const MAX_PROFILES = 8;

export type PlayerSkinId = "CYBER" | "PHANTOM" | "INFERNO" | "TOXIC" | "GOLD" | "VOID" | "GLITCH";
export type GhostSkinId = "CLASSIC" | "DEMON" | "SPECTER" | "VIRUS";
export type GridThemeId = "CLASSIC" | "BLOOD" | "MATRIX" | "MIDNIGHT";

const DEFAULT_PLAYER_SKIN: PlayerSkinId = "CYBER";
const DEFAULT_GHOST_SKIN: GhostSkinId = "CLASSIC";
const DEFAULT_GRID_THEME: GridThemeId = "CLASSIC";

const LEGACY_PLAYER_SKIN_KEY = "echo-dodge-player-skin";
const LEGACY_GHOST_SKIN_KEY = "echo-dodge-ghost-skin";
const LEGACY_GRID_THEME_KEY = "echo-dodge-grid-theme";

interface StoredProfile {
  tag: string;
  bestScore: number;
  bestWave: number;
  leaderboard: LeaderboardEntry[];
  playerSkin: PlayerSkinId;
  ghostSkin: GhostSkinId;
  gridTheme: GridThemeId;
}

export interface ProfileSummary {
  tag: string;
  bestScore: number;
  bestWave: number;
}

export interface ActiveProfileState {
  tag: string | null;
  bestScore: number;
  bestWave: number;
  playerSkin: PlayerSkinId;
  ghostSkin: GhostSkinId;
  gridTheme: GridThemeId;
}

const sanitizeTag = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3) || "???";

const loadProfiles = (): StoredProfile[] => {
  const raw = localStorage.getItem(PROFILES_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry): StoredProfile | null => {
        if (!entry || typeof entry !== "object") return null;
        const tag = sanitizeTag(String((entry as { tag?: unknown }).tag ?? ""));
        const bestScore = Number((entry as { bestScore?: unknown }).bestScore ?? 0);
        const bestWave = Number((entry as { bestWave?: unknown }).bestWave ?? 1);
        const leaderboard = Array.isArray((entry as { leaderboard?: unknown }).leaderboard)
          ? ((entry as { leaderboard?: unknown[] }).leaderboard as LeaderboardEntry[])
          : [];
        const playerSkinRaw = String((entry as { playerSkin?: unknown }).playerSkin ?? DEFAULT_PLAYER_SKIN);
        const ghostSkinRaw = String((entry as { ghostSkin?: unknown }).ghostSkin ?? DEFAULT_GHOST_SKIN);
        const gridThemeRaw = String((entry as { gridTheme?: unknown }).gridTheme ?? DEFAULT_GRID_THEME);
        const playerSkin: PlayerSkinId = ["CYBER", "PHANTOM", "INFERNO", "TOXIC", "GOLD", "VOID", "GLITCH"].includes(playerSkinRaw)
          ? (playerSkinRaw as PlayerSkinId)
          : DEFAULT_PLAYER_SKIN;
        const ghostSkin: GhostSkinId = ["CLASSIC", "DEMON", "SPECTER", "VIRUS"].includes(ghostSkinRaw)
          ? (ghostSkinRaw as GhostSkinId)
          : DEFAULT_GHOST_SKIN;
        const gridTheme: GridThemeId = ["CLASSIC", "BLOOD", "MATRIX", "MIDNIGHT"].includes(gridThemeRaw)
          ? (gridThemeRaw as GridThemeId)
          : DEFAULT_GRID_THEME;
        return {
          tag,
          bestScore: Number.isFinite(bestScore) ? Math.max(0, Math.floor(bestScore)) : 0,
          bestWave: Number.isFinite(bestWave) ? Math.max(1, Math.floor(bestWave)) : 1,
          leaderboard,
          playerSkin,
          ghostSkin,
          gridTheme,
        };
      })
      .filter((entry): entry is StoredProfile => entry !== null);
  } catch {
    return [];
  }
};

const saveProfiles = (profiles: StoredProfile[]) => {
  localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
};

const applyToLegacyKeys = (profile: StoredProfile) => {
  localStorage.setItem("echo-dodge-player-tag", profile.tag);
  localStorage.setItem("echo-dodge-best", String(profile.bestScore));
  localStorage.setItem("echo-dodge-best-wave", String(profile.bestWave));
  localStorage.setItem("echo-dodge-leaderboard", JSON.stringify(profile.leaderboard));
  localStorage.setItem(LEGACY_PLAYER_SKIN_KEY, profile.playerSkin);
  localStorage.setItem(LEGACY_GHOST_SKIN_KEY, profile.ghostSkin);
  localStorage.setItem(LEGACY_GRID_THEME_KEY, profile.gridTheme);
};

export const getActiveProfileState = (): ActiveProfileState => {
  const activeTagRaw = localStorage.getItem(ACTIVE_PROFILE_KEY);
  const activeTag = activeTagRaw ? sanitizeTag(activeTagRaw) : null;
  const profiles = loadProfiles();
  const active = activeTag ? profiles.find((p) => p.tag === activeTag) : null;

  const bestScoreRaw = Number(localStorage.getItem("echo-dodge-best") ?? "0");
  const bestWaveRaw = Number(localStorage.getItem("echo-dodge-best-wave") ?? "1");
  const legacyPlayerSkin = String(localStorage.getItem(LEGACY_PLAYER_SKIN_KEY) ?? DEFAULT_PLAYER_SKIN);
  const legacyGhostSkin = String(localStorage.getItem(LEGACY_GHOST_SKIN_KEY) ?? DEFAULT_GHOST_SKIN);
  const legacyGridTheme = String(localStorage.getItem(LEGACY_GRID_THEME_KEY) ?? DEFAULT_GRID_THEME);

  const playerSkin: PlayerSkinId = ["CYBER", "PHANTOM", "INFERNO", "TOXIC", "GOLD", "VOID", "GLITCH"].includes(legacyPlayerSkin)
    ? (legacyPlayerSkin as PlayerSkinId)
    : DEFAULT_PLAYER_SKIN;
  const ghostSkin: GhostSkinId = ["CLASSIC", "DEMON", "SPECTER", "VIRUS"].includes(legacyGhostSkin)
    ? (legacyGhostSkin as GhostSkinId)
    : DEFAULT_GHOST_SKIN;
  const gridTheme: GridThemeId = ["CLASSIC", "BLOOD", "MATRIX", "MIDNIGHT"].includes(legacyGridTheme)
    ? (legacyGridTheme as GridThemeId)
    : DEFAULT_GRID_THEME;

  return {
    tag: active?.tag ?? activeTag,
    bestScore: active?.bestScore ?? (Number.isFinite(bestScoreRaw) ? Math.max(0, Math.floor(bestScoreRaw)) : 0),
    bestWave: active?.bestWave ?? (Number.isFinite(bestWaveRaw) ? Math.max(1, Math.floor(bestWaveRaw)) : 1),
    playerSkin: active?.playerSkin ?? playerSkin,
    ghostSkin: active?.ghostSkin ?? ghostSkin,
    gridTheme: active?.gridTheme ?? gridTheme,
  };
};

export const setActiveProfileCosmetics = (next: {
  playerSkin?: PlayerSkinId;
  ghostSkin?: GhostSkinId;
  gridTheme?: GridThemeId;
}) => {
  const activeTagRaw = localStorage.getItem(ACTIVE_PROFILE_KEY);
  const activeTag = activeTagRaw ? sanitizeTag(activeTagRaw) : null;
  const profiles = loadProfiles();
  if (!activeTag) {
    if (next.playerSkin) localStorage.setItem(LEGACY_PLAYER_SKIN_KEY, next.playerSkin);
    if (next.ghostSkin) localStorage.setItem(LEGACY_GHOST_SKIN_KEY, next.ghostSkin);
    if (next.gridTheme) localStorage.setItem(LEGACY_GRID_THEME_KEY, next.gridTheme);
    return;
  }

  const index = profiles.findIndex((p) => p.tag === activeTag);
  if (index === -1) return;

  const current = profiles[index];
  const updated: StoredProfile = {
    ...current,
    playerSkin: next.playerSkin ?? current.playerSkin,
    ghostSkin: next.ghostSkin ?? current.ghostSkin,
    gridTheme: next.gridTheme ?? current.gridTheme,
  };

  const nextProfiles = [...profiles];
  nextProfiles[index] = updated;
  saveProfiles(nextProfiles);
  applyToLegacyKeys(updated);
};

export const getProfileSummaries = (): ProfileSummary[] => {
  return loadProfiles()
    .map((p) => ({ tag: p.tag, bestScore: p.bestScore, bestWave: p.bestWave }))
    .sort((a, b) => {
      if (b.bestScore !== a.bestScore) return b.bestScore - a.bestScore;
      return b.bestWave - a.bestWave;
    });
};

export const hasAnyProfiles = () => getProfileSummaries().length > 0;

export type CreateProfileResult = "created" | "selected-existing" | "max-reached";

export const createFreshProfileAndSelect = (tagInput: string): CreateProfileResult => {
  const tag = sanitizeTag(tagInput);
  const profiles = loadProfiles();

  const existing = profiles.find((p) => p.tag === tag);
  if (existing) {
    localStorage.setItem(ACTIVE_PROFILE_KEY, existing.tag);
    applyToLegacyKeys(existing);
    return "selected-existing";
  }

  if (profiles.length >= MAX_PROFILES) {
    return "max-reached";
  }

  const profile: StoredProfile = {
    tag,
    bestScore: 0,
    bestWave: 1,
    leaderboard: [],
    playerSkin: DEFAULT_PLAYER_SKIN,
    ghostSkin: DEFAULT_GHOST_SKIN,
    gridTheme: DEFAULT_GRID_THEME,
  };
  saveProfiles([...profiles, profile]);
  localStorage.setItem(ACTIVE_PROFILE_KEY, tag);
  applyToLegacyKeys(profile);
  return "created";
};

export const selectProfile = (tagInput: string): boolean => {
  const tag = sanitizeTag(tagInput);
  const profiles = loadProfiles();
  const profile = profiles.find((p) => p.tag === tag);
  if (!profile) return false;
  localStorage.setItem(ACTIVE_PROFILE_KEY, tag);
  applyToLegacyKeys(profile);
  return true;
};

export const syncActiveProfileFromLegacy = () => {
  const active = localStorage.getItem(ACTIVE_PROFILE_KEY);
  if (!active) return;
  const tag = sanitizeTag(active);
  const bestScore = Number(localStorage.getItem("echo-dodge-best") ?? "0");
  const bestWave = Number(localStorage.getItem("echo-dodge-best-wave") ?? "1");
  const playerSkinRaw = String(localStorage.getItem(LEGACY_PLAYER_SKIN_KEY) ?? DEFAULT_PLAYER_SKIN);
  const ghostSkinRaw = String(localStorage.getItem(LEGACY_GHOST_SKIN_KEY) ?? DEFAULT_GHOST_SKIN);
  const gridThemeRaw = String(localStorage.getItem(LEGACY_GRID_THEME_KEY) ?? DEFAULT_GRID_THEME);
  let leaderboard: LeaderboardEntry[] = [];
  try {
    const raw = localStorage.getItem("echo-dodge-leaderboard");
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) leaderboard = parsed as LeaderboardEntry[];
  } catch {
    leaderboard = [];
  }

  const profiles = loadProfiles();
  const existing = profiles.find((p) => p.tag === tag);
  const playerSkin: PlayerSkinId = ["CYBER", "PHANTOM", "INFERNO", "TOXIC", "GOLD", "VOID", "GLITCH"].includes(playerSkinRaw)
    ? (playerSkinRaw as PlayerSkinId)
    : existing?.playerSkin ?? DEFAULT_PLAYER_SKIN;
  const ghostSkin: GhostSkinId = ["CLASSIC", "DEMON", "SPECTER", "VIRUS"].includes(ghostSkinRaw)
    ? (ghostSkinRaw as GhostSkinId)
    : existing?.ghostSkin ?? DEFAULT_GHOST_SKIN;
  const gridTheme: GridThemeId = ["CLASSIC", "BLOOD", "MATRIX", "MIDNIGHT"].includes(gridThemeRaw)
    ? (gridThemeRaw as GridThemeId)
    : existing?.gridTheme ?? DEFAULT_GRID_THEME;
  const nextProfile: StoredProfile = {
    tag,
    bestScore: Number.isFinite(bestScore) ? Math.max(0, Math.floor(bestScore)) : 0,
    bestWave: Number.isFinite(bestWave) ? Math.max(1, Math.floor(bestWave)) : 1,
    leaderboard,
    playerSkin,
    ghostSkin,
    gridTheme,
  };
  const without = profiles.filter((p) => p.tag !== tag);
  saveProfiles([...without, nextProfile]);
};

export const clearAllProfilesAndGameData = () => {
  localStorage.removeItem(PROFILES_KEY);
  localStorage.removeItem(ACTIVE_PROFILE_KEY);
  localStorage.removeItem("echo-dodge-player-tag");
  localStorage.removeItem("echo-dodge-best");
  localStorage.removeItem("echo-dodge-best-wave");
  localStorage.removeItem("echo-dodge-leaderboard");
  localStorage.removeItem(LEGACY_PLAYER_SKIN_KEY);
  localStorage.removeItem(LEGACY_GHOST_SKIN_KEY);
  localStorage.removeItem(LEGACY_GRID_THEME_KEY);
};
