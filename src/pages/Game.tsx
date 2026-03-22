import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import PixelParticles from "@/components/PixelParticles";
import GameErrorBoundary from "@/components/GameErrorBoundary";
import { addLeaderboardEntry, qualifiesForLeaderboard, sanitizeLeaderboardName } from "@/lib/leaderboard";
import { getStoredBoolean, SETTINGS_KEYS } from "@/lib/settings";
import { syncActiveProfileFromLegacy } from "@/lib/profiles";
import {
  startContinueCountdownMusic,
  stopContinueCountdownMusic,
  playDeathImpactSfx,
  playGameOverJingle,
  playGhostDestroySfx,
  playHighScoreJingle,
  playMoveSfx,
  playShieldWhooshSfx,
  playShootSfx,
  playWaveTransitionSting,
  primeAudio,
  startGameplayMusic,
  stopAllMusic,
  updateGameplayMusicWave,
} from "@/lib/audio";

const PLAYER_TAG_KEY = "echo-dodge-player-tag";
const PLAYER_SKIN_KEY = "echo-dodge-player-skin";
const GHOST_SKIN_KEY = "echo-dodge-ghost-skin";
const GRID_THEME_KEY = "echo-dodge-grid-theme";

const GRID_SIZE = 15;
const CENTER = Math.floor(GRID_SIZE / 2);
const GHOST_GRACE_PERIOD = 1000; // Ghost is non-lethal for 1s after spawn
const POWER_UP_LIFETIME_MS = 10000;
const POWER_UP_FLASH_WINDOW_MS = 3000;
const GHOST_POWER_UP_DURATION_MS = 15000;
const GHOST_POWER_UP_DETECTION_RADIUS = 5;
const GHOST_STUCK_MOVE_THRESHOLD = 4;
const PLAYER_FREEZE_DURATION_MS = 3000;
const MAX_CONTINUES = 3;
const CONTINUE_COUNTDOWN_START = 5;
const BOSS_MOVE_INTERVAL_MS = 1000;
const BOSS_MAX_HP = 14;
const BOSS_PHASE_TWO_MOVE_INTERVAL_MS = 900;
const BOSS_CORE_SHIFT_INTERVAL_MS = 20000;
const BOSS_CORE_SHIFT_DURATION_MS = 3000;
const BOSS_WALL_DESTROY_WARNING_MS = 320;
const BOSS_MAX_WALL_DESTRUCTION = 8;
const ANNOUNCEMENT_SLIDE_MS = 500;
const ANNOUNCEMENT_HOLD_MS = 2000;
const ANNOUNCEMENT_TOTAL_MS = ANNOUNCEMENT_SLIDE_MS * 2 + ANNOUNCEMENT_HOLD_MS;
const BOSS_DEFEATED_EXIT_MS = 0;
const BOSS_DEFEATED_HOLD_MS = 3000;
const BOSS_PROTECTED_WALL_KEYS = new Set<string>(["4,5", "10,5", "4,9", "10,9"]);

const getBossHitScalingTier = (hp: number): number => {
  const landedHits = Math.max(0, BOSS_MAX_HP - hp);
  return Math.floor(landedHits / 3);
};

const getBossChargeCycleMs = (hp: number): number => {
  const tier = getBossHitScalingTier(hp);
  return Math.max(4200, 9000 - tier * 700);
};

const getBossBulletExtraStepModulo = (hp: number): number | null => {
  const tier = getBossHitScalingTier(hp);
  if (tier <= 0) return null;
  if (tier === 1) return 14;
  if (tier === 2) return 10;
  if (tier === 3) return 7;
  return 5;
};

const getBossMoveIntervalMs = (hp: number): number => {
  if (hp <= 7) return BOSS_PHASE_TWO_MOVE_INTERVAL_MS;
  return BOSS_MOVE_INTERVAL_MS;
};

const getBossMinionTargetCount = (hp: number): number => {
  if (hp <= 3) return 3;
  if (hp <= 7) return 2;
  return 0;
};

const getGhostShootIntervalMs = (wave: number): number => {
  if (wave <= 5) return Number.POSITIVE_INFINITY;
  if (wave === 6) return 2000;
  return 1500;
};

interface WaveConfig {
  maxGhosts: number;
  spawnInterval: number;
  moveInterval: number;
  surviveDuration: number | null; // null = no time limit (nightmare mode)
  gridShrink: boolean;
  randomSpawn: boolean;
  playableGridSize: number;
}

const getWaveConfig = (wave: number): WaveConfig => {
  if (wave === 1) {
    return { maxGhosts: 2, spawnInterval: 6000, moveInterval: 700, surviveDuration: 30000, gridShrink: false, randomSpawn: false, playableGridSize: 15 };
  } else if (wave === 2) {
    return { maxGhosts: 3, spawnInterval: 5500, moveInterval: 700, surviveDuration: 30000, gridShrink: false, randomSpawn: false, playableGridSize: 15 };
  } else if (wave === 3) {
    return { maxGhosts: 4, spawnInterval: 5000, moveInterval: 700, surviveDuration: 30000, gridShrink: false, randomSpawn: false, playableGridSize: 15 };
  } else if (wave === 4) {
    return { maxGhosts: 5, spawnInterval: 4500, moveInterval: 650, surviveDuration: 30000, gridShrink: false, randomSpawn: true, playableGridSize: 15 };
  } else if (wave === 5) {
    return { maxGhosts: 6, spawnInterval: 4000, moveInterval: 650, surviveDuration: 30000, gridShrink: false, randomSpawn: true, playableGridSize: 15 };
  } else if (wave === 6) {
    return { maxGhosts: 7, spawnInterval: 3500, moveInterval: 600, surviveDuration: 30000, gridShrink: true, randomSpawn: true, playableGridSize: 13 };
  } else if (wave === 7) {
    return { maxGhosts: 8, spawnInterval: 3000, moveInterval: 600, surviveDuration: 30000, gridShrink: true, randomSpawn: true, playableGridSize: 11 };
  } else if (wave === 8) {
    return { maxGhosts: 9, spawnInterval: 2500, moveInterval: 550, surviveDuration: 30000, gridShrink: true, randomSpawn: true, playableGridSize: 9 };
  } else if (wave === 9) {
    return { maxGhosts: 10, spawnInterval: 2000, moveInterval: 550, surviveDuration: 30000, gridShrink: true, randomSpawn: true, playableGridSize: 9 };
  } else if (wave === 10) {
    return { maxGhosts: 12, spawnInterval: 1500, moveInterval: 500, surviveDuration: 30000, gridShrink: true, randomSpawn: true, playableGridSize: 9 };
  } else {
    // Wave 11+: repeat nightmare settings while allowing continuous progression.
    return { maxGhosts: 15, spawnInterval: 1000, moveInterval: 600, surviveDuration: 30000, gridShrink: true, randomSpawn: true, playableGridSize: 9 };
  }
};

const getPowerUpSpawnInterval = (wave: number): number => {
  if (wave <= 2) return 24000;
  if (wave <= 4) return 16000;
  if (wave <= 6) return 11000;
  return 7000;
};

type WaveWallLayout = "OPEN" | "CORNERS" | "CROSS" | "SNAKING" | "SPIRAL" | "MAZE" | "FIGURE8" | "CHAMBERS" | "GAUNTLET" | "WEB" | "NIGHTMARE";

const getWaveWallLayout = (wave: number): WaveWallLayout => {
  if (wave === 1) return "CORNERS";
  if (wave === 2) return "CROSS";
  if (wave === 3) return "SNAKING";
  if (wave === 4) return "SPIRAL";
  if (wave === 5) return "MAZE";
  if (wave === 6) return "FIGURE8";
  if (wave === 7) return "CHAMBERS";
  if (wave === 8) return "GAUNTLET";
  if (wave === 9) return "WEB";
  if (wave === 10) return "NIGHTMARE";
  return "OPEN";
};

const buildWaveWallTiles = (wave: number): Set<string> => {
  const layout = getWaveWallLayout(wave);
  const wallTiles = new Set<string>();

  if (layout === "OPEN") {
    return wallTiles;
  }

  if (layout === "CORNERS") {
    const cornerBlocks: Position[] = [
      { x: 2, y: 2 },
      { x: 3, y: 2 },
      { x: 2, y: 3 },
      { x: 3, y: 3 },
      { x: 11, y: 2 },
      { x: 12, y: 2 },
      { x: 11, y: 3 },
      { x: 12, y: 3 },
      { x: 2, y: 11 },
      { x: 3, y: 11 },
      { x: 2, y: 12 },
      { x: 3, y: 12 },
      { x: 11, y: 11 },
      { x: 12, y: 11 },
      { x: 11, y: 12 },
      { x: 12, y: 12 },
    ];

    for (const tile of cornerBlocks) {
      wallTiles.add(`${tile.x},${tile.y}`);
    }

    return wallTiles;
  }

  if (layout === "CROSS") {
    // THE SPIDER: center block with four L-shaped arms toward corners.
    // Center block (will be cleared by the global center-safe rule below).
    const centerBlock: Position[] = [
      { x: 7, y: 7 },
      { x: 7, y: 8 },
      { x: 8, y: 7 },
      { x: 8, y: 8 },
    ];

    for (const tile of centerBlock) {
      wallTiles.add(`${tile.x},${tile.y}`);
    }

    // Top-left arm: column 4, rows 3-5 + row 5, columns 3-5
    for (let y = 3; y <= 5; y++) wallTiles.add(`4,${y}`);
    for (let x = 3; x <= 5; x++) wallTiles.add(`${x},5`);

    // Top-right arm: column 10, rows 3-5 + row 5, columns 10-12
    for (let y = 3; y <= 5; y++) wallTiles.add(`10,${y}`);
    for (let x = 10; x <= 12; x++) wallTiles.add(`${x},5`);

    // Bottom-left arm: column 4, rows 9-11 + row 9, columns 3-5
    for (let y = 9; y <= 11; y++) wallTiles.add(`4,${y}`);
    for (let x = 3; x <= 5; x++) wallTiles.add(`${x},9`);

    // Bottom-right arm: column 10, rows 9-11 + row 9, columns 10-12
    for (let y = 9; y <= 11; y++) wallTiles.add(`10,${y}`);
    for (let x = 10; x <= 12; x++) wallTiles.add(`${x},9`);

    return wallTiles;
  }

  if (layout === "SNAKING") {
    // THE CIRCUIT BOARD: asymmetric short trace-like segments.
    for (let x = 1; x <= 3; x++) wallTiles.add(`${x},2`);
    for (let x = 6; x <= 9; x++) wallTiles.add(`${x},2`);
    for (let x = 11; x <= 13; x++) wallTiles.add(`${x},2`);

    for (let y = 2; y <= 4; y++) wallTiles.add(`3,${y}`);
    for (let y = 2; y <= 4; y++) wallTiles.add(`11,${y}`);

    for (let x = 3; x <= 6; x++) wallTiles.add(`${x},4`);
    for (let x = 9; x <= 12; x++) wallTiles.add(`${x},4`);

    for (let y = 4; y <= 7; y++) wallTiles.add(`6,${y}`);
    for (let y = 4; y <= 7; y++) wallTiles.add(`9,${y}`);

    for (let x = 1; x <= 4; x++) wallTiles.add(`${x},7`);
    for (let x = 10; x <= 13; x++) wallTiles.add(`${x},7`);

    for (let y = 7; y <= 10; y++) wallTiles.add(`4,${y}`);
    for (let y = 7; y <= 10; y++) wallTiles.add(`10,${y}`);

    for (let x = 4; x <= 7; x++) wallTiles.add(`${x},10`);
    for (let x = 8; x <= 11; x++) wallTiles.add(`${x},10`);

    for (let y = 10; y <= 13; y++) wallTiles.add(`7,${y}`);
    for (let y = 10; y <= 13; y++) wallTiles.add(`8,${y}`);

    for (let x = 1; x <= 6; x++) wallTiles.add(`${x},13`);
    for (let x = 9; x <= 13; x++) wallTiles.add(`${x},13`);
  }

  if (layout === "SPIRAL") {
    for (let x = 2; x <= 12; x++) wallTiles.add(`${x},2`);
    for (let y = 2; y <= 11; y++) wallTiles.add(`12,${y}`);
    for (let x = 3; x <= 12; x++) wallTiles.add(`${x},11`);
    for (let y = 3; y <= 11; y++) wallTiles.add(`3,${y}`);
    for (let x = 3; x <= 10; x++) wallTiles.add(`${x},4`);
    for (let y = 4; y <= 10; y++) wallTiles.add(`10,${y}`);
    for (let x = 4; x <= 10; x++) wallTiles.add(`${x},10`);
    for (let y = 4; y <= 8; y++) wallTiles.add(`4,${y}`);
    for (let x = 4; x <= 8; x++) wallTiles.add(`${x},6`);

    wallTiles.delete(`7,2`);
    wallTiles.delete(`12,6`);
    wallTiles.delete(`6,11`);
    wallTiles.delete(`3,9`);
  }

  if (layout === "MAZE") {
    for (let x = 1; x <= 4; x++) wallTiles.add(`${x},2`);
    for (let x = 7; x <= 10; x++) wallTiles.add(`${x},2`);
    for (let x = 12; x <= 13; x++) wallTiles.add(`${x},2`);

    for (let y = 2; y <= 4; y++) wallTiles.add(`4,${y}`);
    for (let y = 2; y <= 5; y++) wallTiles.add(`10,${y}`);

    for (let x = 1; x <= 2; x++) wallTiles.add(`${x},4`);
    for (let x = 5; x <= 8; x++) wallTiles.add(`${x},4`);
    for (let x = 11; x <= 13; x++) wallTiles.add(`${x},4`);

    for (let y = 4; y <= 7; y++) wallTiles.add(`2,${y}`);
    for (let y = 5; y <= 7; y++) wallTiles.add(`8,${y}`);

    for (let x = 2; x <= 5; x++) wallTiles.add(`${x},7`);
    for (let x = 9; x <= 13; x++) wallTiles.add(`${x},7`);

    for (let y = 7; y <= 10; y++) wallTiles.add(`5,${y}`);
    for (let y = 7; y <= 9; y++) wallTiles.add(`11,${y}`);

    for (let x = 1; x <= 3; x++) wallTiles.add(`${x},10`);
    for (let x = 6; x <= 9; x++) wallTiles.add(`${x},10`);
    for (let x = 12; x <= 13; x++) wallTiles.add(`${x},10`);

    for (let y = 10; y <= 13; y++) wallTiles.add(`3,${y}`);
    for (let y = 9; y <= 13; y++) wallTiles.add(`9,${y}`);

    for (let x = 3; x <= 6; x++) wallTiles.add(`${x},13`);
    for (let x = 10; x <= 13; x++) wallTiles.add(`${x},13`);
  }

  if (layout === "FIGURE8") {
    for (let x = 2; x <= 6; x++) wallTiles.add(`${x},3`);
    for (let x = 2; x <= 6; x++) wallTiles.add(`${x},11`);
    for (let y = 3; y <= 11; y++) wallTiles.add(`2,${y}`);
    for (let y = 3; y <= 11; y++) wallTiles.add(`6,${y}`);

    for (let x = 8; x <= 12; x++) wallTiles.add(`${x},3`);
    for (let x = 8; x <= 12; x++) wallTiles.add(`${x},11`);
    for (let y = 3; y <= 11; y++) wallTiles.add(`8,${y}`);
    for (let y = 3; y <= 11; y++) wallTiles.add(`12,${y}`);

    const figure8Gaps = [
      "6,6", "6,7", "6,8",
      "8,6", "8,7", "8,8",
      "4,3", "5,3", "9,3", "10,3",
      "4,11", "5,11", "9,11", "10,11",
    ];

    for (const gap of figure8Gaps) {
      wallTiles.delete(gap);
    }
  }

  if (layout === "CHAMBERS") {
    for (let y = 1; y <= 6; y++) wallTiles.add(`6,${y}`);
    wallTiles.delete(`6,4`);
    for (let x = 1; x <= 6; x++) wallTiles.add(`${x},6`);
    wallTiles.delete(`4,6`);

    for (let y = 1; y <= 6; y++) wallTiles.add(`8,${y}`);
    wallTiles.delete(`8,4`);
    for (let x = 8; x <= 14; x++) wallTiles.add(`${x},6`);
    wallTiles.delete(`10,6`);

    for (let x = 1; x <= 6; x++) wallTiles.add(`${x},8`);
    wallTiles.delete(`4,8`);
    for (let y = 8; y <= 14; y++) wallTiles.add(`6,${y}`);
    wallTiles.delete(`6,11`);

    for (let x = 8; x <= 14; x++) wallTiles.add(`${x},8`);
    wallTiles.delete(`10,8`);
    for (let y = 8; y <= 14; y++) wallTiles.add(`8,${y}`);
    wallTiles.delete(`8,11`);
  }

  if (layout === "GAUNTLET") {
    for (let x = 1; x <= 10; x++) wallTiles.add(`${x},4`);
    for (let x = 4; x <= 13; x++) wallTiles.add(`${x},7`);
    for (let x = 1; x <= 10; x++) wallTiles.add(`${x},10`);
  }

  if (layout === "WEB") {
    for (let x = 1; x <= 3; x++) wallTiles.add(`${x},1`);
    for (let y = 1; y <= 4; y++) wallTiles.add(`3,${y}`);
    for (let x = 3; x <= 6; x++) wallTiles.add(`${x},4`);
    for (let y = 4; y <= 6; y++) wallTiles.add(`6,${y}`);
    for (let x = 6; x <= 9; x++) wallTiles.add(`${x},2`);
    for (let y = 2; y <= 5; y++) wallTiles.add(`9,${y}`);
    for (let x = 9; x <= 12; x++) wallTiles.add(`${x},4`);
    for (let y = 4; y <= 7; y++) wallTiles.add(`12,${y}`);
    for (let x = 11; x <= 13; x++) wallTiles.add(`${x},7`);
    for (let y = 1; y <= 3; y++) wallTiles.add(`13,${y}`);
    for (let x = 1; x <= 4; x++) wallTiles.add(`${x},8`);
    for (let y = 8; y <= 11; y++) wallTiles.add(`4,${y}`);
    for (let x = 4; x <= 7; x++) wallTiles.add(`${x},11`);
    for (let y = 9; y <= 12; y++) wallTiles.add(`7,${y}`);
    for (let x = 7; x <= 10; x++) wallTiles.add(`${x},13`);
    for (let y = 11; y <= 13; y++) wallTiles.add(`10,${y}`);
    for (let x = 10; x <= 13; x++) wallTiles.add(`${x},11`);
    for (let y = 8; y <= 11; y++) wallTiles.add(`13,${y}`);
    for (let x = 2; x <= 4; x++) wallTiles.add(`${x},6`);
    for (let y = 5; y <= 8; y++) wallTiles.add(`2,${y}`);
    for (let x = 11; x <= 13; x++) wallTiles.add(`${x},9`);
    for (let y = 6; y <= 9; y++) wallTiles.add(`11,${y}`);

  }

  if (layout === "NIGHTMARE") {
    for (let x = 1; x <= 4; x++) wallTiles.add(`${x},1`);
    for (let x = 6; x <= 9; x++) wallTiles.add(`${x},1`);
    for (let x = 11; x <= 13; x++) wallTiles.add(`${x},1`);

    for (let y = 1; y <= 3; y++) wallTiles.add(`4,${y}`);
    for (let y = 1; y <= 3; y++) wallTiles.add(`9,${y}`);

    for (let x = 1; x <= 2; x++) wallTiles.add(`${x},3`);
    for (let x = 4; x <= 7; x++) wallTiles.add(`${x},3`);
    for (let x = 9; x <= 11; x++) wallTiles.add(`${x},3`);

    for (let y = 3; y <= 5; y++) wallTiles.add(`2,${y}`);
    for (let y = 3; y <= 5; y++) wallTiles.add(`7,${y}`);
    for (let y = 3; y <= 5; y++) wallTiles.add(`11,${y}`);

    for (let x = 2; x <= 4; x++) wallTiles.add(`${x},5`);
    for (let x = 7; x <= 9; x++) wallTiles.add(`${x},5`);
    for (let x = 11; x <= 13; x++) wallTiles.add(`${x},5`);

    for (let y = 5; y <= 7; y++) wallTiles.add(`4,${y}`);
    for (let y = 5; y <= 7; y++) wallTiles.add(`9,${y}`);
    for (let y = 5; y <= 7; y++) wallTiles.add(`13,${y}`);

    for (let x = 1; x <= 2; x++) wallTiles.add(`${x},7`);
    for (let x = 4; x <= 6; x++) wallTiles.add(`${x},7`);
    for (let x = 9; x <= 11; x++) wallTiles.add(`${x},7`);

    for (let y = 7; y <= 9; y++) wallTiles.add(`2,${y}`);
    for (let y = 7; y <= 9; y++) wallTiles.add(`6,${y}`);
    for (let y = 7; y <= 9; y++) wallTiles.add(`11,${y}`);

    for (let x = 2; x <= 4; x++) wallTiles.add(`${x},9`);
    for (let x = 6; x <= 8; x++) wallTiles.add(`${x},9`);
    for (let x = 11; x <= 13; x++) wallTiles.add(`${x},9`);

    for (let y = 9; y <= 11; y++) wallTiles.add(`4,${y}`);
    for (let y = 9; y <= 11; y++) wallTiles.add(`8,${y}`);
    for (let y = 9; y <= 11; y++) wallTiles.add(`13,${y}`);

    for (let x = 1; x <= 3; x++) wallTiles.add(`${x},11`);
    for (let x = 5; x <= 7; x++) wallTiles.add(`${x},11`);
    for (let x = 9; x <= 11; x++) wallTiles.add(`${x},11`);

    for (let y = 11; y <= 13; y++) wallTiles.add(`3,${y}`);
    for (let y = 11; y <= 13; y++) wallTiles.add(`7,${y}`);
    for (let y = 11; y <= 13; y++) wallTiles.add(`11,${y}`);

    for (let x = 3; x <= 5; x++) wallTiles.add(`${x},13`);
    for (let x = 7; x <= 9; x++) wallTiles.add(`${x},13`);
    for (let x = 11; x <= 13; x++) wallTiles.add(`${x},13`);
  }

  // Hard spawn safety rule: no walls within 2 tiles of center spawn (7,7)
  for (let x = 0; x < GRID_SIZE; x++) {
    for (let y = 0; y < GRID_SIZE; y++) {
      if (Math.abs(x - CENTER) <= 2 && Math.abs(y - CENTER) <= 2) {
        wallTiles.delete(`${x},${y}`);
      }
    }
  }

  return wallTiles;
};

const buildBossCrossArenaWallTiles = (): Set<string> => {
  const wallTiles = new Set<string>();
  const openTiles = new Set<string>();

  const markOpenRect = (xStart: number, xEnd: number, yStart: number, yEnd: number) => {
    for (let x = xStart; x <= xEnd; x++) {
      for (let y = yStart; y <= yEnd; y++) {
        openTiles.add(`${x},${y}`);
      }
    }
  };

  // Center zone.
  markOpenRect(5, 9, 5, 9);
  // Top and bottom corridor arms.
  markOpenRect(6, 8, 1, 5);
  markOpenRect(6, 8, 9, 13);
  // Left and right corridor arms.
  markOpenRect(1, 5, 6, 8);
  markOpenRect(9, 13, 6, 8);
  openTiles.add("7,7");

  for (let x = 1; x <= 13; x++) {
    for (let y = 1; y <= 13; y++) {
      const key = `${x},${y}`;
      if (!openTiles.has(key)) {
        wallTiles.add(key);
      }
    }
  }

  return wallTiles;
};

const getBossArenaSpawnTile = (): Position => {
  const walls = buildBossCrossArenaWallTiles();
  const candidates: Position[] = [
    { x: 7, y: 11 },
    { x: 7, y: 10 },
    { x: 7, y: 12 },
    { x: 11, y: 7 },
    { x: 3, y: 7 },
  ];

  const canMoveAtLeastTwoDirections = (tile: Position) => {
    const dirs: MoveDir[] = [
      { dx: 1, dy: 0 },
      { dx: -1, dy: 0 },
      { dx: 0, dy: 1 },
      { dx: 0, dy: -1 },
    ];
    let openCount = 0;
    for (const dir of dirs) {
      const nx = tile.x + dir.dx;
      const ny = tile.y + dir.dy;
      if (nx < 0 || nx >= GRID_SIZE || ny < 0 || ny >= GRID_SIZE) continue;
      if (!walls.has(`${nx},${ny}`)) {
        openCount += 1;
      }
    }
    return openCount >= 2;
  };

  for (const candidate of candidates) {
    if (walls.has(`${candidate.x},${candidate.y}`)) continue;
    if (canMoveAtLeastTwoDirections(candidate)) return candidate;
  }

  for (let y = 1; y <= 13; y++) {
    for (let x = 1; x <= 13; x++) {
      const tile = { x, y };
      if (walls.has(`${x},${y}`)) continue;
      if (canMoveAtLeastTwoDirections(tile)) return tile;
    }
  }

  return { x: 7, y: 11 };
};

interface Position {
  x: number;
  y: number;
}

interface MoveRecord {
  pos: Position;
  time: number;
}

interface MoveDir {
  dx: number;
  dy: number;
}

interface Bullet {
  id: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  source: "PLAYER" | "GHOST" | "BOSS";
}

type PowerUpType = "BOMB" | "FREEZE" | "GRID_EXPAND" | "AMMO_RECHARGE" | "SHIELD_RECHARGE";

interface ActivePowerUp {
  type: PowerUpType;
  position: Position;
  spawnedAt: number;
}

const CARDINAL_DIRECTIONS: MoveDir[] = [
  { dx: 0, dy: -1 },
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
];

const manhattanDistance = (a: Position, b: Position): number => {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
};

const buildDistanceMapFromTarget = ({
  target,
  minCoord,
  maxCoord,
  wallTiles,
  blockedTiles,
}: {
  target: Position;
  minCoord: number;
  maxCoord: number;
  wallTiles: Set<string>;
  blockedTiles: Set<string>;
}): Map<string, number> => {
  const keyFor = (x: number, y: number) => `${x},${y}`;
  const inBounds = (x: number, y: number) => x >= minCoord && x < maxCoord && y >= minCoord && y < maxCoord;
  const canOccupy = (x: number, y: number) => {
    if (!inBounds(x, y)) return false;
    const key = keyFor(x, y);
    if (wallTiles.has(key)) return false;
    if (blockedTiles.has(key)) return false;
    return true;
  };

  if (!canOccupy(target.x, target.y)) {
    return new Map<string, number>();
  }

  const distanceMap = new Map<string, number>();
  const queue: Position[] = [{ x: target.x, y: target.y }];
  let cursor = 0;
  distanceMap.set(keyFor(target.x, target.y), 0);

  while (cursor < queue.length) {
    const current = queue[cursor++];
    const currentDistance = distanceMap.get(keyFor(current.x, current.y)) ?? 0;

    for (const dir of CARDINAL_DIRECTIONS) {
      const nx = current.x + dir.dx;
      const ny = current.y + dir.dy;
      if (!canOccupy(nx, ny)) continue;
      const nextKey = keyFor(nx, ny);
      if (distanceMap.has(nextKey)) continue;
      distanceMap.set(nextKey, currentDistance + 1);
      queue.push({ x: nx, y: ny });
    }
  }

  return distanceMap;
};

const chooseGhostDirection = ({
  currentPos,
  targetPos,
  lastMove,
  minCoord,
  maxCoord,
  wallTiles,
  blockedTiles,
  forceAlternativeDirection,
}: {
  currentPos: Position;
  targetPos: Position;
  lastMove: MoveDir;
  minCoord: number;
  maxCoord: number;
  wallTiles: Set<string>;
  blockedTiles: Set<string>;
  forceAlternativeDirection: boolean;
}): MoveDir | null => {
  const keyFor = (x: number, y: number) => `${x},${y}`;
  const inBounds = (x: number, y: number) => x >= minCoord && x < maxCoord && y >= minCoord && y < maxCoord;
  const reverseDir = { dx: -lastMove.dx, dy: -lastMove.dy };

  const walkableBlockedTiles = new Set(blockedTiles);
  walkableBlockedTiles.delete(keyFor(targetPos.x, targetPos.y));

  const distanceMap = buildDistanceMapFromTarget({
    target: targetPos,
    minCoord,
    maxCoord,
    wallTiles,
    blockedTiles: walkableBlockedTiles,
  });

  const candidates = CARDINAL_DIRECTIONS
    .map((dir) => {
      const nx = currentPos.x + dir.dx;
      const ny = currentPos.y + dir.dy;
      const key = keyFor(nx, ny);
      if (!inBounds(nx, ny)) return null;
      if (wallTiles.has(key)) return null;
      if (blockedTiles.has(key)) return null;
      return {
        dir,
        pathDistance: distanceMap.get(key) ?? Number.POSITIVE_INFINITY,
        directDistance: manhattanDistance({ x: nx, y: ny }, targetPos),
        reversePenalty: dir.dx === reverseDir.dx && dir.dy === reverseDir.dy ? 1 : 0,
      };
    })
    .filter((candidate): candidate is { dir: MoveDir; pathDistance: number; directDistance: number; reversePenalty: number } => candidate !== null);

  if (candidates.length === 0) return null;

  const sorted = [...candidates].sort((a, b) => {
    if (a.pathDistance !== b.pathDistance) return a.pathDistance - b.pathDistance;
    if (a.reversePenalty !== b.reversePenalty) return a.reversePenalty - b.reversePenalty;
    return a.directDistance - b.directDistance;
  });

  const primary = sorted[0];
  if (forceAlternativeDirection) {
    const alternative = sorted.find(
      (candidate) => candidate.dir.dx !== primary.dir.dx || candidate.dir.dy !== primary.dir.dy,
    );
    if (alternative) return alternative.dir;
  }

  return primary.dir;
};

interface BombExplosion {
  center: Position;
}

type TutorialStep =
  | "MOVEMENT"
  | "SHOOTING"
  | "SHIELD"
  | "BOMB"
  | "FREEZE"
  | "GRID_EXPAND"
  | "GHOSTS"
  | "WALLS"
  | "CONTINUES"
  | "READY";

const TUTORIAL_STEPS: TutorialStep[] = [
  "MOVEMENT",
  "SHOOTING",
  "SHIELD",
  "BOMB",
  "FREEZE",
  "GRID_EXPAND",
  "GHOSTS",
  "WALLS",
  "CONTINUES",
  "READY",
];

// Game wrapper uses key to force full remount on restart (resets all ghosts and timers)

const Game = () => {
  const location = useLocation();
  const [gameKey, setGameKey] = useState(0);
  const locationState = (location.state as { newGameSeed?: number; startTutorial?: boolean } | null | undefined) ?? null;
  const newGameSeed =
    locationState?.newGameSeed ?? 0;
  const shouldStartTutorial = Boolean(locationState?.startTutorial) && gameKey === 0;

  return (
    <GameErrorBoundary onReset={() => setGameKey((k) => k + 1)}>
      <GameBoard
        key={`${gameKey}-${newGameSeed}`}
        onRestart={() => setGameKey((k) => k + 1)}
        startWithTutorial={shouldStartTutorial}
      />
    </GameErrorBoundary>
  );
};

const GameBoard = ({ onRestart, startWithTutorial }: { onRestart: () => void; startWithTutorial: boolean }) => {
  const navigate = useNavigate();
  const [playerPos, setPlayerPos] = useState<Position>({ x: CENTER, y: CENTER });
  const [score, setScore] = useState(0);
  const [bestScore, setBestScore] = useState(() => {
    const saved = localStorage.getItem("echo-dodge-best");
    return saved ? parseInt(saved, 10) : 0;
  });
  const [gameOver, setGameOver] = useState(false);
  const [continuesLeft, setContinuesLeft] = useState(MAX_CONTINUES);
  const [isContinueScreen, setIsContinueScreen] = useState(false);
  const [continueCountdown, setContinueCountdown] = useState(CONTINUE_COUNTDOWN_START);
  const [showTagEntry, setShowTagEntry] = useState(false);
  const [tagInput, setTagInput] = useState("");
  const [pendingLeaderboardRun, setPendingLeaderboardRun] = useState<{ score: number; wave: number } | null>(null);
  const [particlesEnabled] = useState(() => getStoredBoolean(SETTINGS_KEYS.particlesEnabled, true));
  const [scanlineEnabled] = useState(() => getStoredBoolean(SETTINGS_KEYS.scanlineEnabled, true));
  const [isPaused, setIsPaused] = useState(false);
  const [pauseMenuIndex, setPauseMenuIndex] = useState(0);
  const [continueMenuIndex, setContinueMenuIndex] = useState(0);
  const [gameOverMenuIndex, setGameOverMenuIndex] = useState(0);
  const [tutorialSkipMenuIndex, setTutorialSkipMenuIndex] = useState(0);
  const [isCountdown, setIsCountdown] = useState(false);
  const [countdownValue, setCountdownValue] = useState<3 | 2 | 1 | "GO" | null>(null);
  const [ghostPositions, setGhostPositions] = useState<Position[]>([]);
  const [waitingForFirstMove, setWaitingForFirstMove] = useState(true);
  const [tutorialActive, setTutorialActive] = useState(startWithTutorial);
  const [tutorialStepIndex, setTutorialStepIndex] = useState(startWithTutorial ? 0 : -1);
  const [tutorialMovedDirs, setTutorialMovedDirs] = useState({ up: false, down: false, left: false, right: false });
  const [tutorialDemoGhosts, setTutorialDemoGhosts] = useState<Position[]>([]);
  const [tutorialWallBullet, setTutorialWallBullet] = useState<Position | null>(null);
  const [tutorialWallHitFlash, setTutorialWallHitFlash] = useState(false);
  const [tutorialReadyCountdown, setTutorialReadyCountdown] = useState<3 | 2 | 1 | null>(null);
  const [tutorialReadyGo, setTutorialReadyGo] = useState(false);
  const [bossActive, setBossActive] = useState(false);
  const [bossHp, setBossHp] = useState(BOSS_MAX_HP);
  const [bossPos, setBossPos] = useState<Position>({ x: 7, y: 7 });
  const [bossCharging, setBossCharging] = useState(false);
  const [bossCoreShiftOffset, setBossCoreShiftOffset] = useState<MoveDir | null>(null);
  const [showCoreShiftWarning, setShowCoreShiftWarning] = useState(false);
  const [bossDestroyedWallTiles, setBossDestroyedWallTiles] = useState<string[]>([]);
  const [bossWallFlashTile, setBossWallFlashTile] = useState<Position | null>(null);
  const [bossDefeated, setBossDefeated] = useState(false);
  const [bossOneDefeated, setBossOneDefeated] = useState(false);
  const [bossArenaTransitionActive, setBossArenaTransitionActive] = useState(false);
  const [showingBossAnnouncement, setShowingBossAnnouncement] = useState(false);
  const [showBossDefeated, setShowBossDefeated] = useState(false);
  const [bossDefeatFreeze, setBossDefeatFreeze] = useState(false);
  const [currentWave, setCurrentWave] = useState(1);
  const [bestWave, setBestWave] = useState(() => {
    const saved = localStorage.getItem("echo-dodge-best-wave");
    return saved ? parseInt(saved, 10) : 1;
  });
  const [playerSkin] = useState(() => localStorage.getItem(PLAYER_SKIN_KEY) ?? "CYBER");
  const [ghostSkin] = useState(() => localStorage.getItem(GHOST_SKIN_KEY) ?? "CLASSIC");
  const [gridTheme] = useState(() => localStorage.getItem(GRID_THEME_KEY) ?? "CLASSIC");
  const [glitchColor, setGlitchColor] = useState("hsl(180 100% 50%)");
  const [showingWaveAnnouncement, setShowingWaveAnnouncement] = useState(false);
  const [waveAnnouncementWaveNumber, setWaveAnnouncementWaveNumber] = useState<number | null>(null);
  const [showingWaveCompleteAnnouncement, setShowingWaveCompleteAnnouncement] = useState(false);
  const [completedWaveNumber, setCompletedWaveNumber] = useState<number | null>(null);
  const [isWaveClearPhase, setIsWaveClearPhase] = useState(false);
  const [playableGridSize, setPlayableGridSize] = useState(15);
  const [activePowerUps, setActivePowerUps] = useState<ActivePowerUp[]>([]);
  const [powerUpNowMs, setPowerUpNowMs] = useState(() => Date.now());
  const [isFreezeActive, setIsFreezeActive] = useState(false);
  const [isPlayerFrozen, setIsPlayerFrozen] = useState(false);
  const [bombFlashActive, setBombFlashActive] = useState(false);
  const [isBombAiming, setIsBombAiming] = useState(false);
  const [bombCrosshair, setBombCrosshair] = useState<Position | null>(null);
  const [bombExplosion, setBombExplosion] = useState<BombExplosion | null>(null);
  const [isShieldActive, setIsShieldActive] = useState(false);
  const [shieldCharges, setShieldCharges] = useState(3);
  const [shieldCooldownTime, setShieldCooldownTime] = useState(0);
  const [shieldFlashColor, setShieldFlashColor] = useState("cyan");
  const [bulletCount, setBulletCount] = useState(30);
  const [isReloading, setIsReloading] = useState(false);
  const [reloadTimeLeft, setReloadTimeLeft] = useState(0);
  const [bullets, setBullets] = useState<Bullet[]>([]);
  const [lastPlayerDirection, setLastPlayerDirection] = useState<MoveDir>({ dx: 1, dy: 0 });
  const wallTiles = useMemo(() => {
    if (bossActive || bossArenaTransitionActive) {
      const baseBossWalls = buildBossCrossArenaWallTiles();
      for (const key of bossDestroyedWallTiles) {
        baseBossWalls.delete(key);
      }
      return baseBossWalls;
    }
    return buildWaveWallTiles(currentWave);
  }, [bossActive, bossArenaTransitionActive, bossDestroyedWallTiles, currentWave]);
  const tutorialStep = tutorialStepIndex >= 0 ? TUTORIAL_STEPS[tutorialStepIndex] : null;

  const findNearestOpenTile = useCallback(
    (start: Position, wave: number, playableSizeOverride?: number): Position => {
      const waveWalls = bossActiveRef.current
        ? buildBossCrossArenaWallTiles()
        : buildWaveWallTiles(wave);
      const gridSize = playableSizeOverride ?? getWaveConfig(wave).playableGridSize;
      const offset = Math.floor((GRID_SIZE - gridSize) / 2);
      const maxCoord = offset + gridSize;

      const inBounds = (x: number, y: number) =>
        x >= offset && x < maxCoord && y >= offset && y < maxCoord;
      const isOpen = (x: number, y: number) => !waveWalls.has(`${x},${y}`);

      if (inBounds(start.x, start.y) && isOpen(start.x, start.y)) {
        return start;
      }

      const maxDistance = GRID_SIZE * 2;
      for (let distance = 0; distance <= maxDistance; distance++) {
        for (let dx = -distance; dx <= distance; dx++) {
          const dyAbs = distance - Math.abs(dx);
          const candidates: Position[] =
            dyAbs === 0
              ? [{ x: start.x + dx, y: start.y }]
              : [
                  { x: start.x + dx, y: start.y - dyAbs },
                  { x: start.x + dx, y: start.y + dyAbs },
                ];

          for (const candidate of candidates) {
            if (!inBounds(candidate.x, candidate.y)) continue;
            if (!isOpen(candidate.x, candidate.y)) continue;
            return candidate;
          }
        }
      }

      for (let y = offset; y < maxCoord; y++) {
        for (let x = offset; x < maxCoord; x++) {
          if (isOpen(x, y)) return { x, y };
        }
      }

      return { x: CENTER, y: CENTER };
    },
    [],
  );

  const getBossCoreTiles = useCallback((pos: Position) => {
    return [
      { x: pos.x, y: pos.y },
      { x: pos.x + 1, y: pos.y },
      { x: pos.x, y: pos.y + 1 },
      { x: pos.x + 1, y: pos.y + 1 },
    ];
  }, []);

  const applyBossDamage = useCallback((damage: number) => {
    if (!bossActiveRef.current) return;
    setBossHp((prev) => {
      const next = Math.max(0, prev - damage);
      bossHpRef.current = next;
      return next;
    });
  }, []);

  const queueBossWallDestruction = useCallback((wallKey: string) => {
    if (!bossActiveRef.current) return;
    if (bossDestroyedWallTilesRef.current.size >= BOSS_MAX_WALL_DESTRUCTION) return;
    if (BOSS_PROTECTED_WALL_KEYS.has(wallKey)) return;
    if (bossDestroyedWallTilesRef.current.has(wallKey)) return;
    if (bossPendingWallDestroyKeysRef.current.has(wallKey)) return;

    const [xStr, yStr] = wallKey.split(",");
    const x = Number(xStr);
    const y = Number(yStr);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;

    bossPendingWallDestroyKeysRef.current.add(wallKey);
    setBossWallFlashTile({ x, y });

    const timeoutId = window.setTimeout(() => {
      setBossDestroyedWallTiles((current) => {
        if (current.includes(wallKey)) return current;
        if (current.length >= BOSS_MAX_WALL_DESTRUCTION) return current;
        return [...current, wallKey];
      });
      bossPendingWallDestroyKeysRef.current.delete(wallKey);
      setBossWallFlashTile((tile) => (tile && tile.x === x && tile.y === y ? null : tile));
      bossWallDestroyApplyTimeoutRef.current = bossWallDestroyApplyTimeoutRef.current.filter((id) => id !== timeoutId);
    }, BOSS_WALL_DESTROY_WARNING_MS);

    bossWallDestroyApplyTimeoutRef.current.push(timeoutId);
  }, []);

  const clearWaveGhostState = useCallback(() => {
    ghostIntervals.current.forEach((id) => clearInterval(id));
    ghostShootIntervalsRef.current.forEach((id) => clearInterval(id));
    ghostIntervals.current = [];
    ghostShootIntervalsRef.current = [];
    ghostCount.current = 0;
    ghostSpawnTimes.current = [];
    ghostSpawnPositions.current = [];
    ghostMoveHistories.current = [];
    ghostMoveCursors.current = [];
    ghostLastMoveDirections.current = [];
    ghostAmmoEndTimesRef.current = [];
    ghostShieldEndTimesRef.current = [];
    ghostLastShotTimesRef.current = [];
    ghostIdsRef.current = [];
    ghostLastMoveAtRef.current = [];
    ghostMovesWithoutPlayerProgressRef.current = [];
    ghostLastPlayerDistancesRef.current = [];
    setGhostPositions([]);
  }, []);

  const startBossFight = useCallback(() => {
    clearWaveGhostState();
    if (spawnTimeoutRef.current) clearTimeout(spawnTimeoutRef.current);
    if (pendingSpawnRef.current.timeoutId) clearTimeout(pendingSpawnRef.current.timeoutId);

    setIsWaveClearPhase(false);
    waveClearPhaseRef.current = false;
    waveClearAdvanceQueuedRef.current = false;
    if (waveClearDelayTimeoutRef.current) {
      clearTimeout(waveClearDelayTimeoutRef.current);
      waveClearDelayTimeoutRef.current = null;
    }
    setShowingWaveAnnouncement(false);
    showingWaveAnnouncementRef.current = false;
    setShowingWaveCompleteAnnouncement(false);
    showingWaveCompleteAnnouncementRef.current = false;
    setBossArenaTransitionActive(false);
    bossArenaTransitionActiveRef.current = false;
    setPlayableGridSize(15);
    playableGridSizeRef.current = 15;

    setBossActive(true);
    bossActiveRef.current = true;
    bossDefeatHandledRef.current = false;
    setBossHp(BOSS_MAX_HP);
    bossHpRef.current = BOSS_MAX_HP;
    setBossPos({ x: 7, y: 7 });
    bossPosRef.current = { x: 7, y: 7 };
    setBossCharging(false);
    bossChargingRef.current = false;
    setBossCoreShiftOffset(null);
    bossCoreShiftOffsetRef.current = null;
    setShowCoreShiftWarning(false);
    setBossDestroyedWallTiles([]);
    bossDestroyedWallTilesRef.current = new Set();
    setBossWallFlashTile(null);
    bossBulletTickCounterRef.current = 0;
    bossMoveCountRef.current = 0;
    if (bossMoveIntervalRef.current) clearInterval(bossMoveIntervalRef.current);
    if (bossChargeCycleTimeoutRef.current) clearTimeout(bossChargeCycleTimeoutRef.current);
    if (bossChargeTimeoutRef.current) clearTimeout(bossChargeTimeoutRef.current);
    if (bossCoreShiftIntervalRef.current) clearInterval(bossCoreShiftIntervalRef.current);
    if (bossCoreShiftEndTimeoutRef.current) clearTimeout(bossCoreShiftEndTimeoutRef.current);
    if (bossCoreShiftWarningTimeoutRef.current) clearTimeout(bossCoreShiftWarningTimeoutRef.current);
    bossWallDestroyApplyTimeoutRef.current.forEach((id) => clearTimeout(id));
    bossWallDestroyApplyTimeoutRef.current = [];
    bossPendingWallDestroyKeysRef.current.clear();
    if (bossMinionIntervalRef.current) clearInterval(bossMinionIntervalRef.current);

    const safeBossSpawn = getBossArenaSpawnTile();
    setPlayerPos(safeBossSpawn);
    currentPlayerPosRef.current = safeBossSpawn;
    moveHistory.current.push({
      pos: safeBossSpawn,
      time: Date.now() - gameStartTime.current,
    });
  }, [clearWaveGhostState]);

  const completeBossFight = useCallback(() => {
    if (!bossActiveRef.current) return;
    if (bossDefeatHandledRef.current) return;
    bossDefeatHandledRef.current = true;
    // Step 1: immediately freeze gameplay with a dedicated boss-defeat flag.
    setBossDefeatFreeze(true);
    bossDefeatFreezeRef.current = true;
    countdownTimeoutsRef.current.forEach((id) => clearTimeout(id));
    countdownTimeoutsRef.current = [];
    setBossCharging(false);
    bossChargingRef.current = false;
    setBossCoreShiftOffset(null);
    bossCoreShiftOffsetRef.current = null;
    setShowCoreShiftWarning(false);
    setBossDestroyedWallTiles([]);
    bossDestroyedWallTilesRef.current = new Set();
    setBossWallFlashTile(null);
    bossBulletTickCounterRef.current = 0;
    if (bossMoveIntervalRef.current) clearInterval(bossMoveIntervalRef.current);
    if (bossChargeCycleTimeoutRef.current) clearTimeout(bossChargeCycleTimeoutRef.current);
    if (bossChargeTimeoutRef.current) clearTimeout(bossChargeTimeoutRef.current);
    if (bossCoreShiftIntervalRef.current) clearInterval(bossCoreShiftIntervalRef.current);
    if (bossCoreShiftEndTimeoutRef.current) clearTimeout(bossCoreShiftEndTimeoutRef.current);
    if (bossCoreShiftWarningTimeoutRef.current) clearTimeout(bossCoreShiftWarningTimeoutRef.current);
    bossWallDestroyApplyTimeoutRef.current.forEach((id) => clearTimeout(id));
    bossWallDestroyApplyTimeoutRef.current = [];
    bossPendingWallDestroyKeysRef.current.clear();
    if (bossMinionIntervalRef.current) clearInterval(bossMinionIntervalRef.current);
    if (bossAnnouncementTimeoutRef.current) clearTimeout(bossAnnouncementTimeoutRef.current);
    if (waveAnnounceTimeoutRef.current) clearTimeout(waveAnnounceTimeoutRef.current);
    if (waveCompleteTimeoutRef.current) clearTimeout(waveCompleteTimeoutRef.current);
    if (waveClearDelayTimeoutRef.current) clearTimeout(waveClearDelayTimeoutRef.current);
    if (waveTimerIntervalRef.current) clearInterval(waveTimerIntervalRef.current);
    if (spawnTimeoutRef.current) clearTimeout(spawnTimeoutRef.current);
    if (pendingSpawnRef.current.timeoutId) clearTimeout(pendingSpawnRef.current.timeoutId);
    if (freezeTimeoutRef.current) clearTimeout(freezeTimeoutRef.current);
    if (playerFreezeTimeoutRef.current) clearTimeout(playerFreezeTimeoutRef.current);
    if (bombFlashTimeoutRef.current) clearTimeout(bombFlashTimeoutRef.current);
    if (bombExplosionTimeoutRef.current) clearTimeout(bombExplosionTimeoutRef.current);
    if (powerUpExpireTimeoutRef.current) clearTimeout(powerUpExpireTimeoutRef.current);
    if (powerUpClockIntervalRef.current) clearInterval(powerUpClockIntervalRef.current);
    ghostIntervals.current.forEach((id) => clearInterval(id));
    ghostShootIntervalsRef.current.forEach((id) => clearInterval(id));
    ghostIntervals.current = [];
    ghostShootIntervalsRef.current = [];
    setBullets([]);

    setBossDefeated(true);
    bossDefeatedRef.current = true;
    setBossOneDefeated(true);
    bossOneDefeatedRef.current = true;
    setBossArenaTransitionActive(false);
    bossArenaTransitionActiveRef.current = false;
    setShowingWaveAnnouncement(false);
    showingWaveAnnouncementRef.current = false;
    setShowingWaveCompleteAnnouncement(false);
    showingWaveCompleteAnnouncementRef.current = false;
    setShowingBossAnnouncement(false);
    showingBossAnnouncementRef.current = false;
    setWaveAnnouncementWaveNumber(null);
    setShowBossDefeated(true);
    showBossDefeatedRef.current = true;

    bossDefeatTimeoutsRef.current.forEach((id) => clearTimeout(id));
    const t = window.setTimeout(() => {
      setShowBossDefeated(false);
      showBossDefeatedRef.current = false;

      const nextWave = 6;
      setCurrentWave(nextWave);
      currentWaveRef.current = nextWave;
      clearWaveGhostState();
      setBossActive(false);
      bossActiveRef.current = false;
      setBossCharging(false);
      bossChargingRef.current = false;
      setBossCoreShiftOffset(null);
      bossCoreShiftOffsetRef.current = null;
      setShowCoreShiftWarning(false);
      setBossDestroyedWallTiles([]);
      bossDestroyedWallTilesRef.current = new Set();
      setBossWallFlashTile(null);
      setBossPos({ x: 7, y: 7 });
      bossPosRef.current = { x: 7, y: 7 };

      const targetGridSize = getWaveConfig(nextWave).playableGridSize;
      setPlayableGridSize(targetGridSize);
      playableGridSizeRef.current = targetGridSize;
      waveStartTimeRef.current = Date.now();
      ghostCount.current = 0;
      setGhostPositions([]);

      const safeWaveStartPos = findNearestOpenTile(
        { x: CENTER, y: CENTER },
        nextWave,
        targetGridSize,
      );
      setPlayerPos(safeWaveStartPos);
      currentPlayerPosRef.current = safeWaveStartPos;
      moveHistory.current.push({
        pos: safeWaveStartPos,
        time: Date.now() - gameStartTime.current,
      });

      setBullets([]);
      setActivePowerUps([]);
      setIsFreezeActive(false);
      setIsPlayerFrozen(false);
      setBombFlashActive(false);
      setIsBombAiming(false);
      setBombCrosshair(null);
      setBombExplosion(null);
      bombAimingRef.current = false;
      bombCrosshairRef.current = null;

      const wave6AnnouncementDelayMs = 50;
      const tWave6Announce = window.setTimeout(() => {
        setWaveAnnouncementWaveNumber(nextWave);
        setShowingWaveAnnouncement(true);
        showingWaveAnnouncementRef.current = true;
        if (waveAnnounceTimeoutRef.current) clearTimeout(waveAnnounceTimeoutRef.current);
        waveAnnounceTimeoutRef.current = window.setTimeout(() => {
          setShowingWaveAnnouncement(false);
          showingWaveAnnouncementRef.current = false;
          setWaveAnnouncementWaveNumber(null);
          setBossDefeatFreeze(false);
          bossDefeatFreezeRef.current = false;
        }, ANNOUNCEMENT_TOTAL_MS);
      }, wave6AnnouncementDelayMs);

      bossDefeatTimeoutsRef.current = [tWave6Announce];

    }, BOSS_DEFEATED_HOLD_MS);
    bossDefeatTimeoutsRef.current = [t];
  }, [clearWaveGhostState, findNearestOpenTile]);

  const beginBossAnnouncementThenFight = useCallback(() => {
    if (bossOneDefeatedRef.current || bossDefeatedRef.current || bossActiveRef.current || bossArenaTransitionActiveRef.current) return;

    clearWaveGhostState();
    setPlayableGridSize(15);
    playableGridSizeRef.current = 15;
    const safeBossSpawn = getBossArenaSpawnTile();
    setPlayerPos(safeBossSpawn);
    currentPlayerPosRef.current = safeBossSpawn;
    moveHistory.current.push({
      pos: safeBossSpawn,
      time: Date.now() - gameStartTime.current,
    });

    setBossArenaTransitionActive(true);
    bossArenaTransitionActiveRef.current = true;
    setShowingWaveAnnouncement(false);
    showingWaveAnnouncementRef.current = false;
    setShowingWaveCompleteAnnouncement(false);
    showingWaveCompleteAnnouncementRef.current = false;
    setShowingBossAnnouncement(true);
    showingBossAnnouncementRef.current = true;

    if (bossAnnouncementTimeoutRef.current) clearTimeout(bossAnnouncementTimeoutRef.current);
    bossAnnouncementTimeoutRef.current = window.setTimeout(() => {
      setShowingBossAnnouncement(false);
      showingBossAnnouncementRef.current = false;
      startBossFight();
    }, ANNOUNCEMENT_TOTAL_MS);
  }, [clearWaveGhostState, startBossFight]);
  

  const moveHistory = useRef<MoveRecord[]>([
    { pos: { x: CENTER, y: CENTER }, time: 0 },
  ]);
  const gameStartTime = useRef(Date.now());
  const firstMoveTimeRef = useRef<number | null>(null);
  const currentPlayerPosRef = useRef<Position>({ x: CENTER, y: CENTER });
  const ghostCount = useRef(0);
  const ghostIntervals = useRef<number[]>([]);
  const scoreIntervalRef = useRef<number | null>(null);
  const spawnTimeoutRef = useRef<number | null>(null);
  const gameOverRef = useRef(false);
  const continuesLeftRef = useRef(MAX_CONTINUES);
  const isContinueScreenRef = useRef(false);
  const isPausedRef = useRef(false);
  const isCountdownRef = useRef(false);
  const waitingForFirstMoveRef = useRef(true);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const ghostSpawnTimes = useRef<number[]>([]);
  const ghostSpawnPositions = useRef<Position[]>([]);
  const pendingSpawnRef = useRef<{ position?: Position; timeoutId?: number }>({});
  const ghostMoveHistories = useRef<MoveDir[][]>([]);
  const ghostMoveCursors = useRef<number[]>([]);
  const ghostLastMoveDirections = useRef<MoveDir[]>([]);
  const countdownTimeoutsRef = useRef<number[]>([]);
  const currentWaveRef = useRef(1);
  const waveStartTimeRef = useRef<number | null>(null);
  const waveTimerIntervalRef = useRef<number | null>(null);
  const waveAnnounceTimeoutRef = useRef<number | null>(null);
  const waveCompleteTimeoutRef = useRef<number | null>(null);
  const waveClearDelayTimeoutRef = useRef<number | null>(null);
  const hasShownWave1AnnouncementRef = useRef(false);
  const showingWaveAnnouncementRef = useRef(false);
  const showingWaveCompleteAnnouncementRef = useRef(false);
  const waveClearPhaseRef = useRef(false);
  const waveClearAdvanceQueuedRef = useRef(false);
  const shieldActiveRef = useRef(false);
  const shieldEndTimeRef = useRef<number | null>(null);
  const shieldCooldownEndTimeRef = useRef<number | null>(null);
  const shieldTimerIntervalRef = useRef<number | null>(null);
  const shieldFlashIntervalRef = useRef<number | null>(null);
  const shieldChargesRef = useRef(3);
  const bulletIdCounterRef = useRef(0);
  const scoreRef = useRef(0);
  const bulletIntervalRef = useRef<number | null>(null);
  const reloadTimerIntervalRef = useRef<number | null>(null);
  const isReloadingRef = useRef(false);
  const lastPlayerDirectionRef = useRef<MoveDir>({ dx: 1, dy: 0 });
  const spacebarHeldRef = useRef(false);
  const bulletFireIntervalRef = useRef<number | null>(null);
  const playableGridSizeRef = useRef(15);
  const activePowerUpsRef = useRef<ActivePowerUp[]>([]);
  const ghostPositionsRef = useRef<Position[]>([]);
  const freezeActiveRef = useRef(false);
  const freezeTimeoutRef = useRef<number | null>(null);
  const playerFrozenRef = useRef(false);
  const playerFreezeTimeoutRef = useRef<number | null>(null);
  const bombFlashTimeoutRef = useRef<number | null>(null);
  const bombAimingRef = useRef(false);
  const bombCrosshairRef = useRef<Position | null>(null);
  const bombExplosionTimeoutRef = useRef<number | null>(null);
  const glitchIntervalRef = useRef<number | null>(null);
  const powerUpSpawnIntervalRef = useRef<number | null>(null);
  const powerUpExpireTimeoutRef = useRef<number | null>(null);
  const powerUpClockIntervalRef = useRef<number | null>(null);
  const shieldEndTimeoutRef = useRef<number | null>(null);
  const ghostAmmoEndTimesRef = useRef<number[]>([]);
  const ghostShieldEndTimesRef = useRef<number[]>([]);
  const ghostLastShotTimesRef = useRef<number[]>([]);
  const ghostShootIntervalsRef = useRef<number[]>([]);
  const ghostIdsRef = useRef<number[]>([]);
  const ghostIdCounterRef = useRef(0);
  const ghostLastMoveAtRef = useRef<number[]>([]);
  const ghostMovesWithoutPlayerProgressRef = useRef<number[]>([]);
  const ghostLastPlayerDistancesRef = useRef<number[]>([]);
  const ghostWatchdogIntervalRef = useRef<number | null>(null);
  const continueCountdownIntervalRef = useRef<number | null>(null);
  const wallTilesRef = useRef<Set<string>>(buildWaveWallTiles(1));
  const activatePowerUpRef = useRef<(type: PowerUpType) => void>(() => {});
  const tutorialActiveRef = useRef(startWithTutorial);
  const tutorialStepIndexRef = useRef(startWithTutorial ? 0 : -1);
  const tutorialStepTimeoutRef = useRef<number | null>(null);
  const tutorialDemoGhostIntervalRef = useRef<number | null>(null);
  const tutorialWallDemoIntervalRef = useRef<number | null>(null);
  const tutorialReadyTimeoutsRef = useRef<number[]>([]);
  const bossActiveRef = useRef(false);
  const bossHpRef = useRef(BOSS_MAX_HP);
  const bossPosRef = useRef<Position>({ x: 7, y: 7 });
  const bossChargingRef = useRef(false);
  const bossDefeatedRef = useRef(false);
  const bossOneDefeatedRef = useRef(false);
  const bossCoreShiftOffsetRef = useRef<MoveDir | null>(null);
  const bossDestroyedWallTilesRef = useRef<Set<string>>(new Set());
  const bossArenaTransitionActiveRef = useRef(false);
  const showBossDefeatedRef = useRef(false);
  const bossDefeatFreezeRef = useRef(false);
  const showingBossAnnouncementRef = useRef(false);
  const bossMoveCountRef = useRef(0);
  const bossMoveIntervalRef = useRef<number | null>(null);
  const bossChargeCycleTimeoutRef = useRef<number | null>(null);
  const bossChargeTimeoutRef = useRef<number | null>(null);
  const bossCoreShiftIntervalRef = useRef<number | null>(null);
  const bossCoreShiftEndTimeoutRef = useRef<number | null>(null);
  const bossCoreShiftWarningTimeoutRef = useRef<number | null>(null);
  const bossWallDestroyApplyTimeoutRef = useRef<number[]>([]);
  const bossPendingWallDestroyKeysRef = useRef<Set<string>>(new Set());
  const bossBulletTickCounterRef = useRef(0);
  const bossMinionIntervalRef = useRef<number | null>(null);
  const bossAnnouncementTimeoutRef = useRef<number | null>(null);
  const bossDefeatTimeoutsRef = useRef<number[]>([]);
  const bossDefeatHandledRef = useRef(false);

  useEffect(() => {
    return () => {
      if (scoreIntervalRef.current) clearInterval(scoreIntervalRef.current);
      if (spawnTimeoutRef.current) clearTimeout(spawnTimeoutRef.current);
      if (pendingSpawnRef.current.timeoutId) clearTimeout(pendingSpawnRef.current.timeoutId);
      if (waveTimerIntervalRef.current) clearInterval(waveTimerIntervalRef.current);
      if (powerUpSpawnIntervalRef.current) clearInterval(powerUpSpawnIntervalRef.current);
      if (powerUpExpireTimeoutRef.current) clearTimeout(powerUpExpireTimeoutRef.current);
      if (powerUpClockIntervalRef.current) clearInterval(powerUpClockIntervalRef.current);
      if (bulletIntervalRef.current) clearInterval(bulletIntervalRef.current);
      if (reloadTimerIntervalRef.current) clearInterval(reloadTimerIntervalRef.current);
      if (bulletFireIntervalRef.current) clearInterval(bulletFireIntervalRef.current);
      if (shieldTimerIntervalRef.current) clearInterval(shieldTimerIntervalRef.current);
      if (shieldFlashIntervalRef.current) clearInterval(shieldFlashIntervalRef.current);
      if (glitchIntervalRef.current) clearInterval(glitchIntervalRef.current);

      if (waveAnnounceTimeoutRef.current) clearTimeout(waveAnnounceTimeoutRef.current);
      if (waveCompleteTimeoutRef.current) clearTimeout(waveCompleteTimeoutRef.current);
      if (waveClearDelayTimeoutRef.current) clearTimeout(waveClearDelayTimeoutRef.current);
      if (freezeTimeoutRef.current) clearTimeout(freezeTimeoutRef.current);
      if (playerFreezeTimeoutRef.current) clearTimeout(playerFreezeTimeoutRef.current);
      if (bombFlashTimeoutRef.current) clearTimeout(bombFlashTimeoutRef.current);
      if (bombExplosionTimeoutRef.current) clearTimeout(bombExplosionTimeoutRef.current);
      if (shieldEndTimeoutRef.current) clearTimeout(shieldEndTimeoutRef.current);
      if (continueCountdownIntervalRef.current) clearInterval(continueCountdownIntervalRef.current);
      if (tutorialStepTimeoutRef.current) clearTimeout(tutorialStepTimeoutRef.current);
      if (tutorialDemoGhostIntervalRef.current) clearInterval(tutorialDemoGhostIntervalRef.current);
      if (tutorialWallDemoIntervalRef.current) clearInterval(tutorialWallDemoIntervalRef.current);
      if (bossMoveIntervalRef.current) clearInterval(bossMoveIntervalRef.current);
      if (bossChargeCycleTimeoutRef.current) clearTimeout(bossChargeCycleTimeoutRef.current);
      if (bossChargeTimeoutRef.current) clearTimeout(bossChargeTimeoutRef.current);
      if (bossCoreShiftIntervalRef.current) clearInterval(bossCoreShiftIntervalRef.current);
      if (bossCoreShiftEndTimeoutRef.current) clearTimeout(bossCoreShiftEndTimeoutRef.current);
      if (bossCoreShiftWarningTimeoutRef.current) clearTimeout(bossCoreShiftWarningTimeoutRef.current);
      bossWallDestroyApplyTimeoutRef.current.forEach((id) => clearTimeout(id));
      bossWallDestroyApplyTimeoutRef.current = [];
      bossPendingWallDestroyKeysRef.current.clear();
      if (bossMinionIntervalRef.current) clearInterval(bossMinionIntervalRef.current);
      if (bossAnnouncementTimeoutRef.current) clearTimeout(bossAnnouncementTimeoutRef.current);
      bossDefeatTimeoutsRef.current.forEach((id) => clearTimeout(id));
      bossDefeatTimeoutsRef.current = [];
      tutorialReadyTimeoutsRef.current.forEach((id) => clearTimeout(id));
      tutorialReadyTimeoutsRef.current = [];
      countdownTimeoutsRef.current.forEach((id) => clearTimeout(id));
      countdownTimeoutsRef.current = [];

      ghostIntervals.current.forEach((id) => clearInterval(id));
      ghostShootIntervalsRef.current.forEach((id) => clearInterval(id));
      ghostIntervals.current = [];
      ghostShootIntervalsRef.current = [];
      if (ghostWatchdogIntervalRef.current) clearInterval(ghostWatchdogIntervalRef.current);
      stopContinueCountdownMusic();
    };
  }, []);

  // Fire bullet wrapper so keyboard handler can call a named function
  const fireBullet = () => {
    if (gameOverRef.current || isPausedRef.current || isCountdownRef.current) return;
    if (bulletCount <= 0 || isReloading) return;

    const direction = lastPlayerDirectionRef.current;
    const bullet: Bullet = {
      id: bulletIdCounterRef.current++,
      x: currentPlayerPosRef.current.x + direction.dx,
      y: currentPlayerPosRef.current.y + direction.dy,
      dx: direction.dx,
      dy: direction.dy,
      source: "PLAYER",
    };

    setBullets((prev) => [...prev, bullet]);
    setBulletCount((prev) => {
      const newCount = prev - 1;
      if (newCount === 0) {
        isReloadingRef.current = true;
        setIsReloading(true);
        setReloadTimeLeft(20);
      }
      return newCount;
    });
  };

  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);

  useEffect(() => {
    continuesLeftRef.current = continuesLeft;
  }, [continuesLeft]);

  useEffect(() => {
    isContinueScreenRef.current = isContinueScreen;
  }, [isContinueScreen]);

  useEffect(() => {
    isCountdownRef.current = isCountdown;
  }, [isCountdown]);

  useEffect(() => {
    waitingForFirstMoveRef.current = waitingForFirstMove;
  }, [waitingForFirstMove]);

  useEffect(() => {
    tutorialActiveRef.current = tutorialActive;
  }, [tutorialActive]);

  useEffect(() => {
    tutorialStepIndexRef.current = tutorialStepIndex;
  }, [tutorialStepIndex]);

  useEffect(() => {
    bossActiveRef.current = bossActive;
  }, [bossActive]);

  useEffect(() => {
    bossHpRef.current = bossHp;
  }, [bossHp]);

  useEffect(() => {
    bossPosRef.current = bossPos;
  }, [bossPos]);

  useEffect(() => {
    bossChargingRef.current = bossCharging;
  }, [bossCharging]);

  useEffect(() => {
    bossDefeatedRef.current = bossDefeated;
  }, [bossDefeated]);

  useEffect(() => {
    bossOneDefeatedRef.current = bossOneDefeated;
  }, [bossOneDefeated]);

  useEffect(() => {
    bossCoreShiftOffsetRef.current = bossCoreShiftOffset;
  }, [bossCoreShiftOffset]);

  useEffect(() => {
    bossDestroyedWallTilesRef.current = new Set(bossDestroyedWallTiles);
  }, [bossDestroyedWallTiles]);

  useEffect(() => {
    bossArenaTransitionActiveRef.current = bossArenaTransitionActive;
  }, [bossArenaTransitionActive]);

  useEffect(() => {
    showBossDefeatedRef.current = showBossDefeated;
  }, [showBossDefeated]);

  useEffect(() => {
    bossDefeatFreezeRef.current = bossDefeatFreeze;
  }, [bossDefeatFreeze]);

  useEffect(() => {
    showingBossAnnouncementRef.current = showingBossAnnouncement;
  }, [showingBossAnnouncement]);

  useEffect(() => {
    playableGridSizeRef.current = playableGridSize;
  }, [playableGridSize]);

  useEffect(() => {
    activePowerUpsRef.current = activePowerUps;
  }, [activePowerUps]);

  useEffect(() => {
    wallTilesRef.current = wallTiles;
  }, [wallTiles]);

  useEffect(() => {
    if (powerUpExpireTimeoutRef.current) {
      clearTimeout(powerUpExpireTimeoutRef.current);
      powerUpExpireTimeoutRef.current = null;
    }
    if (powerUpClockIntervalRef.current) {
      clearInterval(powerUpClockIntervalRef.current);
      powerUpClockIntervalRef.current = null;
    }

    if (activePowerUps.length === 0) return;
    if (tutorialActive && (tutorialStep === "BOMB" || tutorialStep === "FREEZE" || tutorialStep === "GRID_EXPAND")) {
      return;
    }

    const tick = () => {
      const now = Date.now();
      setPowerUpNowMs(now);
      setActivePowerUps((current) =>
        current.filter((powerUp) => now - powerUp.spawnedAt < POWER_UP_LIFETIME_MS),
      );
    };

    tick();
    powerUpClockIntervalRef.current = window.setInterval(tick, 100);

    return () => {
      if (powerUpExpireTimeoutRef.current) {
        clearTimeout(powerUpExpireTimeoutRef.current);
        powerUpExpireTimeoutRef.current = null;
      }
      if (powerUpClockIntervalRef.current) {
        clearInterval(powerUpClockIntervalRef.current);
        powerUpClockIntervalRef.current = null;
      }
    };
  }, [activePowerUps, tutorialActive, tutorialStep]);

  useEffect(() => {
    ghostPositionsRef.current = ghostPositions;
  }, [ghostPositions]);

  useEffect(() => {
    freezeActiveRef.current = isFreezeActive;
  }, [isFreezeActive]);

  useEffect(() => {
    playerFrozenRef.current = isPlayerFrozen;
  }, [isPlayerFrozen]);

  useEffect(() => {
    shieldActiveRef.current = isShieldActive;
  }, [isShieldActive]);

  useEffect(() => {
    shieldChargesRef.current = shieldCharges;
  }, [shieldCharges]);

  useEffect(() => {
    bombAimingRef.current = isBombAiming;
  }, [isBombAiming]);

  useEffect(() => {
    bombCrosshairRef.current = bombCrosshair;
  }, [bombCrosshair]);

  useEffect(() => {
    scoreRef.current = score;
  }, [score]);

  useEffect(() => {
    currentWaveRef.current = currentWave;
  }, [currentWave]);

  useEffect(() => {
    lastPlayerDirectionRef.current = lastPlayerDirection;
  }, [lastPlayerDirection]);

  useEffect(() => {
    // update ref and reset wave start time when announcement ends
    const prev = showingWaveAnnouncementRef.current;
    showingWaveAnnouncementRef.current = showingWaveAnnouncement;
    if (prev && !showingWaveAnnouncement) {
      // announcement just finished
      waveStartTimeRef.current = Date.now();
    }
  }, [showingWaveAnnouncement]);

  useEffect(() => {
    showingWaveCompleteAnnouncementRef.current = showingWaveCompleteAnnouncement;
  }, [showingWaveCompleteAnnouncement]);

  useEffect(() => {
    waveClearPhaseRef.current = isWaveClearPhase;
  }, [isWaveClearPhase]);

  useEffect(() => {
    primeAudio();
  }, []);

  useEffect(() => {
    if (gameOver || waitingForFirstMove || isContinueScreen) {
      stopAllMusic();
      return;
    }
    startGameplayMusic(currentWave);
    return () => {
      stopAllMusic();
    };
  }, [currentWave, gameOver, isContinueScreen, waitingForFirstMove]);

  useEffect(() => {
    if (!waitingForFirstMove && !gameOver) {
      updateGameplayMusicWave(currentWave);
    }
  }, [currentWave, gameOver, waitingForFirstMove]);

  useEffect(() => {
    if (showingWaveAnnouncement) {
      playWaveTransitionSting();
    }
  }, [showingWaveAnnouncement]);

  useEffect(() => {
    if (playerSkin !== "GLITCH") return;
    const colors = [
      "hsl(180 100% 50%)",
      "hsl(330 100% 60%)",
      "hsl(60 100% 55%)",
      "hsl(120 100% 50%)",
      "hsl(280 95% 62%)",
      "hsl(12 100% 58%)",
    ];
    if (glitchIntervalRef.current) clearInterval(glitchIntervalRef.current);
    glitchIntervalRef.current = window.setInterval(() => {
      setGlitchColor(colors[Math.floor(Math.random() * colors.length)]);
    }, 150);
    return () => {
      if (glitchIntervalRef.current) clearInterval(glitchIntervalRef.current);
      glitchIntervalRef.current = null;
    };
  }, [playerSkin]);

  useEffect(() => {
    if (gameOver) {
      playGameOverJingle();
    }
  }, [gameOver]);

  const finalizeGameOver = useCallback((finalScore: number) => {
    if (gameOverRef.current) return;
    gameOverRef.current = true;
    setIsContinueScreen(false);
    isContinueScreenRef.current = false;
    if (continueCountdownIntervalRef.current) {
      clearInterval(continueCountdownIntervalRef.current);
      continueCountdownIntervalRef.current = null;
    }
    stopContinueCountdownMusic();
    stopAllMusic();
    const finalWave = currentWaveRef.current;

    const saved = localStorage.getItem("echo-dodge-best");
    const currentBest = saved ? parseInt(saved, 10) : 0;
    if (finalScore > currentBest) {
      localStorage.setItem("echo-dodge-best", String(finalScore));
      setBestScore(finalScore);
    }

    const savedBestWave = localStorage.getItem("echo-dodge-best-wave");
    const currentBestWave = savedBestWave ? parseInt(savedBestWave, 10) : 1;
    if (finalWave > currentBestWave) {
      localStorage.setItem("echo-dodge-best-wave", String(finalWave));
      setBestWave(finalWave);
    }

    if (qualifiesForLeaderboard(finalScore, finalWave)) {
      const savedTagRaw = localStorage.getItem(PLAYER_TAG_KEY) ?? "";
      const savedTag = sanitizeLeaderboardName(savedTagRaw);
      if (savedTagRaw.trim().length > 0) {
        addLeaderboardEntry({ name: savedTag, score: finalScore, wave: finalWave });
        setGameOver(true);
        syncActiveProfileFromLegacy();
      } else {
        setPendingLeaderboardRun({ score: finalScore, wave: finalWave });
        setTagInput("");
        setShowTagEntry(true);
      }
    } else {
      setGameOver(true);
      syncActiveProfileFromLegacy();
    }

    if (scoreIntervalRef.current) clearInterval(scoreIntervalRef.current);
    if (spawnTimeoutRef.current) clearTimeout(spawnTimeoutRef.current);
    if (pendingSpawnRef.current.timeoutId) clearTimeout(pendingSpawnRef.current.timeoutId);
    if (bulletIntervalRef.current) clearInterval(bulletIntervalRef.current);
    if (reloadTimerIntervalRef.current) clearInterval(reloadTimerIntervalRef.current);
    if (waveTimerIntervalRef.current) clearInterval(waveTimerIntervalRef.current);
    if (powerUpSpawnIntervalRef.current) clearInterval(powerUpSpawnIntervalRef.current);
    if (powerUpExpireTimeoutRef.current) clearTimeout(powerUpExpireTimeoutRef.current);
    if (powerUpClockIntervalRef.current) clearInterval(powerUpClockIntervalRef.current);
    if (shieldTimerIntervalRef.current) clearInterval(shieldTimerIntervalRef.current);
    if (shieldFlashIntervalRef.current) clearInterval(shieldFlashIntervalRef.current);
    if (bulletFireIntervalRef.current) clearInterval(bulletFireIntervalRef.current);
    if (glitchIntervalRef.current) clearInterval(glitchIntervalRef.current);
    if (waveAnnounceTimeoutRef.current) clearTimeout(waveAnnounceTimeoutRef.current);
    if (waveCompleteTimeoutRef.current) clearTimeout(waveCompleteTimeoutRef.current);
    if (waveClearDelayTimeoutRef.current) clearTimeout(waveClearDelayTimeoutRef.current);
    if (shieldEndTimeoutRef.current) clearTimeout(shieldEndTimeoutRef.current);
    if (continueCountdownIntervalRef.current) clearInterval(continueCountdownIntervalRef.current);
    countdownTimeoutsRef.current.forEach((id) => clearTimeout(id));
    countdownTimeoutsRef.current = [];
    if (freezeTimeoutRef.current) clearTimeout(freezeTimeoutRef.current);
    if (playerFreezeTimeoutRef.current) clearTimeout(playerFreezeTimeoutRef.current);
    if (bombFlashTimeoutRef.current) clearTimeout(bombFlashTimeoutRef.current);
    if (bombExplosionTimeoutRef.current) clearTimeout(bombExplosionTimeoutRef.current);
    setActivePowerUps([]);
    setIsFreezeActive(false);
    setIsPlayerFrozen(false);
    setIsBombAiming(false);
    setBombCrosshair(null);
    setBombExplosion(null);
    ghostIntervals.current.forEach((id) => clearInterval(id));
    ghostShootIntervalsRef.current.forEach((id) => clearInterval(id));
    if (ghostWatchdogIntervalRef.current) {
      clearInterval(ghostWatchdogIntervalRef.current);
      ghostWatchdogIntervalRef.current = null;
    }
    ghostIntervals.current = [];
    ghostShootIntervalsRef.current = [];
    ghostIdsRef.current = [];
    ghostLastMoveAtRef.current = [];
  }, []);

  const consumeContinue = useCallback(() => {
    if (!isContinueScreenRef.current) return;
    if (continuesLeftRef.current <= 0) {
      finalizeGameOver(scoreRef.current);
      return;
    }

    if (continueCountdownIntervalRef.current) {
      clearInterval(continueCountdownIntervalRef.current);
      continueCountdownIntervalRef.current = null;
    }

    stopContinueCountdownMusic();
    setIsContinueScreen(false);
    isContinueScreenRef.current = false;
    setContinueCountdown(CONTINUE_COUNTDOWN_START);
    setContinuesLeft((prev) => Math.max(0, prev - 1));

    const safeContinuePos = findNearestOpenTile(
      currentPlayerPosRef.current,
      currentWaveRef.current,
      playableGridSizeRef.current,
    );
    setPlayerPos(safeContinuePos);
    currentPlayerPosRef.current = safeContinuePos;
    moveHistory.current.push({
      pos: safeContinuePos,
      time: Date.now() - gameStartTime.current,
    });

    setBullets([]);
    setBulletCount(30);
    isReloadingRef.current = false;
    setIsReloading(false);
    setReloadTimeLeft(0);
    if (reloadTimerIntervalRef.current) {
      clearInterval(reloadTimerIntervalRef.current);
      reloadTimerIntervalRef.current = null;
    }

    shieldActiveRef.current = false;
    shieldEndTimeRef.current = null;
    setIsShieldActive(false);
    setShieldFlashColor("cyan");
    setShieldCharges(3);
    shieldChargesRef.current = 3;
    setShieldCooldownTime(0);
    shieldCooldownEndTimeRef.current = null;
    if (shieldEndTimeoutRef.current) clearTimeout(shieldEndTimeoutRef.current);
    if (shieldTimerIntervalRef.current) {
      clearInterval(shieldTimerIntervalRef.current);
      shieldTimerIntervalRef.current = null;
    }
    if (shieldFlashIntervalRef.current) {
      clearInterval(shieldFlashIntervalRef.current);
      shieldFlashIntervalRef.current = null;
    }

    setIsBombAiming(false);
    setBombCrosshair(null);
    setBombExplosion(null);
    bombAimingRef.current = false;
    bombCrosshairRef.current = null;

    ghostIntervals.current.forEach((id) => clearInterval(id));
    ghostShootIntervalsRef.current.forEach((id) => clearInterval(id));
    ghostIntervals.current = [];
    ghostShootIntervalsRef.current = [];
    ghostCount.current = 0;
    ghostSpawnTimes.current = [];
    ghostSpawnPositions.current = [];
    ghostMoveHistories.current = [];
    ghostMoveCursors.current = [];
    ghostLastMoveDirections.current = [];
    ghostAmmoEndTimesRef.current = [];
    ghostShieldEndTimesRef.current = [];
    ghostLastShotTimesRef.current = [];
    ghostIdsRef.current = [];
    ghostLastMoveAtRef.current = [];
    setGhostPositions([]);

    setIsPaused(false);
    isPausedRef.current = false;
    setIsPlayerFrozen(false);
    playerFrozenRef.current = false;
    if (playerFreezeTimeoutRef.current) {
      clearTimeout(playerFreezeTimeoutRef.current);
      playerFreezeTimeoutRef.current = null;
    }
    setIsCountdown(false);
    setCountdownValue(null);
    setBossDefeatFreeze(false);
    bossDefeatFreezeRef.current = false;
    countdownTimeoutsRef.current.forEach((id) => clearTimeout(id));
    countdownTimeoutsRef.current = [];
  }, [finalizeGameOver, findNearestOpenTile]);

  const endGame = useCallback((finalScore: number) => {
    if (gameOverRef.current || isContinueScreenRef.current) return;

    playDeathImpactSfx();

    if (continuesLeftRef.current > 0) {
      stopAllMusic();
      setIsPaused(true);
      isPausedRef.current = true;
      setIsCountdown(false);
      setCountdownValue(null);
      countdownTimeoutsRef.current.forEach((id) => clearTimeout(id));
      countdownTimeoutsRef.current = [];
      setIsContinueScreen(true);
      isContinueScreenRef.current = true;
      setContinueCountdown(CONTINUE_COUNTDOWN_START);
      return;
    }

    finalizeGameOver(finalScore);
  }, [finalizeGameOver]);

  useEffect(() => {
    if (!isContinueScreen) return;

    if (continueCountdownIntervalRef.current) {
      clearInterval(continueCountdownIntervalRef.current);
      continueCountdownIntervalRef.current = null;
    }

    setContinueCountdown(CONTINUE_COUNTDOWN_START);
    startContinueCountdownMusic();

    let remaining = CONTINUE_COUNTDOWN_START;
    continueCountdownIntervalRef.current = window.setInterval(() => {
      remaining -= 1;
      setContinueCountdown(Math.max(0, remaining));
      if (remaining <= 0) {
        if (continueCountdownIntervalRef.current) {
          clearInterval(continueCountdownIntervalRef.current);
          continueCountdownIntervalRef.current = null;
        }
        finalizeGameOver(scoreRef.current);
      }
    }, 1000);

    return () => {
      if (continueCountdownIntervalRef.current) {
        clearInterval(continueCountdownIntervalRef.current);
        continueCountdownIntervalRef.current = null;
      }
      stopContinueCountdownMusic();
    };
  }, [finalizeGameOver, isContinueScreen]);

  useEffect(() => {
    if (isContinueScreen) setContinueMenuIndex(0);
  }, [isContinueScreen]);

  useEffect(() => {
    if (!isContinueScreen) return;

    const handleContinueInput = (e: KeyboardEvent) => {
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setContinueMenuIndex((prev) => (prev - 1 + 2) % 2);
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setContinueMenuIndex((prev) => (prev + 1) % 2);
        return;
      }
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (continueMenuIndex === 0) {
          consumeContinue();
        } else {
          finalizeGameOver(scoreRef.current);
        }
      }
    };

    window.addEventListener("keydown", handleContinueInput);
    return () => {
      window.removeEventListener("keydown", handleContinueInput);
    };
  }, [consumeContinue, continueMenuIndex, finalizeGameOver, isContinueScreen]);

  useEffect(() => {
    if (!gameOver || showTagEntry) return;
    setGameOverMenuIndex(0);
  }, [gameOver, showTagEntry]);

  useEffect(() => {
    if (!gameOver || showTagEntry) return;

    const handleGameOverNavigation = (e: KeyboardEvent) => {
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setGameOverMenuIndex((prev) => (prev - 1 + 2) % 2);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setGameOverMenuIndex((prev) => (prev + 1) % 2);
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (gameOverMenuIndex === 0) {
          onRestart();
        } else {
          navigate("/");
        }
      }
    };

    window.addEventListener("keydown", handleGameOverNavigation);
    return () => window.removeEventListener("keydown", handleGameOverNavigation);
  }, [gameOver, gameOverMenuIndex, navigate, onRestart, showTagEntry]);

  useEffect(() => {
    if (tutorialActive) setTutorialSkipMenuIndex(0);
  }, [tutorialActive]);

  const submitTagEntry = useCallback(() => {
    if (!pendingLeaderboardRun) return;
    const tag = sanitizeLeaderboardName(tagInput);
    localStorage.setItem(PLAYER_TAG_KEY, tag);
    playHighScoreJingle();
    addLeaderboardEntry({
      name: tag,
      score: pendingLeaderboardRun.score,
      wave: pendingLeaderboardRun.wave,
    });
    setShowTagEntry(false);
    setPendingLeaderboardRun(null);
    setGameOver(true);
    syncActiveProfileFromLegacy();
  }, [pendingLeaderboardRun, tagInput]);

  const clearAllGhosts = useCallback(() => {
    ghostIntervals.current.forEach((id) => clearInterval(id));
    ghostShootIntervalsRef.current.forEach((id) => clearInterval(id));
    ghostIntervals.current = [];
    ghostShootIntervalsRef.current = [];
    ghostCount.current = 0;
    ghostSpawnTimes.current = [];
    ghostSpawnPositions.current = [];
    ghostMoveHistories.current = [];
    ghostMoveCursors.current = [];
    ghostLastMoveDirections.current = [];
    ghostAmmoEndTimesRef.current = [];
    ghostShieldEndTimesRef.current = [];
    ghostLastShotTimesRef.current = [];
    ghostIdsRef.current = [];
    ghostLastMoveAtRef.current = [];
    ghostMovesWithoutPlayerProgressRef.current = [];
    ghostLastPlayerDistancesRef.current = [];
    setGhostPositions([]);
  }, []);

  const clearGhostsInBombRadius = useCallback((center: Position, radius: number) => {
    setGhostPositions((prevGhosts) => {
      const hitIndexes: number[] = [];
      for (let i = 0; i < prevGhosts.length; i++) {
        const g = prevGhosts[i];
        if (Math.hypot(g.x - center.x, g.y - center.y) <= radius) hitIndexes.push(i);
      }

      if (hitIndexes.length === 0) return prevGhosts;

      hitIndexes.sort((a, b) => b - a);
      const newGhosts = [...prevGhosts];
      for (const idx of hitIndexes) {
        const intervalId = ghostIntervals.current[idx];
        if (intervalId !== undefined) {
          clearInterval(intervalId);
          ghostIntervals.current.splice(idx, 1);
        }

        const shootIntervalId = ghostShootIntervalsRef.current[idx];
        if (shootIntervalId !== undefined) {
          clearInterval(shootIntervalId);
          ghostShootIntervalsRef.current.splice(idx, 1);
        }

        ghostSpawnTimes.current.splice(idx, 1);
        ghostSpawnPositions.current.splice(idx, 1);
        ghostMoveHistories.current.splice(idx, 1);
        ghostMoveCursors.current.splice(idx, 1);
        ghostLastMoveDirections.current.splice(idx, 1);
        ghostAmmoEndTimesRef.current.splice(idx, 1);
        ghostShieldEndTimesRef.current.splice(idx, 1);
        ghostLastShotTimesRef.current.splice(idx, 1);
        ghostIdsRef.current.splice(idx, 1);
        ghostLastMoveAtRef.current.splice(idx, 1);
        ghostMovesWithoutPlayerProgressRef.current.splice(idx, 1);
        ghostLastPlayerDistancesRef.current.splice(idx, 1);
        newGhosts.splice(idx, 1);
        ghostCount.current = Math.max(0, ghostCount.current - 1);
      }

      return newGhosts;
    });
  }, []);

  const cancelBombAiming = useCallback(() => {
    setIsBombAiming(false);
    setBombCrosshair(null);
    bombAimingRef.current = false;
    bombCrosshairRef.current = null;
    spacebarHeldRef.current = false;
  }, []);

  const dropBombAtCrosshair = useCallback(() => {
    const crosshair = bombCrosshairRef.current;
    if (!bombAimingRef.current || !crosshair) return;

    setIsBombAiming(false);
    setBombCrosshair(null);
    bombAimingRef.current = false;
    bombCrosshairRef.current = null;
    spacebarHeldRef.current = false;

    setBombExplosion({ center: crosshair });
    clearGhostsInBombRadius(crosshair, 3);

    setBombFlashActive(true);

    if (bombFlashTimeoutRef.current) clearTimeout(bombFlashTimeoutRef.current);
    bombFlashTimeoutRef.current = window.setTimeout(() => {
      setBombFlashActive(false);
    }, 420);

    if (bombExplosionTimeoutRef.current) clearTimeout(bombExplosionTimeoutRef.current);
    bombExplosionTimeoutRef.current = window.setTimeout(() => {
      setBombExplosion(null);
    }, 700);

    if (tutorialActiveRef.current && tutorialStepIndexRef.current === 3) {
      window.setTimeout(() => {
        if (tutorialActiveRef.current && tutorialStepIndexRef.current === 3) {
          setTutorialDemoGhosts([]);
          setTutorialStepIndex((prev) => {
            const next = Math.min(prev + 1, TUTORIAL_STEPS.length - 1);
            tutorialStepIndexRef.current = next;
            return next;
          });
        }
      }, 180);
    }
  }, [clearGhostsInBombRadius]);

  const moveBombCrosshair = useCallback((dx: number, dy: number) => {
    setBombCrosshair((prev) => {
      if (!prev) return prev;
      const gridSize = playableGridSizeRef.current;
      const offset = Math.floor((GRID_SIZE - gridSize) / 2);
      const maxCoord = offset + gridSize;
      const nx = Math.max(offset, Math.min(maxCoord - 1, prev.x + dx));
      const ny = Math.max(offset, Math.min(maxCoord - 1, prev.y + dy));
      return { x: nx, y: ny };
    });
  }, []);

  const activatePowerUp = useCallback((type: PowerUpType) => {
    try {
      setActivePowerUps([]);

      if (type === "BOMB") {
        const start = currentPlayerPosRef.current;
        setIsBombAiming(true);
        setBombCrosshair({ x: start.x, y: start.y });
        bombAimingRef.current = true;
        bombCrosshairRef.current = { x: start.x, y: start.y };
        spacebarHeldRef.current = false;
        return;
      }

      if (type === "FREEZE") {
        setIsFreezeActive(true);
        if (freezeTimeoutRef.current) clearTimeout(freezeTimeoutRef.current);
        freezeTimeoutRef.current = window.setTimeout(() => {
          setIsFreezeActive(false);
        }, 5000);
        if (tutorialActiveRef.current && tutorialStepIndexRef.current === 4) {
          window.setTimeout(() => {
            if (tutorialActiveRef.current && tutorialStepIndexRef.current === 4) {
              setTutorialDemoGhosts([]);
              setTutorialStepIndex((prev) => {
                const next = Math.min(prev + 1, TUTORIAL_STEPS.length - 1);
                tutorialStepIndexRef.current = next;
                return next;
              });
            }
          }, 120);
        }
        return;
      }

      if (type === "GRID_EXPAND") {
        setPlayableGridSize((prev) => Math.min(15, prev + 2));
        if (tutorialActiveRef.current && tutorialStepIndexRef.current === 5) {
          window.setTimeout(() => {
            if (tutorialActiveRef.current && tutorialStepIndexRef.current === 5) {
              setTutorialStepIndex((prev) => {
                const next = Math.min(prev + 1, TUTORIAL_STEPS.length - 1);
                tutorialStepIndexRef.current = next;
                return next;
              });
            }
          }, 120);
        }
        return;
      }

      if (type === "AMMO_RECHARGE") {
        isReloadingRef.current = false;
        setIsReloading(false);
        setReloadTimeLeft(0);
        setBulletCount(30);
        if (reloadTimerIntervalRef.current) {
          clearInterval(reloadTimerIntervalRef.current);
          reloadTimerIntervalRef.current = null;
        }
        return;
      }

      if (type === "SHIELD_RECHARGE") {
        setShieldCharges((prev) => Math.min(3, prev + 1));
        setShieldCooldownTime(0);
        shieldCooldownEndTimeRef.current = null;
        if (shieldTimerIntervalRef.current) {
          clearInterval(shieldTimerIntervalRef.current);
          shieldTimerIntervalRef.current = null;
        }
      }
    } catch (error) {
      console.error("Power-up activation error", {
        error,
        type,
        playerPos: currentPlayerPosRef.current,
        activePowerUps: activePowerUpsRef.current,
      });
    }
  }, []);

  useEffect(() => {
    activatePowerUpRef.current = activatePowerUp;
  }, [activatePowerUp]);

  const startWaveOne = useCallback(() => {
    if (!waitingForFirstMoveRef.current) return;
    setWaitingForFirstMove(false);
    waitingForFirstMoveRef.current = false;
    firstMoveTimeRef.current = Date.now();
    waveStartTimeRef.current = Date.now();

    if (!hasShownWave1AnnouncementRef.current) {
      hasShownWave1AnnouncementRef.current = true;
      setShowingWaveAnnouncement(true);
      if (waveAnnounceTimeoutRef.current) clearTimeout(waveAnnounceTimeoutRef.current);
      waveAnnounceTimeoutRef.current = window.setTimeout(() => {
        setShowingWaveAnnouncement(false);
      }, 3000);
    }
  }, []);

  const clearTutorialArtifacts = useCallback(() => {
    if (tutorialStepTimeoutRef.current) {
      clearTimeout(tutorialStepTimeoutRef.current);
      tutorialStepTimeoutRef.current = null;
    }
    if (tutorialDemoGhostIntervalRef.current) {
      clearInterval(tutorialDemoGhostIntervalRef.current);
      tutorialDemoGhostIntervalRef.current = null;
    }
    if (tutorialWallDemoIntervalRef.current) {
      clearInterval(tutorialWallDemoIntervalRef.current);
      tutorialWallDemoIntervalRef.current = null;
    }
    tutorialReadyTimeoutsRef.current.forEach((id) => clearTimeout(id));
    tutorialReadyTimeoutsRef.current = [];

    setTutorialDemoGhosts([]);
    setTutorialWallBullet(null);
    setTutorialWallHitFlash(false);
    setTutorialReadyCountdown(null);
    setTutorialReadyGo(false);
  }, []);

  const advanceTutorialStep = useCallback(() => {
    setTutorialStepIndex((prev) => {
      const next = Math.min(prev + 1, TUTORIAL_STEPS.length - 1);
      tutorialStepIndexRef.current = next;
      return next;
    });
  }, []);

  const completeTutorialAndStartWave = useCallback(() => {
    clearTutorialArtifacts();
    setTutorialActive(false);
    tutorialActiveRef.current = false;
    setTutorialStepIndex(-1);
    tutorialStepIndexRef.current = -1;
    setActivePowerUps([]);
    setIsBombAiming(false);
    setBombCrosshair(null);
    bombAimingRef.current = false;
    bombCrosshairRef.current = null;
    startWaveOne();
  }, [clearTutorialArtifacts, startWaveOne]);

  const skipTutorial = useCallback(() => {
    if (!tutorialActiveRef.current) return;
    completeTutorialAndStartWave();
  }, [completeTutorialAndStartWave]);

  useEffect(() => {
    if (!tutorialActive) return;

    const handleTutorialSkipConfirm = (e: KeyboardEvent) => {
      if (isContinueScreenRef.current || gameOverRef.current || isPausedRef.current || isCountdownRef.current) return;
      if (e.key === "Enter" && tutorialSkipMenuIndex === 0) {
        e.preventDefault();
        skipTutorial();
      }
    };

    window.addEventListener("keydown", handleTutorialSkipConfirm);
    return () => window.removeEventListener("keydown", handleTutorialSkipConfirm);
  }, [skipTutorial, tutorialActive, tutorialSkipMenuIndex]);

  useEffect(() => {
    if (!tutorialActive) return;

    clearTutorialArtifacts();
    setActivePowerUps([]);
    setIsBombAiming(false);
    setBombCrosshair(null);
    bombAimingRef.current = false;
    bombCrosshairRef.current = null;

    const step = tutorialStepIndex >= 0 ? TUTORIAL_STEPS[tutorialStepIndex] : null;
    if (!step) return;

    if (step === "MOVEMENT") {
      setTutorialMovedDirs({ up: false, down: false, left: false, right: false });
      return;
    }

    if (step === "SHOOTING") {
      const g1 = findNearestOpenTile({ x: CENTER - 3, y: CENTER - 1 }, 1, playableGridSizeRef.current);
      const g2 = findNearestOpenTile({ x: CENTER + 3, y: CENTER + 1 }, 1, playableGridSizeRef.current);
      setTutorialDemoGhosts([g1, g2]);
      tutorialDemoGhostIntervalRef.current = window.setInterval(() => {
        setTutorialDemoGhosts((prev) =>
          prev.map((ghost) => {
            const dx = Math.sign(currentPlayerPosRef.current.x - ghost.x);
            const dy = Math.sign(currentPlayerPosRef.current.y - ghost.y);
            const primary = Math.abs(currentPlayerPosRef.current.x - ghost.x) >= Math.abs(currentPlayerPosRef.current.y - ghost.y)
              ? { dx, dy: 0 }
              : { dx: 0, dy };
            const candidate = { x: ghost.x + primary.dx, y: ghost.y + primary.dy };
            if (wallTilesRef.current.has(`${candidate.x},${candidate.y}`)) return ghost;
            return candidate;
          }),
        );
      }, 1200);
      return;
    }

    if (step === "SHIELD") {
      const g1 = findNearestOpenTile({ x: CENTER - 4, y: CENTER }, 1, playableGridSizeRef.current);
      const g2 = findNearestOpenTile({ x: CENTER + 4, y: CENTER }, 1, playableGridSizeRef.current);
      setTutorialDemoGhosts([g1, g2]);
      tutorialDemoGhostIntervalRef.current = window.setInterval(() => {
        setTutorialDemoGhosts((prev) =>
          prev.map((ghost) => {
            const dx = Math.sign(currentPlayerPosRef.current.x - ghost.x);
            const dy = Math.sign(currentPlayerPosRef.current.y - ghost.y);
            const primary = Math.abs(currentPlayerPosRef.current.x - ghost.x) >= Math.abs(currentPlayerPosRef.current.y - ghost.y)
              ? { dx, dy: 0 }
              : { dx: 0, dy };
            const candidate = { x: ghost.x + primary.dx, y: ghost.y + primary.dy };
            if (wallTilesRef.current.has(`${candidate.x},${candidate.y}`)) return ghost;
            return candidate;
          }),
        );
      }, 1200);
      return;
    }

    if (step === "BOMB") {
      const clusterCenter = findNearestOpenTile({ x: 3, y: CENTER }, 1, playableGridSizeRef.current);
      const g1 = findNearestOpenTile(clusterCenter, 1, playableGridSizeRef.current);
      const g2 = findNearestOpenTile({ x: clusterCenter.x + 1, y: clusterCenter.y }, 1, playableGridSizeRef.current);
      const g3 = findNearestOpenTile({ x: clusterCenter.x, y: clusterCenter.y + 1 }, 1, playableGridSizeRef.current);
      setTutorialDemoGhosts([g1, g2, g3]);
      tutorialDemoGhostIntervalRef.current = window.setInterval(() => {
        setTutorialDemoGhosts((prev) =>
          prev.map((ghost, idx) => {
            const anchor = idx === 0
              ? clusterCenter
              : idx === 1
                ? { x: clusterCenter.x + 1, y: clusterCenter.y }
                : { x: clusterCenter.x, y: clusterCenter.y + 1 };
            const dx = Math.sign(anchor.x - ghost.x);
            const dy = Math.sign(anchor.y - ghost.y);
            const primary = Math.abs(anchor.x - ghost.x) >= Math.abs(anchor.y - ghost.y)
              ? { dx, dy: 0 }
              : { dx: 0, dy };
            const candidate = { x: ghost.x + primary.dx, y: ghost.y + primary.dy };
            if (wallTilesRef.current.has(`${candidate.x},${candidate.y}`)) return ghost;
            return candidate;
          }),
        );
      }, 1200);
      setActivePowerUps([
        {
          type: "BOMB",
          position: findNearestOpenTile({ x: CENTER + 2, y: CENTER + 1 }, 1, playableGridSizeRef.current),
          spawnedAt: Date.now(),
        },
      ]);
      return;
    }

    if (step === "FREEZE") {
      const g1 = findNearestOpenTile({ x: CENTER - 4, y: CENTER - 1 }, 1, playableGridSizeRef.current);
      const g2 = findNearestOpenTile({ x: CENTER + 4, y: CENTER + 1 }, 1, playableGridSizeRef.current);
      setTutorialDemoGhosts([g1, g2]);
      tutorialDemoGhostIntervalRef.current = window.setInterval(() => {
        setTutorialDemoGhosts((prev) =>
          prev.map((ghost) => {
            const dx = Math.sign(currentPlayerPosRef.current.x - ghost.x);
            const dy = Math.sign(currentPlayerPosRef.current.y - ghost.y);
            const primary = Math.abs(currentPlayerPosRef.current.x - ghost.x) >= Math.abs(currentPlayerPosRef.current.y - ghost.y)
              ? { dx, dy: 0 }
              : { dx: 0, dy };
            const candidate = { x: ghost.x + primary.dx, y: ghost.y + primary.dy };
            if (wallTilesRef.current.has(`${candidate.x},${candidate.y}`)) return ghost;
            return candidate;
          }),
        );
      }, 1200);
      setActivePowerUps([
        {
          type: "FREEZE",
          position: findNearestOpenTile({ x: CENTER - 2, y: CENTER + 1 }, 1, playableGridSizeRef.current),
          spawnedAt: Date.now(),
        },
      ]);
      return;
    }

    if (step === "GRID_EXPAND") {
      setActivePowerUps([
        {
          type: "GRID_EXPAND",
          position: findNearestOpenTile({ x: CENTER + 1, y: CENTER - 2 }, 1, playableGridSizeRef.current),
          spawnedAt: Date.now(),
        },
      ]);
      return;
    }

    if (step === "GHOSTS") {
      tutorialStepTimeoutRef.current = window.setTimeout(() => {
        advanceTutorialStep();
      }, 4200);
      return;
    }

    if (step === "WALLS") {
      let x = 0;
      const y = 2;
      tutorialWallDemoIntervalRef.current = window.setInterval(() => {
        x += 1;
        if (wallTilesRef.current.has(`${x},${y}`)) {
          setTutorialWallBullet(null);
          setTutorialWallHitFlash(true);
          window.setTimeout(() => setTutorialWallHitFlash(false), 120);
          x = 0;
          return;
        }
        setTutorialWallBullet({ x, y });
      }, 120);
      tutorialStepTimeoutRef.current = window.setTimeout(() => {
        advanceTutorialStep();
      }, 3800);
      return;
    }

    if (step === "CONTINUES") {
      tutorialStepTimeoutRef.current = window.setTimeout(() => {
        advanceTutorialStep();
      }, 2200);
      return;
    }

    if (step === "READY") {
      setTutorialReadyCountdown(3);
      const t1 = window.setTimeout(() => setTutorialReadyCountdown(2), 1000);
      const t2 = window.setTimeout(() => setTutorialReadyCountdown(1), 2000);
      const t3 = window.setTimeout(() => {
        setTutorialReadyCountdown(null);
        setTutorialReadyGo(true);
      }, 3000);
      const t4 = window.setTimeout(() => {
        setTutorialReadyGo(false);
        completeTutorialAndStartWave();
      }, 3400);
      tutorialReadyTimeoutsRef.current = [t1, t2, t3, t4];
    }
  }, [
    advanceTutorialStep,
    clearTutorialArtifacts,
    completeTutorialAndStartWave,
    findNearestOpenTile,
    tutorialActive,
    tutorialStepIndex,
  ]);

  useEffect(() => {
    if (!bossActive) return;
    if (bossHp <= 0) {
      completeBossFight();
    }
  }, [bossActive, bossHp, completeBossFight]);

  // Boss chase movement with periodic random feints (paused during charge warning)
  useEffect(() => {
    if (bossMoveIntervalRef.current) clearInterval(bossMoveIntervalRef.current);
    if (!bossActive) return;

    const canPlaceBossAt = (pos: Position) => {
      const tiles = getBossCoreTiles(pos);
      for (const tile of tiles) {
        if (tile.x < 0 || tile.x >= GRID_SIZE || tile.y < 0 || tile.y >= GRID_SIZE) return false;
        if (wallTilesRef.current.has(`${tile.x},${tile.y}`)) return false;
      }
      return true;
    };

    bossMoveIntervalRef.current = window.setInterval(() => {
      if (!bossActiveRef.current || gameOverRef.current) return;
      if (isPausedRef.current || isCountdownRef.current) return;
      if (showingWaveAnnouncementRef.current || showingWaveCompleteAnnouncementRef.current || showingBossAnnouncementRef.current) return;
      if (bossChargingRef.current) return;

      const player = currentPlayerPosRef.current;
      setBossPos((prev) => {
        const allDirs: MoveDir[] = [
          { dx: 0, dy: -1 },
          { dx: 0, dy: 1 },
          { dx: -1, dy: 0 },
          { dx: 1, dy: 0 },
        ];
        const bossCenterX = prev.x + 0.5;
        const bossCenterY = prev.y + 0.5;
        const deltaX = player.x - bossCenterX;
        const deltaY = player.y - bossCenterY;

        const chasePreferredDirs: MoveDir[] =
          Math.abs(deltaX) >= Math.abs(deltaY)
            ? [
                { dx: Math.sign(deltaX), dy: 0 },
                { dx: 0, dy: Math.sign(deltaY) },
                { dx: 0, dy: -Math.sign(deltaY) },
                { dx: -Math.sign(deltaX), dy: 0 },
              ]
            : [
                { dx: 0, dy: Math.sign(deltaY) },
                { dx: Math.sign(deltaX), dy: 0 },
                { dx: -Math.sign(deltaX), dy: 0 },
                { dx: 0, dy: -Math.sign(deltaY) },
              ];

        bossMoveCountRef.current += 1;
        const isRandomFeintMove = bossMoveCountRef.current % 4 === 0;

        const randomDirs = [...allDirs].sort(() => Math.random() - 0.5);
        const preferredDirs = isRandomFeintMove
          ? randomDirs
          : [
              ...chasePreferredDirs,
              ...allDirs.filter(
                (dir) => !chasePreferredDirs.some((preferred) => preferred.dx === dir.dx && preferred.dy === dir.dy),
              ),
            ];

        for (const dir of preferredDirs) {
          if (dir.dx === 0 && dir.dy === 0) continue;
          const next = { x: prev.x + dir.dx, y: prev.y + dir.dy };
          if (!canPlaceBossAt(next)) continue;
          return next;
        }

        return prev;
      });
    }, getBossMoveIntervalMs(bossHpRef.current));

    return () => {
      if (bossMoveIntervalRef.current) clearInterval(bossMoveIntervalRef.current);
      bossMoveIntervalRef.current = null;
    };
  }, [bossActive, bossHp, getBossCoreTiles]);

  // Boss charge warning + phase-based spread cycle
  useEffect(() => {
    if (bossChargeCycleTimeoutRef.current) clearTimeout(bossChargeCycleTimeoutRef.current);
    if (bossChargeTimeoutRef.current) clearTimeout(bossChargeTimeoutRef.current);
    if (!bossActive) return;

    const scheduleNextCharge = () => {
      const cycleMs = getBossChargeCycleMs(bossHpRef.current);
      bossChargeCycleTimeoutRef.current = window.setTimeout(() => {
        if (!bossActiveRef.current || gameOverRef.current) return;
        if (isPausedRef.current || isCountdownRef.current) {
          scheduleNextCharge();
          return;
        }

        setBossCharging(true);
        bossChargingRef.current = true;

        bossChargeTimeoutRef.current = window.setTimeout(() => {
          if (!bossActiveRef.current || gameOverRef.current) return;

          setBossCharging(false);
          bossChargingRef.current = false;

          const base = bossPosRef.current;
          const cardinalProjectiles: Bullet[] = [
            { id: bulletIdCounterRef.current++, x: base.x, y: base.y, dx: 0, dy: -1, source: "BOSS" },
            { id: bulletIdCounterRef.current++, x: base.x + 1, y: base.y + 1, dx: 0, dy: 1, source: "BOSS" },
            { id: bulletIdCounterRef.current++, x: base.x, y: base.y + 1, dx: -1, dy: 0, source: "BOSS" },
            { id: bulletIdCounterRef.current++, x: base.x + 1, y: base.y, dx: 1, dy: 0, source: "BOSS" },
          ];

          const diagonalProjectiles: Bullet[] = [
            { id: bulletIdCounterRef.current++, x: base.x, y: base.y, dx: -1, dy: -1, source: "BOSS" },
            { id: bulletIdCounterRef.current++, x: base.x + 1, y: base.y, dx: 1, dy: -1, source: "BOSS" },
            { id: bulletIdCounterRef.current++, x: base.x, y: base.y + 1, dx: -1, dy: 1, source: "BOSS" },
            { id: bulletIdCounterRef.current++, x: base.x + 1, y: base.y + 1, dx: 1, dy: 1, source: "BOSS" },
          ];

          const hitTier = getBossHitScalingTier(bossHpRef.current);
          const phaseProjectiles: Bullet[] = [...cardinalProjectiles];
          if (hitTier >= 2) phaseProjectiles.push(diagonalProjectiles[0], diagonalProjectiles[3]);
          if (hitTier >= 3) phaseProjectiles.push(diagonalProjectiles[1], diagonalProjectiles[2]);

          const projectiles = phaseProjectiles.filter((b) => b.x >= 0 && b.x < GRID_SIZE && b.y >= 0 && b.y < GRID_SIZE);

          setBullets((prev) => [...prev, ...projectiles]);

          scheduleNextCharge();
        }, 2000);
      }, cycleMs);
    };

    scheduleNextCharge();

    return () => {
      if (bossChargeCycleTimeoutRef.current) clearTimeout(bossChargeCycleTimeoutRef.current);
      if (bossChargeTimeoutRef.current) clearTimeout(bossChargeTimeoutRef.current);
      bossWallDestroyApplyTimeoutRef.current.forEach((id) => clearTimeout(id));
      bossWallDestroyApplyTimeoutRef.current = [];
      bossPendingWallDestroyKeysRef.current.clear();
      bossChargeCycleTimeoutRef.current = null;
      bossChargeTimeoutRef.current = null;
      bossChargingRef.current = false;
      setBossCharging(false);
    };
  }, [bossActive, bossHp]);

  // Boss core shift window: every 20s, vulnerability shifts for 3s.
  useEffect(() => {
    if (bossCoreShiftIntervalRef.current) clearInterval(bossCoreShiftIntervalRef.current);
    if (bossCoreShiftEndTimeoutRef.current) clearTimeout(bossCoreShiftEndTimeoutRef.current);
    if (bossCoreShiftWarningTimeoutRef.current) clearTimeout(bossCoreShiftWarningTimeoutRef.current);
    if (!bossActive) return;

    bossCoreShiftIntervalRef.current = window.setInterval(() => {
      if (!bossActiveRef.current || gameOverRef.current) return;
      if (isPausedRef.current || isCountdownRef.current) return;
      if (showingWaveAnnouncementRef.current || showingWaveCompleteAnnouncementRef.current || showingBossAnnouncementRef.current) return;
      if (bossCoreShiftOffsetRef.current) return;

      const shiftCandidates: MoveDir[] = [
        { dx: 0, dy: -1 },
        { dx: 0, dy: 1 },
        { dx: -1, dy: 0 },
        { dx: 1, dy: 0 },
      ].filter((dir) => {
        const tile = { x: bossPosRef.current.x + dir.dx, y: bossPosRef.current.y + dir.dy };
        if (tile.x < 0 || tile.x >= GRID_SIZE || tile.y < 0 || tile.y >= GRID_SIZE) return false;
        if (wallTilesRef.current.has(`${tile.x},${tile.y}`)) return false;
        return true;
      });

      if (shiftCandidates.length === 0) return;
      const shift = shiftCandidates[Math.floor(Math.random() * shiftCandidates.length)];
      setBossCoreShiftOffset(shift);
      bossCoreShiftOffsetRef.current = shift;
      setShowCoreShiftWarning(true);

      if (bossCoreShiftWarningTimeoutRef.current) clearTimeout(bossCoreShiftWarningTimeoutRef.current);
      bossCoreShiftWarningTimeoutRef.current = window.setTimeout(() => {
        setShowCoreShiftWarning(false);
      }, 1200);

      if (bossCoreShiftEndTimeoutRef.current) clearTimeout(bossCoreShiftEndTimeoutRef.current);
      bossCoreShiftEndTimeoutRef.current = window.setTimeout(() => {
        setBossCoreShiftOffset(null);
        bossCoreShiftOffsetRef.current = null;
      }, BOSS_CORE_SHIFT_DURATION_MS);
    }, BOSS_CORE_SHIFT_INTERVAL_MS);

    return () => {
      if (bossCoreShiftIntervalRef.current) clearInterval(bossCoreShiftIntervalRef.current);
      if (bossCoreShiftEndTimeoutRef.current) clearTimeout(bossCoreShiftEndTimeoutRef.current);
      if (bossCoreShiftWarningTimeoutRef.current) clearTimeout(bossCoreShiftWarningTimeoutRef.current);
      bossCoreShiftIntervalRef.current = null;
      bossCoreShiftEndTimeoutRef.current = null;
      bossCoreShiftWarningTimeoutRef.current = null;
      setShowCoreShiftWarning(false);
      setBossCoreShiftOffset(null);
      bossCoreShiftOffsetRef.current = null;
    };
  }, [bossActive]);

  // Boss phase minions: 0 in phase 1, 2 in phase 2, 3 in phase 3.
  useEffect(() => {
    if (bossMinionIntervalRef.current) clearInterval(bossMinionIntervalRef.current);
    if (!bossActive) return;

    const spawnBossMinion = (occupied: Set<string>): Position | null => {
      for (let attempts = 0; attempts < 60; attempts++) {
        const x = 1 + Math.floor(Math.random() * 13);
        const y = 1 + Math.floor(Math.random() * 13);
        const key = `${x},${y}`;
        if (wallTilesRef.current.has(key)) continue;
        if (occupied.has(key)) continue;
        return { x, y };
      }
      return null;
    };

    bossMinionIntervalRef.current = window.setInterval(() => {
      if (!bossActiveRef.current || gameOverRef.current) return;
      if (isPausedRef.current || isCountdownRef.current) return;
      if (showingWaveAnnouncementRef.current || showingWaveCompleteAnnouncementRef.current || showingBossAnnouncementRef.current) return;

      const targetCount = getBossMinionTargetCount(bossHpRef.current);
      const player = currentPlayerPosRef.current;
      const powerUpsSnapshot = activePowerUpsRef.current;

      setGhostPositions((prev) => {
        let next = [...prev];

        if (next.length > targetCount) {
          next = next.slice(0, targetCount);
        }

        const occupied = new Set<string>();
        occupied.add(`${player.x},${player.y}`);
        for (const tile of getBossCoreTiles(bossPosRef.current)) {
          occupied.add(`${tile.x},${tile.y}`);
        }
        for (const g of next) {
          occupied.add(`${g.x},${g.y}`);
        }

        while (next.length < targetCount) {
          const minion = spawnBossMinion(occupied);
          if (!minion) break;
          next.push(minion);
          occupied.add(`${minion.x},${minion.y}`);
        }

        while (ghostAmmoEndTimesRef.current.length < next.length) ghostAmmoEndTimesRef.current.push(0);
        while (ghostShieldEndTimesRef.current.length < next.length) ghostShieldEndTimesRef.current.push(0);
        while (ghostLastShotTimesRef.current.length < next.length) ghostLastShotTimesRef.current.push(0);
        ghostAmmoEndTimesRef.current = ghostAmmoEndTimesRef.current.slice(0, next.length);
        ghostShieldEndTimesRef.current = ghostShieldEndTimesRef.current.slice(0, next.length);
        ghostLastShotTimesRef.current = ghostLastShotTimesRef.current.slice(0, next.length);

        const consumedPowerUpSpawnTimes = new Set<number>();

        const moved = next.map((ghost, idx) => {
          let chaseTarget = player;
          if (powerUpsSnapshot.length > 0) {
            let nearestPowerUp = powerUpsSnapshot[0];
            let nearestDist = Math.abs(ghost.x - nearestPowerUp.position.x) + Math.abs(ghost.y - nearestPowerUp.position.y);
            for (let i = 1; i < powerUpsSnapshot.length; i++) {
              const candidate = powerUpsSnapshot[i];
              const dist = Math.abs(ghost.x - candidate.position.x) + Math.abs(ghost.y - candidate.position.y);
              if (dist < nearestDist) {
                nearestDist = dist;
                nearestPowerUp = candidate;
              }
            }
            chaseTarget = nearestPowerUp.position;
          }

          const candidates: MoveDir[] = [
            { dx: Math.sign(chaseTarget.x - ghost.x), dy: 0 },
            { dx: 0, dy: Math.sign(chaseTarget.y - ghost.y) },
            { dx: -Math.sign(chaseTarget.x - ghost.x), dy: 0 },
            { dx: 0, dy: -Math.sign(chaseTarget.y - ghost.y) },
          ];

          for (const dir of candidates) {
            if (dir.dx === 0 && dir.dy === 0) continue;
            const nx = ghost.x + dir.dx;
            const ny = ghost.y + dir.dy;
            const key = `${nx},${ny}`;
            if (nx < 0 || nx >= GRID_SIZE || ny < 0 || ny >= GRID_SIZE) continue;
            if (wallTilesRef.current.has(key)) continue;
            if (getBossCoreTiles(bossPosRef.current).some((tile) => tile.x === nx && tile.y === ny)) continue;
            if (player.x === nx && player.y === ny) continue;
            if (next.some((other, otherIdx) => otherIdx !== idx && other.x === nx && other.y === ny)) continue;
            const nextPos = { x: nx, y: ny };
            const powerUp = powerUpsSnapshot.find(
              (item) =>
                !consumedPowerUpSpawnTimes.has(item.spawnedAt) &&
                item.position.x === nextPos.x &&
                item.position.y === nextPos.y,
            );

            if (powerUp) {
              consumedPowerUpSpawnTimes.add(powerUp.spawnedAt);
              const now = Date.now();
              const expiresAt = now + GHOST_POWER_UP_DURATION_MS;

              if (powerUp.type === "AMMO_RECHARGE") {
                ghostAmmoEndTimesRef.current[idx] = expiresAt;
                ghostLastShotTimesRef.current[idx] = now;
              } else if (powerUp.type === "SHIELD_RECHARGE") {
                ghostShieldEndTimesRef.current[idx] = expiresAt;
              } else if (powerUp.type === "FREEZE") {
                setIsPlayerFrozen(true);
                playerFrozenRef.current = true;
                if (playerFreezeTimeoutRef.current) clearTimeout(playerFreezeTimeoutRef.current);
                playerFreezeTimeoutRef.current = window.setTimeout(() => {
                  setIsPlayerFrozen(false);
                  playerFrozenRef.current = false;
                  playerFreezeTimeoutRef.current = null;
                }, PLAYER_FREEZE_DURATION_MS);
              }
            }

            return nextPos;
          }

          return ghost;
        });

        if (consumedPowerUpSpawnTimes.size > 0) {
          setActivePowerUps((current) => current.filter((powerUp) => !consumedPowerUpSpawnTimes.has(powerUp.spawnedAt)));
        }

        ghostCount.current = moved.length;
        return moved;
      });
    }, 700);

    return () => {
      if (bossMinionIntervalRef.current) clearInterval(bossMinionIntervalRef.current);
      bossMinionIntervalRef.current = null;
    };
  }, [bossActive, getBossCoreTiles]);

  // Boss minion shooting while AMMO_RECHARGE is active on that minion.
  useEffect(() => {
    if (!bossActive) return;

    const minionShootInterval = window.setInterval(() => {
      if (!bossActiveRef.current || gameOverRef.current) return;
      if (isPausedRef.current || isCountdownRef.current) return;
      if (showingWaveAnnouncementRef.current || showingWaveCompleteAnnouncementRef.current || showingBossAnnouncementRef.current) return;

      const now = Date.now();
      const configuredShootIntervalMs = getGhostShootIntervalMs(currentWaveRef.current);
      const shootIntervalMs = Number.isFinite(configuredShootIntervalMs) ? configuredShootIntervalMs : 3000;
      const player = currentPlayerPosRef.current;
      const minions = ghostPositionsRef.current;
      const newBullets: Bullet[] = [];

      for (let index = 0; index < minions.length; index++) {
        const ammoExpiresAt = ghostAmmoEndTimesRef.current[index] ?? 0;
        if (now >= ammoExpiresAt) continue;

        const lastShot = ghostLastShotTimesRef.current[index] ?? 0;
        if (now - lastShot < shootIntervalMs) continue;

        const shooterPos = minions[index];
        if (!shooterPos) continue;

        const deltaX = player.x - shooterPos.x;
        const deltaY = player.y - shooterPos.y;
        let shotDx = 0;
        let shotDy = 0;

        if (Math.abs(deltaX) >= Math.abs(deltaY)) {
          shotDx = Math.sign(deltaX);
        } else {
          shotDy = Math.sign(deltaY);
        }

        if (shotDx === 0 && shotDy === 0) continue;

        ghostLastShotTimesRef.current[index] = now;
        newBullets.push({
          id: bulletIdCounterRef.current++,
          x: shooterPos.x,
          y: shooterPos.y,
          dx: shotDx,
          dy: shotDy,
          source: "GHOST",
        });
      }

      if (newBullets.length > 0) {
        setBullets((prev) => [...prev, ...newBullets]);
      }
    }, 120);

    return () => {
      clearInterval(minionShootInterval);
    };
  }, [bossActive]);

  const move = useCallback((dx: number, dy: number) => {
    if (gameOverRef.current) return;
    if (bombAimingRef.current) return;
    if (playerFrozenRef.current) return;
    if (showingWaveCompleteAnnouncementRef.current || showingBossAnnouncementRef.current || showBossDefeatedRef.current || bossDefeatFreezeRef.current) return;
    
    // Update last player direction for shooting
    setLastPlayerDirection({ dx, dy });
    lastPlayerDirectionRef.current = { dx, dy };
    
    // Detect first move and start the game only outside tutorial mode.
    if (waitingForFirstMoveRef.current && !tutorialActiveRef.current) {
      startWaveOne();
    }
    
    setPlayerPos((prev) => {
      const nx = prev.x + dx;
      const ny = prev.y + dy;
      
      // Check boundaries based on current playable grid size
      const gridSize = playableGridSizeRef.current;
      const offset = Math.floor((GRID_SIZE - gridSize) / 2);
      const maxCoord = offset + gridSize;
      
      if (nx < offset || nx >= maxCoord || ny < offset || ny >= maxCoord) return prev;
      if (wallTilesRef.current.has(`${nx},${ny}`)) return prev;
      if (bossActiveRef.current) {
        const bossTiles = getBossCoreTiles(bossPosRef.current);
        if (bossTiles.some((tile) => tile.x === nx && tile.y === ny)) return prev;
      }
      
      const newPos = { x: nx, y: ny };
      playMoveSfx();

      const powerUp = activePowerUpsRef.current.find(
        (item) => item.position.x === newPos.x && item.position.y === newPos.y,
      );
      if (powerUp) {
        setActivePowerUps((current) => {
          const index = current.findIndex(
            (item) =>
              item.spawnedAt === powerUp.spawnedAt &&
              item.type === powerUp.type &&
              item.position.x === powerUp.position.x &&
              item.position.y === powerUp.position.y,
          );
          if (index === -1) return current;
          const next = [...current];
          next.splice(index, 1);
          return next;
        });
        activatePowerUpRef.current(powerUp.type);
      }

      currentPlayerPosRef.current = newPos;
      moveHistory.current.push({
        pos: newPos,
        time: Date.now() - gameStartTime.current,
      });

      if (tutorialActiveRef.current && tutorialStepIndexRef.current === 0) {
        setTutorialMovedDirs((prev) => {
          const next = { ...prev };
          if (dx === 0 && dy === -1) next.up = true;
          if (dx === 0 && dy === 1) next.down = true;
          if (dx === -1 && dy === 0) next.left = true;
          if (dx === 1 && dy === 0) next.right = true;
          if (next.up && next.down && next.left && next.right) {
            window.setTimeout(() => {
              if (tutorialActiveRef.current && tutorialStepIndexRef.current === 0) {
                advanceTutorialStep();
              }
            }, 120);
          }
          return next;
        });
      }

      // Record this move direction into each ghost's private movement array.
      for (let i = 0; i < ghostCount.current; i++) {
        const arr = ghostMoveHistories.current[i];
        if (!arr) continue;
        arr.push({ dx, dy });
      }
      return newPos;
    });
  }, [advanceTutorialStep, getBossCoreTiles, startWaveOne]);

  // Score timer
  useEffect(() => {
    scoreIntervalRef.current = window.setInterval(() => {
      if (gameOverRef.current || isPausedRef.current || isCountdownRef.current || waitingForFirstMoveRef.current || showingWaveCompleteAnnouncementRef.current || showingBossAnnouncementRef.current || showBossDefeatedRef.current || bossDefeatFreezeRef.current) return;
      setScore((s) => s + 1);
    }, 1000);
    return () => {
      if (scoreIntervalRef.current) clearInterval(scoreIntervalRef.current);
      scoreIntervalRef.current = null;
    };
  }, []);

  // Ghost spawner — spawns ghosts based on current wave config
  // This effect runs when the current wave changes or when the first move
  // occurs (waitingForFirstMove flips false). It schedules `runSpawnCycle`
  // but respects both the initial "move to start" delay and the wave
  // announcement pause.
  useEffect(() => {
    const isTooCloseToOtherGhosts = (position: Position, ghosts: Position[], excludedIndex: number = -1) => {
      return ghosts.some((ghost, index) => {
        if (index === excludedIndex) return false;
        return Math.abs(ghost.x - position.x) <= 1 && Math.abs(ghost.y - position.y) <= 1;
      });
    };

    const startGhostMovementInterval = (ghostId: number, fallbackSpawnPos?: Position) => {
      const currentIndex = ghostIdsRef.current.indexOf(ghostId);
      if (currentIndex === -1) return;

      const existingInterval = ghostIntervals.current[currentIndex];
      if (existingInterval !== undefined) {
        clearInterval(existingInterval);
      }

      const id = window.setInterval(() => {
        try {
          if (isPausedRef.current || isCountdownRef.current) return;
          if (freezeActiveRef.current) return;
          if (gameOverRef.current) {
            clearInterval(id);
            return;
          }
          if (showingWaveAnnouncementRef.current || showingWaveCompleteAnnouncementRef.current || showingBossAnnouncementRef.current) return;

          const liveGhostIndex = ghostIdsRef.current.indexOf(ghostId);
          if (liveGhostIndex === -1) {
            clearInterval(id);
            return;
          }

          const spawnPosI = ghostSpawnPositions.current[liveGhostIndex] ?? fallbackSpawnPos;

          setGhostPositions((prev) => {
            try {
              const updated = [...prev];
              while (updated.length < ghostIdsRef.current.length) {
                const i = updated.length;
                updated.push(ghostSpawnPositions.current[i] ?? { x: CENTER, y: CENTER });
              }

              const indexNow = ghostIdsRef.current.indexOf(ghostId);
              if (indexNow === -1) return prev;

              const currentPos = updated[indexNow] ?? spawnPosI ?? { x: CENTER, y: CENTER };
              const now = Date.now();
              const playerTarget = currentPlayerPosRef.current;
              let targetPos = playerTarget;
              const activePowerUps = activePowerUpsRef.current;
              if (activePowerUps.length > 0) {
                let chosenPowerUp: ActivePowerUp | null = null;
                let chosenDistance = Number.POSITIVE_INFINITY;

                for (const powerUp of activePowerUps) {
                  let nearestGhostIndex = -1;
                  let nearestGhostDistance = Number.POSITIVE_INFINITY;
                  for (let i = 0; i < updated.length; i++) {
                    const ghostPos = updated[i];
                    if (!ghostPos) continue;
                    const distance = manhattanDistance(ghostPos, powerUp.position);
                    if (distance > GHOST_POWER_UP_DETECTION_RADIUS) continue;
                    const nearestGhostId = nearestGhostIndex === -1 ? Number.MAX_SAFE_INTEGER : (ghostIdsRef.current[nearestGhostIndex] ?? nearestGhostIndex);
                    const candidateGhostId = ghostIdsRef.current[i] ?? i;
                    if (distance < nearestGhostDistance || (distance === nearestGhostDistance && candidateGhostId < nearestGhostId)) {
                      nearestGhostDistance = distance;
                      nearestGhostIndex = i;
                    }
                  }

                  if (nearestGhostIndex !== indexNow) continue;

                  const distanceToPowerUp = manhattanDistance(currentPos, powerUp.position);
                  if (distanceToPowerUp < chosenDistance) {
                    chosenDistance = distanceToPowerUp;
                    chosenPowerUp = powerUp;
                  }
                }

                if (chosenPowerUp) {
                  targetPos = chosenPowerUp.position;
                }
              }
              const waveGridSize = playableGridSizeRef.current;
              const waveGridOffset = Math.floor((GRID_SIZE - waveGridSize) / 2);
              const waveMaxCoord = waveGridOffset + waveGridSize;

              const tileKey = (p: Position) => `${p.x},${p.y}`;
              const occupiedByOtherGhosts = new Set<string>();
              for (let i = 0; i < updated.length; i++) {
                if (i !== indexNow) occupiedByOtherGhosts.add(tileKey(updated[i]));
              }

              const lastMove = ghostLastMoveDirections.current[indexNow] ?? { dx: 0, dy: 0 };
              const moveAttemptsWithoutProgress = ghostMovesWithoutPlayerProgressRef.current[indexNow] ?? 0;
              const shouldForceDifferentDirection = moveAttemptsWithoutProgress >= GHOST_STUCK_MOVE_THRESHOLD;

              let chosenDir = chooseGhostDirection({
                currentPos,
                targetPos,
                lastMove,
                minCoord: waveGridOffset,
                maxCoord: waveMaxCoord,
                wallTiles: wallTilesRef.current,
                blockedTiles: occupiedByOtherGhosts,
                forceAlternativeDirection: shouldForceDifferentDirection,
              });

              let resolvedPos = currentPos;

              if (chosenDir) {
                const nextPos: Position = { x: currentPos.x + chosenDir.dx, y: currentPos.y + chosenDir.dy };
                if (isTooCloseToOtherGhosts(nextPos, updated, indexNow)) {
                  const nonCrowdingBlockedTiles = new Set<string>(occupiedByOtherGhosts);
                  for (let i = 0; i < updated.length; i++) {
                    if (i === indexNow) continue;
                    const ghost = updated[i];
                    nonCrowdingBlockedTiles.add(`${ghost.x + 1},${ghost.y}`);
                    nonCrowdingBlockedTiles.add(`${ghost.x - 1},${ghost.y}`);
                    nonCrowdingBlockedTiles.add(`${ghost.x},${ghost.y + 1}`);
                    nonCrowdingBlockedTiles.add(`${ghost.x},${ghost.y - 1}`);
                  }
                  const nonCrowdingDir = chooseGhostDirection({
                    currentPos,
                    targetPos,
                    lastMove,
                    minCoord: waveGridOffset,
                    maxCoord: waveMaxCoord,
                    wallTiles: wallTilesRef.current,
                    blockedTiles: nonCrowdingBlockedTiles,
                    forceAlternativeDirection: shouldForceDifferentDirection,
                  });
                  if (nonCrowdingDir) {
                    chosenDir = nonCrowdingDir;
                  }
                }

                const resolvedNextPos: Position = { x: currentPos.x + chosenDir.dx, y: currentPos.y + chosenDir.dy };
                updated[indexNow] = resolvedNextPos;
                resolvedPos = resolvedNextPos;
                ghostLastMoveDirections.current[indexNow] = chosenDir;
                ghostLastMoveAtRef.current[indexNow] = Date.now();

                const powerUp = activePowerUpsRef.current.find(
                  (item) => item.position.x === resolvedNextPos.x && item.position.y === resolvedNextPos.y,
                );
                if (powerUp) {
                  const expiresAt = now + GHOST_POWER_UP_DURATION_MS;
                  if (powerUp.type === "AMMO_RECHARGE") {
                    ghostAmmoEndTimesRef.current[indexNow] = expiresAt;
                    ghostLastShotTimesRef.current[indexNow] = now;
                  } else if (powerUp.type === "SHIELD_RECHARGE") {
                    ghostShieldEndTimesRef.current[indexNow] = expiresAt;
                  } else if (powerUp.type === "FREEZE") {
                    setIsPlayerFrozen(true);
                    playerFrozenRef.current = true;
                    if (playerFreezeTimeoutRef.current) clearTimeout(playerFreezeTimeoutRef.current);
                    playerFreezeTimeoutRef.current = window.setTimeout(() => {
                      setIsPlayerFrozen(false);
                      playerFrozenRef.current = false;
                      playerFreezeTimeoutRef.current = null;
                    }, PLAYER_FREEZE_DURATION_MS);
                  }

                  setActivePowerUps((current) => {
                    const index = current.findIndex(
                      (item) =>
                        item.spawnedAt === powerUp.spawnedAt &&
                        item.type === powerUp.type &&
                        item.position.x === powerUp.position.x &&
                        item.position.y === powerUp.position.y,
                    );
                    if (index === -1) return current;
                    const next = [...current];
                    next.splice(index, 1);
                    return next;
                  });
                }
              }

              const previousPlayerDistance = ghostLastPlayerDistancesRef.current[indexNow] ?? manhattanDistance(currentPos, playerTarget);
              const currentPlayerDistance = manhattanDistance(resolvedPos, playerTarget);
              ghostLastPlayerDistancesRef.current[indexNow] = currentPlayerDistance;
              let movesWithoutProgress = moveAttemptsWithoutProgress;
              if (currentPlayerDistance < previousPlayerDistance) {
                movesWithoutProgress = 0;
              } else {
                movesWithoutProgress += 1;
              }
              if (shouldForceDifferentDirection && chosenDir) {
                movesWithoutProgress = 0;
              }
              ghostMovesWithoutPlayerProgressRef.current[indexNow] = movesWithoutProgress;

              return updated;
            } catch (error) {
              console.error("Ghost movement update error", {
                error,
                ghostId,
                ghostCount: ghostCount.current,
              });
              return prev;
            }
          });
        } catch (error) {
          console.error("Ghost interval error", {
            error,
            ghostId,
            wave: currentWaveRef.current,
          });
        }
      }, getWaveConfig(currentWaveRef.current).moveInterval);

      const liveIndexAfterStart = ghostIdsRef.current.indexOf(ghostId);
      if (liveIndexAfterStart !== -1) {
        ghostIntervals.current[liveIndexAfterStart] = id;
      }
    };

    // spawnGhost creates the ghost data and movement interval. It is only
    // invoked by `runSpawnCycle` below.
    const spawnGhost = (ghostIndex: number, ghostId: number, forcedPos: Position) => {
      if (isPausedRef.current || isCountdownRef.current || gameOverRef.current) return;

      const spawnTime = Date.now() - gameStartTime.current;
      ghostSpawnTimes.current[ghostIndex] = spawnTime;
      ghostSpawnPositions.current[ghostIndex] = forcedPos;
      ghostMoveHistories.current[ghostIndex] = [];
      ghostMoveCursors.current[ghostIndex] = 0;
      ghostLastMoveDirections.current[ghostIndex] = { dx: 0, dy: 0 };
      ghostAmmoEndTimesRef.current[ghostIndex] = 0;
      ghostShieldEndTimesRef.current[ghostIndex] = 0;
      ghostLastShotTimesRef.current[ghostIndex] = 0;
      ghostIdsRef.current[ghostIndex] = ghostId;
      ghostLastMoveAtRef.current[ghostIndex] = Date.now();
      ghostMovesWithoutPlayerProgressRef.current[ghostIndex] = 0;
      ghostLastPlayerDistancesRef.current[ghostIndex] = manhattanDistance(forcedPos, currentPlayerPosRef.current);

      setGhostPositions((prev) => {
        const updated = [...prev];
        while (updated.length <= ghostIndex) {
          const i = updated.length;
          updated.push(ghostSpawnPositions.current[i] ?? { x: CENTER, y: CENTER });
        }
        updated[ghostIndex] = forcedPos;
        return updated;
      });

      startGhostMovementInterval(ghostId, forcedPos);

      const shootId = window.setInterval(() => {
        try {
          if (isPausedRef.current || isCountdownRef.current) return;
          if (freezeActiveRef.current) return;
          if (showingWaveAnnouncementRef.current || showingWaveCompleteAnnouncementRef.current || showingBossAnnouncementRef.current) return;
          if (gameOverRef.current) {
            clearInterval(shootId);
            return;
          }

          const liveGhostIndex = ghostIdsRef.current.indexOf(ghostId);
          if (liveGhostIndex === -1) {
            clearInterval(shootId);
            return;
          }

          const now = Date.now();

          // Ghosts can only shoot while AMMO_RECHARGE is active on that ghost.
          const ammoExpiresAt = ghostAmmoEndTimesRef.current[liveGhostIndex] ?? 0;
          if (now >= ammoExpiresAt) return;

          const lastShot = ghostLastShotTimesRef.current[liveGhostIndex] ?? 0;
          const configuredShootIntervalMs = getGhostShootIntervalMs(currentWaveRef.current);
          const shootIntervalMs = Number.isFinite(configuredShootIntervalMs) ? configuredShootIntervalMs : 3000;
          if (now - lastShot < shootIntervalMs) return;

          const shooterPos = ghostPositionsRef.current[liveGhostIndex];
          if (!shooterPos) return;

          const target = currentPlayerPosRef.current;
          const deltaX = target.x - shooterPos.x;
          const deltaY = target.y - shooterPos.y;

          let shotDx = 0;
          let shotDy = 0;
          if (Math.abs(deltaX) >= Math.abs(deltaY)) {
            shotDx = Math.sign(deltaX);
          } else {
            shotDy = Math.sign(deltaY);
          }

          if (shotDx === 0 && shotDy === 0) return;

          ghostLastShotTimesRef.current[liveGhostIndex] = now;
          setBullets((prevBullets) => [
            ...prevBullets,
            {
              id: bulletIdCounterRef.current++,
              x: shooterPos.x,
              y: shooterPos.y,
              dx: shotDx,
              dy: shotDy,
              source: "GHOST",
            },
          ]);
        } catch (error) {
          console.error("Ghost shoot interval error", {
            error,
            ghostId,
            wave: currentWaveRef.current,
          });
        }
      }, 100);
      ghostShootIntervalsRef.current[ghostIndex] = shootId;
    };

    if (ghostWatchdogIntervalRef.current) {
      clearInterval(ghostWatchdogIntervalRef.current);
      ghostWatchdogIntervalRef.current = null;
    }
    ghostWatchdogIntervalRef.current = window.setInterval(() => {
      if (gameOverRef.current || isPausedRef.current || isCountdownRef.current) return;
      if (showingWaveAnnouncementRef.current || showingWaveCompleteAnnouncementRef.current || showingBossAnnouncementRef.current || freezeActiveRef.current) return;

      const now = Date.now();
      for (let index = 0; index < ghostIdsRef.current.length; index++) {
        const ghostId = ghostIdsRef.current[index];
        if (ghostId === undefined) continue;

        const movementIntervalId = ghostIntervals.current[index];
        const lastMovedAt = ghostLastMoveAtRef.current[index] ?? now;
        if (movementIntervalId === undefined || now - lastMovedAt > 2000) {
          startGhostMovementInterval(ghostId, ghostSpawnPositions.current[index]);
        }
      }
    }, 2000);

    // New linear spawn cycle per your spec. It uses a single 2000ms timeout for
    // the global warning (grid border flash), then spawns and schedules the
    // next cycle after the wave spawnInterval.
    const scheduleSpawnCycle = (delay: number) => {
      if (pendingSpawnRef.current.timeoutId) clearTimeout(pendingSpawnRef.current.timeoutId);
      pendingSpawnRef.current.timeoutId = window.setTimeout(runSpawnCycle, delay);
    };

    const runSpawnCycle = () => {
      if (bossActiveRef.current) {
        scheduleSpawnCycle(300);
        return;
      }
      if (isPausedRef.current || isCountdownRef.current) {
        scheduleSpawnCycle(100);
        return;
      }
      if (gameOverRef.current) return;
      if (waveClearPhaseRef.current) return;
      // Pause spawning if wave announcement is showing
      if (showingWaveAnnouncementRef.current || showingWaveCompleteAnnouncementRef.current || showingBossAnnouncementRef.current) {
        scheduleSpawnCycle(100);
        return;
      }

      // enforce 3 second grace period after wave start (which we set when announcement ends)
      if (waveStartTimeRef.current !== null) {
        const elapsed = Date.now() - waveStartTimeRef.current;
        if (elapsed < 3000) {
          scheduleSpawnCycle(3000 - elapsed);
          return;
        }
      }

      const waveConfig = getWaveConfig(currentWaveRef.current);

      // If too many ghosts, wait and try again after spawnInterval
      if (ghostCount.current >= waveConfig.maxGhosts) {
        scheduleSpawnCycle(waveConfig.spawnInterval);
        return;
      }

      // Step 1: pick random position and store
      const gridSize = playableGridSizeRef.current;
      const offset = Math.floor((GRID_SIZE - gridSize) / 2);
      const spawnCandidates: Position[] = [];
      for (let x = offset; x < offset + gridSize; x++) {
        for (let y = offset; y < offset + gridSize; y++) {
          const candidate = { x, y };
          if (wallTilesRef.current.has(`${candidate.x},${candidate.y}`)) continue;
          if (isTooCloseToOtherGhosts(candidate, ghostPositionsRef.current)) continue;
          spawnCandidates.push(candidate);
        }
      }
      if (spawnCandidates.length === 0) {
        scheduleSpawnCycle(waveConfig.spawnInterval);
        return;
      }
      const position = spawnCandidates[Math.floor(Math.random() * spawnCandidates.length)];
      pendingSpawnRef.current.position = position;
      // Spawn immediately; warning will be added inside spawnGhost for the grace period
      if (isPausedRef.current || isCountdownRef.current) {
        scheduleSpawnCycle(100);
        return;
      }
      const ghostIndex = ghostCount.current;
      const ghostId = ghostIdCounterRef.current++;
      spawnGhost(ghostIndex, ghostId, position);
      if (isPausedRef.current || isCountdownRef.current) {
        scheduleSpawnCycle(100);
        return;
      }
      ghostCount.current = ghostCount.current + 1;

      // Schedule next cycle after spawnInterval
      scheduleSpawnCycle(waveConfig.spawnInterval);
    };

    // Start spawn cycle when appropriate: only after first move and only if not paused.
    // Actual spawn delay is enforced inside runSpawnCycle using waveStartTimeRef.
    if (firstMoveTimeRef.current !== null) {
      // schedule immediately; runSpawnCycle will hold off for grace period or announcement
      if (spawnTimeoutRef.current) clearTimeout(spawnTimeoutRef.current);
      spawnTimeoutRef.current = window.setTimeout(runSpawnCycle, 0);
    }


    return () => {
      if (spawnTimeoutRef.current) clearTimeout(spawnTimeoutRef.current);
      if (pendingSpawnRef.current.timeoutId) clearTimeout(pendingSpawnRef.current.timeoutId);
      spawnTimeoutRef.current = null;
      pendingSpawnRef.current.timeoutId = undefined;
      ghostIntervals.current.forEach((id) => clearInterval(id));
      ghostShootIntervalsRef.current.forEach((id) => clearInterval(id));
      if (ghostWatchdogIntervalRef.current) {
        clearInterval(ghostWatchdogIntervalRef.current);
        ghostWatchdogIntervalRef.current = null;
      }
      ghostIntervals.current = [];
      ghostShootIntervalsRef.current = [];
    };
  }, [bossActive, currentWave, waitingForFirstMove]);

  // Wave progression timer
  useEffect(() => {
    if (powerUpSpawnIntervalRef.current) clearInterval(powerUpSpawnIntervalRef.current);
    const spawnInterval = 8000;

    powerUpSpawnIntervalRef.current = window.setInterval(() => {
      try {
        if (gameOverRef.current || isPausedRef.current || isCountdownRef.current) return;
        if (showBossDefeatedRef.current || bossDefeatFreezeRef.current) return;
        if (waitingForFirstMoveRef.current || showingWaveAnnouncementRef.current || showingWaveCompleteAnnouncementRef.current || showingBossAnnouncementRef.current) return;
        if (activePowerUpsRef.current.length >= 3) return;

        const gridSize = playableGridSizeRef.current;
        const offset = Math.floor((GRID_SIZE - gridSize) / 2);
        const maxCoord = offset + gridSize;

        const occupied = new Set<string>();
        occupied.add(`${currentPlayerPosRef.current.x},${currentPlayerPosRef.current.y}`);
        for (const gp of ghostPositionsRef.current) {
          occupied.add(`${gp.x},${gp.y}`);
        }
        for (const powerUp of activePowerUpsRef.current) {
          occupied.add(`${powerUp.position.x},${powerUp.position.y}`);
        }

        const available: Position[] = [];
        for (let x = offset; x < maxCoord; x++) {
          for (let y = offset; y < maxCoord; y++) {
            const key = `${x},${y}`;
            if (wallTilesRef.current.has(key)) continue;
            if (!occupied.has(key)) available.push({ x, y });
          }
        }

        if (available.length === 0) return;
        const position = available[Math.floor(Math.random() * available.length)];
        const types: PowerUpType[] = ["BOMB", "FREEZE", "GRID_EXPAND", "AMMO_RECHARGE", "SHIELD_RECHARGE"];
        if (gridSize < GRID_SIZE) {
          types.push("GRID_EXPAND");
        }
        if (shieldChargesRef.current < 3) {
          types.push("SHIELD_RECHARGE");
        }
        const type = types[Math.floor(Math.random() * types.length)];
        setActivePowerUps((current) => [...current, { type, position, spawnedAt: Date.now() }]);
      } catch (error) {
        console.error("Power-up spawn error", {
          error,
          wave: currentWaveRef.current,
          gridSize: playableGridSizeRef.current,
        });
      }
    }, spawnInterval);

    return () => {
      if (powerUpSpawnIntervalRef.current) clearInterval(powerUpSpawnIntervalRef.current);
      powerUpSpawnIntervalRef.current = null;
    };
  }, [currentWave]);

  useEffect(() => {
    return () => {
      if (waveAnnounceTimeoutRef.current) clearTimeout(waveAnnounceTimeoutRef.current);
      if (waveCompleteTimeoutRef.current) clearTimeout(waveCompleteTimeoutRef.current);
      if (waveClearDelayTimeoutRef.current) clearTimeout(waveClearDelayTimeoutRef.current);
      if (shieldEndTimeoutRef.current) clearTimeout(shieldEndTimeoutRef.current);
      countdownTimeoutsRef.current.forEach((id) => clearTimeout(id));
      countdownTimeoutsRef.current = [];
      if (freezeTimeoutRef.current) clearTimeout(freezeTimeoutRef.current);
      if (bombFlashTimeoutRef.current) clearTimeout(bombFlashTimeoutRef.current);
      if (bombExplosionTimeoutRef.current) clearTimeout(bombExplosionTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    const advanceWave = () => {
      waveClearAdvanceQueuedRef.current = false;
      if (waveClearDelayTimeoutRef.current) {
        clearTimeout(waveClearDelayTimeoutRef.current);
        waveClearDelayTimeoutRef.current = null;
      }
      const completedWave = currentWaveRef.current;
      setIsWaveClearPhase(false);
      waveClearPhaseRef.current = false;
      setCompletedWaveNumber(completedWave);
      showingWaveCompleteAnnouncementRef.current = true;
      setShowingWaveCompleteAnnouncement(true);

      if (waveCompleteTimeoutRef.current) clearTimeout(waveCompleteTimeoutRef.current);
      waveCompleteTimeoutRef.current = window.setTimeout(() => {
        showingWaveCompleteAnnouncementRef.current = false;
        setShowingWaveCompleteAnnouncement(false);

        if (completedWave === 5 && !bossOneDefeatedRef.current) {
          beginBossAnnouncementThenFight();
          return;
        }

        setCurrentWave((prev) => {
          const nextWave = prev + 1;
          currentWaveRef.current = nextWave;
          waveStartTimeRef.current = Date.now();
          ghostCount.current = 0;
          setGhostPositions([]);
          setShowingWaveAnnouncement(true);
          
          const targetGridSize = getWaveConfig(nextWave).playableGridSize;
          setPlayableGridSize((prev) => {
            if (prev === targetGridSize) return prev;
            return prev + (targetGridSize > prev ? 1 : -1);
          });
          const safeWaveStartPos = findNearestOpenTile(
            { x: CENTER, y: CENTER },
            nextWave,
            targetGridSize,
          );
          setPlayerPos(safeWaveStartPos);
          currentPlayerPosRef.current = safeWaveStartPos;
          moveHistory.current.push({
            pos: safeWaveStartPos,
            time: Date.now() - gameStartTime.current,
          });
          setActivePowerUps([]);
          setIsFreezeActive(false);
          setIsPlayerFrozen(false);
          setBombFlashActive(false);
          setIsBombAiming(false);
          setBombCrosshair(null);
          setBombExplosion(null);
          bombAimingRef.current = false;
          bombCrosshairRef.current = null;

          // Clear existing ghost intervals and positions
          ghostIntervals.current.forEach((id) => clearInterval(id));
          ghostShootIntervalsRef.current.forEach((id) => clearInterval(id));
          ghostIntervals.current = [];
          ghostShootIntervalsRef.current = [];
          ghostSpawnTimes.current = [];
          ghostSpawnPositions.current = [];
          ghostMoveHistories.current = [];
          ghostMoveCursors.current = [];
          ghostLastMoveDirections.current = [];
          ghostAmmoEndTimesRef.current = [];
          ghostShieldEndTimesRef.current = [];
          ghostLastShotTimesRef.current = [];
          ghostIdsRef.current = [];
          ghostLastMoveAtRef.current = [];

          // Clear spawn timeout to let it restart with new wave config
          if (spawnTimeoutRef.current) clearTimeout(spawnTimeoutRef.current);
          if (pendingSpawnRef.current.timeoutId) clearTimeout(pendingSpawnRef.current.timeoutId);
          if (freezeTimeoutRef.current) clearTimeout(freezeTimeoutRef.current);
          if (playerFreezeTimeoutRef.current) clearTimeout(playerFreezeTimeoutRef.current);
          if (bombFlashTimeoutRef.current) clearTimeout(bombFlashTimeoutRef.current);
          if (bombExplosionTimeoutRef.current) clearTimeout(bombExplosionTimeoutRef.current);
          if (powerUpExpireTimeoutRef.current) clearTimeout(powerUpExpireTimeoutRef.current);
          if (powerUpClockIntervalRef.current) clearInterval(powerUpClockIntervalRef.current);
          
          // Schedule restart of spawning after a short delay to let announcement show
          if (waveAnnounceTimeoutRef.current) clearTimeout(waveAnnounceTimeoutRef.current);
          waveAnnounceTimeoutRef.current = window.setTimeout(() => {
            if (isPausedRef.current || isCountdownRef.current) return;
            setShowingWaveAnnouncement(false);
          }, 3000); // 0.5s slide in + 2s hold + 0.5s slide out
          
          return nextWave;
        });
      }, ANNOUNCEMENT_TOTAL_MS);
    };

    waveTimerIntervalRef.current = window.setInterval(() => {
      if (bossActiveRef.current) return;
      if (showBossDefeatedRef.current || bossDefeatFreezeRef.current || showingBossAnnouncementRef.current) return;
      if (gameOverRef.current || isPausedRef.current || isCountdownRef.current || waitingForFirstMoveRef.current || showingWaveAnnouncementRef.current || showingWaveCompleteAnnouncementRef.current) return;
      const waveConfig = getWaveConfig(currentWaveRef.current);
      if (waveConfig.surviveDuration === null) return;

      if (waveClearPhaseRef.current) {
        if (ghostCount.current === 0) {
          if (!waveClearAdvanceQueuedRef.current) {
            waveClearAdvanceQueuedRef.current = true;
            if (waveClearDelayTimeoutRef.current) clearTimeout(waveClearDelayTimeoutRef.current);
            waveClearDelayTimeoutRef.current = window.setTimeout(() => {
              waveClearDelayTimeoutRef.current = null;
              if (gameOverRef.current) {
                waveClearAdvanceQueuedRef.current = false;
                return;
              }
              if (!waveClearPhaseRef.current || ghostCount.current > 0) {
                waveClearAdvanceQueuedRef.current = false;
                return;
              }
              advanceWave();
            }, 2000);
          }
        }
        return;
      }

      if (waveStartTimeRef.current === null) return;

      const timeSinceWaveStart = Date.now() - waveStartTimeRef.current;
      if (timeSinceWaveStart >= waveConfig.surviveDuration) {
        if (ghostCount.current === 0) {
          advanceWave();
        } else {
          setIsWaveClearPhase(true);
          waveClearPhaseRef.current = true;
          waveClearAdvanceQueuedRef.current = false;
          if (waveClearDelayTimeoutRef.current) {
            clearTimeout(waveClearDelayTimeoutRef.current);
            waveClearDelayTimeoutRef.current = null;
          }
        }
      }
    }, 100);

    return () => {
      if (waveTimerIntervalRef.current) clearInterval(waveTimerIntervalRef.current);
      if (waveAnnounceTimeoutRef.current) clearTimeout(waveAnnounceTimeoutRef.current);
      if (waveCompleteTimeoutRef.current) clearTimeout(waveCompleteTimeoutRef.current);
      if (waveClearDelayTimeoutRef.current) clearTimeout(waveClearDelayTimeoutRef.current);
    };
  }, [beginBossAnnouncementThenFight, findNearestOpenTile]);

  useEffect(() => {
    const safeStartPos = findNearestOpenTile(
      { x: CENTER, y: CENTER },
      currentWaveRef.current,
      playableGridSizeRef.current,
    );
    if (safeStartPos.x === playerPos.x && safeStartPos.y === playerPos.y) return;
    setPlayerPos(safeStartPos);
    currentPlayerPosRef.current = safeStartPos;
    moveHistory.current = [{ pos: safeStartPos, time: 0 }];
  }, [findNearestOpenTile]);

  // Collision detection — after grace, if player is on same tile as ghost it's game over
  useEffect(() => {
    // TEMP: Ghost collision detection disabled.
    return;
    if (gameOverRef.current || isPaused || isCountdown) return;
    if (isShieldActive) return; // Shield is active, no collision
    const now = Date.now() - gameStartTime.current;
    for (let i = 0; i < ghostPositions.length; i++) {
      const gp = ghostPositions[i];
      const spawnTime = ghostSpawnTimes.current[i];
      if (spawnTime === undefined) continue;
      if (now - spawnTime < GHOST_GRACE_PERIOD) continue; // Grace: no collision
      if (gp.x === playerPos.x && gp.y === playerPos.y) {
        endGame(score);
        return;
      }
    }
  }, [playerPos, ghostPositions, score, endGame, isPaused, isCountdown, isShieldActive]);

  // Keyboard controls
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (isContinueScreenRef.current) return;
      if (tutorialActiveRef.current && e.key === "Escape") {
        e.preventDefault();
        skipTutorial();
        return;
      }
      if (gameOverRef.current || isPausedRef.current || isCountdownRef.current) return;
      if (showingWaveCompleteAnnouncementRef.current || showingBossAnnouncementRef.current || showBossDefeatedRef.current || bossDefeatFreezeRef.current) return;
      if (bombAimingRef.current) {
        switch (e.key) {
          case "ArrowUp": e.preventDefault(); moveBombCrosshair(0, -1); break;
          case "ArrowDown": e.preventDefault(); moveBombCrosshair(0, 1); break;
          case "ArrowLeft": e.preventDefault(); moveBombCrosshair(-1, 0); break;
          case "ArrowRight": e.preventDefault(); moveBombCrosshair(1, 0); break;
          case " ": e.preventDefault(); dropBombAtCrosshair(); break;
          case "Escape": e.preventDefault(); cancelBombAiming(); break;
          case "z":
          case "Z": e.preventDefault(); cancelBombAiming(); break;
        }
        return;
      }
      // Allow movement even while waiting for first move
      switch (e.key) {
        case "ArrowUp": e.preventDefault(); move(0, -1); break;
        case "ArrowDown": e.preventDefault(); move(0, 1); break;
        case "ArrowLeft": e.preventDefault(); move(-1, 0); break;
        case "ArrowRight": e.preventDefault(); move(1, 0); break;
        case " ":
          e.preventDefault();
          spacebarHeldRef.current = true;
          break;
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === " ") {
        e.preventDefault();
        spacebarHeldRef.current = false;
      }
    };
    window.addEventListener("keydown", handleKey);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [skipTutorial]);

  // Pause/Resume toggle with Z key
  useEffect(() => {
    const handlePauseToggle = (e: KeyboardEvent) => {
      if (isContinueScreenRef.current) return;
      if (gameOverRef.current) return;
      if (bombAimingRef.current && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        cancelBombAiming();
        return;
      }
      if (e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (bossDefeatFreezeRef.current) return;
        if (isPausedRef.current) {
          // Resume: start countdown
          countdownTimeoutsRef.current.forEach((id) => clearTimeout(id));
          countdownTimeoutsRef.current = [];
          setIsPaused(false);
          setIsCountdown(true);
          setCountdownValue(3);

          const t1 = window.setTimeout(() => setCountdownValue(2), 1000);
          const t2 = window.setTimeout(() => setCountdownValue(1), 2000);
          const t3 = window.setTimeout(() => setCountdownValue("GO"), 3000);
          const t4 = window.setTimeout(() => {
            setIsCountdown(false);
            setCountdownValue(null);
          }, 3400);
          countdownTimeoutsRef.current = [t1, t2, t3, t4];
        } else if (!isCountdownRef.current) {
          // Pause if not already paused or in countdown
          setIsPaused(true);
        }
      }
    };
    window.addEventListener("keydown", handlePauseToggle);
    return () => window.removeEventListener("keydown", handlePauseToggle);
  }, [cancelBombAiming]);

  // Reset pause menu cursor to first option whenever the pause menu opens
  useEffect(() => {
    if (isPaused) setPauseMenuIndex(0);
  }, [isPaused]);

  // Pause menu keyboard navigation — Up/Down to move cursor, Enter to confirm
  // Only active while isPaused is true; does not interfere with player movement
  useEffect(() => {
    if (!isPaused) return;
    const handlePauseMenuKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setPauseMenuIndex((prev) => (prev - 1 + 2) % 2);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setPauseMenuIndex((prev) => (prev + 1) % 2);
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (pauseMenuIndex === 0) {
          // RESUME
          countdownTimeoutsRef.current.forEach((id) => clearTimeout(id));
          countdownTimeoutsRef.current = [];
          setIsPaused(false);
          setIsCountdown(true);
          setCountdownValue(3);
          const t1 = window.setTimeout(() => setCountdownValue(2), 1000);
          const t2 = window.setTimeout(() => setCountdownValue(1), 2000);
          const t3 = window.setTimeout(() => setCountdownValue("GO"), 3000);
          const t4 = window.setTimeout(() => {
            setIsCountdown(false);
            setCountdownValue(null);
          }, 3400);
          countdownTimeoutsRef.current = [t1, t2, t3, t4];
        } else {
          // HOME
          navigate("/");
        }
      }
    };
    window.addEventListener("keydown", handlePauseMenuKey);
    return () => window.removeEventListener("keydown", handlePauseMenuKey);
  }, [isPaused, pauseMenuIndex, navigate]);

  // Shoot a bullet in the last direction moved
  const shootBullet = useCallback(() => {
    if (bombAimingRef.current) return;
    if (gameOverRef.current || isPausedRef.current || isCountdownRef.current) return;
    if (showingWaveCompleteAnnouncementRef.current || showingBossAnnouncementRef.current || showBossDefeatedRef.current || bossDefeatFreezeRef.current) return;
    if (bulletCount <= 0 || isReloadingRef.current) return;
    playShootSfx();

    const direction = lastPlayerDirectionRef.current;
    const bullet: Bullet = {
      id: bulletIdCounterRef.current++,
      x: currentPlayerPosRef.current.x,
      y: currentPlayerPosRef.current.y,
      dx: direction.dx,
      dy: direction.dy,
      source: "PLAYER",
    };

    setBullets((prev) => [...prev, bullet]);
    setBulletCount((prev) => {
      const newCount = prev - 1;
      // If last bullet used, start reload
      if (newCount === 0) {
        isReloadingRef.current = true;
        setIsReloading(true);
        setReloadTimeLeft(20);
      }
      return newCount;
    });
  }, [bulletCount]);

  // Bullet movement and collision detection
  useEffect(() => {
    if (gameOverRef.current || isPausedRef.current || isCountdownRef.current) return;

    bulletIntervalRef.current = window.setInterval(() => {
      if (isPausedRef.current || isCountdownRef.current || showingWaveCompleteAnnouncementRef.current || showingBossAnnouncementRef.current || showBossDefeatedRef.current || bossDefeatFreezeRef.current) return;
      setBullets((prevBullets) => {
        bossBulletTickCounterRef.current += 1;
        const gridSize = playableGridSizeRef.current;
        const offset = Math.floor((GRID_SIZE - gridSize) / 2);
        const maxCoord = offset + gridSize;

        let updated: Bullet[] = [];
        for (const bullet of prevBullets) {
          let steps = bullet.source === "GHOST" ? 2 : 1;
          if (bullet.source === "BOSS") {
            const extraStepModulo = getBossBulletExtraStepModulo(bossHpRef.current);
            if (extraStepModulo && bossBulletTickCounterRef.current % extraStepModulo === 0) {
              steps = 2;
            }
          }
          let nextX = bullet.x;
          let nextY = bullet.y;
          let shouldRemove = false;

          for (let step = 0; step < steps; step++) {
            const candidateX = nextX + bullet.dx;
            const candidateY = nextY + bullet.dy;

            if (
              candidateX < 0 ||
              candidateX >= GRID_SIZE ||
              candidateY < 0 ||
              candidateY >= GRID_SIZE
            ) {
              shouldRemove = true;
              break;
            }

            if (
              bullet.source === "GHOST" &&
              (candidateX < offset || candidateX >= maxCoord || candidateY < offset || candidateY >= maxCoord)
            ) {
              shouldRemove = true;
              break;
            }

            const collidedWallKey = `${candidateX},${candidateY}`;
            if (wallTilesRef.current.has(collidedWallKey)) {
              if (bullet.source === "BOSS") {
                if (step === 0) {
                  // Bullet is adjacent to this wall — direct impact, destroy it now.
                  queueBossWallDestruction(collidedWallKey);
                  shouldRemove = true;
                }
                // step > 0 (extra-step tick): the bullet has not visually reached this wall
                // yet. Keep the bullet alive at the intermediate position (nextX/nextY from
                // step 0) so it arrives at and destroys this wall on the next normal tick.
              } else {
                shouldRemove = true;
              }
              break;
            }

            nextX = candidateX;
            nextY = candidateY;
          }

          if (!shouldRemove) {
            updated.push({
              ...bullet,
              x: nextX,
              y: nextY,
            });
          }
        }

        const playerNow = currentPlayerPosRef.current;

        setTutorialDemoGhosts((prevGhosts) => {
          const playerBulletHitTiles = new Set<string>();
          for (const bullet of updated) {
            if (bullet.source !== "PLAYER") continue;
            if (prevGhosts.some((ghost) => ghost.x === bullet.x && ghost.y === bullet.y)) {
              playerBulletHitTiles.add(`${bullet.x},${bullet.y}`);
            }
          }

          if (playerBulletHitTiles.size === 0) return prevGhosts;

          updated = updated.filter(
            (bullet) => bullet.source !== "PLAYER" || !playerBulletHitTiles.has(`${bullet.x},${bullet.y}`),
          );

          const remaining = prevGhosts.filter((ghost) => !playerBulletHitTiles.has(`${ghost.x},${ghost.y}`));
          if (remaining.length < prevGhosts.length) {
            playGhostDestroySfx();
          }

          if (
            tutorialActiveRef.current &&
            tutorialStepIndexRef.current === 1 &&
            prevGhosts.length > 0 &&
            remaining.length === 0
          ) {
            window.setTimeout(() => {
              if (tutorialActiveRef.current && tutorialStepIndexRef.current === 1) {
                advanceTutorialStep();
              }
            }, 120);
          }

          return remaining;
        });

        if (bossActiveRef.current) {
          const shiftedOffset = bossCoreShiftOffsetRef.current;
          const vulnerableTile = shiftedOffset
            ? { x: bossPosRef.current.x + shiftedOffset.dx, y: bossPosRef.current.y + shiftedOffset.dy }
            : { x: bossPosRef.current.x, y: bossPosRef.current.y };
          const vulnerableKey = `${vulnerableTile.x},${vulnerableTile.y}`;
          let bossHitCount = 0;
          updated = updated.filter((bullet) => {
            if (bullet.source !== "PLAYER") return true;
            const key = `${bullet.x},${bullet.y}`;
            if (key === vulnerableKey) {
              bossHitCount += 1;
              return false;
            }
            return true;
          });
          if (bossHitCount > 0) {
            applyBossDamage(bossHitCount);
          }
        }

        updated = updated.filter((bullet) => {
          if (bullet.source !== "GHOST") return true;
          const hitsGhost = ghostPositionsRef.current.some((ghost) => ghost.x === bullet.x && ghost.y === bullet.y);
          return !hitsGhost;
        });

        const hostileBulletHitPlayer = updated.some(
          (bullet) => (bullet.source === "GHOST" || bullet.source === "BOSS") && bullet.x === playerNow.x && bullet.y === playerNow.y
        );
        if (hostileBulletHitPlayer) {
          updated = updated.filter(
            (bullet) => !((bullet.source === "GHOST" || bullet.source === "BOSS") && bullet.x === playerNow.x && bullet.y === playerNow.y)
          );
        }

        // Check for player-bullet collisions with current ghost positions
        setGhostPositions((prevGhosts) => {
          const now = Date.now();
          const playerBulletHitTiles = new Set<string>();

          for (const bullet of updated) {
            if (bullet.source !== "PLAYER") continue;
            if (prevGhosts.some((ghost) => ghost.x === bullet.x && ghost.y === bullet.y)) {
              playerBulletHitTiles.add(`${bullet.x},${bullet.y}`);
            }
          }

          // Player bullets disappear when they hit any ghost tile (shielded or not)
          updated = updated.filter(
            (bullet) => bullet.source !== "PLAYER" || !playerBulletHitTiles.has(`${bullet.x},${bullet.y}`)
          );

          const hitIndexes: number[] = [];
          for (let i = 0; i < prevGhosts.length; i++) {
            const g = prevGhosts[i];
            const tileHit = playerBulletHitTiles.has(`${g.x},${g.y}`);
            if (!tileHit) continue;
            const isShielded = (ghostShieldEndTimesRef.current[i] ?? 0) > now;
            if (!isShielded) hitIndexes.push(i);
          }

          if (hitIndexes.length === 0) return prevGhosts;
          playGhostDestroySfx();

          // Clear intervals and remove tracking entries for each hit ghost (process in descending index order)
          hitIndexes.sort((a, b) => b - a);
          const newGhosts = [...prevGhosts];
          for (const idx of hitIndexes) {
            // Clear movement interval if present
            const intervalId = ghostIntervals.current[idx];
            if (intervalId !== undefined) {
              clearInterval(intervalId);
              ghostIntervals.current.splice(idx, 1);
            }

            const shootIntervalId = ghostShootIntervalsRef.current[idx];
            if (shootIntervalId !== undefined) {
              clearInterval(shootIntervalId);
              ghostShootIntervalsRef.current.splice(idx, 1);
            }

            // Remove all tracking data for this ghost so no positional memory remains
            ghostSpawnTimes.current.splice(idx, 1);
            ghostSpawnPositions.current.splice(idx, 1);
            ghostMoveHistories.current.splice(idx, 1);
            ghostMoveCursors.current.splice(idx, 1);
            ghostLastMoveDirections.current.splice(idx, 1);
            ghostAmmoEndTimesRef.current.splice(idx, 1);
            ghostShieldEndTimesRef.current.splice(idx, 1);
            ghostLastShotTimesRef.current.splice(idx, 1);
            ghostIdsRef.current.splice(idx, 1);
            ghostLastMoveAtRef.current.splice(idx, 1);
            ghostMovesWithoutPlayerProgressRef.current.splice(idx, 1);
            ghostLastPlayerDistancesRef.current.splice(idx, 1);

            // Remove the ghost from the visible list
            newGhosts.splice(idx, 1);

            // Decrement global ghost count
            ghostCount.current = Math.max(0, ghostCount.current - 1);
          }

          return newGhosts;
        });

        return updated;
      });
    }, 20); // Bullets move every 20ms (15 tiles in ~300ms)

    return () => {
      if (bulletIntervalRef.current) clearInterval(bulletIntervalRef.current);
      bulletIntervalRef.current = null;
    };
  }, [advanceTutorialStep, applyBossDamage, endGame, getBossCoreTiles, queueBossWallDestruction]);

  // Reload timer
  useEffect(() => {
    if (!isReloading || reloadTimeLeft <= 0) return;

    reloadTimerIntervalRef.current = window.setInterval(() => {
      // Do not advance reload timer while paused or during resume countdown
      if (isPausedRef.current || isCountdownRef.current || showBossDefeatedRef.current || bossDefeatFreezeRef.current) return;
      setReloadTimeLeft((prev) => {
        const newTime = prev - 1;
        if (newTime <= 0) {
          isReloadingRef.current = false;
          setIsReloading(false);
          setBulletCount(30);
          setReloadTimeLeft(0);
          if (reloadTimerIntervalRef.current) clearInterval(reloadTimerIntervalRef.current);
        }
        return newTime;
      });
    }, 1000);

    return () => {
      if (reloadTimerIntervalRef.current) clearInterval(reloadTimerIntervalRef.current);
      reloadTimerIntervalRef.current = null;
    };
  }, [isReloading, reloadTimeLeft]);

  // Continuous bullet firing while spacebar is held (Space Invaders style)
  useEffect(() => {
    if (bulletFireIntervalRef.current) clearInterval(bulletFireIntervalRef.current);
    
    if (spacebarHeldRef.current) {
      bulletFireIntervalRef.current = window.setInterval(() => {
        if (isPausedRef.current || isCountdownRef.current) return;
        if (spacebarHeldRef.current && !gameOverRef.current) {
          shootBullet();
        }
      }, 200); // Fire every 200ms while held
    }

    return () => {
      if (bulletFireIntervalRef.current) clearInterval(bulletFireIntervalRef.current);
      bulletFireIntervalRef.current = null;
    };
  }, [shootBullet]);

  // Shield power-up activation with charge system
  const activateShield = useCallback(() => {
    if (gameOverRef.current || isPausedRef.current || isCountdownRef.current) return;
    if (showingWaveCompleteAnnouncementRef.current || showingBossAnnouncementRef.current || showBossDefeatedRef.current || bossDefeatFreezeRef.current) return;
    if (shieldCooldownTime > 0) return; // In cooldown, no charges available
    if (shieldCharges <= 0) return; // No charges left
    if (shieldActiveRef.current) return; // Already active
    
    // Activate shield and use one chargem
    playShieldWhooshSfx();
    shieldActiveRef.current = true;
    shieldEndTimeRef.current = Date.now() + 20000; // 20 seconds of invincibility
    setIsShieldActive(true);
    
    // Decrement charges
    setShieldCharges((prev) => {
      const newCharges = prev - 1;
      
      // If this was the last charge, start 30 second cooldown
      if (newCharges === 0) {
        shieldCooldownEndTimeRef.current = Date.now() + 30000; // 30 second cooldown
        setShieldCooldownTime(30);
      }
      
      return newCharges;
    });
    
    // End invincibility after 20 seconds
    if (shieldEndTimeoutRef.current) clearTimeout(shieldEndTimeoutRef.current);
    const deactivateShield = () => {
      if (isPausedRef.current || isCountdownRef.current) {
        shieldEndTimeoutRef.current = window.setTimeout(deactivateShield, 100);
        return;
      }
      shieldActiveRef.current = false;
      shieldEndTimeRef.current = null;
      setIsShieldActive(false);
    };
    shieldEndTimeoutRef.current = window.setTimeout(deactivateShield, 20000);
    if (tutorialActiveRef.current && tutorialStepIndexRef.current === 2) {
      window.setTimeout(() => {
        if (tutorialActiveRef.current && tutorialStepIndexRef.current === 2) {
          setTutorialDemoGhosts([]);
          advanceTutorialStep();
        }
      }, 120);
    }
  }, [advanceTutorialStep, shieldCharges, shieldCooldownTime]);

  // Keyboard listener for shield activation (A key on desktop)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        activateShield();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activateShield]);

  // Keyboard listener for shooting (Spacebar)
  useEffect(() => {
    const handleShootKey = (e: KeyboardEvent) => {
      if (e.key === ' ') {
        e.preventDefault();
        if (bombAimingRef.current) {
          dropBombAtCrosshair();
          return;
        }
        shootBullet();
      }
    };
    window.addEventListener("keydown", handleShootKey);
    return () => window.removeEventListener("keydown", handleShootKey);
  }, [dropBombAtCrosshair, shootBullet]);

  // Shield cooldown timer (30 seconds to reset charges)
  useEffect(() => {
    if (shieldCooldownTime <= 0) return;
    
    shieldTimerIntervalRef.current = window.setInterval(() => {
      // Do not advance shield cooldown while paused or during resume countdown
      if (isPausedRef.current || isCountdownRef.current || showBossDefeatedRef.current || bossDefeatFreezeRef.current) return;
      const now = Date.now();
      if (shieldCooldownEndTimeRef.current && now < shieldCooldownEndTimeRef.current) {
        const remaining = Math.ceil((shieldCooldownEndTimeRef.current - now) / 1000);
        setShieldCooldownTime(remaining);
      } else {
        // Cooldown finished, reset charges to 3
        setShieldCooldownTime(0);
        setShieldCharges(3);
        shieldCooldownEndTimeRef.current = null;
        if (shieldTimerIntervalRef.current) clearInterval(shieldTimerIntervalRef.current);
      }
    }, 100);

    return () => {
      if (shieldTimerIntervalRef.current) clearInterval(shieldTimerIntervalRef.current);
      shieldTimerIntervalRef.current = null;
    };
  }, [shieldCooldownTime]);

  // Shield flash effect (rapid cyan/white flashing)
  useEffect(() => {
    if (!isShieldActive) {
      setShieldFlashColor("cyan");
      return;
    }

    shieldFlashIntervalRef.current = window.setInterval(() => {
      // Pause flashing while paused or during resume countdown
      if (isPausedRef.current || isCountdownRef.current || showBossDefeatedRef.current || bossDefeatFreezeRef.current) return;
      setShieldFlashColor((prev) => (prev === "cyan" ? "white" : "cyan"));
    }, 150); // Flash every 150ms for rapid effect

    return () => {
      if (shieldFlashIntervalRef.current) clearInterval(shieldFlashIntervalRef.current);
      shieldFlashIntervalRef.current = null;
    };
  }, [isShieldActive]);

  // Touch controls
  useEffect(() => {
    const handleTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      touchStart.current = { x: t.clientX, y: t.clientY };
    };
    const handleTouchEnd = (e: TouchEvent) => {
      if (!touchStart.current || gameOverRef.current || isPausedRef.current || isCountdownRef.current) return;
      if (showingWaveCompleteAnnouncementRef.current || showingBossAnnouncementRef.current || showBossDefeatedRef.current || bossDefeatFreezeRef.current) return;
      // Allow movement even while waiting for first move
      const t = e.changedTouches[0];
      const dx = t.clientX - touchStart.current.x;
      const dy = t.clientY - touchStart.current.y;
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);
      if (Math.max(absDx, absDy) < 30) return;
      if (absDx > absDy) move(dx > 0 ? 1 : -1, 0);
      else move(0, dy > 0 ? 1 : -1);
      touchStart.current = null;
    };
    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    window.addEventListener("touchend", handleTouchEnd);
    return () => {
      window.removeEventListener("touchstart", handleTouchStart);
      window.removeEventListener("touchend", handleTouchEnd);
    };
  }, [move]);

  const tileSize = `min(calc((100vw - 3rem) / ${GRID_SIZE}), calc((100vh - 10rem) / ${GRID_SIZE}))`;
  const nowMs = Date.now();
  const bossCoreTiles = useMemo(() => (bossActive ? getBossCoreTiles(bossPos) : []), [bossActive, bossPos, getBossCoreTiles]);
  const bossCoreTileSet = useMemo(() => new Set(bossCoreTiles.map((t) => `${t.x},${t.y}`)), [bossCoreTiles]);
  const vulnerableCoreTile = useMemo(() => {
    if (!bossActive) return null;
    if (!bossCoreShiftOffset) return { x: bossPos.x, y: bossPos.y };
    return { x: bossPos.x + bossCoreShiftOffset.dx, y: bossPos.y + bossCoreShiftOffset.dy };
  }, [bossActive, bossCoreShiftOffset, bossPos.x, bossPos.y]);
  const vulnerableCoreTileKey = vulnerableCoreTile ? `${vulnerableCoreTile.x},${vulnerableCoreTile.y}` : null;
  const powerUpsByTile = useMemo(() => {
    const map = new Map<string, ActivePowerUp>();
    for (const powerUp of activePowerUps) {
      map.set(`${powerUp.position.x},${powerUp.position.y}`, powerUp);
    }
    return map;
  }, [activePowerUps]);
  const powerUpTimeLeftBySpawnedAt = useMemo(() => {
    const map = new Map<number, number>();
    for (const powerUp of activePowerUps) {
      const leftMs = Math.max(0, POWER_UP_LIFETIME_MS - (powerUpNowMs - powerUp.spawnedAt));
      map.set(powerUp.spawnedAt, leftMs);
    }
    return map;
  }, [activePowerUps, powerUpNowMs]);

  const playerBaseVisual = (() => {
    switch (playerSkin) {
      case "PHANTOM": return { color: "hsl(280 95% 65%)", shadow: "0 0 10px hsl(280 95% 65%), 0 0 20px hsl(280 95% 65%)" };
      case "INFERNO": return { color: "hsl(12 100% 58%)", shadow: "0 0 10px hsl(20 100% 50%), 0 0 20px hsl(20 100% 50%)" };
      case "TOXIC": return { color: "hsl(120 100% 50%)", shadow: "0 0 10px hsl(120 100% 50%), 0 0 20px hsl(120 100% 50%)" };
      case "GOLD": return { color: "hsl(48 100% 55%)", shadow: "0 0 10px hsl(48 100% 55%), 0 0 20px hsl(48 100% 55%)" };
      case "VOID": return { color: "hsl(0 0% 7%)", shadow: "0 0 10px hsl(0 0% 100%), 0 0 20px hsl(0 0% 100%)" };
      case "GLITCH": return { color: glitchColor, shadow: `0 0 10px ${glitchColor}, 0 0 20px ${glitchColor}` };
      default: return { color: "hsl(180 100% 50%)", shadow: "0 0 10px hsl(180 100% 50%), 0 0 20px hsl(180 100% 50%)" };
    }
  })();

  const bulletVisual = (() => {
    switch (playerSkin) {
      case "PHANTOM": return { color: "hsl(280 95% 65% / 0.95)", glow: "0 0 8px hsl(280 95% 65%), 0 0 16px hsl(280 95% 65% / 0.6)" };
      case "INFERNO": return { color: "hsl(12 100% 58% / 0.95)", glow: "0 0 8px hsl(20 100% 50%), 0 0 16px hsl(20 100% 50% / 0.6)" };
      case "TOXIC": return { color: "hsl(120 100% 50% / 0.95)", glow: "0 0 8px hsl(120 100% 50%), 0 0 16px hsl(120 100% 50% / 0.6)" };
      case "GOLD": return { color: "hsl(48 100% 55% / 0.95)", glow: "0 0 8px hsl(48 100% 55%), 0 0 16px hsl(48 100% 55% / 0.6)" };
      case "VOID": return { color: "hsl(0 0% 100% / 0.95)", glow: "0 0 8px hsl(0 0% 100%), 0 0 16px hsl(0 0% 100% / 0.6)" };
      case "GLITCH": return { color: glitchColor, glow: `0 0 8px ${glitchColor}, 0 0 16px ${glitchColor}` };
      default: return { color: "hsl(180 100% 50% / 0.95)", glow: "0 0 8px hsl(180 100% 50%), 0 0 16px hsl(180 100% 50% / 0.6)" };
    }
  })();

  const ghostVisual = (() => {
    switch (ghostSkin) {
      case "DEMON":
        return {
          body: "hsl(0 100% 55% / 0.65)",
          bodyShadow: "0 0 10px hsl(0 100% 55% / 0.6), 0 0 20px hsl(0 100% 55% / 0.3)",
          eye: "hsl(0 100% 78% / 0.65)",
        };
      case "SPECTER":
        return {
          body: "hsl(0 0% 88% / 0.55)",
          bodyShadow: "0 0 10px hsl(0 0% 96% / 0.6), 0 0 20px hsl(0 0% 90% / 0.25)",
          eye: "hsl(0 0% 100% / 0.7)",
        };
      case "VIRUS":
        return {
          body: "hsl(120 100% 45% / 0.6)",
          bodyShadow: "0 0 10px hsl(120 100% 45% / 0.6), 0 0 20px hsl(120 100% 45% / 0.25)",
          eye: "hsl(120 100% 70% / 0.65)",
        };
      default:
        return {
          body: "hsl(330 100% 60% / 0.5)",
          bodyShadow: "0 0 10px hsl(330 100% 70% / 0.5), 0 0 20px hsl(330 100% 60% / 0.25)",
          eye: "hsl(330 100% 75% / 0.5)",
        };
    }
  })();

  const gridVisual = (() => {
    switch (gridTheme) {
      case "BLOOD":
        return { borderColor: "hsl(0 90% 55%)", boxShadow: "0 0 12px hsl(0 90% 55%), 0 0 24px hsl(0 90% 55% / 0.35)" };
      case "MATRIX":
        return { borderColor: "hsl(120 100% 45%)", boxShadow: "0 0 12px hsl(120 100% 45%), 0 0 24px hsl(120 100% 45% / 0.35)" };
      case "MIDNIGHT":
        return { borderColor: "hsl(280 95% 62%)", boxShadow: "0 0 12px hsl(280 95% 62%), 0 0 24px hsl(280 95% 62% / 0.35)" };
      default:
        return { borderColor: "hsl(180 100% 50%)", boxShadow: "0 0 12px hsl(180 100% 50%), 0 0 24px hsl(180 100% 50% / 0.35)" };
    }
  })();

  const tutorialCornerWallTiles = useMemo(
    () =>
      new Set([
        "2,2", "3,2", "2,3", "3,3",
        "11,2", "12,2", "11,3", "12,3",
        "2,11", "3,11", "2,12", "3,12",
        "11,11", "12,11", "11,12", "12,12",
      ]),
    [],
  );

  const tutorialInstruction = (() => {
    if (!tutorialStep) return null;
    if (tutorialStep === "MOVEMENT") return "USE ARROW KEYS TO MOVE";
    if (tutorialStep === "SHOOTING") return "PRESS SPACEBAR TO SHOOT";
    if (tutorialStep === "SHIELD") return "PRESS A TO ACTIVATE SHIELD";
    if (tutorialStep === "BOMB") return "COLLECT THE BOMB TO AIM AND DROP IT";
    if (tutorialStep === "FREEZE") return "COLLECT FREEZE TO STOP ALL GHOSTS";
    if (tutorialStep === "GRID_EXPAND") return "COLLECT EXPAND TO GROW THE GRID";
    if (tutorialStep === "GHOSTS") return "GHOSTS WILL CHASE AND SHOOT AT YOU";
    if (tutorialStep === "WALLS") return "WALLS BLOCK MOVEMENT AND BULLETS";
    if (tutorialStep === "CONTINUES") return "YOU HAVE 3 CONTINUES USE THEM WISELY";
    return "GET READY";
  })();

  return (
    <div className="relative flex min-h-svh flex-col items-center justify-center bg-background overflow-hidden px-4">
      {particlesEnabled && <PixelParticles />}
      {scanlineEnabled && <div className="fixed inset-0 scanline z-10 pointer-events-none" />}

      {tutorialActive && (
        <button
          onClick={() => {
            setTutorialSkipMenuIndex(0);
            skipTutorial();
          }}
          className={`fixed right-4 top-12 z-[70] font-pixel text-[9px] sm:text-xs border-2 px-3 py-2 transition-colors duration-150 cursor-pointer ${tutorialSkipMenuIndex === 0 ? "border-neon-yellow text-primary-foreground bg-neon-yellow" : "border-neon-yellow text-neon-yellow bg-background/70 hover:bg-neon-yellow hover:text-primary-foreground"}`}
          style={{
            boxShadow:
              tutorialSkipMenuIndex === 0
                ? "0 0 12px hsl(54 100% 55% / 0.9), 0 0 22px hsl(54 100% 55% / 0.55)"
                : "0 0 8px hsl(54 100% 55% / 0.8), 0 0 16px hsl(54 100% 55% / 0.45)",
            textShadow: "0 0 8px hsl(54 100% 55% / 0.8)",
          }}
        >
          SKIP TUTORIAL
        </button>
      )}

      {/* HUD */}
      <div className="fixed top-0 left-0 right-0 z-30 h-10 flex items-center justify-between px-4 sm:px-6">
        <div className="flex items-center gap-3 sm:gap-4">
          <button
            onClick={() => navigate("/")}
            className="font-pixel text-neon-cyan text-shadow-neon-cyan text-xs sm:text-sm hover:scale-110 transition-transform duration-200 cursor-pointer"
            aria-label="Back to menu"
          >
            ←
          </button>
          <span className="font-pixel text-neon-green text-shadow-neon-green text-[8px] sm:text-[10px]">
            SCORE {String(score).padStart(4, "0")}
          </span>
          {isReloading ? (
            <span className="font-pixel text-destructive text-[8px] sm:text-[10px]" style={{
              textShadow: "0 0 4px hsl(0 80% 50%)"
            }}>
              RELOADING {String(reloadTimeLeft).padStart(2, "0")}
            </span>
          ) : (
            <span className="font-pixel text-neon-green text-shadow-neon-green text-[8px] sm:text-[10px]">
              AMMO {String(bulletCount).padStart(2, "0")}
            </span>
          )}
          <div className="flex items-center gap-1">
            {[0, 1, 2].map((index) => (
              <span
                key={`continue-token-${index}`}
                className="text-[10px] sm:text-xs leading-none"
                style={{
                  opacity: index < continuesLeft ? 1 : 0.2,
                  filter: index < continuesLeft
                    ? "drop-shadow(0 0 6px hsl(54 100% 55%))"
                    : "grayscale(1)",
                }}
              >
                🪙
              </span>
            ))}
          </div>
        </div>
        <div className="absolute left-1/2 -translate-x-1/2 flex items-center">
          <div className="flex flex-col items-center leading-none gap-1">
            <span
              className="font-pixel text-destructive text-[8px] sm:text-[10px]"
              style={{ textShadow: "0 0 6px hsl(0 100% 55%), 0 0 14px hsl(0 100% 55% / 0.75)" }}
            >
              WAVE {String(currentWave).padStart(2, "0")}
            </span>
            {isWaveClearPhase && (
              <span
                className="font-pixel text-[7px] sm:text-[9px] text-destructive"
                style={{
                  textShadow: "0 0 6px hsl(0 100% 55%), 0 0 14px hsl(0 100% 55% / 0.75)",
                  animation: "bomb-aim-hud 0.5s steps(1, end) infinite",
                }}
              >
                CLEAR THE WAVE
              </span>
            )}
            {isBombAiming && (
              <span
                className="font-pixel text-[7px] sm:text-[9px] text-neon-yellow"
                style={{
                  textShadow: "0 0 6px hsl(45 100% 60%), 0 0 14px hsl(24 100% 55% / 0.75)",
                  animation: "bomb-aim-hud 0.5s steps(1, end) infinite",
                }}
              >
                AIM BOMB • SPACE DETONATE • ESC/Z CANCEL
              </span>
            )}
            {isPlayerFrozen && (
              <span
                className="font-pixel text-[7px] sm:text-[9px] text-destructive"
                style={{
                  textShadow: "0 0 6px hsl(0 100% 55%), 0 0 14px hsl(0 100% 55% / 0.75)",
                  animation: "bomb-aim-hud 0.5s steps(1, end) infinite",
                }}
              >
                PLAYER FROZEN
              </span>
            )}
            {showCoreShiftWarning && (
              <span
                className="font-pixel text-[7px] sm:text-[9px] text-neon-yellow"
                style={{
                  textShadow: "0 0 6px hsl(54 100% 55%), 0 0 14px hsl(54 100% 55% / 0.75)",
                  animation: "bomb-aim-hud 0.5s steps(1, end) infinite",
                }}
              >
                CORE SHIFTING
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3 sm:gap-4">
          {/* Shield Status Indicator - Charges and Cooldown */}
          <div className="flex items-center gap-1 mt-0 pt-0 self-center">
            {shieldCooldownTime > 0 ? (
              <>
                <span className="inline-flex h-5 sm:h-6 items-center justify-center text-lg sm:text-xl leading-none opacity-30">🛡</span>
                <span className="font-pixel text-neon-green text-[8px] sm:text-[10px]" style={{
                  textShadow: "0 0 4px hsl(120 100% 50%)"
                }}>
                  {String(shieldCooldownTime).padStart(2, "0")}s
                </span>
              </>
            ) : (
              <div className="flex gap-1 items-center">
                {[0, 1, 2].map((index) => (
                  <span
                    key={index}
                    className="inline-flex items-center justify-center text-lg sm:text-xl leading-none transition-opacity duration-300"
                    style={{
                      opacity: index < shieldCharges ? 1 : 0.2,
                      filter: index < shieldCharges
                        ? "drop-shadow(0 0 8px hsl(180 100% 50%))"
                        : "grayscale(1)"
                    }}
                  >
                    🛡
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Shield Button for Mobile */}
          <button
            onClick={activateShield}
            disabled={shieldCooldownTime > 0 || shieldCharges <= 0}
            className={`sm:hidden font-pixel text-xl border px-2 py-1 transition-all duration-150 cursor-pointer relative ${
              shieldCooldownTime > 0 || shieldCharges <= 0
                ? 'border-gray-600 text-gray-600 bg-background/20 opacity-50 cursor-not-allowed'
                : 'border-neon-cyan text-neon-cyan bg-background/40 hover:bg-neon-cyan hover:text-primary-foreground'
            }`}
            style={{
              boxShadow: shieldCooldownTime > 0 || shieldCharges <= 0
                ? 'none'
                : "0 0 8px hsl(180 100% 50% / 0.7), 0 0 16px hsl(180 100% 50% / 0.4)",
            }}
          >
            🛡
            {shieldCooldownTime > 0 && (
              <span className="absolute -top-2 -right-1 font-pixel text-neon-green text-[8px]" style={{
                textShadow: "0 0 3px hsl(120 100% 50%)"
              }}>
                {String(shieldCooldownTime).padStart(2, "0")}
              </span>
            )}
          </button>

          <span className="font-pixel text-neon-yellow text-shadow-neon-yellow text-[8px] sm:text-[10px]">
            BEST {String(bestScore).padStart(4, "0")}
          </span>
          <button
            onClick={() => {
              if (gameOverRef.current) return;
              if (isPaused) return;
              if (bossDefeatFreezeRef.current) return;
              setIsPaused(true);
            }}
            className="font-pixel text-[8px] sm:text-[10px] border border-neon-pink/70 text-neon-pink px-3 py-1 sm:px-4 sm:py-1.5 bg-background/40 hover:bg-neon-pink hover:text-primary-foreground transition-colors duration-150 cursor-pointer"
            style={{
              boxShadow:
                "0 0 8px hsl(330 100% 70% / 0.7), 0 0 16px hsl(330 100% 50% / 0.4)",
            }}
          >
            PAUSE
          </button>

          {/* Shoot Button for Mobile */}
          <button
            onClick={shootBullet}
            disabled={bulletCount <= 0 || isReloading}
            className={`sm:hidden font-pixel text-xl border px-2 py-1 transition-all duration-150 cursor-pointer ${
              bulletCount <= 0 || isReloading
                ? 'border-gray-600 text-gray-600 bg-background/20 opacity-50 cursor-not-allowed'
                : 'border-neon-yellow text-neon-yellow bg-background/40 hover:bg-neon-yellow hover:text-primary-foreground'
            }`}
            style={{
              boxShadow: bulletCount <= 0 || isReloading
                ? 'none'
                : "0 0 8px hsl(60 100% 50% / 0.7), 0 0 16px hsl(60 100% 50% / 0.4)",
            }}
            title="Spacebar to shoot"
          >
            SHOOT
          </button>
        </div>
      </div>

      <AnimatePresence>
        {bossActive && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            className="fixed bottom-4 right-4 z-40 w-[220px] max-w-[220px] pointer-events-none"
          >
            <div
              className="border border-[hsl(280_100%_62%_/_0.75)] bg-[hsl(240_12%_8%_/_0.78)] px-2 py-1.5"
              style={{ boxShadow: "0 0 8px hsl(280 100% 62% / 0.45), 0 0 0 1px hsl(0 0% 0% / 0.35) inset" }}
            >
              <div className="flex items-center justify-start leading-none">
                <span
                  className="font-pixel text-[12px] leading-none"
                  style={{
                    color: "hsl(280 100% 62%)",
                    textShadow: "0 0 6px hsl(280 100% 62% / 0.8)",
                  }}
                >
                  PHANTOM CORE
                </span>
              </div>
              <div className="mt-1.5 w-[200px] h-[12px] border border-destructive/70 bg-background/70">
                <div
                  className="h-full bg-destructive"
                  style={{
                    width: `${Math.max(0, (bossHp / BOSS_MAX_HP) * 100)}%`,
                    boxShadow: "0 0 6px hsl(0 100% 55% / 0.85)",
                  }}
                />
              </div>
              <div className="mt-1 flex items-center justify-end leading-none">
                <span
                  className="font-pixel text-[14px] leading-none"
                  style={{ color: "hsl(0 100% 55%)", textShadow: "0 0 6px hsl(0 100% 55% / 0.85)" }}
                >
                  {bossHp}/{BOSS_MAX_HP}
                </span>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Grid Arena */}
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.4 }}
        className="relative z-20"
      >
        <div
          className="grid border-2"
          style={{
            gridTemplateColumns: `repeat(${GRID_SIZE}, ${tileSize})`,
            gridTemplateRows: `repeat(${GRID_SIZE}, ${tileSize})`,
            borderColor: gridVisual.borderColor,
            boxShadow: gridVisual.boxShadow,
          }}
        >
          {Array.from({ length: GRID_SIZE * GRID_SIZE }).map((_, i) => {
            const tx = i % GRID_SIZE;
            const ty = Math.floor(i / GRID_SIZE);
            const isPlayer = tx === playerPos.x && ty === playerPos.y;
            const ghostIndexHere = ghostPositions.findIndex((gp) => gp.x === tx && gp.y === ty);
            const ghostHere = ghostIndexHere !== -1;
            const tutorialGhostHere =
              tutorialDemoGhosts.some((gp) => gp.x === tx && gp.y === ty);
            const bossCoreHere = bossCoreTileSet.has(`${tx},${ty}`);
            const isVulnerableCoreTile = vulnerableCoreTileKey === `${tx},${ty}`;
            const isBossEnraged = bossActive && bossHp <= 3;
            const anyGhostHere = ghostHere || tutorialGhostHere;
            const isGhostAmmoPowered = ghostIndexHere !== -1 && (ghostAmmoEndTimesRef.current[ghostIndexHere] ?? 0) > nowMs;
            const isGhostShieldPowered = ghostIndexHere !== -1 && (ghostShieldEndTimesRef.current[ghostIndexHere] ?? 0) > nowMs;
            const ghostTileBody = isGhostShieldPowered
              ? "hsl(180 100% 50% / 0.75)"
              : isGhostAmmoPowered
                ? "hsl(28 100% 55% / 0.78)"
                : ghostVisual.body;
            const ghostTileShadow = isGhostShieldPowered
              ? "0 0 10px hsl(180 100% 50% / 0.95), 0 0 20px hsl(180 100% 50% / 0.5)"
              : isGhostAmmoPowered
                ? "0 0 10px hsl(28 100% 55% / 0.95), 0 0 20px hsl(28 100% 55% / 0.5)"
                : ghostVisual.bodyShadow;

            // Check if tile is within playable area
            const gridSize = playableGridSize;
            const offset = Math.floor((GRID_SIZE - gridSize) / 2);
            const maxCoord = offset + gridSize;
            const isPlayable = tx >= offset && tx < maxCoord && ty >= offset && ty < maxCoord;
            const isWall = wallTiles.has(`${tx},${ty}`);
            const isBossWallFlashTile =
              bossActive &&
              bossWallFlashTile?.x === tx &&
              bossWallFlashTile?.y === ty;
            const isTutorialHighlightedWall = tutorialStep === "WALLS" && tutorialCornerWallTiles.has(`${tx},${ty}`);
            const powerUpAtTile = powerUpsByTile.get(`${tx},${ty}`);
            const powerUpHere = Boolean(powerUpAtTile);
            const crosshairHere = isBombAiming && bombCrosshair?.x === tx && bombCrosshair?.y === ty;
            const explosionDist = bombExplosion ? Math.hypot(tx - bombExplosion.center.x, ty - bombExplosion.center.y) : Number.POSITIVE_INFINITY;
            const inExplosion = explosionDist <= 3;
            const explosionStrength = inExplosion ? Math.max(0.15, 1 - explosionDist / 3) : 0;
            const powerUpTimeLeftMs = powerUpAtTile
              ? powerUpTimeLeftBySpawnedAt.get(powerUpAtTile.spawnedAt) ?? 0
              : 0;
            const powerUpLifeProgress = powerUpAtTile
              ? 1 - powerUpTimeLeftMs / POWER_UP_LIFETIME_MS
              : 0;
            const powerUpPulseDuration = powerUpAtTile
              ? Math.max(0.22, 1 - powerUpLifeProgress * 0.78)
              : 1;
            const powerUpCountdownSeconds = powerUpAtTile
              ? Math.ceil(powerUpTimeLeftMs / 1000)
              : 0;
            const isPowerUpInFinalFlashWindow = powerUpAtTile
              ? powerUpTimeLeftMs <= POWER_UP_FLASH_WINDOW_MS
              : false;
            const powerUpVisual = (() => {
              switch (powerUpAtTile?.type) {
                case "BOMB":
                  return { symbol: "💣", color: "hsl(24 100% 55%)", glow: "0 0 10px hsl(24 100% 55%), 0 0 20px hsl(24 100% 55% / 0.6)" };
                case "FREEZE":
                  return { symbol: "❄", color: "hsl(210 100% 62%)", glow: "0 0 10px hsl(210 100% 62%), 0 0 20px hsl(210 100% 62% / 0.6)" };
                case "AMMO_RECHARGE":
                  return { symbol: "●", color: "hsl(54 100% 55%)", glow: "0 0 10px hsl(54 100% 55%), 0 0 20px hsl(54 100% 55% / 0.7)" };
                case "SHIELD_RECHARGE":
                  return { symbol: "🛡", color: "hsl(180 100% 50%)", glow: "0 0 10px hsl(180 100% 50%), 0 0 20px hsl(180 100% 50% / 0.7)" };
                case "GRID_EXPAND":
                default:
                  return { symbol: "✚", color: "hsl(120 100% 50%)", glow: "0 0 10px hsl(120 100% 50%), 0 0 20px hsl(120 100% 50% / 0.6)" };
              }
            })();

            return (
              <div
                key={i}
                className={`border border-border/30 relative ${
                  isPlayable ? (isWall ? "" : isPlayer || anyGhostHere ? "" : "bg-background/80") : "opacity-30"
                }`}
                style={{
                  width: tileSize,
                  height: tileSize,
                  ...(isWall
                    ? {
                        backgroundColor: isTutorialHighlightedWall ? "hsl(320 28% 20%)" : "hsl(300 18% 16%)",
                        borderColor: isTutorialHighlightedWall ? "hsl(330 100% 70%)" : "hsl(320 100% 58% / 0.95)",
                        boxShadow:
                          isBossWallFlashTile
                            ? "inset 0 0 0 1px hsl(50 100% 62%), 0 0 16px hsl(50 100% 62%), 0 0 26px hsl(0 100% 55% / 0.75)"
                            : isTutorialHighlightedWall
                            ? "inset 0 0 0 1px hsl(320 100% 70% / 0.95), 0 0 12px hsl(330 100% 70% / 0.8)"
                            : "inset 0 0 0 1px hsl(300 35% 30% / 0.95), 0 0 8px hsl(320 100% 58% / 0.55)",
                        animation:
                          isBossWallFlashTile
                            ? "boss-charge-warning 0.15s steps(1, end) infinite"
                            : isTutorialHighlightedWall
                              ? "bomb-aim-hud 0.55s steps(1, end) infinite"
                              : undefined,
                      }
                    : {}),
                }}
              >
                {/* Ghost rendered first so it sits underneath the player (peel-away effect) */}
                {anyGhostHere && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div
                      className="relative w-[80%] h-[80%] rounded-sm"
                      style={{
                        backgroundColor: ghostTileBody,
                        boxShadow: ghostTileShadow,
                      }}
                    >
                      <div
                        className="absolute"
                        style={{
                          width: "20%",
                          height: "20%",
                          top: "30%",
                          left: "22%",
                          backgroundColor: ghostVisual.eye,
                        }}
                      />
                      <div
                        className="absolute"
                        style={{
                          width: "20%",
                          height: "20%",
                          top: "30%",
                          right: "22%",
                          backgroundColor: ghostVisual.eye,
                        }}
                      />
                    </div>
                  </div>
                )}

                {bossCoreHere && (
                  <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                    <div
                      className="relative w-[92%] h-[92%] rounded-[2px]"
                      style={{
                        backgroundColor: isBossEnraged
                          ? (Math.floor(nowMs / 70) % 2 === 0 ? "hsl(0 100% 55%)" : "hsl(0 100% 40%)")
                          : bossCharging
                          ? (Math.floor(nowMs / 90) % 2 === 0
                            ? (bossHp <= 5 ? "hsl(0 100% 55%)" : "hsl(0 0% 100%)")
                            : "hsl(280 100% 52%)")
                          : "hsl(280 100% 52%)",
                        boxShadow: isBossEnraged
                          ? "0 0 14px hsl(0 100% 55%), 0 0 28px hsl(0 100% 55% / 0.9)"
                          : bossCharging
                          ? (Math.floor(nowMs / 90) % 2 === 0
                            ? (bossHp <= 5
                              ? "0 0 14px hsl(0 100% 55%), 0 0 24px hsl(0 100% 55% / 0.75)"
                              : "0 0 14px hsl(0 0% 100%), 0 0 24px hsl(0 0% 100% / 0.75)")
                            : "0 0 14px hsl(280 100% 62%), 0 0 24px hsl(280 100% 62% / 0.75)")
                          : "0 0 14px hsl(280 100% 62%), 0 0 24px hsl(280 100% 62% / 0.75)",
                      }}
                    >
                      <div
                        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[36%] h-[36%] rounded-[2px]"
                        style={{
                          backgroundColor: "hsl(0 0% 100%)",
                          boxShadow: "0 0 10px hsl(0 0% 100%), 0 0 18px hsl(0 0% 100% / 0.9)",
                          animation: "boss-core-pulse 0.6s ease-in-out infinite",
                        }}
                      />
                    </div>
                  </div>
                )}

                {isVulnerableCoreTile && (
                  <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                    <div
                      className="w-[45%] h-[45%] rounded-[2px]"
                      style={{
                        backgroundColor: "hsl(54 100% 60%)",
                        boxShadow: "0 0 10px hsl(54 100% 60%), 0 0 18px hsl(54 100% 60% / 0.85)",
                        animation: "boss-core-pulse 0.45s ease-in-out infinite",
                      }}
                    />
                  </div>
                )}
                
                {isPlayer && (
                  <div className="relative w-full h-full flex items-center justify-center">
                    <div 
                      className="relative w-[80%] h-[80%] rounded-sm"
                      style={{
                        backgroundColor: isShieldActive && shieldFlashColor === "white" ? "hsl(0 0% 100%)" : playerBaseVisual.color,
                        boxShadow: isShieldActive && shieldFlashColor === "white" 
                          ? "0 0 10px hsl(0 0% 100%), 0 0 20px hsl(0 0% 100%)"
                          : playerBaseVisual.shadow
                      }}
                    >
                      <div
                        className="absolute"
                        style={{ 
                          width: "20%", 
                          height: "20%", 
                          top: "30%", 
                          left: "22%",
                          backgroundColor: isShieldActive && shieldFlashColor === "white" ? "hsl(0 0% 0%)" : "hsl(0 0% 20%)"
                        }}
                      />
                      <div
                        className="absolute"
                        style={{ 
                          width: "20%", 
                          height: "20%", 
                          top: "30%", 
                          right: "22%",
                          backgroundColor: isShieldActive && shieldFlashColor === "white" ? "hsl(0 0% 0%)" : "hsl(0 0% 20%)"
                        }}
                      />
                    </div>
                  </div>
                )}

                {powerUpHere && !isPlayer && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div
                      className="font-pixel text-[12px] sm:text-[14px] flex flex-col items-center leading-none"
                      style={{
                        color: powerUpVisual.color,
                        textShadow: powerUpVisual.glow,
                        animation: `${isPowerUpInFinalFlashWindow ? "powerup-tile-flash 0.14s steps(1, end) infinite, " : ""}powerup-tile-pulse ${powerUpPulseDuration}s ease-in-out infinite`,
                      }}
                    >
                      <span>{powerUpVisual.symbol}</span>
                      <span
                        className="font-pixel text-[7px] sm:text-[8px]"
                        style={{
                          color: "hsl(0 0% 100% / 0.9)",
                          textShadow: "0 0 4px hsl(0 0% 100% / 0.8)",
                        }}
                      >
                        {String(powerUpCountdownSeconds)}
                      </span>
                    </div>
                  </div>
                )}

                {crosshairHere && (
                  <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                    <div
                      className="relative w-[82%] h-[82%] rounded-[2px]"
                      style={{
                        border: "2px solid hsl(24 100% 55%)",
                        boxShadow: "0 0 10px hsl(24 100% 55%), inset 0 0 8px hsl(24 100% 55% / 0.65)",
                        animation: "bomb-crosshair-pulse 0.5s ease-in-out infinite",
                      }}
                    >
                      <div className="absolute left-1/2 top-[14%] w-[2px] h-[22%] -translate-x-1/2 bg-[hsl(24_100%_60%)]" />
                      <div className="absolute left-1/2 bottom-[14%] w-[2px] h-[22%] -translate-x-1/2 bg-[hsl(24_100%_60%)]" />
                      <div className="absolute top-1/2 left-[14%] h-[2px] w-[22%] -translate-y-1/2 bg-[hsl(24_100%_60%)]" />
                      <div className="absolute top-1/2 right-[14%] h-[2px] w-[22%] -translate-y-1/2 bg-[hsl(24_100%_60%)]" />
                    </div>
                  </div>
                )}

                {inExplosion && (
                  <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                    <div
                      className="w-[92%] h-[92%] rounded-[2px]"
                      style={{
                        background: `radial-gradient(circle, hsl(24 100% 55% / ${0.22 + explosionStrength * 0.32}) 0%, hsl(24 100% 55% / ${0.08 + explosionStrength * 0.18}) 60%, transparent 100%)`,
                        boxShadow: `0 0 ${8 + explosionStrength * 10}px hsl(24 100% 55% / 0.85), inset 0 0 ${6 + explosionStrength * 8}px hsl(24 100% 55% / 0.55)`,
                        animation: "bomb-ripple 0.35s ease-out",
                      }}
                    />
                  </div>
                )}
                {/* Render bullets */}
                {(() => {
                  const b = bullets.find((bb) => bb.x === tx && bb.y === ty);
                  const isTutorialWallDemoBullet = tutorialWallBullet?.x === tx && tutorialWallBullet?.y === ty;
                  if (!b && !isTutorialWallDemoBullet) return null;
                  if (isTutorialWallDemoBullet && !b) {
                    return (
                      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <div
                          style={{
                            width: "58%",
                            height: "18%",
                            borderRadius: "4px",
                            backgroundColor: "hsl(330 100% 65% / 0.98)",
                            boxShadow: "0 0 8px hsl(330 100% 65%), 0 0 14px hsl(330 100% 65% / 0.7)",
                          }}
                        />
                      </div>
                    );
                  }
                  if (!b) return null;
                  const isVertical = Math.abs(b.dy) === 1;
                  const barStyle: any = {
                    width: isVertical ? "18%" : "58%",
                    height: isVertical ? "58%" : "18%",
                    borderRadius: "4px",
                    backgroundColor: b.source === "GHOST"
                      ? "hsl(320 100% 58% / 0.96)"
                      : b.source === "BOSS"
                        ? "hsl(0 0% 100% / 0.98)"
                        : bulletVisual.color,
                    boxShadow: b.source === "GHOST"
                      ? "0 0 8px hsl(320 100% 58%), 0 0 16px hsl(0 100% 55% / 0.65)"
                      : b.source === "BOSS"
                        ? "0 0 8px hsl(0 0% 100%), 0 0 16px hsl(0 0% 100% / 0.8)"
                        : bulletVisual.glow,
                  };
                  return (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <div style={barStyle} />
                    </div>
                  );
                })()}
              </div>
            );
          })}
        </div>

        {bossActive && bossCharging && (
          <div className="absolute left-1/2 top-full z-40 -translate-x-1/2 mt-2 pointer-events-none">
            <span
              className="font-pixel text-[9px] sm:text-[11px]"
              style={{
                color: bossHp <= 3 ? "hsl(0 100% 55%)" : "hsl(50 100% 58%)",
                textShadow: bossHp <= 3
                  ? "0 0 8px hsl(0 100% 55%), 0 0 16px hsl(0 100% 55% / 0.75)"
                  : "0 0 8px hsl(50 100% 58%), 0 0 16px hsl(50 100% 58% / 0.75)",
                animation: "boss-charge-warning 0.22s steps(1, end) infinite",
              }}
            >
              {bossHp <= 3 ? "PHANTOM CORE ENRAGED" : "PHANTOM CORE CHARGING"}
            </span>
          </div>
        )}

        {/* "MOVE TO START" overlay - pulsing message while waiting for first move */}
        <AnimatePresence>
          {waitingForFirstMove && !gameOver && !tutorialActive && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="absolute inset-0 flex items-center justify-center pointer-events-none"
              style={{
                width: `calc(${GRID_SIZE} * min(calc((100vw - 3rem) / ${GRID_SIZE}), calc((100vh - 10rem) / ${GRID_SIZE})))`,
                height: `calc(${GRID_SIZE} * min(calc((100vw - 3rem) / ${GRID_SIZE}), calc((100vh - 10rem) / ${GRID_SIZE})))`,
              }}
            >
              <span
                className="font-pixel text-neon-pink move-to-start-pulse text-center"
                style={{
                  fontSize: "clamp(12px, 3vw, 32px)",
                  letterSpacing: "2px",
                  lineHeight: "1.4",
                }}
              >
                MOVE
                <br />
                TO
                <br />
                START
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Wave Complete Announcement - Sliding Text */}
        <AnimatePresence>
          {showingWaveCompleteAnnouncement && !gameOver && !showBossDefeated && !showingBossAnnouncement && (
            <motion.div
              className="fixed top-1/2 left-1/2 z-50 flex flex-col items-center gap-2 pointer-events-none"
              style={{ transform: "translate(-50%, -50%)" }}
            >
              <div className="flex items-center gap-2">
                <motion.span
                  initial={{ x: -300, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  exit={{ x: -300, opacity: 0 }}
                  transition={{ duration: 0.5, ease: "easeInOut" }}
                  className="font-pixel text-neon-green"
                  style={{
                    fontSize: "32px",
                    letterSpacing: "2px",
                    textShadow:
                      "0 0 10px hsl(120 100% 50%), 0 0 20px hsl(120 100% 50%), 0 0 30px hsl(120 100% 50% / 0.5)",
                  }}
                >
                  WAVE
                </motion.span>

                <motion.span
                  initial={{ x: 300, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  exit={{ x: 300, opacity: 0 }}
                  transition={{ duration: 0.5, ease: "easeInOut" }}
                  className="font-pixel text-neon-green"
                  style={{
                    fontSize: "32px",
                    letterSpacing: "2px",
                    textShadow:
                      "0 0 10px hsl(120 100% 50%), 0 0 20px hsl(120 100% 50%), 0 0 30px hsl(120 100% 50% / 0.5)",
                  }}
                >
                  {String(completedWaveNumber ?? currentWave).padStart(2, "0")}
                </motion.span>
              </div>

              <motion.span
                initial={{ y: 220, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 220, opacity: 0 }}
                transition={{ duration: 0.5, ease: "easeInOut" }}
                className="font-pixel text-neon-green"
                style={{
                  fontSize: "28px",
                  letterSpacing: "2px",
                  textShadow:
                    "0 0 10px hsl(120 100% 50%), 0 0 20px hsl(120 100% 50%), 0 0 30px hsl(120 100% 50% / 0.5)",
                }}
              >
                COMPLETE
              </motion.span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Wave Announcement - Sliding Text */}
        <AnimatePresence>
          {showingWaveAnnouncement && !gameOver && !showBossDefeated && !showingBossAnnouncement && (
            <>
              <motion.div
                className="fixed top-1/2 left-1/2 z-50 flex items-center gap-2 pointer-events-none"
                style={{ transform: "translate(-50%, -50%)" }}
              >
                {/* WAVE text slides in from left */}
                <motion.span
                  initial={{ x: -300, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  exit={{ x: -300, opacity: 0 }}
                  transition={{ duration: 0.5, ease: "easeInOut" }}
                  className="font-pixel text-neon-yellow"
                  style={{
                    fontSize: "32px",
                    letterSpacing: "2px",
                    textShadow:
                      "0 0 10px hsl(0 100% 55%), 0 0 20px hsl(0 100% 55%), 0 0 30px hsl(0 100% 55% / 0.5)",
                  }}
                >
                  WAVE
                </motion.span>

                {/* Wave number slides in from right */}
                <motion.span
                  initial={{ x: 300, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  exit={{ x: 300, opacity: 0 }}
                  transition={{ duration: 0.5, ease: "easeInOut" }}
                  className="font-pixel text-neon-yellow"
                  style={{
                    fontSize: "32px",
                    letterSpacing: "2px",
                    textShadow:
                      "0 0 10px hsl(0 100% 55%), 0 0 20px hsl(0 100% 55%), 0 0 30px hsl(0 100% 55% / 0.5)",
                  }}
                >
                  {String(waveAnnouncementWaveNumber ?? currentWave).padStart(2, "0")}
                </motion.span>
              </motion.div>

              {/* Hold for 2 seconds between animations */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 0 }}
                exit={{ opacity: 0 }}
                transition={{ delay: 1.5, duration: 0.5 }}
                className="fixed inset-0 pointer-events-none"
              />
            </>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {showingBossAnnouncement && !gameOver && !showBossDefeated && (
            <motion.div
              className="fixed top-1/2 left-1/2 z-50 flex items-center gap-2 pointer-events-none"
              style={{ transform: "translate(-50%, -50%)" }}
            >
              <motion.span
                initial={{ x: -300, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: -300, opacity: 0 }}
                transition={{ duration: 0.5, ease: "easeInOut" }}
                className="font-pixel text-neon-yellow"
                style={{
                  fontSize: "32px",
                  letterSpacing: "2px",
                  color: "hsl(0 100% 55%)",
                  textShadow:
                    "0 0 10px hsl(0 100% 55%), 0 0 20px hsl(0 100% 55%), 0 0 30px hsl(0 100% 55% / 0.5)",
                }}
              >
                BOSS
              </motion.span>

              <motion.span
                initial={{ x: 300, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: 300, opacity: 0 }}
                transition={{ duration: 0.5, ease: "easeInOut" }}
                className="font-pixel"
                style={{
                  fontSize: "32px",
                  letterSpacing: "2px",
                  textShadow:
                    "0 0 10px hsl(280 100% 62%), 0 0 20px hsl(280 100% 62%), 0 0 30px hsl(280 100% 62% / 0.5)",
                  color: "hsl(280 100% 62%)",
                }}
              >
                PHANTOM CORE
              </motion.span>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      {tutorialActive && tutorialInstruction && (
        <div
          className="relative z-20 mt-4 w-full max-w-[min(92vw,900px)] border-2 border-neon-cyan bg-background/75 px-4 py-3"
          style={{
            boxShadow: "0 0 12px hsl(180 100% 55% / 0.65), 0 0 24px hsl(180 100% 45% / 0.35)",
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <span
              className="font-pixel text-[9px] sm:text-[11px]"
              style={{
                color: "hsl(54 100% 55%)",
                textShadow: "0 0 6px hsl(54 100% 55% / 0.85)",
              }}
            >
              STEP {Math.max(1, tutorialStepIndex + 1)} OF {TUTORIAL_STEPS.length}
            </span>
            <span
              className="font-pixel text-[9px] sm:text-[11px]"
              style={{ color: "hsl(0 0% 74%)" }}
            >
              ESC TO SKIP
            </span>
          </div>

          <div
            className="mt-2 font-pixel text-center"
            style={{
              color: "hsl(180 100% 60%)",
              fontSize: "clamp(11px, 2.2vw, 18px)",
              letterSpacing: "1px",
              textShadow: "0 0 8px hsl(180 100% 60% / 0.9), 0 0 16px hsl(180 100% 60% / 0.5)",
            }}
          >
            {tutorialInstruction}
          </div>

          {tutorialStep === "MOVEMENT" && (
            <div className="mt-3 flex items-center justify-center gap-2">
              {[
                { key: "up", symbol: "↑", active: tutorialMovedDirs.up },
                { key: "left", symbol: "←", active: tutorialMovedDirs.left },
                { key: "down", symbol: "↓", active: tutorialMovedDirs.down },
                { key: "right", symbol: "→", active: tutorialMovedDirs.right },
              ].map((item) => (
                <span
                  key={`tutorial-arrow-${item.key}`}
                  className="font-pixel border px-2 py-1 text-xs"
                  style={{
                    borderColor: "hsl(180 100% 60%)",
                    color: item.active ? "hsl(180 100% 60%)" : "hsl(0 0% 65%)",
                    textShadow: item.active ? "0 0 8px hsl(180 100% 60% / 0.9)" : "none",
                  }}
                >
                  {item.symbol}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {bombFlashActive && (
        <div
          className="fixed inset-0 z-40 pointer-events-none"
          style={{
            background: "radial-gradient(circle, hsl(24 100% 55% / 0.38) 0%, hsl(24 100% 55% / 0.12) 45%, transparent 70%)",
          }}
        />
      )}

      <AnimatePresence>
        {showBossDefeated && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: BOSS_DEFEATED_EXIT_MS / 1000 }}
            className="fixed inset-0 z-[66] flex items-center justify-center pointer-events-none"
          >
            <span
              className="font-pixel text-center"
              style={{
                color: "hsl(280 100% 68%)",
                fontSize: "clamp(22px, 5vw, 52px)",
                letterSpacing: "2px",
                textShadow: "0 0 12px hsl(280 100% 68%), 0 0 24px hsl(280 100% 68% / 0.8)",
              }}
            >
              PHANTOM CORE DEFEATED
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      <style>{`
        @keyframes powerup-tile-pulse {
          0%, 100% { transform: scale(1); opacity: 0.85; }
          50% { transform: scale(1.12); opacity: 1; }
        }

        @keyframes powerup-tile-flash {
          0%, 49% { opacity: 1; }
          50%, 100% { opacity: 0.2; }
        }

        @keyframes bomb-crosshair-pulse {
          0%, 100% { transform: scale(1); opacity: 0.85; }
          50% { transform: scale(1.08); opacity: 1; }
        }

        @keyframes bomb-ripple {
          0% { transform: scale(0.72); opacity: 0.8; }
          100% { transform: scale(1); opacity: 1; }
        }

        @keyframes bomb-aim-hud {
          0%, 49% { opacity: 1; }
          50%, 100% { opacity: 0.35; }
        }

        @keyframes boss-core-pulse {
          0%, 100% { transform: translate(-50%, -50%) scale(0.9); opacity: 0.8; }
          50% { transform: translate(-50%, -50%) scale(1.12); opacity: 1; }
        }

        @keyframes boss-charge-warning {
          0%, 49% { opacity: 1; }
          50%, 100% { opacity: 0.25; }
        }
      `}</style>

      {/* Pause / Countdown Overlay */}
      <AnimatePresence>
        {(isPaused || isCountdown) && !gameOver && !isContinueScreen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-40 flex items-center justify-center bg-background/80 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex flex-col items-center gap-6 px-8 py-6 border-2 border-neon-pink bg-background/90"
              style={{
                boxShadow:
                  "0 0 20px hsl(330 100% 65% / 0.7), 0 0 40px hsl(330 100% 55% / 0.4)",
              }}
            >
              {isCountdown ? (
                <span className="font-pixel text-4xl sm:text-5xl text-neon-yellow text-shadow-neon-yellow">
                  {countdownValue}
                </span>
              ) : (
                <>
                  <span
                    className="font-pixel text-2xl sm:text-3xl text-neon-pink"
                    style={{
                      textShadow:
                        "0 0 12px hsl(330 100% 70%), 0 0 24px hsl(330 100% 60% / 0.6)",
                    }}
                  >
                    PAUSED
                  </span>
                  <div className="flex flex-col gap-3 w-full">
                    <button
                      onClick={() => {
                        // Start 3-2-1-GO countdown; keep timers paused until GO.
                        countdownTimeoutsRef.current.forEach((id) => clearTimeout(id));
                        countdownTimeoutsRef.current = [];
                        setIsPaused(false);
                        setIsCountdown(true);
                        setCountdownValue(3);

                        const t1 = window.setTimeout(() => setCountdownValue(2), 1000);
                        const t2 = window.setTimeout(() => setCountdownValue(1), 2000);
                        const t3 = window.setTimeout(() => setCountdownValue("GO"), 3000);
                        const t4 = window.setTimeout(() => {
                          setIsCountdown(false);
                          setCountdownValue(null);
                        }, 3400);
                        countdownTimeoutsRef.current = [t1, t2, t3, t4];
                      }}
                      className={`font-pixel text-xs sm:text-sm border-2 border-neon-green text-shadow-neon-green box-shadow-neon-green px-6 py-3 transition-colors duration-200 cursor-pointer${pauseMenuIndex === 0 ? " bg-neon-green text-primary-foreground" : " text-neon-green bg-background/60 hover:bg-neon-green hover:text-primary-foreground"}`}
                    >
                      RESUME
                    </button>
                    <button
                      onClick={() => navigate("/")}
                      className={`font-pixel text-xs sm:text-sm border-2 border-neon-cyan text-shadow-neon-cyan box-shadow-neon-cyan px-6 py-3 transition-colors duration-200 cursor-pointer${pauseMenuIndex === 1 ? " bg-neon-cyan text-primary-foreground" : " text-neon-cyan bg-background/60 hover:bg-neon-cyan hover:text-primary-foreground"}`}
                    >
                      HOME
                    </button>
                  </div>
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isContinueScreen && !gameOver && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-background/85 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.86, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.92, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex flex-col items-center gap-5 px-8 py-7 border-2 border-neon-pink bg-background/95"
              style={{
                boxShadow:
                  "0 0 20px hsl(330 100% 65% / 0.8), 0 0 40px hsl(330 100% 55% / 0.45)",
              }}
            >
              <span
                className="font-pixel text-neon-pink"
                style={{
                  fontSize: "clamp(20px, 4vw, 42px)",
                  letterSpacing: "2px",
                  textShadow:
                    "0 0 10px hsl(330 100% 70%), 0 0 20px hsl(330 100% 55% / 0.6)",
                }}
              >
                CONTINUE?
              </span>

              <motion.span
                key={`continue-count-${continueCountdown}`}
                initial={{ scale: 0.7, opacity: 0.35 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ duration: 0.18 }}
                className="font-pixel text-neon-yellow"
                style={{
                  fontSize: "clamp(56px, 14vw, 132px)",
                  lineHeight: 1,
                  textShadow:
                    "0 0 14px hsl(54 100% 55%), 0 0 28px hsl(54 100% 55% / 0.7), 0 0 40px hsl(24 100% 55% / 0.45)",
                }}
              >
                {Math.max(1, continueCountdown)}
              </motion.span>

              <div className="flex items-center gap-2">
                {[0, 1, 2].map((index) => (
                  <span
                    key={`continue-screen-token-${index}`}
                    className="text-2xl sm:text-3xl leading-none"
                    style={{
                      opacity: index < continuesLeft ? 1 : 0.2,
                      filter: index < continuesLeft
                        ? "drop-shadow(0 0 8px hsl(54 100% 55%))"
                        : "grayscale(1)",
                    }}
                  >
                    🪙
                  </span>
                ))}
              </div>

              <span
                className="font-pixel text-neon-cyan text-center"
                style={{
                  fontSize: "clamp(9px, 1.8vw, 13px)",
                  textShadow: "0 0 8px hsl(180 100% 50% / 0.7)",
                }}
              >
                UP DOWN TO SELECT • ENTER TO CONFIRM
              </span>

              <div className="flex flex-col gap-3 w-full">
                <button
                  onClick={() => {
                    setContinueMenuIndex(0);
                    consumeContinue();
                  }}
                  className={`font-pixel text-xs sm:text-sm border-2 px-6 py-3 transition-colors duration-200 cursor-pointer ${continueMenuIndex === 0 ? "border-neon-green text-primary-foreground bg-neon-green" : "border-neon-green text-neon-green text-shadow-neon-green box-shadow-neon-green bg-background/50 hover:bg-neon-green hover:text-primary-foreground"}`}
                  style={
                    continueMenuIndex === 0
                      ? { boxShadow: "0 0 14px hsl(120 100% 50% / 0.9), 0 0 28px hsl(120 100% 45% / 0.55)" }
                      : undefined
                  }
                >
                  CONTINUE
                </button>
                <button
                  onClick={() => {
                    setContinueMenuIndex(1);
                    finalizeGameOver(scoreRef.current);
                  }}
                  className={`font-pixel text-xs sm:text-sm border-2 px-6 py-3 transition-colors duration-200 cursor-pointer ${continueMenuIndex === 1 ? "border-destructive text-primary-foreground bg-destructive" : "border-destructive text-destructive bg-background/50 hover:bg-destructive hover:text-primary-foreground"}`}
                  style={
                    continueMenuIndex === 1
                      ? { boxShadow: "0 0 14px hsl(0 80% 55% / 0.85), 0 0 26px hsl(0 80% 55% / 0.45)" }
                      : undefined
                  }
                >
                  FORFEIT
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Game Over Screen */}
      <AnimatePresence>
        {gameOver && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-background/90 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 0.1, duration: 0.3 }}
              className="flex flex-col items-center gap-6 p-8 border-2 border-destructive bg-background/95"
              style={{
                boxShadow:
                  "0 0 20px hsl(0 80% 55% / 0.6), 0 0 40px hsl(0 80% 55% / 0.3)",
              }}
            >
              <h1
                className="font-pixel text-destructive text-lg sm:text-2xl"
                style={{
                  textShadow:
                    "0 0 10px hsl(0 80% 55%), 0 0 20px hsl(0 80% 55% / 0.5)",
                }}
              >
                FINAL WAVE REACHED
              </h1>
              <div className="flex flex-col items-center gap-2">
                <span className="font-pixel text-neon-cyan text-shadow-neon-cyan text-xs sm:text-sm">
                  WAVE {String(currentWave).padStart(2, "0")}
                </span>
                <span className="font-pixel text-neon-green text-shadow-neon-green text-xs sm:text-sm">
                  FINAL SCORE {String(score).padStart(4, "0")}
                </span>
                <span className="font-pixel text-neon-yellow text-shadow-neon-yellow text-[10px] sm:text-xs">
                  BEST WAVE {String(bestWave).padStart(2, "0")}
                </span>
                <span className="font-pixel text-neon-yellow text-shadow-neon-yellow text-[10px] sm:text-xs">
                  BEST SCORE {String(bestScore).padStart(4, "0")}
                </span>
              </div>
              <div className="flex flex-col gap-3 w-full">
                <button
                  onClick={onRestart}
                  className={`font-pixel text-xs sm:text-sm border-2 px-6 py-3 transition-colors duration-200 cursor-pointer ${gameOverMenuIndex === 0 ? "border-neon-green text-primary-foreground bg-neon-green" : "border-neon-green text-neon-green text-shadow-neon-green box-shadow-neon-green bg-background/50 hover:bg-neon-green hover:text-primary-foreground"}`}
                  style={
                    gameOverMenuIndex === 0
                      ? { boxShadow: "0 0 14px hsl(120 100% 50% / 0.9), 0 0 28px hsl(120 100% 45% / 0.55)" }
                      : undefined
                  }
                >
                  PLAY AGAIN
                </button>
                <button
                  onClick={() => navigate("/")}
                  className={`font-pixel text-xs sm:text-sm border-2 px-6 py-3 transition-colors duration-200 cursor-pointer ${gameOverMenuIndex === 1 ? "border-neon-cyan text-primary-foreground bg-neon-cyan" : "border-neon-cyan text-neon-cyan text-shadow-neon-cyan box-shadow-neon-cyan bg-background/50 hover:bg-neon-cyan hover:text-primary-foreground"}`}
                  style={
                    gameOverMenuIndex === 1
                      ? { boxShadow: "0 0 14px hsl(180 100% 55% / 0.9), 0 0 28px hsl(180 100% 45% / 0.55)" }
                      : undefined
                  }
                >
                  HOME
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Tag Entry Popup */}
      <AnimatePresence>
        {showTagEntry && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] flex items-center justify-center bg-background/90 backdrop-blur-sm"
          >
            <motion.form
              initial={{ scale: 0.85, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              transition={{ duration: 0.2 }}
              onSubmit={(e) => {
                e.preventDefault();
                submitTagEntry();
              }}
              className="flex flex-col items-center gap-5 p-8 border-2 border-neon-cyan bg-background/95"
              style={{
                boxShadow:
                  "0 0 20px hsl(180 100% 55% / 0.75), 0 0 40px hsl(180 100% 45% / 0.4)",
              }}
            >
              <style>{`
                @keyframes arcade-cursor-blink {
                  0%, 49% { border-right-color: hsl(var(--neon-cyan)); }
                  50%, 100% { border-right-color: transparent; }
                }
              `}</style>
              <h2
                className="font-pixel text-neon-cyan text-center"
                style={{
                  fontSize: "clamp(18px, 4vw, 36px)",
                  letterSpacing: "2px",
                  textShadow:
                    "0 0 10px hsl(180 100% 55%), 0 0 20px hsl(180 100% 45% / 0.65)",
                }}
              >
                ENTER YOUR TAG
              </h2>

              <input
                autoFocus
                value={tagInput}
                onChange={(e) => {
                  const value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
                  setTagInput(value);
                }}
                maxLength={3}
                className="font-pixel text-neon-cyan bg-background/80 border-2 border-neon-cyan text-center uppercase outline-none px-4 py-2 tracking-[0.3em]"
                style={{
                  width: "180px",
                  boxShadow:
                    "0 0 10px hsl(180 100% 55% / 0.75), inset 0 0 10px hsl(180 100% 45% / 0.25)",
                  textShadow: "0 0 8px hsl(180 100% 55%)",
                  borderRightWidth: "4px",
                  animation: "arcade-cursor-blink 0.9s steps(1, end) infinite",
                }}
              />

              <button
                type="submit"
                className="font-pixel text-xs sm:text-sm border-2 border-neon-green text-neon-green text-shadow-neon-green box-shadow-neon-green px-8 py-3 bg-background/60 hover:bg-neon-green hover:text-primary-foreground transition-colors duration-200 cursor-pointer"
              >
                SUBMIT
              </button>

              <span
                className="font-pixel text-neon-pink text-center"
                style={{
                  fontSize: "clamp(10px, 2vw, 16px)",
                  letterSpacing: "1px",
                  textShadow:
                    "0 0 8px hsl(330 100% 70%), 0 0 16px hsl(330 100% 55% / 0.5)",
                }}
              >
                YOU MADE THE BOARD
              </span>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default Game;
