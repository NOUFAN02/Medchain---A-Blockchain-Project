export function CenterNotification({ notification, onClose }) {
  if (!notification) return null;

  const { type = "success", title, message } = notification;

  return (
    <div
      className="center-notification-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title || "Notification"}
    >
      <div
        className={`center-notification-card ${type}`}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          className="center-notification-close"
          type="button"
          onClick={onClose}
          aria-label="Close notification"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
        </button>

        <div className={`center-notification-icon ${type}`}>
          {type === "success" && <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>}
          {type === "error" && <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>}
          {type === "info" && <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>}
        </div>

        <h3 className="center-notification-title">{title}</h3>
        <p className="center-notification-message">{message}</p>

        <button
          className="button-primary full-width center-notification-btn"
          type="button"
          onClick={onClose}
          autoFocus
        >
          Done
        </button>
      </div>
    </div>
  );
}

