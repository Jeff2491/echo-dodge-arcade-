import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import PixelParticles from "@/components/PixelParticles";
import ArcadeButton from "@/components/ArcadeButton";
import { clearSavedProgress, getStoredBoolean, setStoredBoolean, SETTINGS_KEYS } from "@/lib/settings";

const Settings = () => {
  const navigate = useNavigate();
  const [musicEnabled, setMusicEnabled] = useState(() => getStoredBoolean(SETTINGS_KEYS.musicEnabled, true));
  const [sfxEnabled, setSfxEnabled] = useState(() => getStoredBoolean(SETTINGS_KEYS.sfxEnabled, true));
  const [fullscreenEnabled, setFullscreenEnabled] = useState(() => getStoredBoolean(SETTINGS_KEYS.fullscreenEnabled, false));
  const [particlesEnabled, setParticlesEnabled] = useState(() => getStoredBoolean(SETTINGS_KEYS.particlesEnabled, true));
  const [scanlineEnabled, setScanlineEnabled] = useState(() => getStoredBoolean(SETTINGS_KEYS.scanlineEnabled, true));
  const [showTagEntry, setShowTagEntry] = useState(false);
  const [settingsMenuIndex, setSettingsMenuIndex] = useState(0);
  const [tagEntryMenuIndex, setTagEntryMenuIndex] = useState(0);
  const [tagInput, setTagInput] = useState("");
  const [playerTag, setPlayerTag] = useState(() => localStorage.getItem(SETTINGS_KEYS.playerTag) || "???");
  const [bestScore, setBestScore] = useState(() => Number(localStorage.getItem(SETTINGS_KEYS.bestScore) || "0"));
  const [bestWave, setBestWave] = useState(() => Number(localStorage.getItem(SETTINGS_KEYS.bestWave) || "1"));

  const toggleMusic = () => {
    const next = !musicEnabled;
    setMusicEnabled(next);
    setStoredBoolean(SETTINGS_KEYS.musicEnabled, next);
  };

  const toggleSfx = () => {
    const next = !sfxEnabled;
    setSfxEnabled(next);
    setStoredBoolean(SETTINGS_KEYS.sfxEnabled, next);
  };

  const toggleFullscreen = async () => {
    const next = !fullscreenEnabled;
    setFullscreenEnabled(next);
    setStoredBoolean(SETTINGS_KEYS.fullscreenEnabled, next);
    if (next) {
      try {
        await document.documentElement.requestFullscreen();
      } catch {
        setFullscreenEnabled(false);
        setStoredBoolean(SETTINGS_KEYS.fullscreenEnabled, false);
      }
    } else if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // no-op
      }
    }
  };

  const toggleParticles = () => {
    const next = !particlesEnabled;
    setParticlesEnabled(next);
    setStoredBoolean(SETTINGS_KEYS.particlesEnabled, next);
  };

  const toggleScanline = () => {
    const next = !scanlineEnabled;
    setScanlineEnabled(next);
    setStoredBoolean(SETTINGS_KEYS.scanlineEnabled, next);
  };

  const saveTag = () => {
    const sanitized = tagInput.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
    const value = sanitized || "???";
    localStorage.setItem(SETTINGS_KEYS.playerTag, value);
    setPlayerTag(value);
    setShowTagEntry(false);
    setTagInput("");
  };

  const closeTagEntry = () => {
    setShowTagEntry(false);
    setTagInput("");
    setTagEntryMenuIndex(0);
  };

  const resetProgress = () => {
    const ok = window.confirm("RESET ALL SAVED PROGRESS? THIS CANNOT BE UNDONE.");
    if (!ok) return;
    clearSavedProgress();
    setPlayerTag("???");
    setBestScore(0);
    setBestWave(1);
  };

  const ToggleRow = ({
    label,
    enabled,
    onClick,
    colorClass,
    selected,
  }: {
    label: string;
    enabled: boolean;
    onClick: () => void;
    colorClass: string;
    selected?: boolean;
  }) => (
    <div
      className={`flex items-center justify-between gap-3 ${selected ? "ring-2 rounded-sm" : ""}`}
      style={
        selected
          ? { boxShadow: "0 0 14px hsl(180 100% 55% / 0.8), 0 0 26px hsl(180 100% 45% / 0.45)", borderColor: "hsl(180 100% 55%)" }
          : undefined
      }
    >
      <span className="font-pixel text-[10px] sm:text-xs text-neon-cyan text-shadow-neon-cyan">{label}</span>
      <button
        onClick={onClick}
        className={`font-pixel text-[10px] sm:text-xs border-2 px-3 py-1 bg-background/50 transition-colors duration-150 cursor-pointer ${colorClass}`}
      >
        {enabled ? "ON" : "OFF"}
      </button>
    </div>
  );

  const settingsOptionCount = 8;

  useEffect(() => {
    const handleMenuNavigation = (e: KeyboardEvent) => {
      if (showTagEntry) {
        if (e.key === "ArrowUp") {
          e.preventDefault();
          setTagEntryMenuIndex((prev) => (prev - 1 + 2) % 2);
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          setTagEntryMenuIndex((prev) => (prev + 1) % 2);
        } else if (e.key === "Enter") {
          e.preventDefault();
          if (tagEntryMenuIndex === 0) {
            saveTag();
          } else {
            closeTagEntry();
          }
        }
        return;
      }

      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSettingsMenuIndex((prev) => (prev - 1 + settingsOptionCount) % settingsOptionCount);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSettingsMenuIndex((prev) => (prev + 1) % settingsOptionCount);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        if (settingsMenuIndex === 0) {
          e.preventDefault();
          toggleMusic();
        }
        if (settingsMenuIndex === 1) {
          e.preventDefault();
          toggleSfx();
        }
        if (settingsMenuIndex === 2) {
          e.preventDefault();
          toggleFullscreen();
        }
        if (settingsMenuIndex === 3) {
          e.preventDefault();
          toggleParticles();
        }
        if (settingsMenuIndex === 4) {
          e.preventDefault();
          toggleScanline();
        }
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (settingsMenuIndex === 0) toggleMusic();
        if (settingsMenuIndex === 1) toggleSfx();
        if (settingsMenuIndex === 2) toggleFullscreen();
        if (settingsMenuIndex === 3) toggleParticles();
        if (settingsMenuIndex === 4) toggleScanline();
        if (settingsMenuIndex === 5) {
          setShowTagEntry(true);
          setTagEntryMenuIndex(0);
        }
        if (settingsMenuIndex === 6) resetProgress();
        if (settingsMenuIndex === 7) navigate("/");
      }
    };

    window.addEventListener("keydown", handleMenuNavigation);
    return () => window.removeEventListener("keydown", handleMenuNavigation);
  }, [navigate, settingsMenuIndex, showTagEntry, tagEntryMenuIndex, tagInput, musicEnabled, sfxEnabled, fullscreenEnabled, particlesEnabled, scanlineEnabled]);

  return (
    <div className="relative flex min-h-svh flex-col items-center justify-center bg-background overflow-hidden px-4 py-6">
      {particlesEnabled && <PixelParticles />}
      {scanlineEnabled && <div className="fixed inset-0 scanline z-10 pointer-events-none" />}

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="relative z-20 w-full max-w-3xl border-2 border-neon-cyan bg-background/90 p-4 sm:p-6"
        style={{
          boxShadow: "0 0 18px hsl(180 100% 55% / 0.55), 0 0 36px hsl(180 100% 45% / 0.3)",
        }}
      >
        <h1 className="font-pixel text-neon-cyan text-shadow-neon-cyan text-center text-base sm:text-lg mb-4">
          SETTINGS
        </h1>

        <div className="grid gap-4">
          <section className="border border-neon-green/60 p-3 bg-background/40">
            <h2 className="font-pixel text-neon-green text-shadow-neon-green text-[10px] sm:text-xs mb-3">SOUND</h2>
            <div className="grid gap-2">
              <ToggleRow
                label="MUSIC"
                enabled={musicEnabled}
                onClick={toggleMusic}
                selected={settingsMenuIndex === 0}
                colorClass="border-neon-green text-neon-green text-shadow-neon-green hover:bg-neon-green hover:text-primary-foreground"
              />
              <ToggleRow
                label="SOUND FX"
                enabled={sfxEnabled}
                onClick={toggleSfx}
                selected={settingsMenuIndex === 1}
                colorClass="border-neon-green text-neon-green text-shadow-neon-green hover:bg-neon-green hover:text-primary-foreground"
              />
            </div>
          </section>

          <section className="border border-neon-yellow/60 p-3 bg-background/40">
            <h2 className="font-pixel text-neon-yellow text-shadow-neon-yellow text-[10px] sm:text-xs mb-3">DISPLAY</h2>
            <div className="grid gap-2">
              <ToggleRow
                label="FULLSCREEN"
                enabled={fullscreenEnabled}
                onClick={toggleFullscreen}
                selected={settingsMenuIndex === 2}
                colorClass="border-neon-yellow text-neon-yellow text-shadow-neon-yellow hover:bg-neon-yellow hover:text-primary-foreground"
              />
              <ToggleRow
                label="PARTICLES"
                enabled={particlesEnabled}
                onClick={toggleParticles}
                selected={settingsMenuIndex === 3}
                colorClass="border-neon-yellow text-neon-yellow text-shadow-neon-yellow hover:bg-neon-yellow hover:text-primary-foreground"
              />
              <ToggleRow
                label="CRT SCANLINE"
                enabled={scanlineEnabled}
                onClick={toggleScanline}
                selected={settingsMenuIndex === 4}
                colorClass="border-neon-yellow text-neon-yellow text-shadow-neon-yellow hover:bg-neon-yellow hover:text-primary-foreground"
              />
            </div>
          </section>

          <section className="border border-neon-pink/60 p-3 bg-background/40">
            <h2 className="font-pixel text-neon-pink text-shadow-neon-pink text-[10px] sm:text-xs mb-3">PROFILE</h2>
            <div className="grid gap-2">
              <div className="flex items-center justify-between">
                <span className="font-pixel text-[10px] sm:text-xs text-neon-cyan text-shadow-neon-cyan">TAG</span>
                <span className="font-pixel text-[10px] sm:text-xs text-neon-green text-shadow-neon-green tracking-widest">{playerTag}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-pixel text-[10px] sm:text-xs text-neon-cyan text-shadow-neon-cyan">BEST SCORE</span>
                <span className="font-pixel text-[10px] sm:text-xs text-neon-yellow text-shadow-neon-yellow">{String(bestScore).padStart(4, "0")}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-pixel text-[10px] sm:text-xs text-neon-cyan text-shadow-neon-cyan">BEST WAVE</span>
                <span className="font-pixel text-[10px] sm:text-xs text-neon-yellow text-shadow-neon-yellow">{String(bestWave).padStart(2, "0")}</span>
              </div>
              <div className="mt-2 grid sm:grid-cols-2 gap-2">
                <button
                  onClick={() => setShowTagEntry(true)}
                  className={`font-pixel text-[10px] sm:text-xs border-2 px-3 py-2 transition-colors duration-150 cursor-pointer ${settingsMenuIndex === 5 ? "border-neon-cyan text-primary-foreground bg-neon-cyan" : "border-neon-cyan text-neon-cyan text-shadow-neon-cyan box-shadow-neon-cyan bg-background/50 hover:bg-neon-cyan hover:text-primary-foreground"}`}
                  style={
                    settingsMenuIndex === 5
                      ? { boxShadow: "0 0 14px hsl(180 100% 55% / 0.85), 0 0 24px hsl(180 100% 45% / 0.45)" }
                      : undefined
                  }
                >
                  CHANGE TAG
                </button>
                <button
                  onClick={resetProgress}
                  className={`font-pixel text-[10px] sm:text-xs border-2 px-3 py-2 transition-colors duration-150 cursor-pointer ${settingsMenuIndex === 6 ? "border-destructive text-primary-foreground bg-destructive" : "border-destructive text-destructive bg-background/50 hover:bg-destructive hover:text-primary-foreground"}`}
                  style={
                    settingsMenuIndex === 6
                      ? { boxShadow: "0 0 14px hsl(0 80% 55% / 0.8), 0 0 24px hsl(0 80% 55% / 0.4)" }
                      : { boxShadow: "0 0 10px hsl(0 80% 55% / 0.5), 0 0 20px hsl(0 80% 55% / 0.25)" }
                  }
                >
                  RESET PROGRESS
                </button>
              </div>
            </div>
          </section>

          <section className="border border-neon-cyan/60 p-3 bg-background/40">
            <h2 className="font-pixel text-neon-cyan text-shadow-neon-cyan text-[10px] sm:text-xs mb-3">HOW TO PLAY</h2>
            <div className="grid gap-2 font-pixel text-[10px] sm:text-xs text-neon-green text-shadow-neon-green leading-relaxed">
              <p>ARROW KEYS: MOVE</p>
              <p>SPACEBAR: SHOOT (30 BULLETS, THEN RELOAD)</p>
              <p>A KEY: ACTIVATE SHIELD (3 CHARGES)</p>
              <p>Z KEY: PAUSE / RESUME</p>
              <p>
                DODGE GHOSTS CHASING YOU ACROSS THE GRID. SURVIVE EACH WAVE TO ADVANCE AS SPEED,
                SPAWN RATE, AND DIFFICULTY INCREASE EVERY WAVE.
              </p>
            </div>
          </section>
        </div>

        <div className="mt-5 flex justify-center">
          <div
            className={settingsMenuIndex === 7 ? "rounded-sm ring-2 ring-neon-cyan/95" : ""}
            style={
              settingsMenuIndex === 7
                ? { boxShadow: "0 0 16px hsl(180 100% 55% / 0.85), 0 0 28px hsl(180 100% 45% / 0.45)" }
                : undefined
            }
          >
            <ArcadeButton label="HOME" variant="cyan" onClick={() => navigate("/")} />
          </div>
        </div>
      </motion.div>

      <AnimatePresence>
        {showTagEntry && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] flex items-center justify-center bg-background/85 backdrop-blur-sm"
          >
            <motion.form
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              onSubmit={(e) => {
                e.preventDefault();
                saveTag();
              }}
              className="flex flex-col items-center gap-4 px-8 py-7 border-2 border-neon-cyan bg-background/95"
              style={{
                boxShadow: "0 0 20px hsl(180 100% 55% / 0.75), 0 0 40px hsl(180 100% 45% / 0.4)",
              }}
            >
              <style>{`
                @keyframes settings-cursor-blink {
                  0%, 49% { border-right-color: hsl(180 100% 55%); }
                  50%, 100% { border-right-color: transparent; }
                }
              `}</style>
              <span className="font-pixel text-neon-cyan text-shadow-neon-cyan text-base sm:text-lg">ENTER YOUR TAG</span>
              <input
                autoFocus
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3))}
                maxLength={3}
                className="font-pixel text-neon-cyan bg-background/80 border-2 border-neon-cyan text-center uppercase outline-none px-4 py-2 tracking-[0.3em]"
                style={{
                  width: "180px",
                  textShadow: "0 0 8px hsl(180 100% 55%)",
                  boxShadow: "0 0 10px hsl(180 100% 55% / 0.75), inset 0 0 10px hsl(180 100% 45% / 0.25)",
                  borderRightWidth: "4px",
                  animation: "settings-cursor-blink 0.9s steps(1, end) infinite",
                }}
              />
              <button
                type="submit"
                className={`font-pixel text-xs sm:text-sm border-2 px-8 py-3 transition-colors duration-200 cursor-pointer ${tagEntryMenuIndex === 0 ? "border-neon-green text-primary-foreground bg-neon-green" : "border-neon-green text-neon-green text-shadow-neon-green box-shadow-neon-green bg-background/60 hover:bg-neon-green hover:text-primary-foreground"}`}
                style={
                  tagEntryMenuIndex === 0
                    ? { boxShadow: "0 0 14px hsl(120 100% 50% / 0.85), 0 0 28px hsl(120 100% 45% / 0.5)" }
                    : undefined
                }
              >
                SAVE
              </button>
              <button
                type="button"
                onClick={closeTagEntry}
                className={`font-pixel text-xs sm:text-sm border-2 px-8 py-3 transition-colors duration-200 cursor-pointer ${tagEntryMenuIndex === 1 ? "border-neon-yellow text-primary-foreground bg-neon-yellow" : "border-neon-yellow text-neon-yellow text-shadow-neon-yellow box-shadow-neon-yellow bg-background/60 hover:bg-neon-yellow hover:text-primary-foreground"}`}
                style={
                  tagEntryMenuIndex === 1
                    ? { boxShadow: "0 0 14px hsl(54 100% 55% / 0.85), 0 0 28px hsl(54 100% 50% / 0.5)" }
                    : undefined
                }
              >
                CANCEL
              </button>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default Settings;
