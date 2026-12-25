import { native, takeMealPhoto } from "./platform";
import { useState, useEffect } from "react";
import { api, run, useData, notify } from "./api";
import { Camera, Search } from "lucide-react";
import { Stats } from "./tracking";
const sum = (items, k) =>
  items.some((a) => a.base[k] == null)
    ? "Unknown"
    : Math.round(
        items.reduce((s, a) => s + (a.base[k] * a.grams) / 100, 0) * 10,
      ) / 10;
function Totals({ items }) {
  return (
    <details>
      <summary>
        {sum(items, "kcal")} kcal · {sum(items, "protein")} g protein
      </summary>
      {[
        "carbs",
        "fat",
        "fiber",
        "sugar",
        "saturated fat",
        "cholesterol mg",
        "calcium mg",
        "iron mg",
        "magnesium mg",
        "phosphorus mg",
        "potassium mg",
        "sodium mg",
        "zinc mg",
        "vitamin A µg",
        "vitamin C mg",
        "vitamin E mg",
        "vitamin D µg",
        "vitamin K µg",
        "B1 mg",
        "B2 mg",
        "B3 mg",
        "B6 mg",
        "B12 µg",
        "folate µg",
      ].map((k) => (
        <small key={k}>
          {k} · {sum(items, k)}{" "}
          {k.includes("mg") || k.includes("µg") ? "" : "g"}
        </small>
      ))}
    </details>
  );
}
export default function Food({ user, d }) {
  const [tab, view] = useState("Diary"),
    [q, search] = useState(""),
    [query, go] = useState(""),
    [items, set] = useState<any[]>([]),
    [name, title] = useState("Breakfast"),
    [day, date] = useState(user.today),
    [id, edit] = useState(0),
    [scan, show] = useState<any>(),
    [busy, wait] = useState(false),
    [grams, portion] = useState(100),
    [recipe, custom] = useState<any>();
  const diary = useData("nutrition/history"),
    foods = useData("foods/search?q=" + encodeURIComponent(query), !!query),
    plans = useData("meal-plans"),
    scans = useData("food-scans/history");
  function open(m?: any) {
    custom(null);
    set(m?.items || []);
    title(m?.name || "Breakfast");
    edit(m?.id || 0);
    date(typeof m?.day === "string" ? m.day : user.today);
    show(null);
    search("");
    go("");
    view("Log meal");
    window.scrollTo(0, 0);
  }
  async function analyze(file) {
    if (
      !file ||
      !confirm(
        "Send this photo to Gemini for food analysis? Only include the meal. Review all suggested portions before saving.",
      )
    )
      return;
    wait(true);
    const body = new FormData();
    body.append("file", file);
    await run(async () => {
      const r = await api("food-scans/analyze", body);
      open();
      show(r);
    });
    wait(false);
  }
  const v = d.values;
  return (
    <>
      <Stats user={user} d={d} />
      <p>
        {v.remaining} kcal remaining · {v.burned} workout kcal burned ·{" "}
        {user.targets.maintenance} kcal maintenance · {v.balance} kcal intake
        minus maintenance. Activity is already included in your target.
      </p>
      <div className="row">
        {["Diary", "Log meal", "AI scanner", "Meal plans"].map((t) => (
          <button
            className={"btn " + (tab === t ? "" : "outline")}
            onClick={() => (t === "Log meal" ? open() : view(t))}
            key={t}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "Diary" && (
        <section className="panel">
          <h3>Food diary</h3>
          {diary.data?.length ? (
            diary.data.map((m) => (
              <div className="line stack" key={m.id}>
                <div className="bar">
                  <b>
                    {m.day} · {m.name}
                  </b>
                  <div className="row">
                    <button className="link" onClick={() => open(m)}>
                      Edit
                    </button>
                    <button
                      className="link"
                      onClick={() =>
                        run(() => api("meals/" + m.id, undefined, "DELETE"))
                      }
                    >
                      Delete
                    </button>
                  </div>
                </div>
                {m.items.map((a, i) => (
                  <small key={i}>
                    {a.name} · {a.grams} g
                  </small>
                ))}
                <Totals items={m.items} />
              </div>
            ))
          ) : (
            <p>
              {diary.isLoading
                ? "Loading…"
                : "Your first meal will appear here."}
            </p>
          )}
        </section>
      )}
      {tab === "AI scanner" && (
        <section className="panel stack">
          <h3>Food scanner</h3>
          <p>
            {user.ai
              ? "Choosing a photo sends it to Gemini. Estimates can miss oils, hidden ingredients and portion sizes. Check each food and weight."
              : "Gemini is not configured. You can still search USDA foods under Log meal."}
          </p>
          {native && user.ai && (
            <button
              className="btn"
              disabled={busy}
              onClick={() => run(async () => analyze(await takeMealPhoto()))}
            >
              <Camera />
              Take a photo
            </button>
          )}
          <label className="btn outline">
            <Camera />
            {busy
              ? "Analyzing…"
              : native
                ? "Choose from photos"
                : "Choose or take a photo"}
            <input
              hidden
              type="file"
              style={{ display: "none" }}
              accept="image/jpeg,image/webp,image/png"
              disabled={!user.ai || busy}
              onChange={(e) => analyze(e.target.files?.[0])}
            />
          </label>
          {scans.data?.map((r) => (
            <div className="bar line" key={r.id}>
              {r.data.items.map((a) => a.food).join(", ")}
              {r.data.confirmed ? (
                "Logged"
              ) : (
                <button
                  className="link"
                  onClick={() => {
                    open();
                    show(r);
                  }}
                >
                  Review
                </button>
              )}
            </div>
          ))}
        </section>
      )}
      {tab === "Log meal" && (
        <div className="grid2">
          <section className="panel stack">
            <h3>Find a food</h3>
            {scan?.data.items.map((a, i) => (
              <div className="line" key={i}>
                <b>
                  {a.food} · about {a.grams} g
                </b>
                <p>{a.uncertainty}</p>
                <button
                  className="link"
                  onClick={() => {
                    search(a.food);
                    go(a.food);
                    portion(a.grams);
                  }}
                >
                  Check USDA matches
                </button>
              </div>
            ))}
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                go(q.trim());
              }}
            >
              <input
                required
                placeholder="Search USDA foods"
                value={q}
                onChange={(e) => search(e.target.value)}
              />
              <button aria-label="Search" className="btn">
                <Search />
              </button>
            </form>
            <small>USDA SR Legacy · per 100 g · # indicates FDC ID</small>
            <div className="choices">
              {foods.isLoading
                ? "Searching…"
                : foods.data?.length === 0
                  ? "No matches. Try a shorter name."
                  : foods.data?.map((f) => (
                      <button
                        key={f.id}
                        onClick={() => {
                          set([
                            ...items,
                            {
                              food_id: f.id,
                              name: f.name,
                              base: f.nutrients,
                              grams,
                            },
                          ]);
                          portion(100);
                        }}
                      >
                        {f.name}
                        <small>
                          {f.nutrients.kcal} kcal · Add {grams} g
                        </small>
                      </button>
                    ))}
            </div>
          </section>
          <form
            className="panel stack"
            onSubmit={(e) => {
              e.preventDefault();
              wait(true);
              run(async () => {
                await api(
                  id
                    ? "meals/" + id
                    : scan
                      ? "food-scans/" + scan.id + "/confirm"
                      : "meals",
                  {
                    name,
                    day,
                    items: items.map(({ food_id, grams }) => ({
                      food_id,
                      grams,
                    })),
                  },
                  id ? "PATCH" : "POST",
                );
                view("Diary");
              }, "Meal saved").finally(() => wait(false));
            }}
          >
            <h3>{id ? "Edit" : "Review"} meal</h3>
            <div className="pair">
              <input
                required
                aria-label="Meal"
                value={name}
                onChange={(e) => title(e.target.value)}
              />
              <input
                type="date"
                required
                value={day}
                max={user.today}
                onChange={(e) => date(e.target.value)}
              />
            </div>
            {items.length ? (
              <>
                {items.map((a, i) => (
                  <div key={i} className="line">
                    {a.name}
                    <div className="row">
                      <input
                        aria-label="Grams"
                        type="number"
                        step="0.1"
                        required
                        min=".1"
                        max="5000"
                        value={a.grams}
                        onChange={(e) =>
                          set(
                            items.map((b, j) =>
                              i === j ? { ...b, grams: e.target.value } : b,
                            ),
                          )
                        }
                      />{" "}
                      g
                      <button
                        type="button"
                        className="link"
                        onClick={() => set(items.filter((_, j) => i !== j))}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
                <Totals items={items} />
                <button className="btn" disabled={busy}>
                  Confirm meal
                </button>
                {recipe && (
                  <button
                    type="button"
                    className="btn outline"
                    onClick={() =>
                      run(async () => {
                        await api(
                          "meal-plans/" + recipe.id,
                          { index: recipe.index, meal: { name, items } },
                          "PATCH",
                        );
                        view("Meal plans");
                      }, "Recipe updated")
                    }
                  >
                    Update plan without logging
                  </button>
                )}
              </>
            ) : (
              <p>
                Select foods from search to check portions and nutrients here.
              </p>
            )}
          </form>
        </div>
      )}
      {tab === "Meal plans" && (
        <section className="panel stack">
          <h3>Meals & recipes</h3>
          <p>
            Rule-based portions match your energy target and diet. Check
            ingredients and exclusions before preparing. Weights refer to the
            listed food state.
          </p>
          <div className="row">
            {[1, 7].map((n) => (
              <button
                className="btn"
                key={n}
                onClick={() =>
                  run(
                    () => api("meal-plans/generate?days=" + n, {}),
                    "Plan created",
                  )
                }
              >
                Plan {n === 1 ? "today" : "a week"}
              </button>
            ))}
          </div>
          {user.ai && (
            <details>
              <summary>AI food selection</summary>
              <p>
                Send diet, exclusions, goals, budget, cuisine and daily targets
                to Gemini to choose fruit and lunch proteins for the week.
              </p>
              <button
                className="link"
                onClick={() =>
                  run(
                    () => api("meal-plans/generate?days=7&ai=true", {}),
                    "Plan created",
                  )
                }
              >
                Generate with Gemini
              </button>
            </details>
          )}
          {plans.data?.map((r, i) => (
            <details key={r.id} open={i === 0}>
              <summary>
                {r.data.ai ? "AI · " : ""}
                {r.data.menu.at(-1).day} day plan · {r.created.slice(0, 10)}
              </summary>
              <details>
                <summary>Shopping list by prepared weight</summary>
                {Array.from(
                  new Set<string>(
                    r.data.menu.flatMap((m) => m.items.map((a) => a.name)),
                  ),
                ).map((name) => (
                  <small key={name}>
                    {name} ·{" "}
                    {r.data.menu
                      .flatMap((m) => m.items)
                      .reduce(
                        (s, a) => s + (a.name === name ? Number(a.grams) : 0),
                        0,
                      )}{" "}
                    g
                  </small>
                ))}
              </details>
              {r.data.menu.map((m, j) => (
                <div className="line stack" key={j}>
                  <b>
                    Day {m.day} · {m.name}
                  </b>
                  {m.items.map((a) => (
                    <small key={a.food_id}>
                      {a.grams} g {a.name}
                    </small>
                  ))}
                  <p>{m.instructions}</p>
                  <Totals items={m.items} />
                  <button
                    className="link"
                    onClick={() => {
                      open(m);
                      custom({ id: r.id, index: j });
                    }}
                  >
                    Customize and log
                  </button>
                </div>
              ))}
              <button
                onClick={() =>
                  run(() => api("meal-plans/" + r.id, undefined, "DELETE"))
                }
              >
                Remove plan
              </button>
            </details>
          ))}
        </section>
      )}
    </>
  );
}
