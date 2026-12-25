// @vitest-environment jsdom
import { it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Stats, Targets } from "./tracking";
afterEach(cleanup);
it("renders only supplied dashboard metrics and their goals", () => {
  const targets = { steps: 5000, kcal: 2300, water: 2000, protein: 120 };
  render(
    <MemoryRouter>
      <Stats
        user={{ targets }}
        d={{ values: { steps: 234, kcal: 205, water: 90, protein: 12 } }}
      />
    </MemoryRouter>,
  );
  expect(screen.getByText("234")).toBeTruthy();
  expect(screen.getAllByRole("progressbar").map((p: any) => p.max)).toEqual([
    5000, 2300, 2000, 120,
  ]);
});
it("explains the calculation and energy from fat", () => {
  render(<Targets t={{ fat: 55, factor: 1.2 }} />);
  expect(screen.getByText(/495 kcal/)).toBeTruthy();
  expect(screen.getByText(/Mifflin/)).toBeTruthy();
});
