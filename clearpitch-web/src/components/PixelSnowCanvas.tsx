import { useEffect, useRef } from "react";

interface Flake {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  a: number;
  ph: number;
}

interface PixelSnowCanvasProps {
  zIndexClass?: string;
}

// Three depth layers: many small dim far flakes, some mid flakes, a few big soft near flakes.
// Big soft flakes behind the glass read as blurred bokeh, which is what sells the glass.
const LAYERS = [
  { share: 0.5, r: [1.5, 2.6], vy: [0.12, 0.25], a: [0.4, 0.6] },
  { share: 0.35, r: [3, 5], vy: [0.22, 0.4], a: [0.55, 0.8] },
  { share: 0.15, r: [7, 12], vy: [0.35, 0.6], a: [0.35, 0.55] },
] as const;

const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

function makeSprite(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const g = c.getContext("2d");
  if (g) {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.45, "rgba(255,255,255,0.55)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  return c;
}

export function PixelSnowCanvas({ zIndexClass = "z-[1]" }: PixelSnowCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const sprite = makeSprite();
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const total = Math.min(90, Math.max(36, Math.floor(width / 16)));
    const flakes: Flake[] = LAYERS.flatMap((L) =>
      Array.from({ length: Math.round(total * L.share) }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        r: rand(L.r[0], L.r[1]),
        vy: rand(L.vy[0], L.vy[1]),
        vx: rand(-0.12, 0.12),
        a: rand(L.a[0], L.a[1]),
        ph: Math.random() * Math.PI * 2,
      })),
    );

    const onResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener("resize", onResize);

    let t = 0;
    let animId = 0;
    const tick = () => {
      t += 0.012;
      ctx.clearRect(0, 0, width, height);
      for (const f of flakes) {
        f.y += f.vy;
        f.x += f.vx + Math.sin(t + f.ph) * 0.25;
        if (f.y > height + f.r) {
          f.y = -f.r;
          f.x = Math.random() * width;
        }
        if (f.x > width + f.r) f.x = -f.r;
        if (f.x < -f.r) f.x = width + f.r;
        ctx.globalAlpha = f.a;
        ctx.drawImage(sprite, f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
      }
      ctx.globalAlpha = 1;
      animId = window.requestAnimationFrame(tick);
    };
    animId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(animId);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 h-full w-full ${zIndexClass}`}
    />
  );
}