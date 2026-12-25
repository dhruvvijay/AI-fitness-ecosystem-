import { useState, useEffect } from "react";
import { api, form, run, useData, notify } from "./api";
const clock = (n) => Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
export default function Training({ user }) {
  const moves = useData("exercises").data || [],
    plans = useData("workout-plans").data || [],
    history = useData("workouts/history").data || [];
  const [live, session] = useState<any>(),
    [sets, record] = useState<any[]>([]),
    [time, tick] = useState(0),
    [active, start] = useState(false),
    [location, choose] = useState(user.profile.location),
    [search, filter] = useState(""),
    [rest, count] = useState(0),
    [idx, index] = useState(0),
    [busy, wait] = useState(false);
  useEffect(() => {
    if (!active) return;
    let last = Date.now();
    const t = setInterval(() => {
      const elapsed = Math.max(0, Math.floor((Date.now() - last) / 1000));
      if (!elapsed) return;
      last += elapsed * 1000;
      tick((v) => Math.min(86400, v + elapsed));
      count((n) => Math.max(0, n - elapsed));
    }, 1000);
    return () => clearInterval(t);
  }, [active]);
  function timerKey(id) {
    return "workout." + user.id + "." + id;
  }
  useEffect(() => {
    if (!live) return;
    sessionStorage.setItem(
      timerKey(live.id),
      JSON.stringify({ time, rest, idx }),
    );
  }, [live, time, rest, idx]);
  const move = (id) => moves.find((m) => m.id === id);
  function begin(w, s = [] as any[]) {
    session(w);
    record(s);
    const previous = JSON.parse(sessionStorage.getItem(timerKey(w.id)) || "{}");
    tick(Math.max(w.seconds, previous.time || 0));
    start(true);
    index(previous.idx < w.routine.length ? previous.idx : 0);
    count(previous.rest || 0);
  }
  function launch(x) {
    wait(true);
    run(async () => begin(await api("workouts/start", x))).finally(() =>
      wait(false),
    );
  }
  function persist(next, done = false) {
    wait(true);
    run(
      async () => {
        await api(
          "workouts/" + live.id + (done ? "/complete" : ""),
          { sets: next, seconds: time },
          done ? "POST" : "PATCH",
        );
        record(next);
        if (done) {
          sessionStorage.removeItem(timerKey(live.id));
          session(null);
          start(false);
        } else count(60);
      },
      done ? "Workout complete" : "Set saved",
    ).finally(() => wait(false));
  }
  if (live) {
    let m = move(live.routine[idx]);
    return (
      <section className="panel stack">
        <h3>
          {live.name} · {clock(time)}
        </h3>
        <div className="row">
          <button className="btn outline" onClick={() => start(!active)}>
            {active ? "Pause" : "Resume"}
          </button>
          {rest > 0 && (
            <button className="link" onClick={() => count(0)}>
              Rest {rest}s · Skip
            </button>
          )}
        </div>
        <select value={idx} onChange={(e) => index(+e.target.value)}>
          {live.routine.map((id, i) => (
            <option key={i} value={i}>
              {move(id)?.name}
            </option>
          ))}
        </select>
        <p>{m?.details.instructions}</p>
        {m && !sets.some((s) => s.exercise_id === m.id) && (
          <details>
            <summary>Replace this exercise</summary>
            <select
              aria-label="Replacement exercise"
              disabled={busy}
              value=""
              onChange={(e) => {
                const new_id = +e.target.value;
                if (!new_id) return;
                wait(true);
                run(
                  async () =>
                    session(
                      await api("workouts/" + live.id + "/replace", {
                        old_id: m.id,
                        new_id,
                      }),
                    ),
                  "Exercise replaced",
                ).finally(() => wait(false));
              }}
            >
              <option value="">Choose an alternative</option>
              {moves
                .filter((o) => !live.routine.includes(o.id))
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} · {o.details.muscle} · {o.details.location}
                  </option>
                ))}
            </select>
          </details>
        )}

        <small>
          Exercise {idx + 1} of {live.routine.length} · Set{" "}
          {1 + sets.filter((s) => s.exercise_id === m.id).length}
        </small>
        <progress
          max={live.routine.length}
          value={new Set(sets.map((s) => s.exercise_id)).size}
        />
        <form
          className="stack"
          onSubmit={(e) => {
            const v = form(e);
            persist([...sets, { exercise_id: m.id, ...v }]);
          }}
        >
          <div className="pair">
            <label>
              Reps
              <input
                name="reps"
                type="number"
                min="1"
                required
                defaultValue="10"
              />
            </label>
            <label>
              Load (kg)
              <input
                name="kg"
                type="number"
                step=".1"
                min="0"
                defaultValue="0"
                required
              />
            </label>
          </div>
          <button disabled={busy} className="btn">
            Record set
          </button>
        </form>
        {sets.map((s, i) => (
          <small key={i}>
            {move(s.exercise_id)?.name} · {s.reps} reps · {s.kg} kg
          </small>
        ))}
        <div className="row">
          <button
            className="btn outline"
            onClick={() => index((idx + 1) % live.routine.length)}
          >
            Next exercise
          </button>
          <button
            disabled={busy || !sets.length}
            className="btn"
            onClick={() => persist(sets, true)}
          >
            Finish workout
          </button>
        </div>
        <button
          className="link"
          onClick={() => {
            if (confirm("Discard this session and its sets?"))
              run(async () => {
                await api("workouts/" + live.id, undefined, "DELETE");
                start(false);
                sessionStorage.removeItem(timerKey(live.id));
                session(null);
              });
          }}
        >
          Cancel workout
        </button>
        <small>
          Sets sync to your account. The timer pauses when you leave and resumes
          in this tab.
        </small>
      </section>
    );
  }
  return (
    <>
      <div className="grid2">
        <section className="panel stack">
          <h3>Workout planner</h3>
          <p>
            {user.profile.days} days per week · {user.profile.minutes} minutes ·{" "}
            {user.profile.level}
          </p>
          <div className="row">
            <select
              aria-label="Location"
              value={location}
              onChange={(e) => choose(e.target.value)}
            >
              <option>Home</option>
              <option>Gym</option>
            </select>
            <button
              className="btn"
              onClick={() =>
                run(
                  () => api("workout-plans/generate?location=" + location, {}),
                  "Routine ready",
                )
              }
            >
              Generate routine
            </button>
          </div>
          {user.ai && (
            <details>
              <summary>AI exercise selection</summary>
              <p>
                Send your training preferences, schedule and goal to Gemini to
                select exercises from this library.
              </p>
              <button
                className="link"
                onClick={() =>
                  run(
                    () =>
                      api(
                        "workout-plans/generate?ai=true&location=" + location,
                        {},
                      ),
                    "Routine ready",
                  )
                }
              >
                Generate with Gemini
              </button>
            </details>
          )}
          <small>
            Warm up and cool down. Use comfortable loads, rest when needed and
            stop if you feel pain.
          </small>
          {plans.map((p, i) => (
            <details key={p.id} open={!i}>
              <summary>
                {p.data.ai ? "AI · " : ""}
                {p.data.days[0].name.split(" •")[0]} · {p.data.sets} sets ×{" "}
                {p.data.reps} reps
              </summary>
              {p.data.days.map((day, j) => (
                <div key={day.name} className="line stack">
                  <b>{day.name}</b>
                  <details>
                    <summary>Edit exercises</summary>
                    {day.ids.map((id, k) => (
                      <select
                        key={k}
                        value={id}
                        onChange={(e) => {
                          const data = structuredClone(p.data);
                          data.days[j].ids[k] = +e.target.value;
                          run(
                            () => api("workout-plans/" + p.id, data, "PATCH"),
                            "Routine updated",
                          );
                        }}
                      >
                        {moves.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    ))}
                  </details>
                  <small>
                    {day.ids.map((id) => move(id)?.name).join(" · ")}
                  </small>
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() => launch(day)}
                  >
                    Start workout
                  </button>
                </div>
              ))}
              <button
                className="link"
                onClick={() =>
                  run(() => api("workout-plans/" + p.id, undefined, "DELETE"))
                }
              >
                Remove plan
              </button>
            </details>
          ))}
        </section>
        <section className="panel stack">
          <h3>Workout history</h3>
          {!history.length && (
            <p>Completed and paused sessions will appear here.</p>
          )}
          {history.map(({ workout: w, sets }) => (
            <details key={w.id}>
              <summary>
                {w.day} · {w.name} · {w.done ? "Complete" : "Paused"}
              </summary>
              <p>
                {clock(w.seconds)} · {w.kcal} estimated kcal · {sets.length}{" "}
                sets
              </p>
              {sets.map((s, i) => (
                <small key={i}>
                  {move(s.exercise_id)?.name} · {s.reps} reps · {s.kg} kg
                </small>
              ))}
              {!w.done && (
                <button className="link" onClick={() => begin(w, sets)}>
                  Resume session
                </button>
              )}
            </details>
          ))}
        </section>
      </div>
      <section className="panel stack">
        <h3>Exercise library</h3>
        <input
          placeholder="Filter by exercise, location or muscle"
          onChange={(e) => filter(e.target.value.toLowerCase())}
        />
        {moves
          .filter((m) =>
            [m.name, m.details.location, m.details.muscle]
              .join(" ")
              .toLowerCase()
              .includes(search),
          )
          .map((m) => (
            <div className="line" key={m.id}>
              <b>{m.name}</b> · {m.details.location} · {m.details.muscle}
              <p>{m.details.instructions}</p>
              <Videos id={m.id} />
              <div className="row">
                <a
                  className="link"
                  target="_blank"
                  rel="noreferrer"
                  href={
                    "https://www.youtube.com/results?search_query=" +
                    encodeURIComponent(
                      m.name + " proper form physical therapist",
                    )
                  }
                >
                  Find videos on YouTube ↗
                </a>
                <button
                  className="link"
                  disabled={busy}
                  onClick={() => launch({ name: m.name, ids: [m.id] })}
                >
                  Start exercise
                </button>
              </div>
            </div>
          ))}
      </section>
    </>
  );
}
function Videos({ id }) {
  const config = useData("config"),
    [open, set] = useState(false),
    videos = useData("videos/" + id, open);
  if (!config.data?.youtube) return null;
  return (
    <div>
      <button className="link" onClick={() => set(!open)}>
        Video results
      </button>
      {open && (
        <div className="stack">
          {videos.error?.message}
          {videos.data?.map((v) => (
            <a
              key={v.id}
              target="_blank"
              rel="noreferrer"
              href={
                "https://www.youtube.com/watch?v=" + encodeURIComponent(v.id)
              }
            >
              {v.title}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
