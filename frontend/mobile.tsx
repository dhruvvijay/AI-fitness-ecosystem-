import { lazy, Suspense, useEffect, useState } from "react";
import { App } from "@capacitor/app";
import { Network } from "@capacitor/network";
import { Haptics, ImpactStyle } from "@capacitor/haptics";
import { useNavigate, NavLink } from "react-router-dom";
import { Activity, ChartColumn, House, Salad, Dumbbell } from "lucide-react";
import { origin, configured, ios, restoreSession, stepTotal } from "./platform";
import { api, run, client } from "./api";
const DeviceJournal = lazy(() =>
  import("./device").then((m) => ({ default: m.DeviceJournal })),
);
export function ServerSetup() {
  const [error, set] = useState(""),
    [busy, wait] = useState(false);
  return (
    <div className="auth">
      <form
        className="panel stack"
        onSubmit={async (e) => {
          e.preventDefault();
          wait(true);
          try {
            const url = new URL(
              String(new FormData(e.currentTarget).get("server")),
            );
            if (
              url.protocol !== "https:" ||
              url.username ||
              url.password ||
              url.pathname !== "/" ||
              url.search ||
              url.hash
            )
              throw Error("Enter just the HTTPS origin.");
            const r = await fetch(url.origin + "/api/v1/health", {
              credentials: "omit",
              redirect: "error",
            });
            if (!(await r.json()).database)
              throw Error("No PulseFit backend at that address.");
            localStorage.setItem("pulse.server", url.origin);
            location.replace("/");
          } catch {
            set(
              "Could not connect. Use a trusted PulseFit HTTPS server with mobile API support.",
            );
          } finally {
            wait(false);
          }
        }}
      >
        <img src="/logo.svg" width="60" alt="" />
        <h2>Connect PulseFit</h2>
        <p>
          This development build needs a PulseFit server. Your login, fitness
          data and any photos you submit will go to this address. Only use a
          server you control.
        </p>
        <label>
          Server address
          <input
            name="server"
            type="url"
            required
            placeholder="https://your-server.example"
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button disabled={busy} className="btn">
          {busy ? "Checking…" : "Connect"}
        </button>
      </form>
    </div>
  );
}
export function MobileRoot({ children }) {
  const navigate = useNavigate();
  const [journal, showJournal] = useState(
    !origin || location.pathname === "/journal",
  );
  const [setup, showSetup] = useState(false);
  const [offline, setOffline] = useState(!navigator.onLine),
    [ready, set] = useState(false);
  useEffect(() => {
    const listeners = [
      Network.addListener("networkStatusChange", (s) => {
        setOffline(!s.connected);
        if (s.connected) client.invalidateQueries();
      }),
      App.addListener("appStateChange", (s) => {
        if (s.isActive) client.invalidateQueries();
      }),
      App.addListener("backButton", ({ canGoBack }) => {
        if (canGoBack) navigate(-1);
        else App.minimizeApp();
      }),
    ];
    if (origin)
      restoreSession()
        .then((found) => {
          if (location.pathname === "/" && found)
            navigate("/dashboard", { replace: true });
        })
        .catch(() => {})
        .finally(() => set(true));
    return () => listeners.forEach((p) => p.then((h) => h.remove()));
  }, []);
  if (setup)
    return (
      <>
        <button
          className="link"
          style={{ padding: 20 }}
          onClick={() => showSetup(false)}
        >
          ← Back to journal
        </button>
        <ServerSetup />
      </>
    );
  if (journal)
    return (
      <Suspense fallback={<div className="skeleton" />}>
        <DeviceJournal
          connect={
            origin
              ? () => {
                  showJournal(false);
                  navigate("/login");
                }
              : import.meta.env.VITE_SERVER_SETUP === "1"
                ? () => showSetup(true)
                : undefined
          }
        />
      </Suspense>
    );
  return (
    <>
      {offline && (
        <div className="offline">Offline · Reconnect to save changes</div>
      )}
      {ready ? children : <div className="skeleton" />}
    </>
  );
}
export function Tabs() {
  const tabs = [
    ["dashboard", "Today", House],
    ["activity", "Activity", Activity],
    ["nutrition", "Food", Salad],
    ["workouts", "Train", Dumbbell],
    ["progress", "Trends", ChartColumn],
  ] as const;
  return (
    <div className="phone-tabs" role="navigation" aria-label="Primary">
      {tabs.map(([path, title, Icon]) => (
        <NavLink
          key={path}
          to={"/" + path}
          onClick={() =>
            Haptics.impact({ style: ImpactStyle.Light }).catch(() => {})
          }
        >
          <Icon size={22} />
          {title}
        </NavLink>
      ))}
    </div>
  );
}
export function Steps({ user }) {
  const label = ios ? "Apple Health" : "Health Connect";
  const [busy, set] = useState(false);
  return (
    <section className="panel stack">
      <h3>{label}</h3>
      <p>
        Read today’s step total only. Review the count before uploading it to
        your PulseFit account. No background access or writes to {label}.
      </p>
      <button
        className="btn"
        disabled={busy}
        onClick={() => {
          set(true);
          run(async () => {
            const now = new Date(),
              local = [
                now.getFullYear(),
                String(now.getMonth() + 1).padStart(2, "0"),
                String(now.getDate()).padStart(2, "0"),
              ].join("-");
            if (user.today !== local)
              throw Error(
                "Match your profile and phone time zones before syncing.",
              );
            const amount = await stepTotal();
            if (
              confirm(
                "Save " +
                  amount.toLocaleString() +
                  " steps for " +
                  local +
                  " to PulseFit? The highest daily count across sources is used.",
              )
            )
              await api(
                "steps/import?source=" + (ios ? "healthkit" : "healthconnect"),
                [{ day: local, amount }],
              );
          }).finally(() => set(false));
        }}
      >
        Import today’s steps
      </button>
    </section>
  );
}
