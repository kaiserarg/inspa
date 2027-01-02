/**
 * What `@inspa/vite-plugin/transform` exports: the stamping transform, and the statement a stamped module ends with.
 *
 * They are apart because ./transform.ts must load without the overlay's built `dist/`: the demo app's vitest.config.ts
 * imports it with plain Node, where no alias applies, and the unit tests run on a clone that was never built.
 */
export * from "./transform.js";

/** The statement a dev module ends with: the text it was compiled from and its stamps' marks (#1586, #1754). The Next loader appends it too. */
export { pluginRevStatement } from "@inspa/overlay/runtime-source/plugin-revs";
