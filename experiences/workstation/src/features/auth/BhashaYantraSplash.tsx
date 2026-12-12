import ornamentalBaseDark from "@/assets/splash/bhashayantra-ornamental-base-dark-v1.webp";
import ornamentalBaseLight from "@/assets/splash/bhashayantra-ornamental-base-v4.webp";
import "@/features/auth/BhashaYantraSplash.css";

type SplashProps = {
  readonly progress?: number;
  readonly status?: string;
  readonly theme?: "dark" | "light";
  readonly exiting?: boolean;
};

export function BhashaYantraSplash({ theme = "light", exiting = false }: SplashProps) {
  const ornamentalBase = theme === "dark" ? ornamentalBaseDark : ornamentalBaseLight;

  return (
    <main className={`by-splash ${theme}${exiting ? " by-splash-exiting" : ""}`} lang="en" aria-live="polite" aria-label="Opening BhashaYantra">
      <img className="by-ornamental-base" src={ornamentalBase} alt="" aria-hidden="true" draggable={false} />
      <span className="by-splash-frame" aria-hidden="true">
        <i className="by-splash-corner by-splash-corner-tl" />
        <i className="by-splash-corner by-splash-corner-tr" />
        <i className="by-splash-corner by-splash-corner-br" />
        <i className="by-splash-corner by-splash-corner-bl" />
      </span>
      <div className="by-center-divider" aria-hidden="true"><i>◆</i></div>
      <div className="by-wave-field" aria-hidden="true">
        <svg viewBox="0 0 720 220" preserveAspectRatio="none">
          <defs>
            <linearGradient id="by-wave-gold" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="currentColor" stopOpacity="0" />
              <stop offset="0.2" stopColor="currentColor" stopOpacity="0.2" />
              <stop offset="0.5" stopColor="currentColor" stopOpacity="0.82" />
              <stop offset="0.8" stopColor="currentColor" stopOpacity="0.2" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path className="by-wave by-wave-one" pathLength="1" d="M0 114C74 114 92 62 162 62S250 166 329 166 424 48 505 48s102 78 215 78" />
          <path className="by-wave by-wave-two" pathLength="1" d="M0 132c85 0 104-40 174-40s86 62 158 62 101-76 177-76 103 55 211 55" />
          <path className="by-wave by-wave-three" pathLength="1" d="M0 96c72 0 103-54 174-54s98 98 172 98 90-57 158-57 111 73 216 73" />
          <path className="by-wave by-wave-four" pathLength="1" d="M0 150c91 0 112-30 181-30s84 45 151 45 105-52 183-52 100 38 205 38" />
          <path className="by-wave-focus" pathLength="1" d="M0 114C74 114 92 62 162 62S250 166 329 166 424 48 505 48s102 78 215 78" />
        </svg>
      </div>
      <section className="by-main">
        <div className="by-brand-content">
          <div className="by-wordmark-row"><h1 className="by-wordmark"><span>Bhasha</span><em>Yantra</em></h1><span className="by-composer" aria-hidden="true" /><span className="by-caret" aria-hidden="true" /></div>
          <div className="by-subtitle-row">
            <svg viewBox="0 0 24 16" aria-hidden="true"><path d="M1 8c5.2-.8 8.5-3.1 11-7 1.2 4.1 4.1 6.3 11 7-6.9.7-9.8 2.9-11 7C9.5 11.1 6.2 8.8 1 8Z"/><path className="by-flourish-cut" d="M5 8h14M12 3v10"/></svg>
            <strong>Professional Typing Workstation</strong>
            <svg className="by-subtitle-flourish-right" viewBox="0 0 24 16" aria-hidden="true"><path d="M1 8c5.2-.8 8.5-3.1 11-7 1.2 4.1 4.1 6.3 11 7-6.9.7-9.8 2.9-11 7C9.5 11.1 6.2 8.8 1 8Z"/><path className="by-flourish-cut" d="M5 8h14M12 3v10"/></svg>
          </div>
        </div>
      </section>
    </main>
  );
}
