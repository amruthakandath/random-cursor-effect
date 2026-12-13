import { useEffect, useRef, useState } from "react";
import { useProgress } from "@react-three/drei";

const BLADES = 18;
const RING = 2 * Math.PI * 54;

export function FieldLoader({ onEnter }) {
  const { active, progress, total } = useProgress();
  const [hold, setHold] = useState(true);
  const [entered, setEntered] = useState(false);
  const enterRef = useRef(onEnter);
  enterRef.current = onEnter;

  useEffect(() => {
    const timer = window.setTimeout(() => setHold(false), 700);
    return () => window.clearTimeout(timer);
  }, []);

  const ready = !hold && !active && (progress >= 100 || total === 0);
  const amount = ready ? 100 : Math.max(4, Math.min(96, progress || 4));

  useEffect(() => {
    if (!ready || entered) return undefined;
    const timer = window.setTimeout(() => {
      setEntered(true);
      enterRef.current(true);
    }, 420);
    return () => window.clearTimeout(timer);
  }, [ready, entered]);

  if (entered) return null;

  return (
    <div className="field-loader">
      <div className="island-stage" aria-hidden="true">
        <svg className="load-ring" viewBox="0 0 120 120">
          <circle className="ring-track" cx="60" cy="60" r="54" />
          <circle
            className="ring-value"
            cx="60"
            cy="60"
            r="54"
            style={{ strokeDashoffset: RING * (1 - amount / 100) }}
          />
        </svg>
        <div className="island">
          {Array.from({ length: BLADES }, (_, index) => {
            const inner = index % 2 === 0;
            const lean = 0.62 + ((index * 5) % 7) / 14;
            return (
              <span
                key={index}
                className="blade-slot"
                style={{
                  transform: `rotateY(${(360 / BLADES) * index}deg) translateZ(${inner ? 12 : 26}px)`,
                }}
              >
                <i
                  style={{
                    height: `${(inner ? 12 : 18) + amount * (inner ? 0.28 : 0.46) * lean}px`,
                    animationDelay: `${index * 0.09}s`,
                    background: inner
                      ? "linear-gradient(#c6e888, #2f6d30)"
                      : "linear-gradient(#e8f8b4, #4c9a3c)",
                  }}
                />
              </span>
            );
          })}
          <span className="soil" />
        </div>
      </div>
      <p>{Math.round(amount)}%</p>
      <style>{`
        .field-loader {
          position: absolute;
          inset: 0;
          z-index: 30;
          display: grid;
          place-items: center;
          align-content: center;
          gap: 18px;
          overflow: hidden;
          background: linear-gradient(180deg, #9ec0df 0%, #d7e7c8 46%, #e7f0dc 100%);
        }
        .island-stage {
          position: relative;
          width: min(210px, 58vw);
          aspect-ratio: 1;
          perspective: 640px;
        }
        .load-ring {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          transform: rotate(-90deg);
        }
        .ring-track,
        .ring-value {
          fill: none;
          stroke-width: 3.5;
        }
        .ring-track { stroke: rgba(47, 90, 48, 0.16); }
        .ring-value {
          stroke: #3f8a45;
          stroke-linecap: round;
          stroke-dasharray: ${RING};
          transition: stroke-dashoffset 0.35s ease;
        }
        .island {
          position: absolute;
          inset: 18%;
          transform-style: preserve-3d;
          animation: island-spin 16s linear infinite;
          will-change: transform;
        }
        .blade-slot {
          position: absolute;
          left: 50%;
          bottom: 48%;
          width: 0;
          height: 0;
          transform-style: preserve-3d;
        }
        .blade-slot i {
          position: absolute;
          left: -7px;
          bottom: 0;
          width: 14px;
          border-radius: 8px 8px 2px 2px;
          background: linear-gradient(#e4f7b0, #3d8a38);
          transform-origin: bottom center;
          animation: blade-sway 1.7s ease-in-out infinite;
          will-change: transform;
        }
        .soil {
          position: absolute;
          left: 20%;
          right: 20%;
          bottom: 34%;
          height: 52px;
          border-radius: 50%;
          background: radial-gradient(ellipse at 50% 40%, #c6ec86, #4a9444 58%, #2f6b32 100%);
          transform: rotateX(68deg);
        }
        .field-loader p {
          margin: 0;
          color: #244028;
          font-family: Georgia, "Times New Roman", serif;
          font-size: 28px;
          letter-spacing: 0.04em;
        }
        @keyframes island-spin {
          from { transform: rotateX(12deg) rotateY(0deg); }
          to { transform: rotateX(12deg) rotateY(360deg); }
        }
        @keyframes blade-sway {
          0%, 100% { transform: rotateZ(-7deg); }
          50% { transform: rotateZ(8deg); }
        }
        @media (max-width: 640px) {
          .island-stage { width: min(180px, 62vw); }
          .field-loader p { font-size: 24px; }
        }
        @media (prefers-reduced-motion: reduce) {
          .island, .blade-slot i { animation: none; }
        }
      `}</style>
    </div>
  );
}
