import { motion } from "framer-motion";

const PixelLogo = () => {
  return (
    <motion.div
      initial={{ opacity: 0, y: -30 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, ease: "easeOut" }}
      className="flex flex-col items-center gap-2"
    >
      {/* Decorative pixel border top */}
      <div className="flex gap-1">
        {Array.from({ length: 9 }).map((_, i) => (
          <div
            key={i}
            className="w-2 h-2 bg-neon-cyan"
            style={{ opacity: i % 2 === 0 ? 1 : 0.3 }}
          />
        ))}
      </div>

      <h1 className="text-3xl sm:text-5xl md:text-6xl font-pixel text-neon-cyan text-shadow-neon-cyan text-center animate-flicker leading-relaxed animate-pulse-glow">
        ECHO
      </h1>
      <h1 className="text-3xl sm:text-5xl md:text-6xl font-pixel text-neon-pink text-shadow-neon-pink text-center leading-relaxed animate-pulse-glow">
        DODGE
      </h1>

      {/* Decorative pixel border bottom */}
      <div className="flex gap-1 mt-1">
        {Array.from({ length: 9 }).map((_, i) => (
          <div
            key={i}
            className="w-2 h-2 bg-neon-pink"
            style={{ opacity: i % 2 === 0 ? 1 : 0.3 }}
          />
        ))}
      </div>
    </motion.div>
  );
};

export default PixelLogo;
