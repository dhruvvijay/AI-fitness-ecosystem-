import { useEffect, useRef, useState } from "react";
import {
  SecureStorage,
  KeychainAccess,
} from "@aparajita/capacitor-secure-storage";
import type { Log } from "./device";
export const hosted = import.meta.env.VITE_JOURNAL_SYNC === "1";
const pref = "pulse.sync.v1";
type Snapshot = { revision: string; log: Log | null };
async function api(signal: AbortSignal, body?: Snapshot) {
  const r = await fetch("/api/journal", {
    method: body ? "POST" : "GET",
    signal,
    cache: "no-store",
    redirect: "error",
    headers: { "X-PulseFit": "1", "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw Error(String(r.status));
  const value = await r.json();
  if (typeof value.revision !== "string" || (!body && value.log === undefined))
    throw Error();
  return value as Snapshot;
}
async function fingerprint(log: Log) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(log)),
  );
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}
export function useJournalSync(
  log: Log | undefined,
  load: (l: Log) => void,
  key: string,
) {
  const [enabled, enable] = useState(() => {
    try {
      return hosted && !!localStorage.getItem(pref);
    } catch {
      return false;
    }
  });
  const [message, say] = useState(
    enabled ? "Checking for updates…" : "Sync is off",
  );
  const [conflict, review] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const task = useRef<AbortController | null>(null);
  const latest = useRef(log);
  latest.current = log;
  function stop() {
    task.current?.abort();
    task.current = null;
    setBusy(false);
    localStorage.removeItem(pref);
    enable(false);
    review(null);
    say("Sync is off");
  }
  async function sync(mode: "check" | "device" | "cloud" | "erase" = "check") {
    if (!log || task.current) return;
    const ctl = new AbortController();
    task.current = ctl;
    setBusy(true);
    const savedPref = localStorage.getItem(pref);
    const current = async () => {
      const raw = await SecureStorage.get(key);
      if (localStorage.getItem(pref) !== savedPref) throw Error("changed");
      if (ctl.signal.aborted || latest.current !== log) throw Error("changed");
      if (
        raw !== JSON.stringify(log) &&
        !(raw == null && !Object.keys(log.days).length && log.goal === 8000)
      )
        throw Error("tab");
    };
    try {
      const saved = savedPref;
      if (!saved && mode === "check") return;
      const base = JSON.parse(saved || "{}");
      const remote = await api(ctl.signal);
      if (mode === "erase") {
        if (remote.log)
          await api(ctl.signal, { revision: remote.revision, log: null });
        if (!ctl.signal.aborted) say("Cloud journal cleared. Sync is off.");
        return;
      }
      await current();
      const hash = await fingerprint(log);
      const same = JSON.stringify(remote.log) === JSON.stringify(log);
      const changed = base.revision !== remote.revision;
      if (
        (mode !== "check" && remote.revision !== conflict?.revision) ||
        (mode === "check" &&
          !same &&
          changed &&
          (base.hash !== hash || !remote.log) &&
          !(base.revision === undefined && !remote.revision && !remote.log))
      ) {
        review(remote);
        say(
          remote.log
            ? "Choose a copy in Settings"
            : "Cloud copy missing. Sync paused.",
        );
        return;
      }
      let revision = remote.revision,
        digest = hash;
      await current();
      if (!same) {
        if (mode === "cloud" || (mode === "check" && changed && remote.log)) {
          if (!remote.log) throw Error();
          digest = await fingerprint(remote.log);
          await current();
          await SecureStorage.set(
            key,
            JSON.stringify(remote.log),
            false,
            false,
            KeychainAccess.whenUnlockedThisDeviceOnly,
          );
          load(remote.log);
        } else {
          revision = (await api(ctl.signal, { revision, log })).revision;
        }
      }
      if (ctl.signal.aborted || localStorage.getItem(pref) !== saved) return;
      localStorage.setItem(pref, JSON.stringify({ revision, hash: digest }));
      review(null);
      say(
        "Synced at " +
          new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
      );
    } catch (e) {
      if (ctl.signal.aborted) return;
      const code = (e as Error).message;
      say(
        code === "413"
          ? "Journal exceeds the cloud limit of 1.75 MB. Export a backup."
          : code === "tab"
            ? "Journal changed in another tab. Reload to continue."
            : code === "409" || code === "changed"
              ? "Journal changed. Check again."
              : mode === "erase"
                ? "Deletion unconfirmed. Reconnect and retry."
                : "Sync pending. Check your connection and sign-in.",
      );
    } finally {
      if (task.current === ctl) {
        task.current = null;
        setBusy(false);
      }
    }
  }
  useEffect(() => {
    if (!hosted) return;
    const changed = (e: StorageEvent) => {
      if (e.key === pref || !e.key) {
        const on = !!localStorage.getItem(pref);
        enable(on);
        review(null);
        if (!on) {
          task.current?.abort();
          say("Sync is off");
        }
      }
    };
    window.addEventListener("storage", changed);
    return () => {
      task.current?.abort();
      window.removeEventListener("storage", changed);
    };
  }, []);
  useEffect(() => {
    if (!enabled || !log || conflict) return;
    const check = () => {
      if (!document.hidden) void sync();
    };
    const timer = setTimeout(check, 500),
      repeat = setInterval(check, 30000);
    window.addEventListener("online", check);
    window.addEventListener("focus", check);
    return () => {
      clearTimeout(timer);
      clearInterval(repeat);
      window.removeEventListener("online", check);
      window.removeEventListener("focus", check);
    };
  }, [enabled, log, conflict]);
  const count = (l: Log) => Object.keys(l.days).length;
  return {
    stop,
    message,
    panel: (
      <section className="panel stack">
        <h3>Private cloud sync</h3>
        <p>
          Sync your entire journal, including weight, meals and workouts, to
          this private site under your signed-in account. Enable it separately
          in each browser. Changes sync while the journal is open. Cloud data is
          not end-to-end encrypted.
        </p>
        <strong role="status">{message}</strong>
        {conflict && log && (
          <>
            <p>
              This device has {count(log)} days.{" "}
              {conflict.log
                ? "The cloud has " + count(conflict.log) + " days."
                : "There is no cloud journal."}{" "}
              Choosing a copy replaces the other one. Export your device journal
              below first if you need a backup.
            </p>
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                if (
                  confirm(
                    "Upload this device journal and replace the cloud copy?",
                  )
                )
                  void sync("device");
              }}
            >
              Keep device copy
            </button>
            {conflict.log && (
              <button
                className="btn outline"
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      "Replace all entries on this device with the cloud journal?",
                    )
                  )
                    void sync("cloud");
                }}
              >
                Keep cloud copy
              </button>
            )}
          </>
        )}
        {!enabled ? (
          <button
            className="btn"
            disabled={busy}
            onClick={() => {
              localStorage.setItem(pref, "{}");
              enable(true);
              say("Checking for updates…");
            }}
          >
            Enable sync on this device
          </button>
        ) : (
          <>
            {!conflict && (
              <button disabled={busy} className="btn" onClick={() => sync()}>
                {busy ? "Checking…" : "Sync now"}
              </button>
            )}
            <button className="btn outline" onClick={stop}>
              Turn off sync on this device
            </button>
          </>
        )}
        <small>
          Turning off sync keeps both copies. Deleting the cloud journal keeps
          local entries on your devices.
        </small>
        <button
          disabled={busy}
          onClick={() => {
            if (
              confirm(
                "Delete your cloud journal and turn off sync here? Local entries will remain.",
              )
            ) {
              stop();
              void sync("erase");
            }
          }}
        >
          Delete cloud journal
        </button>
      </section>
    ),
  };
}
