import { test, expect } from "vitest";
import { createGeneration } from "./generation.ts";

test("only the latest generation is current", () => {
  const generation = createGeneration();
  const first = generation.next();
  expect(generation.isCurrent(first)).toBe(true);

  const second = generation.next();
  expect(generation.isCurrent(first)).toBe(false);
  expect(generation.isCurrent(second)).toBe(true);
});
