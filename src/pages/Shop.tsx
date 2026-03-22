import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import PixelParticles from "@/components/PixelParticles";
import ArcadeButton from "@/components/ArcadeButton";
import { getStoredBoolean, SETTINGS_KEYS } from "@/lib/settings";
import {
  getActiveProfileState,
  GridThemeId,
  GhostSkinId,
  PlayerSkinId,
  setActiveProfileCosmetics,
} from "@/lib/profiles";

interface ShopItem<T extends string> {
  id: T;
  name: string;
  unlockWave: number;
  preview: React.CSSProperties;
}

const PLAYER_SKINS: ShopItem<PlayerSkinId>[] = [
  { id: "CYBER", name: "CYBER", unlockWave: 1, preview: { background: "hsl(180 100% 50%)", boxShadow: "0 0 12px hsl(180 100% 50%)" } },
  { id: "PHANTOM", name: "PHANTOM", unlockWave: 3, preview: { background: "hsl(280 95% 65%)", boxShadow: "0 0 12px hsl(280 95% 65%)" } },
  { id: "INFERNO", name: "INFERNO", unlockWave: 5, preview: { background: "hsl(12 100% 58%)", boxShadow: "0 0 12px hsl(20 100% 50%)" } },
  { id: "TOXIC", name: "TOXIC", unlockWave: 8, preview: { background: "hsl(120 100% 50%)", boxShadow: "0 0 12px hsl(120 100% 50%)" } },
  { id: "GOLD", name: "GOLD", unlockWave: 10, preview: { background: "hsl(48 100% 55%)", boxShadow: "0 0 12px hsl(48 100% 55%)" } },
  { id: "VOID", name: "VOID", unlockWave: 12, preview: { background: "hsl(0 0% 7%)", boxShadow: "0 0 12px hsl(0 0% 100%)" } },
  { id: "GLITCH", name: "GLITCH", unlockWave: 15, preview: { background: "linear-gradient(90deg, hsl(180 100% 50%), hsl(330 100% 60%), hsl(60 100% 55%))", boxShadow: "0 0 12px hsl(180 100% 50%)" } },
];

const GHOST_SKINS: ShopItem<GhostSkinId>[] = [
  { id: "CLASSIC", name: "CLASSIC", unlockWave: 1, preview: { background: "hsl(330 100% 60% / 0.8)", boxShadow: "0 0 12px hsl(330 100% 60% / 0.7)" } },
  { id: "DEMON", name: "DEMON", unlockWave: 4, preview: { background: "hsl(0 100% 55% / 0.8)", boxShadow: "0 0 12px hsl(0 100% 55% / 0.7)" } },
  { id: "SPECTER", name: "SPECTER", unlockWave: 7, preview: { background: "hsl(0 0% 88% / 0.75)", boxShadow: "0 0 12px hsl(0 0% 92% / 0.6)" } },
  { id: "VIRUS", name: "VIRUS", unlockWave: 10, preview: { background: "hsl(120 100% 45% / 0.75)", boxShadow: "0 0 12px hsl(120 100% 45% / 0.6)" } },
];

const GRID_THEMES: ShopItem<GridThemeId>[] = [
  { id: "CLASSIC", name: "CLASSIC", unlockWave: 1, preview: { borderColor: "hsl(180 100% 50%)", boxShadow: "0 0 10px hsl(180 100% 50%)" } },
  { id: "BLOOD", name: "BLOOD", unlockWave: 5, preview: { borderColor: "hsl(0 90% 55%)", boxShadow: "0 0 10px hsl(0 90% 55%)" } },
  { id: "MATRIX", name: "MATRIX", unlockWave: 8, preview: { borderColor: "hsl(120 100% 45%)", boxShadow: "0 0 10px hsl(120 100% 45%)" } },
  { id: "MIDNIGHT", name: "MIDNIGHT", unlockWave: 12, preview: { borderColor: "hsl(280 95% 62%)", boxShadow: "0 0 10px hsl(280 95% 62%)" } },
];

const Shop = () => {
  const navigate = useNavigate();
  const particlesEnabled = useMemo(() => getStoredBoolean(SETTINGS_KEYS.particlesEnabled, true), []);
  const scanlineEnabled = useMemo(() => getStoredBoolean(SETTINGS_KEYS.scanlineEnabled, true), []);
  const [profile, setProfile] = useState(() => getActiveProfileState());
  const [shopMenuIndex, setShopMenuIndex] = useState(0);
  const optionRowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const optionKeys = useMemo(
    () => [
      ...PLAYER_SKINS.map((item) => `PLAYER:${item.id}`),
      ...GHOST_SKINS.map((item) => `GHOST:${item.id}`),
      ...GRID_THEMES.map((item) => `GRID:${item.id}`),
      "HOME",
    ],
    [],
  );

  const resolveKeyAction = (key: string) => {
    if (key === "HOME") {
      navigate("/");
      return;
    }

    const [group, rawId] = key.split(":");
    if (!group || !rawId) return;

    if (group === "PLAYER") {
      const item = PLAYER_SKINS.find((it) => it.id === rawId);
      if (!item) return;
      const unlocked = profile.bestWave >= item.unlockWave;
      const equipped = profile.playerSkin === item.id;
      if (unlocked && !equipped) {
        setActiveProfileCosmetics({ playerSkin: item.id });
        setProfile(getActiveProfileState());
      }
      return;
    }

    if (group === "GHOST") {
      const item = GHOST_SKINS.find((it) => it.id === rawId);
      if (!item) return;
      const unlocked = profile.bestWave >= item.unlockWave;
      const equipped = profile.ghostSkin === item.id;
      if (unlocked && !equipped) {
        setActiveProfileCosmetics({ ghostSkin: item.id });
        setProfile(getActiveProfileState());
      }
      return;
    }

    if (group === "GRID") {
      const item = GRID_THEMES.find((it) => it.id === rawId);
      if (!item) return;
      const unlocked = profile.bestWave >= item.unlockWave;
      const equipped = profile.gridTheme === item.id;
      if (unlocked && !equipped) {
        setActiveProfileCosmetics({ gridTheme: item.id });
        setProfile(getActiveProfileState());
      }
    }
  };

  useEffect(() => {
    const handleShopNavigation = (e: KeyboardEvent) => {
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setShopMenuIndex((prev) => (prev - 1 + optionKeys.length) % optionKeys.length);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setShopMenuIndex((prev) => (prev + 1) % optionKeys.length);
      } else if (e.key === "Enter") {
        e.preventDefault();
        const selectedKey = optionKeys[shopMenuIndex];
        if (selectedKey) resolveKeyAction(selectedKey);
      }
    };

    window.addEventListener("keydown", handleShopNavigation);
    return () => window.removeEventListener("keydown", handleShopNavigation);
  }, [optionKeys, shopMenuIndex, profile]);

  useEffect(() => {
    const selectedKey = optionKeys[shopMenuIndex];
    if (!selectedKey || selectedKey === "HOME") return;
    const selectedRow = optionRowRefs.current[selectedKey];
    if (!selectedRow) return;
    selectedRow.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
  }, [optionKeys, shopMenuIndex]);

  const renderSection = <T extends string>(
    sectionKey: "PLAYER" | "GHOST" | "GRID",
    title: string,
    titleClass: string,
    items: ShopItem<T>[],
    equipped: T,
    onSelect: (id: T) => void,
    previewKind: "tile" | "ghost" | "grid",
  ) => (
    <section className="border border-neon-cyan/60 p-3 bg-background/40">
      <h2 className={`font-pixel text-[10px] sm:text-xs mb-3 ${titleClass}`}>{title}</h2>
      <div className="grid gap-2">
        {items.map((item) => {
          const unlocked = profile.bestWave >= item.unlockWave;
          const isEquipped = equipped === item.id;
          const optionKey = `${sectionKey}:${item.id}`;
          const isSelected = optionKeys[shopMenuIndex] === optionKey;
          return (
            <div
              key={item.id}
              ref={(el) => {
                optionRowRefs.current[optionKey] = el;
              }}
              className={`flex items-center justify-between gap-3 border px-3 py-2 ${
                isEquipped ? "border-neon-green bg-neon-green/10" : "border-neon-cyan/40 bg-background/30"
              } ${isSelected ? "ring-2 ring-neon-cyan/95" : ""}`}
              style={
                isSelected
                  ? { boxShadow: "0 0 14px hsl(180 100% 55% / 0.85), 0 0 24px hsl(180 100% 45% / 0.45)" }
                  : undefined
              }
            >
              <div className="flex items-center gap-3">
                {previewKind === "grid" ? (
                  <div className="w-6 h-6 border-2" style={item.preview} />
                ) : (
                  <div className="w-6 h-6 rounded-sm" style={item.preview} />
                )}
                <span className="font-pixel text-neon-cyan text-shadow-neon-cyan text-[10px] sm:text-xs">{item.name}</span>
              </div>

              {isEquipped ? (
                <span className="font-pixel text-neon-green text-shadow-neon-green text-[10px] sm:text-xs">EQUIPPED</span>
              ) : unlocked ? (
                <div className="flex items-center gap-2">
                  <span className="font-pixel text-neon-yellow text-shadow-neon-yellow text-[10px] sm:text-xs">UNLOCKED</span>
                  <button
                    onClick={() => {
                      setShopMenuIndex(optionKeys.indexOf(optionKey));
                      onSelect(item.id);
                    }}
                    className="font-pixel text-[10px] sm:text-xs border border-neon-cyan text-neon-cyan px-2 py-1 bg-background/60 hover:bg-neon-cyan hover:text-primary-foreground transition-colors duration-150 cursor-pointer"
                  >
                    SELECT
                  </button>
                </div>
              ) : (
                <span className="font-pixel text-destructive text-[10px] sm:text-xs">WAVE {item.unlockWave}</span>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );

  return (
    <div className="relative flex min-h-svh flex-col items-center justify-center bg-background overflow-hidden px-4 py-6">
      {particlesEnabled && <PixelParticles />}
      {scanlineEnabled && <div className="fixed inset-0 scanline z-10 pointer-events-none" />}

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="relative z-20 w-full max-w-3xl border-2 border-neon-cyan bg-background/90 p-4 sm:p-6"
        style={{ boxShadow: "0 0 18px hsl(180 100% 55% / 0.55), 0 0 36px hsl(180 100% 45% / 0.3)" }}
      >
        <h1 className="font-pixel text-neon-cyan text-shadow-neon-cyan text-center text-base sm:text-lg mb-4">SHOP</h1>

        <div className="grid gap-4 max-h-[70vh] overflow-y-auto pr-1">
          {renderSection("PLAYER", "PLAYER SKINS", "text-neon-pink text-shadow-neon-pink", PLAYER_SKINS, profile.playerSkin, (id) => {
            setActiveProfileCosmetics({ playerSkin: id });
            setProfile(getActiveProfileState());
          }, "tile")}

          {renderSection("GHOST", "GHOST SKINS", "text-neon-yellow text-shadow-neon-yellow", GHOST_SKINS, profile.ghostSkin, (id) => {
            setActiveProfileCosmetics({ ghostSkin: id });
            setProfile(getActiveProfileState());
          }, "ghost")}

          {renderSection("GRID", "GRID THEMES", "text-neon-green text-shadow-neon-green", GRID_THEMES, profile.gridTheme, (id) => {
            setActiveProfileCosmetics({ gridTheme: id });
            setProfile(getActiveProfileState());
          }, "grid")}
        </div>

        <div className="mt-5 flex justify-center">
          <div
            className={optionKeys[shopMenuIndex] === "HOME" ? "rounded-sm ring-2 ring-neon-cyan/95" : ""}
            style={
              optionKeys[shopMenuIndex] === "HOME"
                ? { boxShadow: "0 0 16px hsl(180 100% 55% / 0.85), 0 0 28px hsl(180 100% 45% / 0.45)" }
                : undefined
            }
          >
            <ArcadeButton
              label="HOME"
              variant="cyan"
              onClick={() => {
                setShopMenuIndex(optionKeys.length - 1);
                navigate("/");
              }}
            />
          </div>
        </div>
      </motion.div>
    </div>
  );
};

export default Shop;
