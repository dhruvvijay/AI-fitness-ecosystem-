import { ImportJournal } from "./journal";
import {
  native,
  origin,
  shareExport,
  heartMonitor,
  scheduleAlerts,
  cancelAlerts,
} from "./platform";
import { useEffect, useState, useRef } from "react";
import { Link } from "react-router-dom";
import { api, run, useData, form, client, notify } from "./api";
import { Targets } from "./tracking";
export async function logout(all = false) {
  await run(async () => {
    await api("auth/logout" + (all ? "-all" : ""), {});
    client.clear();
    location.assign("/login");
  });
}
export function Settings({ user, theme, accent }) {
  const sessions = useData("auth/sessions");
  const weekly = useData("preferences/weekly");
  return (
    <div className="grid2">
      <div className="stack">
        <form
          className="panel stack"
          onSubmit={(e) => {
            let x = form(e);
            run(() => api("users/me", x, "PATCH"), "Name updated");
          }}
        >
          <h3>Profile</h3>
          <small>{user.email}</small>
          {["first", "last", "phone"].map((k) => (
            <label key={k}>
              {k === "phone"
                ? "Phone"
                : k === "first"
                  ? "First name"
                  : "Last name"}
              <input name={k} required={k !== "phone"} defaultValue={user[k]} />
            </label>
          ))}
          <button className="btn">Save profile</button>
        </form>
        <ImportJournal />
        <section className="panel stack">
          <h3>Weekly email</h3>
          <p>
            Receive a Monday recap with your weekly step and workout totals.
            These numbers will be visible in your email.
          </p>
          {weekly.error ? (
            <p role="alert">{weekly.error.message}</p>
          ) : !weekly.data ? (
            <small>Checking email availability…</small>
          ) : weekly.data.scheduled === false ? (
            <small>Weekly emails are off on this test host. Compare weeks under Progress.</small>
          ) : weekly.data.available || weekly.data.enabled ? (
            <button
              className="btn outline"
              onClick={() =>
                run(
                  () =>
                    api("preferences/weekly", {
                      enabled: !weekly.data.enabled,
                    }),
                  "Email preference saved",
                )
              }
            >
              {weekly.data.enabled
                ? "Stop weekly emails"
                : "Send weekly emails"}
            </button>
          ) : (
            <small>
              Requires a verified email and a configured mail service. You can
              still compare weeks under Progress.
            </small>
          )}
        </section>
        <section className="panel stack">
          <h3>Appearance</h3>
          <button className="btn outline" onClick={theme}>
            Switch light / dark
          </button>
          <label>
            Accent color
            <select
              onChange={(e) => accent(e.target.value)}
              defaultValue={localStorage.accent || "#155dfc"}
            >
              <option value="#155dfc">Blue</option>
              <option value="#07846e">Teal</option>
              <option value="#7b49e6">Violet</option>
            </select>
          </label>
        </section>
      </div>
      <div className="stack">
        <section className="panel stack">
          <h3>Targets & calculators</h3>
          <Targets t={user.targets} />
          <Link to="/profile" className="btn">
            Recalculate targets
          </Link>
        </section>
        <section className="panel stack">
          <h3>Privacy & sessions</h3>
          {user.has_password && (
            <details>
              <summary>Change password</summary>
              <form
                className="stack"
                onSubmit={(e) => {
                  const f = e.currentTarget;
                  const data = form(e);
                  run(async () => {
                    await api("auth/change-password", data);
                    f.reset();
                  }, "Password updated. Other sessions signed out.");
                }}
              >
                <label>
                  Current password
                  <input
                    type="password"
                    name="existing"
                    autoComplete="current-password"
                    required
                  />
                </label>
                <label>
                  New password
                  <input
                    type="password"
                    name="password"
                    autoComplete="new-password"
                    minLength={12}
                    required
                  />
                </label>
                <label>
                  Repeat new password
                  <input
                    type="password"
                    name="confirm"
                    autoComplete="new-password"
                    minLength={12}
                    required
                  />
                </label>
                <button className="btn">
                  Change and sign out other devices
                </button>
              </form>
            </details>
          )}
          <Link to="/privacy" className="link">
            Privacy policy
          </Link>
          <Link to="/terms" className="link">
            Terms of use
          </Link>
          {sessions.data?.map((s) => (
            <div key={s.id} className="line">
              <small>{s.agent}</small>
              {s.current ? (
                "This device"
              ) : (
                <button
                  onClick={() =>
                    run(() => api("auth/sessions/" + s.id, undefined, "DELETE"))
                  }
                >
                  Revoke
                </button>
              )}
            </div>
          ))}
          <button className="link" onClick={() => logout(true)}>
            Log out everywhere
          </button>
          <button
            className="btn outline"
            onClick={() =>
              run(async () => {
                const data = await api("users/export");
                if (native) return shareExport(data);
                const a = document.createElement("a");
                a.href = URL.createObjectURL(
                  new Blob([JSON.stringify(data, null, 2)], {
                    type: "application/json",
                  }),
                );
                a.download = "pulsefit.json";
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 1000);
              })
            }
          >
            Download my data
          </button>
          <button
            onClick={() => {
              if (confirm("Permanently delete your account and history?"))
                run(async () => {
                  await api("users/me", undefined, "DELETE");
                  location.assign("/");
                });
            }}
          >
            Delete account
          </button>
        </section>
      </div>
    </div>
  );
}
export function Coach({ user }) {
  const history = useData("ai/history").data || [],
    [busy, set] = useState(false),
    [tip, show] = useState("");
  return (
    <>
      <section className="panel stack">
        <h3>Daily insights</h3>
        <p>{tip || "Use today’s logs for a rule-based suggestion."}</p>
        <button
          className="btn outline"
          onClick={() =>
            run(async () => show((await api("ai/recommendations", {})).answer))
          }
        >
          Get insight
        </button>
      </section>
      <section className="panel stack">
        <h3>AI coach</h3>
        <p>
          {user.ai
            ? "Questions, recent chat, fitness summaries, diet and limitations will be shared with Gemini. For general guidance only."
            : "Gemini is not connected. Daily insights are available above."}
        </p>
        {history
          .slice()
          .reverse()
          .map((r) => (
            <div key={r.id} className="line">
              <b>{r.data.message}</b>
              <p>{r.data.answer}</p>
            </div>
          ))}
        {user.ai && (
          <form
            className="row"
            onSubmit={(e) => {
              const x = form(e);
              const f = e.currentTarget;
              set(true);
              run(async () => {
                await api("ai/chat", x);
                f.reset();
              }).finally(() => set(false));
            }}
          >
            <input required name="message" placeholder="Ask about your goals" />
            <button className="btn" disabled={busy}>
              {busy ? "Thinking…" : "Send"}
            </button>
          </form>
        )}
      </section>
    </>
  );
}
export function Music({ user, mini = false }) {
  const status = useData("music", user.spotify),
    data = status.data,
    p = data?.player,
    song = p?.item,
    lists = useData("music/playlists", !!data?.connected && !mini);
  useEffect(() => {
    if (!data?.connected && !(native && user.spotify)) return;
    const t = setInterval(() => status.refetch(), 15000);
    return () => clearInterval(t);
  }, [data]);
  function press(action, v = 0) {
    run(() => api("music/" + action + "?value=" + v, {}));
  }
  return (
    <section className="panel stack">
      <div className="bar">
        <b>Spotify</b>
        <a
          className="link"
          target="_blank"
          rel="noreferrer"
          href="https://open.spotify.com/"
        >
          Open Spotify ↗
        </a>
      </div>
      {status.error ? (
        <p>{status.error.message}</p>
      ) : !data?.connected ? (
        user.spotify ? (
          native ? (
            <button
              className="link"
              onClick={() =>
                run(async () => {
                  const { Browser } = await import("@capacitor/browser");
                  await Browser.open({ url: origin + "/connect-spotify" });
                })
              }
            >
              Connect Spotify in your browser
            </button>
          ) : (
            <a className="link" href="/api/v1/integrations/spotify/start">
              Connect Spotify
            </a>
          )
        ) : (
          <small>
            Spotify controls need server configuration and an eligible account.
          </small>
        )
      ) : (
        <>
          {song ? (
            <div className="row">
              {song.album?.images?.[0] && (
                <img src={song.album.images[0].url} width="60" alt="" />
              )}
              <div>
                {song.name}
                <small>{song.artists?.map((a) => a.name).join(", ")}</small>
              </div>
            </div>
          ) : (
            <p>Start playback on an active Spotify device.</p>
          )}
          <div className="row">
            {["previous", p?.is_playing ? "pause" : "play", "next"].map((a) => (
              <button className="btn outline" key={a} onClick={() => press(a)}>
                {a}
              </button>
            ))}
          </div>
          {!mini && (
            <>
              <label>
                Volume
                <input
                  type="range"
                  defaultValue={p?.device?.volume_percent}
                  onChange={(e) => (e.target.dataset.v = e.target.value)}
                  onPointerUp={(e) => press("volume", +e.currentTarget.value)}
                />
              </label>
              <div className="row">
                <button onClick={() => press("shuffle", +!p?.shuffle_state)}>
                  Shuffle {p?.shuffle_state ? "on" : "off"}
                </button>
                <button
                  onClick={() => press("repeat", +(p?.repeat_state === "off"))}
                >
                  Repeat {p?.repeat_state}
                </button>
              </div>
              {lists.data?.items?.filter(Boolean).map((l) => (
                <button
                  key={l.id}
                  onClick={() =>
                    run(() =>
                      api(
                        "music/play?playlist=" + encodeURIComponent(l.id),
                        {},
                      ),
                    )
                  }
                >
                  Play {l.name}
                </button>
              ))}
            </>
          )}
        </>
      )}
      {user.spotify && !mini && (data?.connected || status.error) && (
        <button
          className="link"
          onClick={() =>
            run(() => api("integrations/spotify", undefined, "DELETE"))
          }
        >
          Disconnect
        </button>
      )}
    </section>
  );
}
export function Devices() {
  const devices = useData("devices").data || [],
    current = useRef<any>(null),
    [pulse, show] = useState(0);
  useEffect(() => () => current.current?.gatt?.disconnect(), []);
  async function connect() {
    if (native) {
      let deviceId = 0,
        last = 0;
      await current.current?.gatt?.disconnect();
      current.current = await heartMonitor(
        async (name) => {
          const registration =
            devices.find((d) => d.data.name === name) ||
            (await api("devices", { name }));
          deviceId = registration.id;
        },
        (v) => {
          if (!v.byteLength) return;
          const bpm = v.getUint8(0) & 1 ? v.getUint16(1, true) : v.getUint8(1);
          show(bpm);
          if (deviceId && Date.now() - last > 30000) {
            last = Date.now();
            run(() =>
              api("devices/" + deviceId + "/sync", {
                kind: "pulse",
                amount: bpm,
                event_key: crypto.randomUUID(),
              }),
            );
          }
        },
        () => {
          show(0);
          current.current = null;
        },
      );
      return;
    }
    const bt = (navigator as any).bluetooth;
    if (!bt)
      throw Error(
        "Web Bluetooth requires a supported browser and secure origin.",
      );
    const device = await bt.requestDevice({
      filters: [{ services: ["heart_rate"] }],
    });
    current.current?.gatt?.disconnect();
    current.current = device;
    const server = await device.gatt.connect(),
      service = await server.getPrimaryService("heart_rate"),
      c = await service.getCharacteristic("heart_rate_measurement");
    const name = device.name || "Heart rate monitor",
      r =
        devices.find((d) => d.data.name === name) ||
        (await api("devices", { name }));
    let last = 0;
    c.addEventListener("characteristicvaluechanged", (e) => {
      const v = e.target.value,
        bpm = v.getUint8(0) & 1 ? v.getUint16(1, true) : v.getUint8(1);
      show(bpm);
      if (Date.now() - last > 30000) {
        last = Date.now();
        run(() =>
          api("devices/" + r.id + "/sync", {
            kind: "pulse",
            amount: bpm,
            event_key: crypto.randomUUID(),
          }),
        );
      }
    });
    device.addEventListener("gattserverdisconnected", () => show(0));
    await c.startNotifications();
  }
  return (
    <section className="panel stack">
      <h3>Bluetooth heart rate</h3>
      <p>
        Connect a standard BLE Heart Rate Service monitor when prompted. During
        this visit, readings save every 30 seconds. Watches using proprietary
        services may be unavailable.
      </p>
      {pulse > 0 && <b>{pulse} bpm</b>}
      <button className="btn" onClick={() => run(connect)}>
        Connect monitor
      </button>
      {current.current && (
        <button onClick={() => current.current.gatt.disconnect()}>
          Disconnect
        </button>
      )}
      {devices.map((r) => (
        <div key={r.id} className="bar">
          {r.data.name}
          <button
            className="link"
            onClick={() => {
              current.current?.gatt?.disconnect();
              run(() => api("devices/" + r.id, undefined, "DELETE"));
            }}
          >
            Forget
          </button>
        </div>
      ))}
    </section>
  );
}
export function Reminders({ d }) {
  async function updateAlerts() {
    if (native && localStorage.getItem("alerts") === "yes")
      await scheduleAlerts(await api("reminders"));
  }
  const reminders = useData("reminders").data || [];
  const config = useData("config");
  if (config.data?.scheduled === false) return <section className="panel stack">
    <h3>Daily reminders</h3>
    <p>Scheduled reminders are off on this test host. You can set a reminder in the device journal on your phone.</p>
  </section>;
  return (
    <div className="grid2">
      <form
        className="panel stack"
        onSubmit={(e) => {
          const x = form(e);
          run(async () => {
            await api("reminders", x);
            await updateAlerts();
          }, "Reminder scheduled");
        }}
      >
        <h3>Daily reminders</h3>
        <input required name="name" placeholder="Take a walk" />
        <input required name="time" type="time" />
        <button className="btn">Schedule</button>
        {native && (
          <>
            <small>
              Local alerts use your phone’s time zone and show a generic message
              on the lock screen.
            </small>
            <button
              type="button"
              className="link"
              onClick={() =>
                run(async () => {
                  await scheduleAlerts(reminders);
                  localStorage.setItem("alerts", "yes");
                }, "Phone alerts enabled")
              }
            >
              Enable phone alerts
            </button>
            <button
              type="button"
              className="link"
              onClick={() =>
                run(async () => {
                  await cancelAlerts();
                  localStorage.removeItem("alerts");
                }, "Phone alerts off")
              }
            >
              Disable phone alerts
            </button>
          </>
        )}
        {!native && "Notification" in window && (
          <button
            type="button"
            className="link"
            onClick={async () =>
              notify(
                "Browser permission · " +
                  (await Notification.requestPermission()),
              )
            }
          >
            Enable browser alerts while open
          </button>
        )}
        {reminders.map((r) => (
          <div className="line bar" key={r.id}>
            {r.data.name} · {r.data.time}
            <button
              onClick={() =>
                run(async () => {
                  await api("reminders/" + r.id, undefined, "DELETE");
                  await updateAlerts();
                })
              }
            >
              Remove
            </button>
          </div>
        ))}
      </form>
      <section className="panel stack">
        <h3>Notifications</h3>
        {d.notifications.length ? (
          d.notifications.map((n) => (
            <div className="line" key={n.id}>
              {n.data.name}
              <small>{new Date(n.created + "Z").toLocaleString()}</small>
            </div>
          ))
        ) : (
          <p>All caught up.</p>
        )}
      </section>
    </div>
  );
}
export function Admin() {
  const data = useData("admin").data;
  if (!data) return <p>Loading…</p>;
  return (
    <section className="panel stack">
      <h3>Administration</h3>
      <details>
        <summary>Service status</summary>
        <p>
          Reminder worker ·{" "}
          {data.worker
            ? "Active in the last 150 seconds"
            : "No recent heartbeat"}
        </p>
        {Object.entries(data.configured || {}).map(([name, ready]) => (
          <div key={name} className="bar line">
            <b>{name}</b>
            {ready ? "Configured" : "Missing configuration"}
          </div>
        ))}
        <small>
          Configured means credentials are present. Provider access still needs
          a live check.
        </small>
      </details>
      <p>
        {data.sessions} session records · {data.scans} scans · {data.messages}{" "}
        AI messages
      </p>
      {data.users.map((a) => (
        <div className="bar line" key={a.id}>
          {a.email} · {a.role}
          {a.role !== "ADMIN" && (
            <button
              className="link"
              onClick={() =>
                run(() =>
                  api(
                    "admin/users/" + a.id + "?active=" + !a.active,
                    {},
                    "PATCH",
                  ),
                )
              }
            >
              {a.active ? "Suspend" : "Restore"}
            </button>
          )}
        </div>
      ))}
      {["foods", "exercises"].map((type) => (
        <details key={type}>
          <summary>Manage {type}</summary>
          <form
            className="stack"
            onSubmit={(e) => {
              let x = form(e);
              run(() => api("admin/" + type, x), "Catalog saved");
            }}
          >
            <small>
              Save by exact name{" "}
              {type === "foods"
                ? "and source. Supply values per 100 g."
                : "to create or update a record."}
            </small>
            {(type === "foods"
              ? ["name", "source", "kcal", "protein", "carbs", "fat", "fiber"]
              : ["name", "location", "muscle", "instructions"]
            ).map((k) => (
              <label key={k}>
                {k}
                {k === "location" ? (
                  <select name={k}>
                    <option>Home</option>
                    <option>Gym</option>
                  </select>
                ) : (
                  <input required name={k} />
                )}
              </label>
            ))}
            <button className="btn">Save</button>
          </form>
        </details>
      ))}
      <h3>Audit log</h3>
      {data.audit.map((r) => (
        <small key={r.id}>
          {r.created} UTC · Admin {r.user_id} · {JSON.stringify(r.data)}
        </small>
      ))}
    </section>
  );
}
