import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { earlierTodayIndex } from "../lib/content.ts";

test("earlierTodayIndex separates older messages from new ones in the same chat", () => {
  const log = [
    { minute: 558 },
    { minute: 558 },
    { minute: 970 },
  ];
  assert.equal(earlierTodayIndex(log, 970, false), 2);
  assert.equal(earlierTodayIndex([{ minute: 558 }], 970, true), 1);
  assert.equal(earlierTodayIndex([{ minute: 558 }], 970, false), -1);
  assert.equal(earlierTodayIndex([{ minute: 970 }], 970, false), -1);
});

test("Phone.tsx renders Earlier today divider and per-message timestamps", () => {
  const src = readFileSync(new URL("../components/Phone.tsx", import.meta.url), "utf8");
  assert.ok(src.includes("Earlier today"), "Phone.tsx should render Earlier today divider");
  assert.ok(src.includes("clock(m.minute)"), "Phone.tsx should render m.minute per message");
});
