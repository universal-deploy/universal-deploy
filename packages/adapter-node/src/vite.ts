import { builtinModules, createRequire } from "node:module";
import { isAbsolute, relative, resolve } from "node:path";
import remapping from "@jridgewell/remapping";
import MagicString from "magic-string";
import {
  type BuildEnvironmentOptions,
  defaultClientConditions,
  defaultExternalConditions,
  defaultServerConditions,
  type Environment,
  normalizePath,
  type Plugin,
  type Rollup,
} from "vite";
import {
  collectRelativeFiles,
  encodingsMap,
  type PrecompressOptions,
  precompressDir,
  type ResolvedPrecompress,
  reconcileFiles,
  resolvePrecompress,
} from "./precompress.js";

// @ts-expect-error Bun global
const isBun = typeof Bun !== "undefined";
// @ts-expect-error Deno global
const isDeno = typeof Deno !== "undefined";
const re_udNode = /^virtual:ud:node-entry$/;

function findClientOutDir(env: Environment) {
  const envs = Object.values(env.getTopLevelConfig().environments);
  return envs.find((e) => e.consumer === "client")?.build.outDir;
}

/** Absolute path of the directory that will be served, or `undefined` when static
 *  serving is off. Always the **client** environment's directory, whichever environment
 *  is passed — `env` supplies only the shared top-level config and root. Vite leaves
 *  `build.outDir` and a configured path relative to `config.root`, so both are anchored
 *  to it rather than to `process.cwd()`. */
export function resolveStaticDir(env: Environment, configured: string | boolean | undefined): string | undefined {
  if (configured === false) return undefined;
  const path = typeof configured === "string" ? configured : findClientOutDir(env);
  if (path === undefined) return undefined;
  return resolve(env.config.root, path);
}

/** Compute the value baked into `__UD_STATIC__`. Absolute paths pass through —
 *  the user owns them. Otherwise we emit a path relative to the server entry so
 *  the artifact is portable across filesystems.
 *
 *  Derives from `resolveStaticDir` so the directory precompression walks and the
 *  directory the server resolves at runtime cannot diverge. */
export function resolveStaticHint(env: Environment, configured: string | boolean | undefined): string | false {
  if (typeof configured === "string" && isAbsolute(configured)) return normalizePath(configured);
  const abs = resolveStaticDir(env, configured);
  if (abs === undefined) return false;
  const serverOutDir = resolve(env.config.root, env.config.build.outDir);
  // POSIX-style embedded path so a Windows build runs on POSIX too.
  return normalizePath(relative(serverOutDir, abs)) || ".";
}

// Creates a server and listens for connections in Node/Deno/Bun
export function node(options?: {
  static?: string | boolean;
  importer?: string;
  /**
   * Emit `.br`/`.gz` variants of the served static assets at build time and serve
   * them instead of compressing on every request.
   *
   * @default false
   */
  precompress?: boolean | PrecompressOptions;
}): Plugin[] {
  const precompress = resolvePrecompress(options?.precompress);
  const clientImmutable = new Map<string, Set<string>>();
  const buildingClients = new WeakSet<Environment>();
  return [
    // Resolves virtual:ud:node-entry to its node runtime id
    {
      name: "ud:node:entry",
      apply: "build",
      // Share the client output metadata with the server build.
      sharedDuringBuild: true,

      buildStart() {
        // Rolldown calls buildStart for each output of the same Vite build.
        if (this.environment.config.consumer !== "client" || buildingClients.has(this.environment)) return;
        buildingClients.add(this.environment);
        clientImmutable.clear();
      },

      writeBundle({ dir }, bundle) {
        if (this.environment.config.consumer !== "client" || !dir) return;
        const outDir = resolve(dir);
        const files = clientImmutable.get(outDir) ?? new Set<string>();
        for (const file of immutableFiles(bundle, ["chunk", "asset"])) files.add(file);
        clientImmutable.set(outDir, files);
      },

      closeBundle() {
        if (this.environment.config.consumer === "client") buildingClients.delete(this.environment);
      },

      // `post`, so server assets other plugins emit in `generateBundle` are included.
      generateBundle: {
        order: "post",
        handler(_outputOptions, bundle) {
          if (this.environment.config.consumer !== "server") return;
          const dir = resolveStaticDir(this.environment, options?.static);
          // A server build before the client build has no file list yet.
          const clientFiles = dir ? clientImmutable.get(dir) : undefined;
          // Frameworks can copy server assets into the client directory under their emitted names.
          const metadata = JSON.stringify(clientFiles ? [...clientFiles, ...immutableFiles(bundle, ["asset"])] : []);
          for (const output of Object.values(bundle)) {
            if (output.type === "chunk" && output.code.includes("__UD_IMMUTABLE__")) {
              replaceImmutable(output, bundle, metadata);
            }
          }
        },
      },

      resolveId: {
        filter: {
          id: re_udNode,
        },
        async handler(id, importer) {
          let importerResolvedId: string | undefined;
          if (options?.importer) {
            const importerResolved = await this.resolve(options.importer);
            importerResolvedId = importerResolved?.id;
          }

          const resolved = await this.resolve("@universal-deploy/node/serve", importerResolvedId ?? importer);
          if (!resolved) {
            try {
              // Use node resolution to find a sub dependency
              const require = createRequire(import.meta.url);
              const entry = require.resolve("@universal-deploy/node/serve");

              return {
                id: entry,
              };
            } catch {
              throw new Error(`Cannot find server entry ${JSON.stringify(id)}`);
            }
          }

          return {
            id: resolved.id,
          };
        },
      },

      transform: {
        filter: {
          code: [/__UD_STATIC__/, /__UD_PROD__/, /__UD_ENCODINGS__/],
        },
        handler(code) {
          const s = new MagicString(code);
          s.replace(/__UD_STATIC__/g, JSON.stringify(resolveStaticHint(this.environment, options?.static)));
          s.replace(/__UD_PROD__/g, JSON.stringify(true));
          // Derived from the same resolved object that drives emission, so the suffixes
          // served and the suffixes written cannot disagree.
          s.replace(/__UD_ENCODINGS__/g, JSON.stringify(precompress ? encodingsMap(precompress) : false));
          if (s.hasChanged()) {
            return {
              code: s.toString(),
              map: s.generateMap({ hires: true }),
            };
          }
        },
      },
    },
    precompressPlugin(precompress, options?.static),
    // Bun and Deno conditions
    {
      name: "ud:node:node-like",
      configEnvironment(_name, config) {
        const defaultCondition = config.consumer === "client" ? defaultClientConditions : defaultServerConditions;
        const additionalCondition = isBun ? ["bun"] : isDeno ? ["deno"] : [];

        return {
          resolve: {
            conditions: [...additionalCondition, ...defaultCondition],
            externalConditions: [...additionalCondition, ...defaultExternalConditions],
          },
        };
      },
    },
    // Emit the node entry
    {
      name: "ud:node:emit",
      apply: "build",
      config: {
        order: "post",
        handler() {
          const buildEnvOptions: BuildEnvironmentOptions = {};
          if (this.meta.rolldownVersion) {
            buildEnvOptions.rolldownOptions = {
              input: {
                index: "virtual:ud:node-entry",
              },
              output: {
                // Avoids circular references when using dynamic imports
                codeSplitting: {
                  groups: [{ name: "srvx", test: /node_modules[\\/]srvx/ }],
                },
              },
            };
          } else {
            buildEnvOptions.rollupOptions = {
              input: {
                index: "virtual:ud:node-entry",
              },
              output: {
                manualChunks(id) {
                  if (/node_modules[\\/]srvx/.test(id)) {
                    return "srvx";
                  }

                  return null;
                },
              },
            };
          }

          return {
            environments: {
              ssr: {
                build: {
                  ...buildEnvOptions,
                },
                resolve: {
                  // Do not mark import("@universal-deploy/node/server") as external as it contains a virtual module
                  noExternal: ["@universal-deploy/node"],
                },
              },
            },
            resolve: {
              // Ensure that all native node modules start with `node:`, mostly for Deno compat
              alias: Object.fromEntries(
                builtinModules.filter((m) => !m.startsWith("node:")).map((m) => [m, `node:${m}`]),
              ),
            },
          };
        },
      },
    },
  ];
}

function replaceImmutable(output: Rollup.OutputChunk, bundle: Rollup.OutputBundle, metadata: string) {
  const s = new MagicString(output.code);
  s.replace(/__UD_IMMUTABLE__/g, () => metadata);
  output.code = s.toString();
  const map = output.map;
  if (!map) return;

  const editMap = { ...s.generateMap({ hires: true }), version: 3 as const };
  const updated = remapping([editMap, { ...map, version: 3 }], () => null);
  output.map = Object.assign(map, updated, { file: map.file });

  // The bundler adds the map asset or inline comment before generateBundle.
  const asset = output.sourcemapFileName ? bundle[output.sourcemapFileName] : undefined;
  if (asset?.type === "asset") asset.source = map.toString();
  else {
    const inlineMap = /^([\s\S]*\n\/\/# sourceMappingURL=)data:[^\r\n]+/;
    output.code = output.code.replace(inlineMap, (_match, prefix) => prefix + map.toUrl());
  }
}

// Rolldown exposes `immutable` starting in 1.4 (Vite 8.4.2).
function immutableFiles(bundle: Rollup.OutputBundle, types: ("chunk" | "asset")[]): string[] {
  return Object.values(bundle)
    .filter((output) => types.includes(output.type) && (output as { immutable?: boolean }).immutable === true)
    .map((output) => output.fileName);
}

/** Emits `.br`/`.gz` variants of the static assets at build time. `node()` includes it; add
 *  it alone when something other than this adapter serves the client directory. */
export function precompress(options?: boolean | PrecompressOptions): Plugin {
  return precompressPlugin(resolvePrecompress(options), undefined);
}

/** Emits `.br`/`.gz` variants for the given files outside a Vite build, e.g. pages a framework
 *  pre-renders after the build ran. */
export async function precompressFiles(
  files: string[],
  options?: boolean | PrecompressOptions,
): Promise<{ written: number }> {
  const resolved = resolvePrecompress(options);
  if (!resolved) return { written: 0 };
  return reconcileFiles(files, resolved);
}

// Emit precompressed variants beside the static assets, once they are on disk.
function precompressPlugin(
  precompress: ResolvedPrecompress | undefined,
  staticOption: string | boolean | undefined,
): Plugin {
  return {
    name: "ud:node:precompress",
    apply: "build",
    // No `applyToEnvironment`: runs at every environment's `closeBundle`, not just the
    // client's. A later environment may write more servable files (vike pre-renders HTML
    // inside the ssr environment) that nothing else would look at. A later pass still walks;
    // what it skips is re-encoding what an earlier pass already did.
    closeBundle: {
      // Runs after the default-order `closeBundle` hooks, so files they write are in the
      // walk. (`sequential` adds nothing: rolldown runs every hook sequentially already,
      // and deprecates the option.)
      order: "post",
      async handler() {
        if (!precompress) return;
        // The client's directory in every pass, including the ssr one — the walk targets
        // what is served, not what the current environment emitted.
        const dir = resolveStaticDir(this.environment, staticOption);
        if (dir === undefined) return;

        const { publicDir, build } = this.environment.config;
        // Pass-throughs are re-copied from source every build, so their variants are
        // the user's: neither emitted nor retired here.
        const passThrough = build.copyPublicDir && publicDir ? await collectRelativeFiles(publicDir) : undefined;

        const { written } = await precompressDir(dir, precompress, { passThrough });
        // A later environment's pass usually has nothing left to do; stay quiet then.
        if (written > 0) this.environment.logger.info(`precompressed ${written} variants`);
      },
    },
  };
}

export type { PrecompressEncoding, PrecompressOptions } from "./precompress.js";

export default node;
