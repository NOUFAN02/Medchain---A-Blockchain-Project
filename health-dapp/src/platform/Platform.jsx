import { lazy, Suspense, useEffect, useState } from "react";
import { api, clearToken, getToken, logout, pathForRole } from "./session";

// Each portal is its own chunk with its own stylesheet. Signing in or out does a
// full navigation, so only one portal's styles are ever on the page.
const Landing = lazy(() => import("./Landing.jsx"));
const Login = lazy(() => import("./Login.jsx"));
const OwnerPortal = lazy(() => import("./OwnerPortal.jsx"));
const HospitalOnboarding = lazy(() => import("./HospitalOnboarding.jsx"));
const PatientApp = lazy(() => import("../patient/PatientApp.jsx"));
const HospitalApp = lazy(() => import("../hospital/HospitalApp.jsx"));

const HOSPITAL_ROLES = ["hospital", "doctor", "admission", "lab", "pharmacy"];

function Splash({ message = "Loading MedChain…" }) {
  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#f5f8f9", color: "#46606b", fontFamily: "system-ui, sans-serif", fontSize: 14 }}>
      <span role="status">{message}</span>
    </div>
  );
}

function replacePath(path) {
  if (window.location.pathname !== path) window.history.replaceState(null, "", path);
}

export default function Platform() {
  const [state, setState] = useState(() => (getToken() ? { status: "loading" } : { status: "anonymous" }));

  useEffect(() => {
    if (state.status !== "loading") return;
    api("/api/auth/me")
      .then((session) => setState({ status: "ready", session }))
      .catch(() => {
        clearToken();
        setState({ status: "anonymous" });
      });
  }, [state.status]);

  // A wallet session belongs to one MetaMask account: switching accounts signs out.
  const session = state.session;
  useEffect(() => {
    if (!window.ethereum || session?.kind !== "wallet") return undefined;
    const handleAccountsChanged = (accounts) => {
      if ((accounts?.[0] || "").toLowerCase() !== session.address) logout();
    };
    window.ethereum.on("accountsChanged", handleAccountsChanged);
    return () => window.ethereum.removeListener?.("accountsChanged", handleAccountsChanged);
  }, [session]);

  if (state.status === "loading") return <Splash />;

  let view;
  const path = window.location.pathname;
  if (state.status === "anonymous") {
    if (path === "/") {
      view = <Landing />;
    } else {
      if (path !== "/login") window.history.replaceState(null, "", `/login${window.location.search}`);
      view = <Login />;
    }
  } else if (path === "/hospital/register" && session.kind === "wallet" && !session.roles.includes("hospital")) {
    view = <HospitalOnboarding session={session} />;
  } else {
    replacePath(pathForRole(session.role));
    if (session.role === "patient") view = <PatientApp session={session} />;
    else if (session.role === "owner") view = <OwnerPortal session={session} />;
    else if (session.role === "hospital-pending") view = <HospitalOnboarding session={session} />;
    else if (HOSPITAL_ROLES.includes(session.role)) view = <HospitalApp session={session} />;
    else view = <Splash message="This account has no portal. Sign out and try another account." />;
  }

  return <Suspense fallback={<Splash />}>{view}</Suspense>;
}
