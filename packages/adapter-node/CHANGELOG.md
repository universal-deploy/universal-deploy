# @universal-deploy/node

## 0.1.16

### Patch Changes

- 849346d: Serve build files marked as content-hashed with `Cache-Control: max-age=31536000, immutable`.

## 0.1.15

### Patch Changes

- dc0c911: The server stops accepting requests as soon as it fails to start, instead of serving them until it exits.
- 511ccaf: The server exits with code 1 when it fails to start, also when the app listens for `uncaughtException` or `unhandledRejection`.

## 0.1.14

### Patch Changes

- 1e409a0: `@universal-deploy/node` runs on `srvx` 1 (from 0.12).

## 0.1.13

### Patch Changes

- f9de08a: Set `NODE_ENV` before loading the user server entry.
- Updated dependencies [f5c5505]
  - @universal-deploy/store@0.3.0

## 0.1.12

### Patch Changes

- 014752d: feat(node): export `precompress()` to emit `.br`/`.gz` variants without the node adapter
- 3d5d3de: feat(node): export `precompressFiles()` to emit `.br`/`.gz` variants for files written after the build

## 0.1.11

### Patch Changes

- bcd3e65: feat(node): opt-in build-time precompression of static assets (`node({ precompress: true })`)

## 0.1.10

### Patch Changes

- 0eb9334: fix root-anchor static-directory resolution
- ff1f103: update srvx to ^0.12
- 97e4393: fix: upgrade dependencies
- Updated dependencies [97e4393]
  - @universal-deploy/store@0.2.2

## 0.1.9

### Patch Changes

- c95dc6f: fix(node): support srvx's renamed static middleware (works with srvx 0.11 and 0.12)

## 0.1.8

### Patch Changes

- 2096707: fix: **UD_STATIC** should be the default

## 0.1.7

### Patch Changes

- 5a6325f: fix(node): resolve static dir at runtime so built artifacts are portable

## 0.1.6

### Patch Changes

- b292826: use magic-string for transformation

## 0.1.5

### Patch Changes

- cba997f: fix: NODE_ENV was not correctly replaced

## 0.1.4

### Patch Changes

- b96ff1f: feat: onReady and onCreate hooks
- Updated dependencies [b96ff1f]
  - @universal-deploy/store@0.2.1

## 0.1.3

### Patch Changes

- 8fc901f: feat: onReady and onCreate hooks
- a59afa8: feat: @universal-deploy/vite package
- Updated dependencies [8fc901f]
- Updated dependencies [a59afa8]
  - @universal-deploy/store@0.2.0

## 0.1.2

### Patch Changes

- 00aa5fc: fix: upgrade dependencies
- Updated dependencies [00aa5fc]
  - @universal-deploy/store@0.1.4

## 0.1.1

### Patch Changes

- 803232d: fix: avoid circular references while importing srvx
- 803232d: feat: new option to override the importer while resolving virtual:ud:node-entry

## 0.1.0

### Minor Changes

- 901b774: Add helpers to interact with the global store

### Patch Changes

- Updated dependencies [901b774]
  - @universal-deploy/store@0.1.0

## 0.0.3

### Patch Changes

- e2a982e: feat(node): Node plugin now accepts static option

## 0.0.2

### Patch Changes

- Updated dependencies [f48788e]
  - @universal-deploy/store@0.0.7
