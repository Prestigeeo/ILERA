import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, expect } from "vitest";
import { toHaveNoViolations } from "jest-axe";
import { transferableAbortController } from "node:util";

// Node fetch/MSW require Node's AbortSignal; jsdom supplies a different realm's class.
const nodeAbort = transferableAbortController();
globalThis.AbortController = nodeAbort.constructor as typeof AbortController;
globalThis.AbortSignal = nodeAbort.signal.constructor as typeof AbortSignal;

expect.extend(toHaveNoViolations);

afterEach(() => {
  cleanup();
});
