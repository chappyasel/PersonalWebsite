import { expect, it } from "vitest";

import { routineToc, stackCostLabel } from "./outline";
import type { Supplement } from "./types";

const supplement = (costPerDay: string): Supplement => ({
  name: "x",
  costPerDay,
  dosage: "",
  benefits: "",
});

it("totals a stack from the first number in each cost", () => {
  expect(stackCostLabel([supplement("$0.42"), supplement("~$1.10"), supplement("free")])).toBe(
    "$1.52/day total",
  );
});

it("lists the rail in page order, the supp-stacks essay once", () => {
  const toc = routineToc({
    rants: [
      { id: "caffeine", title: "Caffeine", icon: "☕", blocks: [] },
      { id: "supp-stacks", title: "Supp", icon: "💊", blocks: [] },
      { id: "new-one", title: "A New Essay", icon: "📝", blocks: [] },
    ],
  });
  expect(toc.map((item) => item.label)).toEqual([
    "Why So Early?",
    "Morning",
    "Evening",
    "Supp Stacks",
    "Caffeine",
    "A New Essay",
  ]);
});
