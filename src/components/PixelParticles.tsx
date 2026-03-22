import { useMemo } from "react";

const COLORS = [
  "bg-neon-green",
  "bg-neon-cyan",
  "bg-neon-pink",
  "bg-neon-yellow",
];

interface Particle {
  id: number;
  x: number;
  y: number;
  driftX: number;
  driftY: number;
  size: number;
  duration: number;
  delay: number;
  color: string;
}

const PixelParticles = () => {
  const particles = useMemo<Particle[]>(() => {
    return Array.from({ length: 180 }, (_, i) => ({
      id: i,
      x: Math.random() * 100,
      y: Math.random() * 100,
      driftX: -24 + Math.random() * 48,
      driftY: -24 + Math.random() * 48,
      size: Math.random() > 0.5 ? 4 : 3,
      duration: 6 + Math.random() * 10,
      delay: Math.random() * 8,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
    }));
  }, []);

  return (
    <div className="fixed inset-0 overflow-hidden pointer-events-none z-0">
      <style>{`
        @keyframes pixel-drift {
          0% { transform: translate(0, 0); }
          50% { transform: translate(var(--drift-x), var(--drift-y)); }
          100% { transform: translate(0, 0); }
        }
      `}</style>
      {particles.map((p) => (
        <div
          key={p.id}
          className={`absolute ${p.color} opacity-80`}
          style={{
            left: `${p.x}%`,
            top: `${p.y}%`,
            width: `${p.size}px`,
            height: `${p.size}px`,
            animation: `pixel-drift ${p.duration}s ${p.delay}s ease-in-out infinite`,
            ["--drift-x" as string]: `${p.driftX}px`,
            ["--drift-y" as string]: `${p.driftY}px`,
          }}
        />
      ))}
      {/* Scanline overlay */}
      <div className="fixed inset-0 scanline z-10" />
    </div>
  );
};

export default PixelParticles;
