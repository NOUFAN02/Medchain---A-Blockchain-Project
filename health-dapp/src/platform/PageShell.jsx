import { logout } from "./session";
import "./platform.css";

/** Minimal frame for the small platform pages (owner console, hospital onboarding). */
export default function PageShell({ title, subtitle, account, children }) {
  return (
    <div className="mc-page">
      <header className="mc-page-header">
        <div className="mc-brand dark">
          <span className="mc-brand-mark" aria-hidden="true">M</span>
          <span><strong>MedChain</strong><small>{title}</small></span>
        </div>
        <div className="mc-page-account">
          {account && <code title={account}>{account.slice(0, 6)}…{account.slice(-4)}</code>}
          <button type="button" className="mc-button secondary small" onClick={logout}>Sign out</button>
        </div>
      </header>
      <main className="mc-page-main">
        <div className="mc-page-heading">
          <h1>{title}</h1>
          {subtitle && <p className="mc-muted">{subtitle}</p>}
        </div>
        {children}
      </main>
    </div>
  );
}
