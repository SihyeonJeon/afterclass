/**
 * Minimal typings for the Skulpt 1.2.0 global. Skulpt ships no types and its
 * surface is large; only the members used by skulpt-wrapper.ts are listed, and
 * deliberately loose. The global is loaded by runner.html from
 * vendor/skulpt/skulpt.min.js and vendor/skulpt/skulpt-stdlib.js.
 */

interface SkulptSuspension {
  data: { type: string; [key: string]: unknown };
  optional?: boolean;
  resume(): unknown;
}

interface SkulptApi {
  configure(options: Record<string, unknown>): void;
  python2: Record<string, unknown>;
  python3: Record<string, unknown>;
  inBrowser?: boolean;
  builtinFiles?: { files: Record<string, string> };
  TurtleGraphics?: { target?: unknown; width?: number; height?: number; [key: string]: unknown };
  misceval: {
    asyncToPromise(
      suspendablefn: () => unknown,
      suspHandlers?: Record<string, (susp: SkulptSuspension) => unknown>,
    ): Promise<unknown>;
  };
  importMainWithBody(name: string, dumpJS: boolean, body: string, canSuspend: boolean): unknown;
  lastYield?: number;
  execStart?: number;
}

declare var Sk: SkulptApi | undefined;
