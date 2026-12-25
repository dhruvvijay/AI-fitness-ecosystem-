import { native } from "./platform";
import { Steps } from "./mobile";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, run, form, notify } from "./api";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
const sections = [
  ["About you", "birth", "height", "weight", "sex", "zone"],
  ["Activity level", "activity", "steps"],
  ["Fitness goal", "goal"],
  [
    "Food preferences",
    "diet",
    "allergies",
    "avoid",
    "cuisine",
    "budget",
    "meals",
  ],
  [
    "Workout preferences",
    "location",
    "level",
    "equipment",
    "days",
    "minutes",
    "preferred",
    "limitations",
  ],
  ["Personal targets"],
];
const options = {
  sex: ["Female", "Male"],
  activity: [
    "Sedentary",
    "Lightly active",
    "Moderately active",
    "Very active",
    "Highly active",
  ],
  goal: [
    "Maintain weight",
    "Lose weight",
    "Gain weight",
    "Gain muscle",
    "Improve endurance",
    "General fitness",
    "Increase activity",
  ],
  diet: ["No restrictions", "Vegetarian", "Vegan"],
  location: ["Home", "Gym"],
  level: ["Beginner", "Intermediate", "Advanced"],
};
const labels = {
  birth: "Date of birth",
  height: "Height (cm)",
  weight: "Weight (kg)",
  sex: "Sex coefficient for BMR",
  zone: "Time zone",
  steps: "Daily step goal",
  avoid: "Foods to avoid, comma separated",
  meals: "Meals per day (3–5)",
  minutes: "Minutes per session",
  days: "Training days per week",
  preferred: "Preferred exercises",
  limitations: "Limitations or injuries",
};
export function Setup({ user }) {
  const nav = useNavigate(),
    [step, next] = useState(0),
    [val, update] = useState<any>({
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      steps: 8000,
      days: 3,
      minutes: 30,
      meals: 4,
      ...user.profile,
    }),
    [targets, set] = useState<any>();
  async function go(e) {
    const x = { ...val, ...form(e) };
    update(x);
    if (step === 5)
      return run(async () => {
        await api("users/profile", x, "PATCH");
        nav("/dashboard");
      }, "Profile saved");
    if (step === 4) {
      try {
        set(await api("fitness/macros", x));
      } catch (e: any) {
        notify(e.message);
        return;
      }
    }
    next(step + 1);
  }
  return (
    <form className="setup panel stack" onSubmit={go}>
      <small>Step {step + 1} of 6</small>
      <progress value={step + 1} max={6} />
      <h2>{sections[step][0]}</h2>
      {sections[step].slice(1).map((k) => (
        <label key={k}>
          {labels[k] || k[0].toUpperCase() + k.slice(1)}
          {options[k] ? (
            <select name={k} defaultValue={val[k]}>
              {options[k].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          ) : (
            <input
              name={k}
              defaultValue={val[k]}
              required={
                step === 0 || ["days", "minutes", "steps", "meals"].includes(k)
              }
              type={
                k === "birth"
                  ? "date"
                  : [
                        "weight",
                        "height",
                        "steps",
                        "days",
                        "minutes",
                        "meals",
                      ].includes(k)
                    ? "number"
                    : "text"
              }
              step={["weight", "height"].includes(k) ? "0.1" : undefined}
            />
          )}
        </label>
      ))}
      <p>
        {
          [
            "Adults only. Use metric measurements.",
            "Sedentary means mostly seated. Choose light for 1–3 exercise days, moderate for 3–5, very active for 6–7 or highly active for intense daily physical work.",
            "We adjust maintenance by up to 10% for weight change. No deficit below a BMI of 20.",
            "Leave optional fields blank if they do not apply. Recipes cannot guarantee allergy safety.",
            "With injuries or limitations, seek professional guidance before exercise.",
          ][step]
        }
      </p>
      {step === 5 && <Targets t={targets} />}
      <div className="row">
        {step > 0 && (
          <button
            className="btn outline"
            type="button"
            onClick={(e) => {
              update({
                ...val,
                ...Object.fromEntries(new FormData(e.currentTarget.form!)),
              });
              next(step - 1);
            }}
          >
            Back
          </button>
        )}
        <button className="btn">
          {step === 5 ? "Save and continue" : "Continue"}
        </button>
      </div>
    </form>
  );
}
export function Targets({ t }) {
  return (
    <div className="stack">
      <div className="tiles">
        {Object.entries(t)
          .filter(([k]) => k !== "factor")
          .map(([k, v]) => (
            <div key={k}>
              <small>
                {{
                  maintenance: "TDEE / maintenance",
                  kcal: "Target kcal",
                  water: "Water (ml)",
                }[k] || k.toUpperCase()}
              </small>
              <b>{String(v)}</b>
              {["protein", "carbs", "fat"].includes(k) && (
                <small>g · {Number(v) * (k === "fat" ? 9 : 4)} kcal</small>
              )}
            </div>
          ))}
      </div>
      <p>
        BMI is weight divided by height in meters squared. It does not measure
        body fat. Estimated maintenance uses Mifflin–St Jeor BMR × {t.factor}.
        Protein, carbs and fat supply 25%, 45% and 30% of target calories. Water
        is estimated at 30 ml/kg, limited to 1.8–3.5 L.
      </p>
    </div>
  );
}
export function Chart({ d }) {
  const [metric, select] = useState("steps"),
    [days, range] = useState(30);
  const data = d.history.slice(-days);
  return (
    <section className="panel stack">
      <div className="bar">
        <h3>Activity trends</h3>
        <div className="row">
          <select
            aria-label="Metric"
            value={metric}
            onChange={(e) => select(e.target.value)}
          >
            {[
              "steps",
              "kcal",
              "protein",
              "water",
              "workouts",
              "burned",
              "seconds",
              "fat",
              "carbs",
            ].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <select
            aria-label="Logged days"
            value={days}
            onChange={(e) => range(+e.target.value)}
          >
            {[7, 30, 90, 365].map((k) => (
              <option value={k} key={k}>
                {k} logs
              </option>
            ))}
          </select>
        </div>
      </div>
      {data.length ? (
        <div className="chart">
          <ResponsiveContainer>
            <BarChart data={data}>
              <XAxis
                dataKey="day"
                tickFormatter={(v) => v.slice(5)}
                fontSize={12}
              />
              <YAxis width={45} fontSize={12} />
              <CartesianGrid vertical={false} stroke="var(--line)" />
              <Tooltip contentStyle={{ background: "var(--card)" }} />
              <Bar
                maxBarSize={52}
                isAnimationActive={false}
                dataKey={metric}
                fill="var(--blue)"
                radius={[6, 6, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p>Log an activity to see your first trend.</p>
      )}
    </section>
  );
}
export function Stats({ d, user }) {
  return (
    <div className="tiles">
      {[
        ["steps", "Daily steps", "activity", ""],
        ["kcal", "Food energy", "nutrition", "kcal"],
        ["water", "Water", "activity", "ml"],
        ["protein", "Protein", "nutrition", "g"],
      ].map(([k, title, path, unit]) => (
        <Link to={"/" + path} key={k} className="panel">
          <small>{title}</small>
          <b className="metric">
            {Math.round(d.values[k]).toLocaleString()}{" "}
            <small style={{ display: "inline" }}>{unit}</small>
          </b>
          <progress max={user.targets[k]} value={d.values[k]} />
          <small>
            of {user.targets[k].toLocaleString()} {unit}
          </small>
        </Link>
      ))}
    </div>
  );
}
export function Activity({ d, user }) {
  const [kind, set] = useState("steps");
  return (
    <>
      <Stats d={d} user={user} />
      {native && <Steps user={user} />}
      <section className="panel stack">
        <div className="bar">
          <h3>
            {Math.max(0, user.targets.steps - d.values.steps)} steps remaining
          </h3>
          <small>{d.values.km} km · estimated from height</small>
        </div>
        <div className="tiles">
          {[7, 30, 365].map((n) => {
            const start = new Date(user.today);
            start.setUTCDate(start.getUTCDate() - n + 1);
            const rows = d.history.filter(
              (r) => r.day >= start.toISOString().slice(0, 10),
            );
            const total = rows.reduce((s, r) => s + Number(r.steps), 0);
            return (
              <div key={n}>
                <small>Last {n} days</small>
                <b>{total.toLocaleString()} steps</b>
                <small>{Math.round(total / n)} / day incl. gaps</small>
              </div>
            );
          })}
          <div>
            <small>Best day this year (rolling)</small>
            <b>
              {Math.max(
                0,
                ...d.history.map((r) => Number(r.steps)),
              ).toLocaleString()}{" "}
              steps
            </b>
          </div>
        </div>
      </section>
      <div className="grid2">
        <form
          className="panel stack"
          onSubmit={(e) => {
            let x = form(e);
            run(() => api("progress", x), "Entry saved");
          }}
        >
          <h3>Log activity</h3>
          <label>
            Measurement
            <select name="kind" onChange={(e) => set(e.target.value)}>
              {Object.entries({
                steps: "Daily steps",
                water: "Water (ml)",
                sleep: "Sleep (hours)",
                weight: "Weight (kg)",
                waist: "Waist (cm)",
                hips: "Hips (cm)",
                chest: "Chest (cm)",
              }).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Date
            <input
              required
              type="date"
              name="day"
              defaultValue={user.today}
              max={user.today}
            />
          </label>
          <label>
            {kind === "steps" ? "Total steps" : "Amount"}
            <input required name="amount" type="number" min=".01" step="any" />
          </label>
          {kind === "steps" && (
            <small>
              Replaces your manual total. The highest daily total across sources
              counts. Today’s estimated distance is {d.values.km} km.
            </small>
          )}
          <button className="btn">Save entry</button>
          <details>
            <summary>Import daily steps</summary>
            <p>
              CSV with a day,steps header. Use YYYY-MM-DD dates and one daily
              total per row. Importing again updates those dates.
            </p>
            <input
              type="file"
              accept=".csv"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f)
                  run(async () => {
                    if (f.size > 30000) throw Error("Import up to 366 days.");
                    let rows = (await f.text()).trim().split(/\r?\n/);
                    if (rows.shift()?.trim() !== "day,steps")
                      throw Error("Use day,steps as the first row.");
                    await api(
                      "steps/import",
                      rows.map((s) => {
                        let [day, amount] = s.split(",");
                        return { day, amount };
                      }),
                    );
                  }, "Steps imported");
              }}
            />
          </details>
        </form>
        <div className="panel">
          <h3>Recent entries</h3>
          {d.entries.slice(0, 30).map((r) => (
            <div className="bar line" key={r.id}>
              <div>
                {r.kind} · {r.amount}
                <small>{r.day}</small>
              </div>
              <button
                className="link"
                onClick={() =>
                  run(() => api("progress/" + r.id, undefined, "DELETE"))
                }
              >
                Delete
              </button>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
export function Goals({ d }) {
  return (
    <div className="grid2">
      <div className="stack">
        <form
          className="panel stack"
          onSubmit={(e) => {
            let x = form(e);
            run(() => api("goals", x), "Goal added");
          }}
        >
          <h3>Set a daily goal</h3>
          <select name="metric">
            {["steps", "water", "protein", "workouts"].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <input
            type="number"
            required
            name="target"
            min="1"
            placeholder="Target (count, ml or g)"
          />
          <button className="btn">Add goal</button>
        </form>
        {d.goals.map((g) => (
          <div className="panel" key={g.id}>
            <div className="bar">
              <b>
                {g.target} {g.metric} · {g.progress}%
              </b>
              <button
                className="link"
                onClick={() =>
                  run(() => api("goals/" + g.id, undefined, "DELETE"))
                }
              >
                Remove
              </button>
            </div>
            <progress max={100} value={g.progress} />
          </div>
        ))}
      </div>
      <section className="panel stack">
        <h3>Achievements</h3>
        <b>{d.streak} day movement streak</b>
        {d.badges.length ? (
          d.badges.map((b) => (
            <div className="pill" key={b}>
              ✓ {b}
            </div>
          ))
        ) : (
          <p>Log your first meal or workout to earn a badge.</p>
        )}
      </section>
    </div>
  );
}
