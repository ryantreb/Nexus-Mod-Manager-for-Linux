import { expect, it } from "vitest";
import { fileBudgetWarning } from "./fileBudget";
it("qualifies a launcher estimate and distinguishes an unknown limit", () => {
  expect(fileBudgetWarning(1200, { soft: 1024, source: "Steam", pid: "1" })).toContain("inherit");
  expect(fileBudgetWarning(1200)).toContain("could not be measured");
  expect(fileBudgetWarning(20, { soft: 1024, source: "BG3", pid: "2" })).toBeUndefined();
  expect(fileBudgetWarning(1200, { soft: Infinity, source: "BG3", pid: "2" })).toBeUndefined();
});
