import { useState } from "react";
import { api, client, useData } from "./api";
function counts(o) {
  return (
    Object.entries(o)
      .map(([k, v]) => k + " " + v)
      .join(" · ") || "None"
  );
}
export function ImportJournal() {
  const [file, choose] = useState<File>(),
    [report, show] = useState<any>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  async function send(preview) {
    if (!file) return;
    wait(true);
    fail("");
    try {
      if (file.size > 4500000)
        throw Error("Select a journal smaller than 4.5 MB.");
      let data;
      try {
        data = JSON.parse(await file.text());
      } catch {
        throw Error("Choose a PulseFit journal JSON file.");
      }
      if (!data?.days)
        throw Error("Choose a device journal export, not an account export.");
      const result = await api("journal/import?preview=" + preview, data);
      show(result);
      if (!preview) await client.invalidateQueries();
    } catch (e: any) {
      fail(e.message);
      show(null);
    } finally {
      wait(false);
    }
  }
  return (
    <section className="panel stack">
      <h3>Import a device journal</h3>
      <p>
        In your offline app, open Settings and export your journal. Reviewing
        the file sends it to your account server. Entries are saved only after
        confirmation.
      </p>
      <small>
        Existing data wins. For each date, we skip any category already
        recorded, including meals or sets. Food totals are recalculated from the
        catalog. Your step goal stays unchanged.
      </small>
      <input
        aria-label="Journal backup"
        type="file"
        accept=".json,application/json"
        disabled={busy}
        onChange={(e) => {
          choose(e.target.files?.[0]);
          show(null);
          fail("");
        }}
      />
      <button
        className="btn outline"
        disabled={busy || !file}
        onClick={() => send(true)}
      >
        Review import
      </button>
      {error && <p role="alert">{error}</p>}
      {report && (
        <div role="status" className="stack">
          <b>{report.preview ? "Ready to add" : "Imported"}</b>
          <p>{counts(report.added)}</p>
          <small>Skipped · {counts(report.skipped)}</small>
          {report.preview && Object.keys(report.added).length > 0 && (
            <button className="btn" disabled={busy} onClick={() => send(false)}>
              Confirm import
            </button>
          )}
        </div>
      )}
    </section>
  );
}
export function Weekly() {
  const { data: d, error } = useData("progress/weekly");
  if (!d)
    return (
      <div className="panel">{error?.message || "Loading weekly totals…"}</div>
    );
  return (
    <section className="panel stack">
      <h3>Seven-day comparison</h3>
      <small>
        {d.current.start} – {d.current.end} compared with the preceding seven
        days. Totals reflect logged entries only.
      </small>
      <div className="bar">
        <b>Metric</b>
        <small>Latest / Previous</small>
      </div>
      {Object.entries({
        days: "Days logged",
        steps: "Steps",
        goals: "Step goal days",
        workouts: "Workouts",
        water: "Water (ml)",
        protein: "Protein (g)",
        kcal: "Food (kcal)",
      }).map(([key, name]) => (
        <div className="bar line" key={key}>
          <span>{name}</span>
          <span>
            <b>{d.current[key].toLocaleString()}</b> /{" "}
            {d.previous[key].toLocaleString()}
          </span>
        </div>
      ))}
      <small>
        Both periods use your current goal of {d.target.toLocaleString()} steps.
      </small>
    </section>
  );
}
