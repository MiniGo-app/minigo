import type { CSSProperties } from "react";

interface HeroProps {
  onOpenTry: () => void;
  onOpenHow: () => void;
}

export function Hero({ onOpenTry, onOpenHow }: HeroProps) {
  return (
    <main className="copy">
      <h1>
        <span className="line dim rise" style={{ "--d": ".3s" } as CSSProperties}>
          One home for
        </span>
        <span className="line rise" style={{ "--d": ".42s" } as CSSProperties}>
          everything crypto.
        </span>
      </h1>
      <p className="lead rise" style={{ "--d": ".6s" } as CSSProperties}>
        Every Stellar app, one passkey away. Pay, lend, split bills, and play inside a single wallet — or just speak
        what you want done, no tab-switching or seed phrases needed.
      </p>
      <div className="actions rise" style={{ "--d": ".75s" } as CSSProperties}>
        <button className="btn btn-solid" type="button" onClick={onOpenTry}>
          Android app
          <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </button>
        <button className="btn btn-ghost" type="button" onClick={onOpenHow}>
          <svg width={13} height={13} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M6 4l14 8-14 8z" />
          </svg>
          See how it works
        </button>
      </div>
    </main>
  );
}
