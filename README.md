# Anchar

Anchar is a cross-browser extension (Chrome/Chromium and Firefox) for
**capturing text selections on a web page, encoding them into a shareable URL,
and replaying them later as a guided presentation** — with no server, account,
or external storage involved. Everything needed to reproduce the highlights
lives in the URL fragment (`#...`).

## What it does

1. **Capture** — Select arbitrary passages on any HTTP/HTTPS page and store
   them in an ordered list. Multiple, non-consecutive selections are supported.
2. **Curate** — Reorder or remove captured passages in the side panel before
   sharing.
3. **Share** — Generate a single self-contained URL whose fragment encodes the
   whole selection sequence.
4. **Replay** — Open that URL on the same page and step through the passages one
   at a time as a presentation: a neutral intro slide (the untouched page), each
   captured passage highlighted in turn, and a neutral outro slide. Navigate with
   **Prev** / **Next**.

Because the URL fragment is never sent to a server, the entire highlight
sequence travels with the link itself.

> **Privacy note:** "no server" means the fragment is not transmitted in the
> HTTP request. It is **not** a confidentiality guarantee. The selected text is
> embedded in the URL in readable form, so anyone with the link can see it, and
> it may be retained by browser history, bookmarks, and browser sync. Do not
> capture passwords, tokens, or any private text you would not put in a plain
> shareable link.

## Requirements

- Node.js 22 or newer
- npm

## Getting started

Install dependencies:

```bash
npm install
```

Build both extension bundles (Chrome and Firefox):

```bash
make build      # or: npm run build
```

Run the unit and integration tests:

```bash
npm test
```

`make test` runs the **full** suite, including the Playwright end-to-end tests
(`npm run test:e2e`). See [Status](#status) for the current state of e2e.

Build artifacts are written to `dist/chrome/` and `dist/firefox/`.

## Loading the extension

### Chrome / Chromium

1. Run `npm run build:chrome`.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the `dist/chrome/` directory.

### Firefox

1. Run `npm run build:firefox`.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on** and select any file inside `dist/firefox/`
   (e.g. `manifest.json`).

## Usage

Default keyboard shortcuts (configurable in the browser):

| Action                     | Windows/Linux  | macOS         |
| -------------------------- | -------------- | ------------- |
| Capture current selection  | `Ctrl+Shift+H` | `Cmd+Shift+H` |
| Previous presentation step | `Alt+Up`       | `Cmd+Up`      |
| Next presentation step     | `Alt+Down`     | `Cmd+Down`    |

Open the side panel from the extension toolbar action to review, reorder, or
remove captured selections and to copy the shareable URL.

## Available commands

### Make targets

- `make build` — full extension build for Chrome and Firefox.
- `make test` — runs the full suite: Vitest (`test-unit`) **and** Playwright
  e2e (`test-e2e`). Use `make test-unit` for the fast unit/integration tests
  alone.

### npm scripts

- `npm run build` — builds both browser bundles.
- `npm run build:chrome` — builds the Chrome bundle.
- `npm run build:firefox` — builds the Firefox bundle.
- `npm test` — runs unit and integration tests with Vitest.
- `npm run test:watch` — runs Vitest in watch mode.
- `npm run test:coverage` — runs the test suite with coverage.
- `npm run test:e2e` — runs Playwright end-to-end tests.
- `npm run typecheck` — runs TypeScript type checking.
- `npm run lint` / `npm run lint:fix` — runs ESLint.
- `npm run format` / `npm run format:check` — formats / checks with Prettier.
- `npm run verify:firefox` — prints the manual Firefox verification checklist.
- `npm run verify:firefox:lint` — runs `web-ext lint` against the Firefox build.

## Project layout

- `src/` — extension source (background, content script, side panel, encoder,
  selection capture, replay, resolver, normalizer).
- `test/` — unit, integration, and end-to-end tests.
- `packaging/` — browser-specific manifest inputs.
- `dist/` — generated build artifacts.
- `specs/` — product and verification specs.
- `proposals/` — design proposals.

## Firefox verification

Firefox MV3 extension flows are verified manually. See
[MANUAL-FIREFOX-TEST.md](MANUAL-FIREFOX-TEST.md) or run:

```bash
npm run verify:firefox
```

## Status

Anchar is an early prototype (`v0.1.0`), optimized for validating interaction
design, fragment encoding, text-matching strategy, and replay behavior.

## Contributing

Issues and pull requests are welcome. Before opening a PR, please run:

```bash
npm run lint && npm run typecheck && npm test
```

## License

Released under the [MIT License](LICENSE).
