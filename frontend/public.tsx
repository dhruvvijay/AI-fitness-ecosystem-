import { native } from "./platform";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  ChevronDown,
  Menu,
  X,
  Sparkles,
  Play,
  Heart,
  Footprints,
  Dumbbell,
  ChartNoAxesCombined,
  ScanLine,
  Bot,
  Eye,
  EyeOff,
  Check,
  Activity,
  Salad,
  BrainCircuit,
} from "lucide-react";
import { motion } from "motion/react";
import { api, useData, form, client } from "./api";
export function Brand() {
  return (
    <Link className="brand" to="/">
      <img src="/logo.svg" alt="" />
      PulseFit
    </Link>
  );
}
const links = [
  ["Overview", "top"],
  ["Features", "features"],
  ["How it works", "how"],
  ["FAQ", "faq"],
];
export function Header() {
  const [open, toggle] = useState(false);
  return (
    <header id="top">
      <div className="wrap bar">
        <Brand />
        <nav className={open ? "show" : ""}>
          {links.map(([title, id]) => (
            <a key={id} href={"/#" + id} onClick={() => toggle(false)}>
              {title}
            </a>
          ))}
        </nav>
        <div className="row">
          <Link to="/login" className="login">
            Log in
          </Link>
          <Link to="/register" className="btn small">
            Get started <ArrowRight size={17} />
          </Link>
          <button
            aria-label="Menu"
            className="hamb"
            onClick={() => toggle(!open)}
          >
            {open ? <X /> : <Menu />}
          </button>
        </div>
      </div>
    </header>
  );
}
const features = [
  [
    Dumbbell,
    "Smart workouts",
    "Follow a routine built around your schedule, at home or in the gym.",
    "#175aff",
    "#e8efff",
  ],
  [
    Salad,
    "Nutrition tracking",
    "Scan a plate, check portions and track your daily macros.",
    "#079664",
    "#dcf8ec",
  ],
  [
    ChartNoAxesCombined,
    "Progress insights",
    "See how your daily movement and training add up over time.",
    "#8046ed",
    "#f0e8ff",
  ],
  [
    Sparkles,
    "AI fitness coach",
    "Ask questions about your goals and get guidance based on your logs.",
    "#f47720",
    "#fff0df",
  ],
] as const;
export function Landing() {
  return (
    <>
      <Header />
      <section className="hero">
        <div className="photo" />
        <div className="wrap scene">
          <motion.div
            className="copy"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
          >
            <span className="pill">
              <Sparkles size={16} fill="currentColor" /> AI-powered fitness
            </span>
            <h1>
              Your fitness,
              <br />
              <em>all in sync.</em>
            </h1>
            <p>
              Track workouts, nutrition, and daily activity with a personal AI
              coach that brings it all together.
            </p>
            <div className="row actions">
              <Link className="btn" to="/register">
                Get started free <ArrowRight size={20} />
              </Link>
              <a className="btn outline" href="#how">
                <Play size={17} fill="currentColor" />
                See how it works
              </a>
            </div>
          </motion.div>
          <div className="illustration" aria-label="Example activity readings">
            <div className="float heart">
              <div className="row">
                <i>
                  <Heart size={18} fill="currentColor" />
                </i>
                Heart rate
              </div>
              <strong>142</strong> <span>bpm</span>
              <svg viewBox="0 0 150 37" fill="none">
                <path
                  d="M1 24L12 24L17 19L22 26L27 24L34 24L40 6L46 34L52 17L58 24L68 24L74 20L78 24L88 24L94 2L101 33L107 16L112 24L123 24L128 19L133 24L149 24"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </svg>
            </div>
            <div className="float steps">
              <div className="ring">
                <Footprints size={27} />
              </div>
              <div>
                Daily steps
                <div>
                  <strong>8,432</strong>
                </div>
                <span>of 10,000 steps</span>
              </div>
            </div>
          </div>
        </div>
      </section>
      <section className="wrap features" id="features">
        <h2>
          Everything you need in <em>one place.</em>
        </h2>
        <div className="tiles">
          {features.map(([Icon, title, desc, color, background]) => (
            <article key={title}>
              <i style={{ color, background }}>
                <Icon size={25} />
              </i>
              <h3>{title}</h3>
              <p>{desc}</p>
            </article>
          ))}
        </div>
      </section>
      <section id="how">
        <div className="wrap features">
          <h2>How it works</h2>
          <div className="grid3">
            {["Set your goals", "Log your day", "See your progress"].map(
              (v, i) => (
                <div key={v}>
                  <em>0{i + 1}</em>
                  <h3>{v}</h3>
                  <p>
                    {
                      [
                        "Complete a short assessment for calorie, macro and activity targets.",
                        "Record daily steps, meals, water and each set of your workout.",
                        "Review your trends and adjust your routine as your goals change.",
                      ][i]
                    }
                  </p>
                </div>
              ),
            )}
          </div>
          <Link to="/register" className="btn">
            Create free account <ArrowRight />
          </Link>
        </div>
      </section>
      <section id="faq" className="wrap features">
        <h2>Frequently asked questions</h2>
        {[
          [
            "Can I use PulseFit without a watch?",
            "Yes. Enter daily step totals manually. Compatible Bluetooth heart rate monitors can also send readings in supported browsers.",
          ],
          [
            "How accurate is a food scan?",
            "A photo can miss oils, hidden ingredients and portion sizes. Check the proposed foods and serving weights before logging. AI features require a connected provider.",
          ],
          [
            "Can I export my data?",
            "Yes. Use Settings to download your account data or delete your account.",
          ],
        ].map(([q, a]) => (
          <details key={q}>
            <summary>
              {q}
              <ChevronDown />
            </summary>
            <p>{a}</p>
          </details>
        ))}
      </section>
      <footer className="wrap bar">
        <Brand />
        <div className="row" style={{ flexWrap: "wrap" }}>
          {import.meta.env.VITE_SOURCE_ARCHIVE === "1" && (
            <>
              <a href="/downloads.html" className="link">
                Mobile downloads
              </a>
              <a download href="/PulseFit.zip" className="link">
                Download source
              </a>
            </>
          )}
          {["About", "Privacy", "Terms"].map((t) => (
            <Link key={t} to={"/" + t.toLowerCase()}>
              {t}
            </Link>
          ))}
        </div>
      </footer>
    </>
  );
}
const titles = {
  register: "Create your account",
  login: "Welcome back",
  "forgot-password": "Reset your password",
  "reset-password": "Choose a password",
  "verify-email": "Verify your email",
  resend: "Request a new link",
  about: "About PulseFit",
  privacy: "Privacy policy",
  terms: "Terms of use",
};
export function Public({ page }) {
  const nav = useNavigate(),
    [busy, set] = useState(false),
    [error, fail] = useState(""),
    [msg, show] = useState(""),
    [visible, toggle] = useState(false),
    [pass, change] = useState("");
  const reg = page === "register",
    login = page === "login",
    reset = page === "reset-password",
    verify = page === "verify-email",
    config = useData("config");
  async function submit(e) {
    const values: any = form(e);
    values.terms = !!values.terms;
    values.remember = !!values.remember;
    values.token = location.hash.slice(1);
    set(true);
    fail("");
    try {
      const r = await api("auth/" + page, values);
      if (login) {
        client.clear();
        nav(
          sessionStorage.getItem("linkSpotify")
            ? "/connect-spotify"
            : "/dashboard",
        );
      } else show(r.message);
    } catch (e: any) {
      fail(e.message);
    } finally {
      set(false);
    }
  }
  const info = {
    about:
      "PulseFit brings nutrition, exercise and movement into one daily journal. It is designed for adults seeking general wellness guidance.",
    terms:
      "For adults only. Estimates and generated suggestions may be wrong. Check ingredients, exercise within your limits and seek professional advice for medical conditions. Stop if you feel pain or dizziness. Use your own account and respect third-party service terms.",
    privacy:
      "PulseFit stores your profile, activity, meals and conversations for tracking. When you choose AI features, food photos or wellness context and recent messages are sent to Gemini. Photos are processed in memory. Use Settings to export or delete your account. External providers may retain data under their own policies.",
  };
  return (
    <>
      <Header />
      <div className="auth">
        <form className="panel stack" onSubmit={submit}>
          <h2>{titles[page]}</h2>
          {page === "privacy" && (
            <a className="link" href="/privacypolicy.html">
              Health data and account deletion
            </a>
          )}
          {native && login && (
            <a href="/journal" className="link">
              Use the device journal offline
            </a>
          )}
          {config.data?.previewLogin && (login || reg) && !msg && (
            <small>
              Private preview · Use your registered email and password. Email
              delivery is off, so no verification link is needed here.
            </small>
          )}
          {info[page] ? (
            <p>{info[page]}</p>
          ) : msg ? (
            <>
              <p role="status">
                {config.data?.previewLogin && reg
                  ? "You can now log in with your registered email and password."
                  : msg}
              </p>
              {config.data?.local &&
                !verify &&
                !reset &&
                !(config.data.previewLogin && reg) && (
                  <small>
                    Development mode · Email is saved in the server outbox.
                  </small>
                )}
            </>
          ) : (
            <>
              {reg && (
                <>
                  <div className="pair">
                    <label>
                      First name
                      <input required name="first" />
                    </label>
                    <label>
                      Last name
                      <input required name="last" />
                    </label>
                  </div>
                  <label>
                    Phone (optional)
                    <input name="phone" type="tel" />
                  </label>
                </>
              )}
              {!verify && !reset && (
                <label>
                  Email
                  <input name="email" required type="email" />
                </label>
              )}
              {(login || reg || reset) && (
                <>
                  <label>
                    Password
                    <div className="pass">
                      <input
                        name="password"
                        type={visible ? "text" : "password"}
                        required
                        minLength={login ? 1 : 12}
                        onChange={(e) => change(e.target.value)}
                      />
                      <button
                        type="button"
                        aria-label="Show or hide password"
                        onClick={() => toggle(!visible)}
                      >
                        {visible ? <EyeOff /> : <Eye />}
                      </button>
                    </div>
                  </label>
                  {!login && (
                    <>
                      <small>
                        {pass.length >= 12 &&
                        /[^a-z]/i.test(pass) &&
                        new Set(pass).size >= 6
                          ? "✓ Good length and variety"
                          : "Use 12+ characters with numbers or symbols."}
                      </small>
                      <label>
                        Confirm password
                        <input
                          name="confirm"
                          required
                          type="password"
                          pattern={undefined}
                          onInput={(e) =>
                            e.currentTarget.setCustomValidity(
                              e.currentTarget.value === pass
                                ? ""
                                : "Passwords must match",
                            )
                          }
                        />
                      </label>
                    </>
                  )}
                </>
              )}
              {login && (
                <div className="bar">
                  <label>
                    <input type="checkbox" name="remember" /> Remember me
                  </label>
                  <Link to="/forgot-password">Forgot password?</Link>
                </div>
              )}
              {reg && (
                <label>
                  <input required type="checkbox" name="terms" /> I agree to the{" "}
                  <Link to="/terms" target="_blank">
                    Terms
                  </Link>{" "}
                  and{" "}
                  <Link target="_blank" to="/privacy">
                    Privacy Policy
                  </Link>
                </label>
              )}
              {error && <div role="alert">{error}</div>}
              <button className="btn" disabled={busy}>
                {busy
                  ? "Please wait…"
                  : login
                    ? "Log in"
                    : reg
                      ? "Create account"
                      : verify
                        ? "Verify email"
                        : reset
                          ? "Save password"
                          : "Send link"}
                <ArrowRight size={18} />
              </button>
              {config.data?.google && (login || reg) && (
                <a className="btn outline" href="/api/v1/auth/google/start">
                  Continue with Google
                </a>
              )}
            </>
          )}
          {config.data?.guest && (login || reg) && (
            <>
              <button
                type="button"
                className="link"
                onClick={async () => {
                  try {
                    await api("auth/guest", {});
                    client.clear();
                    nav(
                      sessionStorage.getItem("linkSpotify")
                        ? "/connect-spotify"
                        : "/dashboard",
                    );
                  } catch (e: any) {
                    fail(e.message);
                  }
                }}
              >
                Explore a development guest account
              </button>
              <small>
                Test data only. Access ends at logout. Delete guest records
                under Settings before leaving.
              </small>
            </>
          )}
          {login ? (
            <>
              <Link to="/register">Create an account</Link>
              {!config.data?.previewLogin && (
                <Link to="/resend">Resend verification email</Link>
              )}
            </>
          ) : (
            <Link to="/login">Go to login</Link>
          )}
        </form>
      </div>
    </>
  );
}
