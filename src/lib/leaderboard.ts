import { SETTINGS_KEYS } from "@/lib/settings";

export interface LeaderboardEntry {
  name: string;
  score: number;
  wave: number;
}

const LEADERBOARD_KEY = SETTINGS_KEYS.leaderboard;
const MAX_ENTRIES = 10;
const NAME_MAX_LENGTH = 3;

const sortEntries = (entries: LeaderboardEntry[]) => {
  return [...entries].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.wave - a.wave;
  });
};

export const sanitizeLeaderboardName = (value: string) => {
  const cleaned = value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, NAME_MAX_LENGTH);
  return cleaned || "???";
};

const normalizeEntry = (entry: unknown): LeaderboardEntry | null => {
  if (!entry || typeof entry !== "object") return null;
  const score = Number((entry as { score?: unknown }).score);
  const wave = Number((entry as { wave?: unknown }).wave);
  const nameValue = (entry as { name?: unknown }).name;
  const name = sanitizeLeaderboardName(typeof nameValue === "string" ? nameValue : "");
  if (!Number.isFinite(score) || !Number.isFinite(wave)) return null;
  return { name, score: Math.max(0, Math.floor(score)), wave: Math.max(1, Math.floor(wave)) };
};

export const getLeaderboardEntries = (): LeaderboardEntry[] => {
  const raw = localStorage.getItem(LEADERBOARD_KEY);
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const normalized = parsed
      .map((entry): LeaderboardEntry | null => normalizeEntry(entry))
      .filter((entry): entry is LeaderboardEntry => entry !== null);

    return sortEntries(normalized).slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
};

const saveLeaderboardEntries = (entries: LeaderboardEntry[]) => {
  const nextEntries = sortEntries(entries).slice(0, MAX_ENTRIES);
  localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(nextEntries));

  const rawAfterSave = localStorage.getItem(LEADERBOARD_KEY);
  if (!rawAfterSave) return [];

  try {
    const parsedAfterSave = JSON.parse(rawAfterSave);
    if (!Array.isArray(parsedAfterSave)) return [];
    const verified = parsedAfterSave
      .map((entry): LeaderboardEntry | null => normalizeEntry(entry))
      .filter((entry): entry is LeaderboardEntry => entry !== null);
    return sortEntries(verified).slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
};

export const qualifiesForLeaderboard = (score: number, wave: number): boolean => {
  const entries = getLeaderboardEntries();
  if (entries.length < MAX_ENTRIES) return true;
  const lowest = entries[entries.length - 1];
  if (!lowest) return true;
  if (score > lowest.score) return true;
  if (score === lowest.score && wave > lowest.wave) return true;
  return false;
};

export const addLeaderboardEntry = (entry: LeaderboardEntry): LeaderboardEntry[] => {
  const current = getLeaderboardEntries();
  const normalizedEntry = normalizeEntry(entry);
  if (!normalizedEntry) return current;
  const updated = [...current, normalizedEntry];
  const sorted = sortEntries(updated).slice(0, MAX_ENTRIES);
  return saveLeaderboardEntries(sorted);
};
