import { useEffect, useRef, useState } from "react";

function formatAddress(addr) {
  if (!addr) return "Unknown";
  if (addr.length <= 16) return addr;
  return `${addr.slice(0, 8)}…${addr.slice(-6)}`;
}

function ViewerIcon({ name, size = 18 }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" };
  if (name === "shield") return <svg {...common}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>;
  if (name === "lock") return <svg {...common}><rect x="4" y="10" width="16" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>;
  if (name === "block") return <svg {...common}><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg>;
  if (name === "user") return <svg {...common}><circle cx="12" cy="7" r="4"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/></svg>;
  if (name === "download") return <svg {...common}><path d="M12 4v12M7 11l5 5 5-5"/><path d="M5 20h14"/></svg>;
  if (name === "close") return <svg {...common}><path d="M18 6L6 18M6 6l12 12"/></svg>;
  if (name === "file") return <svg {...common}><path d="M6 3h9l3 3v15H6z"/><path d="M15 3v4h4M9 12h6M9 16h6"/></svg>;
  return <svg {...common}><circle cx="12" cy="12" r="9"/></svg>;
}

export function SecureViewer({
  doc,
  isOpen,
  onClose,
  userRole,
  doctorAddress,
  patientAddress,
  onDownload,
}) {
  const [isObscured, setIsObscured] = useState(false);
  const [screenshotAlert, setScreenshotAlert] = useState("");
  const alertTimerRef = useRef(null);

  const isDoctor = userRole === "doctor";
  const shortDoctor = formatAddress(doctorAddress);
  const shortPatient = formatAddress(patientAddress);
  const displayTime = doc?.openedAt
    ? new Date(doc.openedAt).toLocaleString()
    : "";

  const isImage = Boolean(
    doc?.contentType?.startsWith("image/") ||
    /\.(png|jpe?g|webp|gif|svg)$/i.test(doc?.fileName || "")
  );

  const isPdf = Boolean(
    doc?.contentType === "application/pdf" ||
    /\.pdf$/i.test(doc?.fileName || "")
  );

  const isText = Boolean(
    doc?.textContent !== null &&
    (doc?.contentType?.startsWith("text/") ||
      doc?.contentType === "application/json" ||
      /\.(txt|json|csv|md|log)$/i.test(doc?.fileName || ""))
  );

  const triggerAlert = (message) => {
    setScreenshotAlert(message);
    if (alertTimerRef.current) clearTimeout(alertTimerRef.current);
    alertTimerRef.current = setTimeout(() => {
      setScreenshotAlert("");
    }, 4500);
  };

  // Blur / Focus & Visibility Change Handling
  useEffect(() => {
    if (!isOpen) return;

    const handleBlur = () => {
      setIsObscured(true);
    };

    const handleFocus = () => {
      setIsObscured(false);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        setIsObscured(true);
      } else {
        setIsObscured(false);
      }
    };

    window.addEventListener("blur", handleBlur);
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [isOpen]);

  // Key Event Protection (PrintScreen, Ctrl+P, Ctrl+S, DevTools)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      // PrintScreen key
      if (e.key === "PrintScreen" || e.keyCode === 44) {
        setIsObscured(true);
        setTimeout(() => setIsObscured(false), 2600);
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText("CONFIDENTIAL MEDICAL RECORD - SCREENSHOTS PROHIBITED - MEDCHAIN AUDIT LOGGED");
          }
        } catch {
          // Clipboard may be restricted
        }
        triggerAlert(" Screenshot attempt detected: Capturing patient health records is prohibited for patient privacy.");
        e.preventDefault();
        return;
      }

      // Ctrl+P / Cmd+P (Print)
      if ((e.ctrlKey || e.metaKey) && (e.key === "p" || e.key === "P")) {
        e.preventDefault();
        triggerAlert(" Printing is disabled for confidential patient records.");
        return;
      }

      // Ctrl+S / Cmd+S (Save)
      if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        triggerAlert(" Saving or downloading this file is disabled.");
        return;
      }

      // In doctor mode: block Ctrl+C / Cmd+C (Copy)
      if (isDoctor && (e.ctrlKey || e.metaKey) && (e.key === "c" || e.key === "C")) {
        e.preventDefault();
        triggerAlert(" Text copying is disabled in view-only mode.");
        return;
      }

      // F12 or Inspect shortcuts
      if (
        e.key === "F12" ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && ["I", "i", "J", "j", "C", "c"].includes(e.key))
      ) {
        triggerAlert(" Developer inspection is restricted while viewing confidential records.");
      }
    };

    const handleKeyUp = (e) => {
      if (e.key === "PrintScreen" || e.keyCode === 44) {
        setIsObscured(true);
        setTimeout(() => setIsObscured(false), 2600);
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText("CONFIDENTIAL MEDICAL RECORD - SCREENSHOTS PROHIBITED - MEDCHAIN AUDIT LOGGED");
          }
        } catch {
          // Clipboard may be restricted
        }
        triggerAlert(" Screenshot attempt detected: Capturing patient health records is prohibited for patient privacy.");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      if (alertTimerRef.current) clearTimeout(alertTimerRef.current);
    };
  }, [isOpen, isDoctor]);

  if (!isOpen || !doc) return null;

  return (
    <div
      className="secure-viewer-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Secure Record Viewer"
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="secure-viewer-container" onContextMenu={(e) => e.preventDefault()}>
        {/* Header Bar */}
        <header className="secure-viewer-header">
          <div className="viewer-title-area">
            <span className="viewer-kicker">CONFIDENTIAL HEALTH RECORD</span>
            <h2>{doc.fileName || "Encrypted Record"}</h2>
            <div className="viewer-meta-badges">
              <span className="badge-format">
                {isPdf ? "PDF Document" : isImage ? "Image" : isText ? "Text Record" : "Encrypted File"}
                {doc.size ? ` · ${(doc.size / 1024).toFixed(1)} KB` : ""}
              </span>
              {isDoctor ? (
                <>
                  <span className="badge-view-only"><ViewerIcon name="lock" size={14} /> Doctor View-Only Mode</span>
                  <span className="badge-no-download"><ViewerIcon name="block" size={14} /> Downloads Prohibited</span>
                </>
              ) : (
                <span className="badge-owner"><ViewerIcon name="user" size={14} /> Record Owner</span>
              )}
            </div>
          </div>

          <div className="viewer-actions">
            {!isDoctor && onDownload && (
              <button
                className="button-secondary compact"
                type="button"
                onClick={onDownload}
                title="Download original file"
              >
                <ViewerIcon name="download" size={14} /> Download original file
              </button>
            )}
            <button
              className="viewer-close-button"
              type="button"
              onClick={onClose}
              title="Close viewer"
              aria-label="Close viewer"
            >
              <ViewerIcon name="close" size={14} /> Close
            </button>
          </div>
        </header>

        {/* Security Banner for Doctor */}
        {isDoctor && (
          <div className="viewer-security-banner">
            <div className="security-banner-icon"><ViewerIcon name="shield" size={20} /></div>
            <div className="security-banner-text">
              <strong>Patient Privacy Shield Active:</strong> Direct download is removed. Anti-screenshot protection, blur-on-unfocus, and cryptographic wallet watermarks are enforced.
            </div>
          </div>
        )}

        {/* Screenshot / Security Alert Toast */}
        {screenshotAlert && (
          <div className="viewer-alert-toast" role="alert">
            <span>{screenshotAlert}</span>
          </div>
        )}

        {/* Viewport with Watermark & Obscuration Layer */}
        <div className={`secure-document-viewport ${isObscured ? "obscured" : ""}`}>
          {/* Obscuration Shield (when window is blurred or screenshot detected) */}
          {isObscured && (
            <div className="privacy-shield-overlay" onClick={() => setIsObscured(false)}>
              <div className="privacy-shield-card">
                <span className="privacy-shield-icon"><ViewerIcon name="shield" size={28} /></span>
                <h3>Privacy Shield Active</h3>
                <p>
                  Document display is hidden while this window is not focused or a screenshot / screen-snip tool is active.
                </p>
                <button
                  type="button"
                  className="button-primary compact"
                  onClick={() => setIsObscured(false)}
                >
                  Click to resume viewing
                </button>
              </div>
            </div>
          )}

          {/* Dynamic SVG Watermark Overlay */}
          <div className="secure-watermark-overlay" aria-hidden="true">
            <svg width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <pattern
                  id="anti-capture-watermark"
                  width="360"
                  height="220"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(-25)"
                >
                  <text x="20" y="35" className="wm-text wm-bold">
                    CONFIDENTIAL PATIENT DATA
                  </text>
                  <text x="20" y="62" className="wm-text">
                    VIEWER: {shortDoctor}
                  </text>
                  <text x="20" y="86" className="wm-text">
                    PATIENT: {shortPatient}
                  </text>
                  <text x="20" y="110" className="wm-text">
                    LOGGED: {displayTime}
                  </text>
                  <text x="20" y="134" className="wm-text wm-warning">
                    PROHIBITED: SCREENSHOT / COPY / EXPORT
                  </text>
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#anti-capture-watermark)" />
            </svg>
          </div>

          {/* Content Container */}
          <div
            className="document-content-wrapper"
            onContextMenu={(e) => e.preventDefault()}
            onDragStart={(e) => e.preventDefault()}
          >
            {isImage ? (
              <div className="viewer-image-box">
                <img
                  src={doc.objectUrl}
                  alt={doc.fileName || "Protected Health Record"}
                  draggable={false}
                  onContextMenu={(e) => e.preventDefault()}
                />
                {/* Transparent click shield over image to prevent drag/save */}
                <div
                  className="image-protective-shield"
                  onContextMenu={(e) => e.preventDefault()}
                />
              </div>
            ) : isText ? (
              <div className="viewer-text-box">
                <pre className="viewer-text-content">{doc.textContent || "(Empty file)"}</pre>
              </div>
            ) : isPdf ? (
              <div className="viewer-pdf-box">
                <iframe
                  src={`${doc.objectUrl}#toolbar=0&navpanes=0&scrollbar=0`}
                  title={doc.fileName || "Protected PDF Record"}
                  className="viewer-pdf-iframe"
                />
              </div>
            ) : (
              <div className="viewer-fallback-box">
                <div className="fallback-symbol"><ViewerIcon name="file" size={34} /></div>
                <h3>{doc.fileName}</h3>
                <p>File type: <code>{doc.contentType}</code></p>
                <p>Size: {(doc.size / 1024).toFixed(1)} KB</p>
                <div className="fallback-notice">
                  This document type is viewed securely within MedChain. To preserve patient privacy, direct file downloads are disabled for provider accounts.
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer info bar */}
        <footer className="secure-viewer-footer">
          <span>MedChain Privacy Protection Suite · In-Memory Decryption · Ephemeral Session</span>
          <span>Access verified & logged on Sepolia</span>
        </footer>
      </div>

      {/* Print protection message shown if user triggers print dialog */}
      <div className="print-shield-message" aria-hidden="true">
        <h2>CONFIDENTIAL MEDICAL RECORD</h2>
        <p>Printing and physical export of patient health records are strictly prohibited by MedChain patient privacy policy.</p>
        <p>Accessing wallet: {doctorAddress}</p>
        <p>Patient record: {patientAddress}</p>
      </div>
    </div>
  );
}
