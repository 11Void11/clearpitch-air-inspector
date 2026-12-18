import { useEffect, useState } from "react";

interface MascotSplashProps {
  onDone: () => void;
}

function PixelCricketFallbackSvg() {
  return (
    <svg
      viewBox="0 0 128 72"
      className="h-full w-full"
      shapeRendering="crispEdges"
      role="img"
      aria-label="ClearPitch cricket mascot"
    >
      <rect width="128" height="72" fill="#d8effc" />
      <rect y="56" width="128" height="16" fill="#65a30d" />
      <rect x="28" y="28" width="4" height="30" fill="#f59e0b" />
      <rect x="34" y="28" width="4" height="30" fill="#f59e0b" />
      <rect x="40" y="28" width="4" height="30" fill="#f59e0b" />
      <rect x="28" y="26" width="16" height="2" fill="#0d1b2a" />
      <rect x="60" y="16" width="16" height="11" fill="#1d63b8" />
      <rect x="57" y="22" width="7" height="3" fill="#0d1b2a" />
      <rect x="62" y="27" width="12" height="8" fill="#f3c6a5" />
      <rect x="59" y="35" width="16" height="14" fill="#1d63b8" />
      <rect x="59" y="49" width="7" height="10" fill="#ffffff" />
      <rect x="68" y="49" width="7" height="10" fill="#ffffff" />
      <rect x="51" y="34" width="4" height="8" fill="#0d1b2a" />
      <rect x="47" y="41" width="8" height="16" fill="#eab308" />
      <rect x="86" y="20" width="7" height="7" fill="#e11d48" />
      <rect x="88" y="22" width="2" height="2" fill="#ffffff" />
    </svg>
  );
}

export function MascotSplash({ onDone }: MascotSplashProps) {
  const [progress, setProgress] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    const t0 = window.setTimeout(() => setProgress(35), 120);
    const t1 = window.setTimeout(() => setProgress(72), 680);
    const t2 = window.setTimeout(() => setProgress(100), 1350);
    const t3 = window.setTimeout(() => onDone(), 2200);
    return () => {
      window.clearTimeout(t0);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [onDone]);

  return (
    <div
      role="dialog"
      aria-label="ClearPitch startup screen"
      className="fixed inset-0 z-20 flex flex-col items-center justify-center px-5 text-center"
      style={{
        background: "linear-gradient(180deg, #b8def8 0%, #d8effc 50%, #eef8fe 100%)",
      }}
    >
      <div className="relative z-30 flex w-full max-w-md flex-col items-center">
        <div className="font-ibm-mono inline-flex items-center rounded-full border border-[#0d1b2a]/20 bg-white/85 px-3.5 py-1.5 text-[11px] font-bold uppercase tracking-widest text-[#1d63b8] shadow-xs">
          AWS WINTER HACKS • CAMPUS CRICKET INDIA
        </div>

        <div
          className="mt-5 bg-[#d8effc]"
          style={{
            width: "min(360px, 86vw)",
            aspectRatio: "16 / 9",
            borderRadius: "16px",
            border: "2px solid #0d1b2a",
            boxShadow: "0 12px 28px rgba(13, 27, 42, 0.14)",
            overflow: "hidden",
          }}
        >
          {imgFailed ? (
            <PixelCricketFallbackSvg />
          ) : (
            <img
              src="/mascot.gif"
              alt="ClearPitch cricket mascot"
              className="h-full w-full object-cover"
              onError={() => setImgFailed(true)}
            />
          )}
        </div>

        <h1 className="font-display mt-6 text-4xl uppercase tracking-tight text-[#0d1b2a] sm:text-5xl">
          CLEARPITCH
        </h1>
        <p className="mt-1.5 text-sm font-semibold text-[#3b5778]">
          Winter Smog Practice Planner
        </p>

        <div className="mt-6 w-full max-w-sm">
          <div className="h-5 w-full overflow-hidden rounded-full border-2 border-[#0d1b2a] bg-white/80 p-0.5 shadow-sm">
            <div
              className="h-full rounded-full transition-all duration-300 ease-out"
              style={{
                width: `${progress}%`,
                background:
                  "repeating-linear-gradient(90deg, #1d63b8 0px, #1d63b8 14px, #3582de 14px, #3582de 18px)",
              }}
            />
          </div>
          <div className="font-ibm-mono mt-2.5 flex items-center justify-between text-[11px] font-bold uppercase text-[#0d1b2a]">
            <span>PITCH INSPECTOR READY AT CREASE</span>
            <span className="tabular-nums">{progress}%</span>
          </div>
        </div>
      </div>
    </div>
  );
}
