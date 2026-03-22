import { motion, AnimatePresence } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import PixelParticles from "@/components/PixelParticles";
import PixelLogo from "@/components/PixelLogo";
import ArcadeButton from "@/components/ArcadeButton";
import { getStoredBoolean, SETTINGS_KEYS } from "@/lib/settings";
import { primeAudio, startHomeMusic, stopAllMusic } from "@/lib/audio";
import { getProfileSummaries, hasAnyProfiles, selectProfile } from "@/lib/profiles";

const menuButtons = [
  { label: "LEADERBOARD", variant: "cyan" as const },
  { label: "SHOP", variant: "pink" as const },
  { label: "SETTINGS", variant: "yellow" as const },
];

const Index = () => {
  const navigate = useNavigate();
  const [showModeSelect, setShowModeSelect] = useState(false);
  const [showProfileSelect, setShowProfileSelect] = useState(false);
  const [homeMenuIndex, setHomeMenuIndex] = useState(0);
  const [modeMenuIndex, setModeMenuIndex] = useState(0);
  const [profileMenuIndex, setProfileMenuIndex] = useState(0);
  const [particlesEnabled] = useState(() => getStoredBoolean(SETTINGS_KEYS.particlesEnabled, true));
  const [scanlineEnabled] = useState(() => getStoredBoolean(SETTINGS_KEYS.scanlineEnabled, true));
  const profiles = getProfileSummaries();
  const noProfiles = !hasAnyProfiles();

  const homeActions = useMemo(
    () => [
      () => setShowModeSelect(true),
      () => navigate("/leaderboard"),
      () => navigate("/shop"),
      () => navigate("/settings"),
    ],
    [navigate],
  );

  const startNewGame = () => {
    primeAudio();
    setShowModeSelect(false);
    setShowProfileSelect(false);
    navigate("/game", { state: { newGameSeed: Date.now(), startTutorial: true } });
  };

  const continueGame = () => {
    primeAudio();
    setShowModeSelect(false);
    setModeMenuIndex(0);
    setShowProfileSelect(true);
    setProfileMenuIndex(0);
  };

  const selectExistingProfileAndStart = (tag: string) => {
    const ok = selectProfile(tag);
    if (!ok) return;
    setShowProfileSelect(false);
    navigate("/game");
  };

  useEffect(() => {
    startHomeMusic();
    const unlock = () => primeAudio();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      stopAllMusic();
    };
  }, []);

  useEffect(() => {
    const handleMenuNavigation = (e: KeyboardEvent) => {
      if (showProfileSelect) {
        const profileOptionCount = noProfiles ? 1 : profiles.length + 1;
        if (e.key === "ArrowUp") {
          e.preventDefault();
          setProfileMenuIndex((prev) => (prev - 1 + profileOptionCount) % profileOptionCount);
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          setProfileMenuIndex((prev) => (prev + 1) % profileOptionCount);
        } else if (e.key === "Enter") {
          e.preventDefault();
          if (noProfiles || profileMenuIndex === profileOptionCount - 1) {
            setShowProfileSelect(false);
            setShowModeSelect(true);
            setModeMenuIndex(0);
            return;
          }
          const profile = profiles[profileMenuIndex];
          if (profile) selectExistingProfileAndStart(profile.tag);
        }
        return;
      }

      if (showModeSelect) {
        if (e.key === "ArrowUp") {
          e.preventDefault();
          setModeMenuIndex((prev) => (prev - 1 + 3) % 3);
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          setModeMenuIndex((prev) => (prev + 1) % 3);
        } else if (e.key === "Enter") {
          e.preventDefault();
          if (modeMenuIndex === 0) startNewGame();
          if (modeMenuIndex === 1) continueGame();
          if (modeMenuIndex === 2) setShowModeSelect(false);
        }
        return;
      }

      if (e.key === "ArrowUp") {
        e.preventDefault();
        setHomeMenuIndex((prev) => (prev - 1 + 4) % 4);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setHomeMenuIndex((prev) => (prev + 1) % 4);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setHomeMenuIndex((prev) => (prev - 1 + 4) % 4);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setHomeMenuIndex((prev) => (prev + 1) % 4);
      } else if (e.key === "Enter") {
        e.preventDefault();
        const action = homeActions[homeMenuIndex];
        if (action) action();
      }
    };

    window.addEventListener("keydown", handleMenuNavigation);
    return () => window.removeEventListener("keydown", handleMenuNavigation);
  }, [
    continueGame,
    homeActions,
    homeMenuIndex,
    modeMenuIndex,
    noProfiles,
    profileMenuIndex,
    profiles,
    showModeSelect,
    showProfileSelect,
    startNewGame,
  ]);

  return (
    <div className="relative flex min-h-svh flex-col items-center justify-center bg-background overflow-hidden px-4">
      {particlesEnabled && <PixelParticles />}
      {/* Full-screen CRT scanline overlay */}
      {scanlineEnabled && <div className="fixed inset-0 scanline z-10 pointer-events-none" />}

      <div className="relative z-20 flex flex-col items-center gap-10 sm:gap-14">
        {/* Logo */}
        <PixelLogo />

        {/* Play Button */}
        <motion.div
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.3, duration: 0.4 }}
        >
          <div
            className={homeMenuIndex === 0 ? "rounded-sm ring-2 ring-neon-green/95" : ""}
            style={
              homeMenuIndex === 0
                ? { boxShadow: "0 0 16px hsl(120 100% 50% / 0.9), 0 0 30px hsl(120 100% 50% / 0.55)" }
                : undefined
            }
          >
            <ArcadeButton
              label="▶ PLAY"
              variant="play"
              onClick={() => {
                setHomeMenuIndex(0);
                setModeMenuIndex(0);
                setShowModeSelect(true);
              }}
            />
          </div>
        </motion.div>

        {/* Menu Buttons */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5, duration: 0.4 }}
          className="flex flex-col sm:flex-row gap-4 sm:gap-6"
        >
          {menuButtons.map((btn, idx) => {
            const selected = homeMenuIndex === idx + 1;
            return (
              <div
                key={btn.label}
                className={selected ? "rounded-sm ring-2" : ""}
                style={
                  selected
                    ? {
                        boxShadow: "0 0 14px hsl(180 100% 55% / 0.8), 0 0 26px hsl(180 100% 55% / 0.45)",
                        borderColor: "hsl(180 100% 55%)",
                      }
                    : undefined
                }
              >
                <ArcadeButton
                  label={btn.label}
                  variant={btn.variant}
                  onClick={
                    btn.label === "LEADERBOARD"
                      ? () => {
                          setHomeMenuIndex(1);
                          navigate("/leaderboard");
                        }
                      : btn.label === "SHOP"
                      ? () => {
                          setHomeMenuIndex(2);
                          navigate("/shop");
                        }
                      : btn.label === "SETTINGS"
                      ? () => {
                          setHomeMenuIndex(3);
                          navigate("/settings");
                        }
                      : undefined
                  }
                />
              </div>
            );
          })}
        </motion.div>

      </div>

      <AnimatePresence>
        {showModeSelect && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-background/85 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex flex-col items-center gap-4 px-8 py-7 border-2 border-neon-cyan bg-background/95"
              style={{
                boxShadow:
                  "0 0 20px hsl(180 100% 55% / 0.75), 0 0 40px hsl(180 100% 45% / 0.4)",
              }}
            >
              <span className="font-pixel text-neon-cyan text-shadow-neon-cyan text-base sm:text-lg tracking-wider">
                SELECT MODE
              </span>

              <button
                onClick={startNewGame}
                className={`w-full font-pixel text-xs sm:text-sm border-2 px-8 py-3 transition-colors duration-200 cursor-pointer ${modeMenuIndex === 0 ? "border-neon-pink text-primary-foreground bg-neon-pink" : "border-neon-pink text-neon-pink text-shadow-neon-pink box-shadow-neon-pink bg-background/60 hover:bg-neon-pink hover:text-primary-foreground"}`}
                style={
                  modeMenuIndex === 0
                    ? { boxShadow: "0 0 14px hsl(330 100% 65% / 0.9), 0 0 28px hsl(330 100% 55% / 0.55)" }
                    : undefined
                }
              >
                NEW GAME
              </button>

              <button
                onClick={continueGame}
                className={`w-full font-pixel text-xs sm:text-sm border-2 px-8 py-3 transition-colors duration-200 cursor-pointer ${modeMenuIndex === 1 ? "border-neon-green text-primary-foreground bg-neon-green" : "border-neon-green text-neon-green text-shadow-neon-green box-shadow-neon-green bg-background/60 hover:bg-neon-green hover:text-primary-foreground"}`}
                style={
                  modeMenuIndex === 1
                    ? { boxShadow: "0 0 14px hsl(120 100% 50% / 0.9), 0 0 28px hsl(120 100% 45% / 0.55)" }
                    : undefined
                }
              >
                CONTINUE
              </button>

              <button
                onClick={() => setShowModeSelect(false)}
                className={`w-full font-pixel text-xs sm:text-sm border-2 px-8 py-3 transition-colors duration-200 cursor-pointer ${modeMenuIndex === 2 ? "border-neon-yellow text-primary-foreground bg-neon-yellow" : "border-neon-yellow text-neon-yellow text-shadow-neon-yellow box-shadow-neon-yellow bg-background/60 hover:bg-neon-yellow hover:text-primary-foreground"}`}
                style={
                  modeMenuIndex === 2
                    ? { boxShadow: "0 0 14px hsl(54 100% 55% / 0.9), 0 0 28px hsl(54 100% 50% / 0.55)" }
                    : undefined
                }
              >
                BACK
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showProfileSelect && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[55] flex items-center justify-center bg-background/85 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex flex-col items-center gap-4 px-6 py-6 border-2 border-neon-cyan bg-background/95 w-[min(92vw,640px)]"
              style={{
                boxShadow:
                  "0 0 20px hsl(180 100% 55% / 0.75), 0 0 40px hsl(180 100% 45% / 0.4)",
              }}
            >
              <span className="font-pixel text-neon-cyan text-shadow-neon-cyan text-base sm:text-lg tracking-wider">
                SELECT PROFILE
              </span>

              {noProfiles ? (
                <span className="font-pixel text-neon-pink text-shadow-neon-pink text-center text-[10px] sm:text-xs">
                  NO SAVED PROFILES — SELECT NEW GAME TO START
                </span>
              ) : (
                <div className="w-full grid gap-2 max-h-[45vh] overflow-y-auto pr-1">
                  {profiles.map((profile) => (
                    <button
                      key={profile.tag}
                      onClick={() => selectExistingProfileAndStart(profile.tag)}
                      className={`w-full text-left border-2 px-3 py-2 transition-colors duration-150 cursor-pointer ${profileMenuIndex === profiles.findIndex((p) => p.tag === profile.tag) ? "border-neon-green bg-neon-green text-primary-foreground" : "border-neon-green/70 bg-background/60 hover:bg-neon-green hover:text-primary-foreground"}`}
                      style={
                        profileMenuIndex === profiles.findIndex((p) => p.tag === profile.tag)
                          ? { boxShadow: "0 0 14px hsl(120 100% 50% / 0.85), 0 0 26px hsl(120 100% 45% / 0.5)" }
                          : undefined
                      }
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-pixel text-neon-green text-shadow-neon-green text-xs sm:text-sm tracking-widest">
                          {profile.tag}
                        </span>
                        <span className="font-pixel text-neon-yellow text-shadow-neon-yellow text-[10px] sm:text-xs">
                          BEST {String(profile.bestScore).padStart(4, "0")}
                        </span>
                        <span className="font-pixel text-neon-pink text-shadow-neon-pink text-[10px] sm:text-xs">
                          WAVE {String(profile.bestWave).padStart(2, "0")}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              <button
                onClick={() => {
                  setShowProfileSelect(false);
                  setShowModeSelect(true);
                }}
                className={`w-full font-pixel text-xs sm:text-sm border-2 px-8 py-3 transition-colors duration-200 cursor-pointer ${(noProfiles ? profileMenuIndex === 0 : profileMenuIndex === profiles.length) ? "border-neon-yellow text-primary-foreground bg-neon-yellow" : "border-neon-yellow text-neon-yellow text-shadow-neon-yellow box-shadow-neon-yellow bg-background/60 hover:bg-neon-yellow hover:text-primary-foreground"}`}
                style={
                  (noProfiles ? profileMenuIndex === 0 : profileMenuIndex === profiles.length)
                    ? { boxShadow: "0 0 14px hsl(54 100% 55% / 0.85), 0 0 26px hsl(54 100% 50% / 0.5)" }
                    : undefined
                }
              >
                CANCEL
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
};

export default Index;
