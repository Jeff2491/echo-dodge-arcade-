import { motion } from "framer-motion";

interface ArcadeButtonProps {
  label: string;
  variant?: "play" | "cyan" | "pink" | "yellow";
  onClick?: () => void;
}

const variantStyles = {
  play: {
    border: "border-neon-green",
    text: "text-neon-green",
    shadow: "box-shadow-neon-green",
    hoverBg: "hover:bg-neon-green",
    hoverText: "hover:text-primary-foreground",
    glow: "text-shadow-neon-green",
  },
  cyan: {
    border: "border-neon-cyan",
    text: "text-neon-cyan",
    shadow: "box-shadow-neon-cyan",
    hoverBg: "hover:bg-neon-cyan",
    hoverText: "hover:text-primary-foreground",
    glow: "text-shadow-neon-cyan",
  },
  pink: {
    border: "border-neon-pink",
    text: "text-neon-pink",
    shadow: "box-shadow-neon-pink",
    hoverBg: "hover:bg-neon-pink",
    hoverText: "hover:text-primary-foreground",
    glow: "text-shadow-neon-pink",
  },
  yellow: {
    border: "border-neon-yellow",
    text: "text-neon-yellow",
    shadow: "box-shadow-neon-yellow",
    hoverBg: "hover:bg-neon-yellow",
    hoverText: "hover:text-primary-foreground",
    glow: "text-shadow-neon-yellow",
  },
};

const ArcadeButton = ({ label, variant = "cyan", onClick }: ArcadeButtonProps) => {
  const s = variantStyles[variant];
  const isPlay = variant === "play";

  return (
    <motion.button
      whileHover={{ scale: 1.02 }}
      whileTap={{ scale: 0.98 }}
      transition={isPlay ? { type: "tween", duration: 0.12 } : undefined}
      onClick={onClick}
      className={`
        font-pixel border-2 ${s.border} ${s.text}
        ${isPlay ? "" : `${s.shadow} ${s.glow}`}
        ${s.hoverBg} ${s.hoverText}
        bg-background/50 backdrop-blur-sm
        cursor-pointer
        ${isPlay
          ? "px-10 py-5 text-lg sm:text-2xl play-breathing-glow transition-all duration-[280ms] ease-in-out"
          : `px-6 py-3 text-[10px] sm:text-xs transition-colors duration-200`
        }
      `}
    >
      {label}
    </motion.button>
  );
};

export default ArcadeButton;
