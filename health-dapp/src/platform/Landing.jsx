import "./landing.css";

function Icon({ name, size = 20 }) {
  const props = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true };
  switch (name) {
    case "lock": return <svg {...props}><rect x="4" y="10" width="16" height="11" rx="3" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>;
    case "user": return <svg {...props}><circle cx="12" cy="7" r="4" /><path d="M5 21v-2a7 7 0 0 1 14 0v2" /></svg>;
    case "stethoscope": return <svg {...props}><path d="M6 3v6a5 5 0 0 0 10 0V3" /><path d="M11 14v2a5 5 0 0 0 10 0v-2" /><circle cx="21" cy="12" r="2" /></svg>;
    case "hospital": return <svg {...props}><path d="M3 21h18M5 21V7l7-4 7 4v14" /><path d="M9 21v-4h6v4M12 8v5M9.5 10.5h5" /></svg>;
    case "flask": return <svg {...props}><path d="M9 3h6M10 3v5l-5 9a3 3 0 0 0 2.6 4h8.8A3 3 0 0 0 19 17l-5-9V3" /><path d="M7.5 15h9" /></svg>;
    case "shield": return <svg {...props}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="M9 12l2 2 4-4" /></svg>;
    case "key": return <svg {...props}><circle cx="8" cy="15" r="4" /><path d="M10.8 12.2 20 3M16 7l3 3M14 9l2 2" /></svg>;
    case "clock": return <svg {...props}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
    case "list": return <svg {...props}><path d="M8 6h13M8 12h13M8 18h13" /><circle cx="3.5" cy="6" r="1" /><circle cx="3.5" cy="12" r="1" /><circle cx="3.5" cy="18" r="1" /></svg>;
    case "arrow": return <svg {...props}><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
    case "file": return <svg {...props}><path d="M6 3h9l3 3v15H6z" /><path d="M15 3v4h4M9 12h6M9 16h6" /></svg>;
    default: return null;
  }
}

const ROLES = [
  { icon: "user", title: "Patients", text: "Own and share your records" },
  { icon: "stethoscope", title: "Doctors", text: "Review records, place orders" },
  { icon: "hospital", title: "Hospitals", text: "Manage staff and admissions" },
  { icon: "flask", title: "Lab & pharmacy", text: "Process orders and results" },
];

const STEPS = ["Hospital requests access", "Patient approves", "Doctor treats", "Results return to patient"];

const SECURITY = [
  { icon: "lock", title: "End-to-end encrypted" },
  { icon: "key", title: "Per-file sharing" },
  { icon: "clock", title: "Consent that expires" },
  { icon: "list", title: "On-chain audit trail" },
];

export default function Landing() {
  return (
    <div className="mc-landing">
      <header className="mcl-header">
        <div className="mcl-container mcl-header-inner">
          <a className="mcl-brand" href="/" aria-label="MedChain home">
            <span className="mcl-brand-mark" aria-hidden="true">M</span>
            <span>MedChain</span>
          </a>
          <nav className="mcl-nav" aria-label="Main">
            <a href="#roles">Platform</a>
            <a href="#how">How it works</a>
            <a href="#security">Security</a>
          </nav>
          <a className="mcl-btn primary" href="/login">Sign in</a>
        </div>
      </header>

      <main>
        <section className="mcl-hero">
          <div className="mcl-container mcl-hero-grid">
            <div className="mcl-hero-copy">
              <span className="mcl-eyebrow"><span className="mcl-dot" aria-hidden="true" /> Built on Ethereum</span>
              <h1>Your health records.<br /><span className="mcl-accent">Your control.</span></h1>
              <p className="mcl-lead">Secure, patient-owned records connecting hospitals, doctors and labs.</p>
              <div className="mcl-hero-actions">
                <a className="mcl-btn primary large" href="/login">Get started <Icon name="arrow" size={18} /></a>
                <a className="mcl-btn outline large" href="/login?intent=register-hospital">Register a hospital</a>
              </div>
            </div>

            <div className="mcl-hero-graphic-wrap" aria-hidden="true">
              <svg className="mcl-graphic-svg" viewBox="0 0 420 300" fill="none" xmlns="http://www.w3.org/2000/svg">
                <defs>
                  <linearGradient id="shieldGrad" x1="130" y1="50" x2="290" y2="250" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#117a72" />
                    <stop offset="100%" stopColor="#0b4d48" />
                  </linearGradient>
                  <linearGradient id="pulseGrad" x1="20" y1="150" x2="400" y2="150" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#8fdcc6" stopOpacity="0.2" />
                    <stop offset="30%" stopColor="#117a72" stopOpacity="0.8" />
                    <stop offset="50%" stopColor="#38bdf8" />
                    <stop offset="70%" stopColor="#117a72" stopOpacity="0.8" />
                    <stop offset="100%" stopColor="#8fdcc6" stopOpacity="0.2" />
                  </linearGradient>
                  <radialGradient id="haloGrad" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#8fdcc6" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="#8fdcc6" stopOpacity="0" />
                  </radialGradient>
                  <filter id="softGlow" x="-20%" y="-20%" width="140%" height="140%">
                    <feGaussianBlur stdDeviation="8" result="blur" />
                    <feComposite in="SourceGraphic" in2="blur" operator="over" />
                  </filter>
                </defs>

                {/* Ambient background glow & radar circles */}
                <circle cx="210" cy="150" r="120" fill="url(#haloGrad)" />
                <circle cx="210" cy="150" r="128" stroke="#cfe6e0" strokeWidth="1" strokeDasharray="4 6" opacity="0.7" />
                <circle cx="210" cy="150" r="92" stroke="#8fdcc6" strokeWidth="1" opacity="0.5" />

                {/* Central Security Shield */}
                <path
                  d="M 210,65 C 260,65 278,78 278,135 C 278,190 210,230 210,230 C 210,230 142,190 142,135 C 142,78 160,65 210,65 Z"
                  fill="url(#shieldGrad)"
                  filter="url(#softGlow)"
                />
                <path
                  d="M 210,72 C 253,72 269,83 269,134 C 269,182 210,219 210,219 C 210,219 151,182 151,134 C 151,83 167,72 210,72 Z"
                  stroke="rgba(255, 255, 255, 0.35)"
                  strokeWidth="1.5"
                  fill="none"
                />

                {/* Medical Cross Icon inside shield */}
                <g fill="#ffffff" opacity="0.95">
                  <rect x="204" y="110" width="12" height="36" rx="3" />
                  <rect x="192" y="122" width="36" height="12" rx="3" />
                </g>

                {/* ECG Heartbeat Line running through the shield */}
                <path
                  d="M 30,150 L 110,150 L 126,134 L 142,168 L 164,112 L 184,188 L 200,140 L 210,158 L 222,148 L 236,150 L 390,150"
                  stroke="url(#pulseGrad)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />

                {/* Blockchain Block Nodes along the pulse */}
                <g>
                  {/* Node 1 - Left */}
                  <rect x="42" y="138" width="24" height="24" rx="6" fill="#ffffff" stroke="#117a72" strokeWidth="2" />
                  <circle cx="54" cy="150" r="3.5" fill="#117a72" />

                  {/* Node 2 - Center Left */}
                  <rect x="100" y="138" width="24" height="24" rx="6" fill="#ffffff" stroke="#8fdcc6" strokeWidth="2" />
                  <path d="M 108 150 h 8" stroke="#117a72" strokeWidth="2" strokeLinecap="round" />

                  {/* Node 3 - Center Right */}
                  <rect x="296" y="138" width="24" height="24" rx="6" fill="#ffffff" stroke="#8fdcc6" strokeWidth="2" />
                  <path d="M 304 150 h 8" stroke="#117a72" strokeWidth="2" strokeLinecap="round" />

                  {/* Node 4 - Right */}
                  <rect x="354" y="138" width="24" height="24" rx="6" fill="#ffffff" stroke="#117a72" strokeWidth="2" />
                  <circle cx="366" cy="150" r="3.5" fill="#117a72" />
                </g>
              </svg>
            </div>
          </div>
        </section>

        <section className="mcl-section" id="roles" aria-labelledby="roles-title">
          <div className="mcl-container">
            <div className="mcl-section-head">
              <span className="mcl-kicker">Platform</span>
              <h2 id="roles-title">One platform for every role</h2>
            </div>
            <div className="mcl-role-grid">
              {ROLES.map((role) => (
                <article className="mcl-card" key={role.title}>
                  <span className="mcl-card-icon"><Icon name={role.icon} size={22} /></span>
                  <h3>{role.title}</h3>
                  <p>{role.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="mcl-section alt" id="how" aria-labelledby="how-title">
          <div className="mcl-container">
            <div className="mcl-section-head">
              <span className="mcl-kicker">How it works</span>
              <h2 id="how-title">Consent at every step</h2>
            </div>
            <ol className="mcl-steps">
              {STEPS.map((step, index) => (
                <li key={step}>
                  <span className="mcl-step-num">{index + 1}</span>
                  <h3>{step}</h3>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mcl-section dark" id="security" aria-labelledby="security-title">
          <div className="mcl-container">
            <div className="mcl-section-head">
              <span className="mcl-kicker light">Security</span>
              <h2 id="security-title">Private by design</h2>
            </div>
            <div className="mcl-security-list">
              {SECURITY.map((item) => (
                <div className="mcl-security-item" key={item.title}>
                  <span className="mcl-card-icon dark"><Icon name={item.icon} size={22} /></span>
                  <h3>{item.title}</h3>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="mcl-section" aria-labelledby="cta-title">
          <div className="mcl-container">
            <div className="mcl-cta">
              <h2 id="cta-title">Ready to get started?</h2>
              <div className="mcl-cta-actions">
                <a className="mcl-btn light large" href="/login">Sign in</a>
                <a className="mcl-btn outline-light large" href="/login?intent=register-hospital">Register a hospital</a>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="mcl-footer">
        <div className="mcl-container mcl-footer-inner">
          <a className="mcl-brand small" href="/"><span className="mcl-brand-mark" aria-hidden="true">M</span><span>MedChain</span></a>
          <p>Sepolia testnet demo · Synthetic data only</p>
        </div>
      </footer>
    </div>
  );
}
