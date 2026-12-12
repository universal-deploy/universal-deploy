// Imported by serve.ts, so this module ships inside every built server: it must
// import nothing build-time.
import { resolve } from "node:path";

export interface StaticOptionsInput {
  /** Directory of the running server entry — what a relative hint resolves against. */
  entryDir: string;
  /** `__UD_STATIC__`: the entry-relative hint baked at build time, or `false`. */
  bakedStatic: string | false;
  /** The server entry's own `static`, which overrides the baked hint. */
  runtimeStatic: string | boolean | undefined;
  /** `__UD_ENCODINGS__`: the variant suffixes this build emitted, or `false`. */
  encodings: Record<string, string> | false;
  /** `__UD_IMMUTABLE__`: the output files marked as content-hashed. */
  immutableFiles?: string[];
}

export interface ResolvedStaticOptions {
  dir: string;
  encodings?: Record<string, string>;
  immutableFiles?: Set<string>;
}

/** Whether to serve static files, from where, and which build metadata applies to them. */
export function resolveStaticOptions(input: StaticOptionsInput): ResolvedStaticOptions | undefined {
  const { entryDir, bakedStatic, runtimeStatic, encodings, immutableFiles } = input;

  const dir = servedDir(entryDir, bakedStatic, runtimeStatic);
  if (dir === undefined) return undefined;

  if (!servesThisBuildsOutput(entryDir, bakedStatic, dir)) return { dir };
  return {
    dir,
    ...(encodings ? { encodings } : {}),
    ...(immutableFiles?.length ? { immutableFiles: new Set(immutableFiles) } : {}),
  };
}

/** Absolute directory to serve, or `undefined` when static serving is off. The server
 *  entry's own `static` overrides the hint baked at build time. */
function servedDir(entryDir: string, baked: string | false, runtime: string | boolean | undefined): string | undefined {
  const effective = runtime ?? baked;
  if (typeof effective !== "string") return undefined;
  return resolve(entryDir, effective);
}

/** Whether `dir` is the directory this build wrote, which precompression and the immutable list
 *  describe. Both sides resolve at runtime from `entryDir`, so a relocated build still compares equal. */
function servesThisBuildsOutput(entryDir: string, baked: string | false, dir: string): boolean {
  return typeof baked === "string" && dir === resolve(entryDir, baked);
}
