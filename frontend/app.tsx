import { Weekly } from "./journal";
import { native } from "./platform";
import { Tabs } from "./mobile";
import { useState, useEffect } from "react";
import { Link, NavLink, useLocation, Navigate } from "react-router-dom";
import {
  LayoutDashboard,
  Activity,
  Salad,
  Dumbbell,
  Target,
  ChartColumn,
  Sparkles,
  Music2,
  Bluetooth,
  Bell,
  Settings as Gear,
  Shield,
  LogOut,
  Menu,
} from "lucide-react";
import { Brand } from "./public";
import { api, useData, client, notify } from "./api";
import { Setup, Chart, Stats, Activity as Tracking, Goals } from "./tracking";
import {
  Settings,
  Music,
  Coach,
  Devices,
  Admin,
  Reminders,
  logout,
} from "./extras";
import Food from "./food";
import Training from "./training";
const pages = {
  dashboard: ["Dashboard", LayoutDashboard],
  activity: ["Activity", Activity],
  nutrition: ["Nutrition", Salad],
  workouts: ["Workouts", Dumbbell],
  goals: ["Goals", Target],
  progress: ["Progress", ChartColumn],
  coach: ["AI coach", Sparkles],
  music: ["Music", Music2],
  devices: ["Devices", Bluetooth],
  notifications: ["Notifications", Bell],
  settings: ["Settings", Gear],
  admin: ["Admin", Shield],
};
function Progress({ d, user }) {
  const reports = useData("reports");
  return (
    <>
      <Chart d={d} />
      <Weekly />
      <div className="panel stack">
        <h3>Movement in the last 90 days</h3>
        <div className="days">
          {Array.from({ length: 90 }, (_, i) => {
            let t = new Date(user.today);
            t.setUTCDate(t.getUTCDate() + i - 89);
            let day = t.toISOString().slice(0, 10),
              v = d.history.find((h) => h.day === day);
            return (
              <span
                key={day}
                title={day + " · " + (v?.steps || 0) + " steps"}
                className={v?.steps || v?.workouts ? "active" : ""}
              />
            );
          })}
        </div>
        <p>{d.streak} consecutive days with steps or workouts through today.</p>
      </div>
      <div className="panel">
        <h3>Weight history</h3>
        {d.entries
          .filter((r) => r.kind === "weight")
          .map((r) => (
            <div key={r.id} className="line">
              {r.day} · {r.amount} kg
            </div>
          ))}
      </div>
      <div className="panel">
        <h3>Power BI</h3>
        {reports.data?.url ? (
          <a
            className="link"
            target="_blank"
            rel="noreferrer"
            href={reports.data.url}
          >
            Open secured report ↗
          </a>
        ) : (
          <p>
            No Microsoft report connected. Trends above use your saved entries.
          </p>
        )}
      </div>
    </>
  );
}
export default function App() {
  const me = useData("users/me"),
    user = me.data,
    summary = useData("dashboard", !!user?.targets?.kcal),
    d = summary.data;
  const [open, toggle] = useState(false),
    [notice, send] = useState(""),
    [dark, theme] = useState(localStorage.mode === "dark"),
    [color, accent] = useState(localStorage.accent || "#155dfc");
  const page = useLocation().pathname.slice(1);
  useEffect(() => {
    if (page === "connect-spotify") {
      sessionStorage.setItem("linkSpotify", "1");
      if (user) {
        sessionStorage.removeItem("linkSpotify");
        if (window.confirm("Link Spotify to " + user.email + "?"))
          location.assign("/api/v1/integrations/spotify/start");
        else location.assign("/music");
      }
    }
  }, [page, user?.email]);
  useEffect(() => {
    toggle(false);
    window.scrollTo(0, 0);
  }, [page]);
  useEffect(() => {
    let timeout;
    function receive(e) {
      send(e.detail);
      clearTimeout(timeout);
      timeout = setTimeout(() => send(""), 5000);
    }
    window.addEventListener("notice", receive);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener("notice", receive);
    };
  }, []);
  useEffect(() => {
    if (!user || native) return;
    const ws = new WebSocket(
      (location.protocol === "https:" ? "wss" : "ws") +
        "://" +
        location.host +
        "/api/v1/events",
    );
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data).name;
      notify(msg);
      client.invalidateQueries({ queryKey: ["dashboard"] });
      if ("Notification" in window && Notification.permission === "granted")
        new Notification(msg);
    };
    return () => ws.close();
  }, [user?.email]);
  useEffect(() => {
    if (!user?.id) return;
    let last: number | undefined,
      stopped = false,
      checking = false;
    async function check() {
      if (checking || document.hidden || !navigator.onLine) return;
      checking = true;
      try {
        const status = await api("changes");
        if (stopped) return;
        if (status.member !== user.id) {
          client.clear();
          window.location.reload();
          return;
        }
        if (last !== undefined && last !== status.revision)
          await client.invalidateQueries();
        last = status.revision;
      } catch {
      } finally {
        checking = false;
      }
    }
    check();
    const timer = setInterval(check, 15000);
    document.addEventListener("visibilitychange", check);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [user?.id]);
  const error = me.error || summary.error;
  if (error)
    return (
      <div className="panel">
        {error.message}{" "}
        <button className="link" onClick={() => client.invalidateQueries()}>
          Retry
        </button>
      </div>
    );
  if (!user || page === "connect-spotify") return <div className="skeleton" />;
  const setup = !user.targets.kcal || page === "profile",
    admin = user.role === "ADMIN";
  if (!setup && (!Object.hasOwn(pages, page) || (page === "admin" && !admin)))
    return <Navigate to="/dashboard" replace />;
  const props = { d, user };
  const screens = d && {
    dashboard: (
      <>
        <Stats {...props} />
        <div className="row">
          <Link className="btn" to="/activity">
            Log activity
          </Link>
          <Link className="btn outline" to="/nutrition">
            Log food
          </Link>
          <Link className="btn outline" to="/workouts">
            Plan a workout
          </Link>
        </div>
        <Chart d={d} />
        <div className="grid2">
          <Link to="/goals" className="panel">
            <h3>Daily goals</h3>
            <p>
              {d.goals.length
                ? d.goals.filter((g) => g.progress >= 100).length +
                  " of " +
                  d.goals.length +
                  " reached"
                : "Set your first goal →"}
            </p>
          </Link>
          <Link to="/progress" className="panel">
            <h3>Movement streak</h3>
            <p>
              {d.streak} days · {d.badges.length} achievements
            </p>
          </Link>
        </div>
      </>
    ),
    activity: <Tracking {...props} />,
    nutrition: <Food {...props} />,
    workouts: (
      <>
        <Training user={user} />
        <Music user={user} mini />
      </>
    ),
    goals: <Goals d={d} />,
    progress: <Progress {...props} />,
    coach: <Coach user={user} />,
    music: <Music user={user} />,
    devices: <Devices />,
    notifications: <Reminders d={d} />,
    settings: (
      <Settings
        user={user}
        theme={() => {
          localStorage.mode = dark ? "light" : "dark";
          theme(!dark);
        }}
        accent={(c) => {
          localStorage.accent = c;
          accent(c);
        }}
      />
    ),
    admin: <Admin />,
  };
  return (
    <div
      className={"app " + (dark ? "dark" : "")}
      style={{ "--accent": color } as any}
    >
      {notice && (
        <button className="toast" role="status" onClick={() => send("")}>
          {notice}
        </button>
      )}
      <aside className={"side " + (open ? "open" : "")}>
        <Brand />
        {user.targets.kcal &&
          Object.entries(pages).map(([key, [title, Icon]]: any) =>
            key === "admin" && !admin ? null : (
              <NavLink to={"/" + key} key={key} onClick={() => toggle(false)}>
                <Icon size={20} />
                {title}
              </NavLink>
            ),
          )}
        <button onClick={() => logout()}>
          <LogOut size={20} />
          Log out
        </button>
      </aside>
      <main className="stack" onClick={() => open && toggle(false)}>
        <div className="row top">
          <button
            aria-label="Menu"
            className="hamb"
            onClick={() => toggle(true)}
          >
            <Menu />
          </button>
          <h2>
            {setup
              ? "Fitness profile"
              : page === "dashboard"
                ? "Hello, " + user.first
                : pages[page][0]}
          </h2>
          <small className="date">{user.today}</small>
          {!setup && (
            <Link to="/notifications" aria-label="Notifications">
              <Bell size={22} />
            </Link>
          )}
        </div>
        {setup ? (
          <Setup user={user} />
        ) : !d ? (
          <div className="skeleton" />
        ) : (
          screens[page]
        )}
      </main>
      {native && !setup && !open && <Tabs />}
    </div>
  );
}
