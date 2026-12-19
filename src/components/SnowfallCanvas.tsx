import { useEffect, useRef } from 'react';

interface SnowfallCanvasProps {
  enabled?: boolean;
  density?: number;
}

interface Flake {
  x: number;
  y: number;
  r: number;
  speedY: number;
  speedX: number;
  alpha: number;
  wobblePhase: number;
  wobbleSpeed: number;
}

/**
 * Ambient 60fps winter snowfall canvas overlay.
 * Automatically honors `prefers-reduced-motion` and stays pointer-events-none.
 */
export function SnowfallCanvas({ enabled = true, density = 58 }: SnowfallCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const flakes: Flake[] = Array.from({ length: density }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 0.9 + Math.random() * 2.4,
      speedY: 0.38 + Math.random() * 0.95,
      speedX: -0.15 + Math.random() * 0.35,
      alpha: 0.22 + Math.random() * 0.55,
      wobblePhase: Math.random() * Math.PI * 2,
      wobbleSpeed: 0.008 + Math.random() * 0.016,
    }));

    let rafId = 0;

    const render = () => {
      ctx.clearRect(0, 0, width, height);

      for (const f of flakes) {
        f.wobblePhase += f.wobbleSpeed;
        f.y += f.speedY;
        f.x += f.speedX + Math.sin(f.wobblePhase) * 0.35;

        if (f.y > height + 8) {
          f.y = -8;
          f.x = Math.random() * width;
        }
        if (f.x > width + 8) f.x = -8;
        if (f.x < -8) f.x = width + 8;

        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(224, 242, 254, ${f.alpha})`;
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.removeEventListener('resize', resize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [enabled, density]);

  if (!enabled) return null;

  return <canvas ref={canvasRef} className="snowfall-canvas" aria-hidden="true" />;
}
