/*
 * Plan reminders and payment amounts (lib/billing.ts).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { daysBetween, isAmount, planReminder } from "../../lib/billing.ts";

describe("planReminder", () => {
  const today = "2026-12-14";
  it("says nothing for Starter or a plan with no end date", () => {
    assert.equal(planReminder("starter", "2026-12-15", today), null);
    assert.equal(planReminder("business", null, today), null);
  });
  it("reminds from 7 days before the last paid day until that day", () => {
    assert.equal(planReminder("business", "2026-12-22", today), null);
    assert.equal(planReminder("business", "2026-12-21", today), "ending");
    assert.equal(planReminder("plus", "2026-12-14", today), "ending");
  });
  it("says it ended for 30 days after, then stops", () => {
    assert.equal(planReminder("business", "2026-12-13", today), "ended");
    assert.equal(planReminder("business", "2026-11-14", today), "ended");
    assert.equal(planReminder("business", "2026-11-13", today), null);
  });
  it("counts days across months", () => {
    assert.equal(daysBetween("2026-12-30", "2027-01-02"), 3);
    assert.equal(daysBetween("2027-01-02", "2026-12-30"), -3);
  });
});

describe("isAmount", () => {
  it("takes positive amounts with up to 2 decimals", () => {
    for (const ok of ["20", "19.99", "1500000", " 5.5 "]) assert.ok(isAmount(ok), ok);
  });
  it("refuses empty, zero, negative, 3 decimals, words and huge amounts", () => {
    for (const bad of ["", "0", "-5", "1.234", "abc", "1e3", "1000000000"]) assert.ok(!isAmount(bad), bad);
  });
});
