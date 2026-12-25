/// <reference types="node" />
// @vitest-environment jsdom
import { it, expect, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { useState } from "react";
import { SecureStorage } from "@aparajita/capacitor-secure-storage";
it("does not transfer until enabled, pauses on conflicts, downloads and clears separately", async () => {
  vi.stubEnv("VITE_JOURNAL_SYNC", "1");
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("confirm", () => true);
  const { useJournalSync } = await import("./journalSync");
  let data: any = { revision: "", log: null };
  const request = vi.fn(async (_url, opts) => {
    if (opts.body) {
      const body = JSON.parse(opts.body);
      data = { revision: "new", log: body.log };
    }
    return Response.json(data);
  });
  vi.stubGlobal("fetch", request);
  function UI() {
    const [log, load] = useState({ days: {}, goal: 8000 });
    return useJournalSync(log, load, "test").panel;
  }
  render(<UI />);
  await new Promise((r) => setTimeout(r, 600));
  expect(request).not.toHaveBeenCalled();
  const click = (s: RegExp) => fireEvent.click(screen.getByText(s));
  click(/Enable sync on/);
  await screen.findByText(/Synced at/);
  expect(data.log.goal).toBe(8000);
  click(/Turn off sync/);
  data = { revision: "other", log: { days: {}, goal: 9900 } };
  click(/Enable sync on/);
  await screen.findByText("Keep cloud copy");
  expect(data.log.goal).toBe(9900);
  click(/Keep cloud copy/);
  await screen.findByText(/Synced at/);
  expect(await SecureStorage.get("test")).toBe(JSON.stringify(data.log));
  click(/Delete cloud journal/);
  await screen.findByText(/Cloud journal cleared/);
  expect(data.log).toBeNull();
  expect(await SecureStorage.get("test")).toContain("9900");
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
