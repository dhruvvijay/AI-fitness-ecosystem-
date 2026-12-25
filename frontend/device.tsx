import { hosted, useJournalSync } from "./journalSync";
import { useState, useEffect, useRef } from "react";
import {
  Activity,
  ChartColumn,
  House,
  Salad,
  Dumbbell,
  ChevronRight,
  Settings,
  Plus,
  Minus,
  Footprints,
  Droplets,
  Flame,
  ArrowLeft,
  ArrowRight,
} from "lucide-react";
import {
  KeychainAccess,
  SecureStorage,
} from "@aparajita/capacitor-secure-storage";
import { Haptics, ImpactStyle } from "@capacitor/haptics";
import { ios, stepTotal, shareExport, heartMonitor } from "./platform";
import moves from "./bundled/moves.json";
type Portion = {
  food_id?: number;
  name: string;
  grams: number;
  kcal: number;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
};
type Lift = { name: string; kg: number; reps: number; seconds: number };
type Day = {
  weight?: number;
  steps: number;
  water: number;
  meals: Portion[];
  sets: Lift[];
};
export type Log = { days: Record<string, Day>; goal: number };
const fresh = (): Log => ({ days: {}, goal: 8000 });
const localDate = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};
const key = "pulse.device.journal.v1";
const nav = [
  ["Today", House],
  ["Activity", Activity],
  ["Food", Salad],
  ["Train", Dumbbell],
  ["Trends", ChartColumn],
] as const;
const total = (r: Day) => Math.round(r.meals.reduce((s, a) => s + a.kcal, 0));
const display = (k: number | null) =>
  k === null ? "unknown" : Math.round(k) + " g";
function Week({ log }: { log: Log }) {
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = new Date();
    day.setDate(day.getDate() + i - 6);
    const key = new Date(day.getTime() - day.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 10);
    return {
      label: day.toLocaleString(undefined, { weekday: "short" }),
      row: log.days[key],
    };
  });
  const high = Math.max(log.goal, ...week.map((d) => d.row?.steps || 0));
  const weights = week.flatMap((d) => (d.row?.weight ? [d.row.weight] : []));
  return (
    <div className="panel stack">
      <h3>Last 7 days</h3>
      <div className="bar">
        {week.map(({ label, row }) => (
          <div key={label} style={{ textAlign: "center" }}>
            <div
              style={{
                height: 96,
                background: "#edf3ff",
                borderRadius: 10,
                width: 19,
                margin: "auto",
                display: "flex",
                alignItems: "end",
              }}
            >
              <div
                style={{
                  width: "100%",
                  height: (100 * (row?.steps || 0)) / high + "%",
                  background: "#155dfc",
                  borderRadius: 10,
                }}
              />
            </div>
            <small>{label}</small>
          </div>
        ))}
      </div>
      <b>
        {week.reduce((sum, d) => sum + (d.row?.steps || 0), 0).toLocaleString()}{" "}
        steps logged
      </b>
      <small>
        {week.filter((d) => d.row && d.row.steps >= log.goal).length} days at or
        above your current goal
      </small>
      {weights.length > 1 && (
        <small>
          Weight change between entries ·{" "}
          {(weights.at(-1)! - weights[0]).toFixed(1)} kg
        </small>
      )}
    </div>
  );
}
function QuickTools() {
  const monitor = useRef<any>(null);
  const [pulse, showPulse] = useState(0),
    [connected, setConnected] = useState(false),
    [result, set] = useState(""),
    [at, change] = useState(localStorage.getItem("journal.alarm") || "09:00");
  useEffect(
    () => () => {
      monitor.current?.gatt.disconnect();
    },
    [],
  );
  async function alarm(enabled: boolean) {
    try {
      const { LocalNotifications } =
        await import("@capacitor/local-notifications");
      const id = 2000000001;
      if (
        enabled &&
        (await LocalNotifications.requestPermissions()).display !== "granted"
      )
        throw Error("Enable notifications in device settings.");
      await LocalNotifications.cancel({ notifications: [{ id }] });
      if (enabled) {
        const [hour, minute] = at.split(":").map(Number);
        await LocalNotifications.schedule({
          notifications: [
            {
              id,
              title: "PulseFit",
              body: "Time to check in with your journal.",
              schedule: { on: { hour, minute }, repeats: true },
            },
          ],
        });
        localStorage.setItem("journal.alarm", at);
      } else localStorage.removeItem("journal.alarm");
      set(enabled ? "Daily reminder scheduled at " + at : "Reminder disabled");
    } catch (e: any) {
      set(e.message);
    }
  }
  return (
    <>
      <section className="panel stack">
        <h3>Daily reminder</h3>
        <label>
          Device time
          <input
            type="time"
            value={at}
            onChange={(e) => change(e.target.value)}
          />
        </label>
        <div className="row">
          <button className="btn" disabled={!at} onClick={() => alarm(true)}>
            Schedule
          </button>
          <button className="btn outline" onClick={() => alarm(false)}>
            Turn off
          </button>
        </div>
        {result && <small role="status">{result}</small>}
      </section>
      <section className="panel stack">
        <h3>Heart rate</h3>
        <p>
          View a compatible Bluetooth monitor while this screen is open.
          Readings stay on this screen and are not saved.
        </p>
        {connected && (
          <b>{pulse ? pulse + " bpm" : "Waiting for heart rate…"}</b>
        )}
        <button
          className="btn outline"
          onClick={async () => {
            try {
              if (connected) {
                await monitor.current?.gatt.disconnect();
                setConnected(false);
                showPulse(0);
                return;
              }
              monitor.current = await heartMonitor(
                async () => {},
                (v) => {
                  if (v.byteLength >= 2)
                    showPulse(
                      v.getUint8(0) & 1 ? v.getUint16(1, true) : v.getUint8(1),
                    );
                },
                () => {
                  showPulse(0);
                  setConnected(false);
                },
              );
              setConnected(true);
            } catch (e: any) {
              set(e.message);
            }
          }}
        >
          {connected ? "Disconnect" : "Connect monitor"}
        </button>
      </section>
    </>
  );
}
export function DeviceJournal({
  connect,
  portable = false,
  logo = "/logo.svg",
}) {
  const [log, load] = useState<Log>(),
    [page, goto] = useState("Today"),
    [error, fail] = useState(""),
    [date, select] = useState(localDate()),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    SecureStorage.get(key)
      .then((raw) => load(typeof raw === "string" ? JSON.parse(raw) : fresh()))
      .catch(() =>
        fail(
          portable
            ? "Allow browser storage, then reopen PulseFit."
            : "Unlock your phone and reopen PulseFit to access local records.",
        ),
      );
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
    fail("");
  }, [page]);
  const [food, choose] = useState<any>(null),
    [q, search] = useState(""),
    [catalog, fill] = useState<any[]>([]);
  useEffect(() => {
    if (page === "Food" && !catalog.length)
      import("./bundled/foods.json").then((r) => fill(r.default));
  }, [page]);
  const [index, pick] = useState(0),
    [start, begin] = useState(0),
    [elapsed, clock] = useState(0),
    [paused, pause] = useState(0);
  useEffect(() => {
    if (!start) return;
    const update = () =>
      clock(paused + Math.floor((Date.now() - start) / 1000));
    update();
    const id = setInterval(update, 500);
    return () => clearInterval(id);
  }, [start]);
  const cloud = useJournalSync(log, load, key);
  if (!log)
    return <div className="auth">{error || "Opening your journal…"}</div>;
  const day: Day = log.days[date] || {
    steps: 0,
    water: 0,
    meals: [],
    sets: [],
  };
  async function save(patch: Partial<Day>, goal = log!.goal) {
    if (busy) return false;
    setBusy(true);
    try {
      const value = {
        goal,
        days: { ...log!.days, [date]: { ...day, ...patch } },
      };
      await SecureStorage.set(
        key,
        JSON.stringify(value),
        false,
        false,
        KeychainAccess.whenUnlockedThisDeviceOnly,
      );
      load(value);
      fail("");
      Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
      return true;
    } catch {
      fail(
        "Your changes could not be saved. Unlock the device and check free space.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  }
  const [name, muscle, place, instruction] = moves[index];
  const summary = [
    ["Steps", day.steps, "Activity", Footprints, "#155dfc"],
    ["Water", day.water + " ml", "Activity", Droplets, "#018b91"],
    ["Energy", total(day) + " kcal", "Food", Flame, "#ed7117"],
    ["Sets", day.sets.length, "Train", Dumbbell, "#7943c5"],
  ] as const;
  const percent = Math.min(100, Math.round((day.steps / log.goal) * 100));
  return (
    <div className="app journal">
      <main className="stack">
        <div className="bar">
          <button className="brand" onClick={() => goto("Today")}>
            <img src={logo} alt="" />
            PulseFit
          </button>
          <button aria-label="Settings" onClick={() => goto("Settings")}>
            <Settings />
          </button>
        </div>
        <div className="bar">
          <h2>{page}</h2>
          {!["Trends", "Settings"].includes(page) && (
            <input
              aria-label="Journal date"
              style={{ width: "auto", margin: 0 }}
              type="date"
              max={localDate()}
              value={date}
              onChange={(e) => {
                if (e.target.value && e.target.value <= localDate())
                  select(e.target.value);
              }}
            />
          )}
        </div>
        {error && <div role="alert">{error}</div>}
        {page === "Today" && (
          <>
            <section className="deviceHero">
              <div
                className="deviceRing"
                style={{
                  background:
                    "conic-gradient(white " + percent + "%,#ffffff44 0)",
                }}
              >
                <b>{percent}%</b>
              </div>
              <div>
                <small>Daily step goal</small>
                <h2>{day.steps.toLocaleString()}</h2>
                <span>of {log.goal.toLocaleString()} steps</span>
              </div>
            </section>
            <div className="pair">
              {summary.map(([label, value, path, Icon, color]) => (
                <button
                  className="panel"
                  style={{ textAlign: "left" }}
                  key={label}
                  onClick={() => goto(path)}
                >
                  <Icon style={{ color }} />
                  <b className="metric">{value}</b>
                  <small>{label}</small>
                </button>
              ))}
            </div>
            <button className="btn" onClick={() => goto("Train")}>
              Start a workout {!hosted && <ArrowRight />}
            </button>
            {hosted ? (
              <button className="link" onClick={() => goto("Settings")}>
                Cloud sync · {cloud.message}
              </button>
            ) : (
              <small>
                Saved only on this device. Export or erase your entries in
                Settings.
              </small>
            )}
            {connect && (
              <button className="link" onClick={connect}>
                Account & connected features
              </button>
            )}
          </>
        )}
        {page === "Activity" && (
          <>
            <form
              key={date + "-" + day.steps}
              className="panel stack"
              onSubmit={(e) => {
                e.preventDefault();
                const v = new FormData(e.currentTarget);
                save({ steps: Number(v.get("steps")) }, Number(v.get("goal")));
              }}
            >
              <label>
                Daily step total
                <input
                  required
                  name="steps"
                  type="number"
                  defaultValue={day.steps}
                  min={0}
                  max={150000}
                />
              </label>
              <label>
                Step goal
                <input
                  required
                  name="goal"
                  type="number"
                  defaultValue={log.goal}
                  min={100}
                  max={50000}
                />
              </label>
              <button className="btn" disabled={busy}>
                Save steps
              </button>
            </form>
            {!portable && date === localDate() && (
              <section className="panel stack">
                <b>{ios ? "Apple Health" : "Health Connect"}</b>
                <p>
                  Read today’s step total only. You choose whether to replace
                  your local count. No upload or background access.
                </p>
                <button
                  className="btn outline"
                  onClick={async () => {
                    try {
                      const n = await stepTotal();
                      if (
                        confirm("Replace today’s count with " + n + " steps?")
                      )
                        await save({ steps: n });
                    } catch (e: any) {
                      fail(e.message);
                    }
                  }}
                >
                  Read steps
                </button>
              </section>
            )}
            <div className="panel stack">
              <h3>Water · {day.water} ml</h3>
              <div className="row">
                <button
                  className="btn outline"
                  disabled={day.water < 250 || busy}
                  onClick={() => save({ water: day.water - 250 })}
                >
                  <Minus />
                  250 ml
                </button>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => save({ water: day.water + 250 })}
                >
                  <Plus />
                  250 ml
                </button>
              </div>
            </div>
            <form
              key={"weight" + date}
              className="panel stack"
              onSubmit={(e) => {
                e.preventDefault();
                save({
                  weight:
                    Number(new FormData(e.currentTarget).get("weight")) ||
                    undefined,
                });
              }}
            >
              <label>
                Body weight (kg)
                <input
                  name="weight"
                  type="number"
                  step=".1"
                  min="1"
                  max="700"
                  defaultValue={day.weight}
                />
              </label>
              <small>
                {day.weight
                  ? "Saved " +
                    day.weight +
                    " kg. Clear the field and save to remove."
                  : "Optional daily entry"}
              </small>
              <button className="btn outline" disabled={busy}>
                Save weight
              </button>
            </form>
            {!portable && <QuickTools />}
          </>
        )}
        {page === "Food" && (
          <>
            <div className="panel stack">
              <h3>{total(day)} kcal logged</h3>
              {day.meals.length > 0 && (
                <div className="bar">
                  {(["protein", "carbs", "fat"] as const).map((k) => (
                    <div key={k}>
                      <small style={{ textTransform: "capitalize" }}>{k}</small>
                      <b>
                        {day.meals.some((a) => a[k] === null)
                          ? "Incomplete"
                          : display(
                              day.meals.reduce((s, a) => s + (a[k] || 0), 0),
                            )}
                      </b>
                    </div>
                  ))}
                </div>
              )}
              <label>
                Search USDA foods
                <input
                  placeholder="Try bananas or rice"
                  value={q}
                  onChange={(e) => {
                    search(e.target.value);
                    choose(null);
                  }}
                />
              </label>
              {q.trim() && !food && (
                <div className="choices">
                  {catalog
                    .filter((a) =>
                      q
                        .toLowerCase()
                        .trim()
                        .split(/\s+/)
                        .every((w) => a[0].toLowerCase().includes(w)),
                    )
                    .slice(0, 25)
                    .map((a) => (
                      <button key={a[0]} onClick={() => choose(a)}>
                        {a[0].replace(/ #\d+$/, "")}
                        <small>{a[1]} kcal per 100 g</small>
                      </button>
                    ))}
                  <small>
                    USDA SR Legacy · Try a shorter name for more matches.
                  </small>
                </div>
              )}
              {food && (
                <form
                  className="stack"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const grams = Number(
                      new FormData(e.currentTarget).get("grams"),
                    );
                    const amount = (i: number) =>
                      food[i] == null ? null : (food[i] * grams) / 100;
                    if (
                      await save({
                        meals: [
                          ...day.meals,
                          {
                            food_id:
                              Number(food[0].split(" #").at(-1)) || undefined,
                            name: food[0].replace(/ #\d+$/, ""),
                            grams,
                            kcal: (food[1] * grams) / 100,
                            protein: amount(2),
                            carbs: amount(3),
                            fat: amount(4),
                          },
                        ],
                      })
                    ) {
                      search("");
                      choose(null);
                    }
                  }}
                >
                  <b>{food[0]}</b>
                  <label>
                    Portion in grams
                    <input
                      required
                      type="number"
                      defaultValue={100}
                      min={1}
                      max={5000}
                      name="grams"
                    />
                  </label>
                  <button disabled={busy} className="btn">
                    Log food
                  </button>
                </form>
              )}
            </div>
            {day.meals.map((a, i) => (
              <div className="panel stack" key={i}>
                <b>{a.name}</b>
                <span>
                  {a.grams} g · {Math.round(a.kcal)} kcal
                </span>
                <small>
                  Protein {display(a.protein)} · Carbs {display(a.carbs)} · Fat{" "}
                  {display(a.fat)}
                </small>
                <button
                  className="link"
                  onClick={() =>
                    save({ meals: day.meals.filter((_, j) => j !== i) })
                  }
                >
                  Remove
                </button>
              </div>
            ))}
          </>
        )}
        {page === "Train" && (
          <>
            <div className="panel stack">
              <div className="bar">
                <h2>
                  {Math.floor(elapsed / 60)}:
                  {String(elapsed % 60).padStart(2, "0")}
                </h2>
                <button
                  className="btn"
                  onClick={() => {
                    if (start) {
                      pause(elapsed);
                      begin(0);
                    } else begin(Date.now());
                  }}
                >
                  {start ? "Pause" : "Start timer"}
                </button>
              </div>
              <select
                aria-label="Exercise"
                value={index}
                onChange={(e) => pick(+e.target.value)}
              >
                {moves.map((m, i) => (
                  <option key={m[0]} value={i}>
                    {m[0]}
                  </option>
                ))}
              </select>
              <small>
                {muscle} · {place}
              </small>
              <p>{instruction}</p>
              <small>
                Use a comfortable range. Stop if you feel pain or dizziness.
              </small>
              <form
                className="stack"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  if (
                    await save({
                      sets: [
                        ...day.sets,
                        {
                          name,
                          kg: Number(f.get("kg")),
                          reps: Number(f.get("reps")),
                          seconds: elapsed,
                        },
                      ],
                    })
                  ) {
                    begin(0);
                    pause(0);
                    clock(0);
                  }
                }}
              >
                <div className="pair">
                  <label>
                    Reps
                    <input
                      name="reps"
                      required
                      type="number"
                      min={1}
                      max={500}
                      defaultValue={10}
                    />
                  </label>
                  <label>
                    Load (kg)
                    <input
                      name="kg"
                      required
                      type="number"
                      min={0}
                      max={600}
                      step=".1"
                      defaultValue={0}
                    />
                  </label>
                </div>
                <button disabled={busy} className="btn">
                  Save set
                </button>
              </form>
            </div>
            {day.sets.map((a, i) => (
              <div className="bar line" key={i}>
                <div>
                  <b>{a.name}</b>
                  <small>
                    {a.reps} reps · {a.kg} kg · {a.seconds}s
                  </small>
                </div>
                <button
                  className="link"
                  onClick={() =>
                    save({ sets: day.sets.filter((_, j) => i !== j) })
                  }
                >
                  Remove
                </button>
              </div>
            ))}
          </>
        )}
        {page === "Trends" && <Week log={log} />}
        {page === "Trends" && (
          <div className="panel stack">
            <h3>Daily history</h3>
            {!Object.keys(log.days).length && (
              <p>Save an entry to start your history.</p>
            )}
            {Object.entries(log.days)
              .sort(([a], [b]) => b.localeCompare(a))
              .map(([k, row]) => (
                <button
                  className="line"
                  style={{ textAlign: "left" }}
                  key={k}
                  onClick={() => {
                    select(k);
                    goto("Today");
                  }}
                >
                  <div className="bar">
                    <b>{k}</b>
                    <ChevronRight />
                  </div>
                  <progress value={row.steps} max={log.goal} />
                  <small>
                    {row.steps} steps · {row.water} ml · {total(row)} kcal ·{" "}
                    {row.sets.length} sets{" "}
                    {row.weight ? "· " + row.weight + " kg" : ""}
                  </small>
                </button>
              ))}
          </div>
        )}
        {hosted && page === "Settings" && cloud.panel}
        {page === "Settings" && (
          <section className="panel stack">
            <h3>Device journal</h3>
            <p>
              {portable ? (
                "Local entries are saved in this browser profile on this device. They are not encrypted by PulseFit. Anyone with access to the profile can read them. Clearing site data or moving the standalone file can make your entries unavailable. Export backups regularly."
              ) : (
                <>
                  Your entries stay in protected storage on this phone. They are
                  never synced automatically. They may persist after
                  reinstalling. Clear them here before sharing your phone.
                </>
              )}
            </p>
            {connect && (
              <button className="btn" onClick={connect}>
                Account & connected features
              </button>
            )}
            <button
              className="btn outline"
              onClick={() => {
                if (
                  confirm("Share a file containing your private health data?")
                )
                  (portable ? downloadJournal(log) : shareExport(log)).catch(
                    (e) => fail(e.message),
                  );
              }}
            >
              Export journal
            </button>
            {!portable && (
              <a className="link" href="/privacypolicy.html">
                Privacy & health data
              </a>
            )}
            <Restore onRestore={load} fail={fail} />
            <button
              onClick={async () => {
                if (
                  confirm(
                    hosted
                      ? "Turn off sync here and erase this device journal? Cloud entries will remain."
                      : "Erase all device journal entries permanently?",
                  )
                ) {
                  try {
                    if (hosted) cloud.stop();
                    await SecureStorage.remove(key);
                    load(fresh());
                    search("");
                    choose(null);
                    select(localDate());
                    begin(0);
                    clock(0);
                    pause(0);
                    goto("Today");
                  } catch {
                    fail("Could not erase your records. Please try again.");
                  }
                }
              }}
            >
              Erase device journal
            </button>
          </section>
        )}
      </main>
      <div className="phone-tabs" role="navigation">
        {nav.map(([title, Icon]) => (
          <button
            key={title}
            className={title === page ? "active" : ""}
            onClick={() => goto(title)}
          >
            <Icon size={22} />
            {title}
          </button>
        ))}
      </div>
    </div>
  );
}

async function downloadJournal(log: Log) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(log, null, 2)], { type: "application/json" }),
  );
  link.download = "PulseFit-" + localDate() + ".json";
  link.href = url;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function Restore({ onRestore, fail }) {
  const [message, set] = useState("");
  return (
    <>
      <label>
        Restore a PulseFit backup
        <input
          type="file"
          accept=".json,application/json"
          onChange={async (e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (!file) return;
            try {
              if (file.size > 4000000) throw Error();
              const value: Log = JSON.parse(await file.text());
              const valid = (n: unknown) =>
                typeof n === "number" &&
                Number.isFinite(n) &&
                n >= 0 &&
                n <= 1e8;
              if (
                !valid(value.goal) ||
                value.goal < 100 ||
                value.goal > 50000 ||
                !value.days ||
                typeof value.days !== "object" ||
                Array.isArray(value.days)
              )
                throw Error();
              for (const [day, d] of Object.entries(value.days)) {
                if (
                  !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
                  !valid(d.steps) ||
                  !valid(d.water) ||
                  (d.weight !== undefined && !valid(d.weight)) ||
                  !Array.isArray(d.sets) ||
                  !Array.isArray(d.meals)
                )
                  throw Error();
                for (const a of d.meals)
                  if (
                    typeof a.name !== "string" ||
                    !valid(a.grams) ||
                    !valid(a.kcal) ||
                    ![a.protein, a.fat, a.carbs].every(
                      (x) => x === null || valid(x),
                    )
                  )
                    throw Error();
                for (const a of d.sets)
                  if (
                    typeof a.name !== "string" ||
                    ![a.kg, a.reps, a.seconds].every(valid)
                  )
                    throw Error();
              }
              if (
                !confirm(
                  "Replace this journal with " +
                    Object.keys(value.days).length +
                    " days from your backup?",
                )
              )
                return;
              await SecureStorage.set(
                key,
                JSON.stringify(value),
                false,
                false,
                KeychainAccess.whenUnlockedThisDeviceOnly,
              );
              onRestore(value);
              fail("");
              set("Journal restored.");
            } catch {
              set(
                "Could not restore. Check the backup file and available storage.",
              );
            }
          }}
        />
      </label>
      <small role="status">{message}</small>
    </>
  );
}
