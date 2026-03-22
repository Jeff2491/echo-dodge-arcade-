import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import PixelParticles from "@/components/PixelParticles";
import ArcadeButton from "@/components/ArcadeButton";
import { getLeaderboardEntries } from "@/lib/leaderboard";
import { getStoredBoolean, SETTINGS_KEYS } from "@/lib/settings";

const Leaderboard = () => {
  const navigate = useNavigate();
  const entries = useMemo(() => getLeaderboardEntries(), []);
  const particlesEnabled = useMemo(() => getStoredBoolean(SETTINGS_KEYS.particlesEnabled, true), []);
  const scanlineEnabled = useMemo(() => getStoredBoolean(SETTINGS_KEYS.scanlineEnabled, true), []);
  const [menuIndex, setMenuIndex] = useState(0);

  useEffect(() => {
    const handleLeaderboardNavigation = (e: KeyboardEvent) => {
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        setMenuIndex(0);
      } else if (e.key === "Enter") {
        e.preventDefault();
        navigate("/");
      }
    };

    window.addEventListener("keydown", handleLeaderboardNavigation);
    return () => window.removeEventListener("keydown", handleLeaderboardNavigation);
  }, [navigate]);

  return (
    <div className="relative flex min-h-svh flex-col items-center justify-center bg-background overflow-hidden px-4">
      {particlesEnabled && <PixelParticles />}
      {scanlineEnabled && <div className="fixed inset-0 scanline z-10 pointer-events-none" />}

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="relative z-20 w-full max-w-2xl border-2 border-neon-cyan bg-background/80 p-5 sm:p-8"
        style={{
          boxShadow: "0 0 18px hsl(180 100% 55% / 0.55), 0 0 36px hsl(180 100% 45% / 0.3)",
        }}
      >
        <h1 className="font-pixel text-neon-cyan text-shadow-neon-cyan text-center text-base sm:text-lg mb-5">
          LEADERBOARD
        </h1>

        {entries.length === 0 && (
          <p className="font-pixel text-neon-pink text-shadow-neon-pink text-center text-[10px] sm:text-xs mb-4">
            NO SCORES YET — BE THE FIRST ON THE BOARD
          </p>
        )}

        <div className="grid grid-cols-[50px_1fr_90px_80px] gap-x-2 gap-y-2 items-center">
          <span className="font-pixel text-neon-yellow text-shadow-neon-yellow text-[10px] sm:text-xs">RANK</span>
          <span className="font-pixel text-neon-yellow text-shadow-neon-yellow text-[10px] sm:text-xs">NAME</span>
          <span className="font-pixel text-neon-yellow text-shadow-neon-yellow text-[10px] sm:text-xs">SCORE</span>
          <span className="font-pixel text-neon-yellow text-shadow-neon-yellow text-[10px] sm:text-xs">WAVE</span>

          {Array.from({ length: 10 }, (_, index) => {
            const entry = entries[index];
            const rowKey = `${index}-${entry?.name ?? "EMPTY"}`;
            return (
              <div key={rowKey} className="contents">
                <span className="font-pixel text-neon-cyan text-shadow-neon-cyan text-[10px] sm:text-xs">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="font-pixel text-neon-green text-shadow-neon-green text-[10px] sm:text-xs tracking-wider">
                  {entry ? entry.name.padEnd(3, " ") : "---"}
                </span>
                <span className="font-pixel text-neon-pink text-shadow-neon-pink text-[10px] sm:text-xs">
                  {entry ? String(entry.score).padStart(4, "0") : "----"}
                </span>
                <span className="font-pixel text-neon-yellow text-shadow-neon-yellow text-[10px] sm:text-xs">
                  {entry ? String(entry.wave).padStart(2, "0") : "--"}
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex justify-center">
          <div
            className={menuIndex === 0 ? "rounded-sm ring-2 ring-neon-cyan/95" : ""}
            style={
              menuIndex === 0
                ? { boxShadow: "0 0 16px hsl(180 100% 55% / 0.85), 0 0 28px hsl(180 100% 45% / 0.45)" }
                : undefined
            }
          >
            <ArcadeButton label="HOME" variant="cyan" onClick={() => navigate("/")} />
          </div>
        </div>
      </motion.div>
    </div>
  );
};

export default Leaderboard;
