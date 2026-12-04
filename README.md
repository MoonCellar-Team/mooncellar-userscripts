<p align="center">
  <img src="brand/logo-full.png" alt="MoonCellar" width="260" />
</p>

# MoonCellar userscripts

A small TypeScript monorepo of [Tampermonkey](https://www.tampermonkey.net/) /
[Violentmonkey](https://violentmonkey.github.io/) userscripts by the MoonCellar
team: every script lives in its own folder, the build is shared, and each script
is shipped as a single `dist/<name>.user.js` file.

```
scripts/<name>/     script sources in TypeScript (src, test, tools, docs, README)
build.mjs           builds every script into dist/ with tsup (runs tools/pregenerate.ts hooks first)
tools/              unit-test and e2e runners for all scripts
dist/               built userscripts (not tracked in git)
```

## Scripts

| Folder | Name in the manager | What it does |
|---|---|---|
| [`scripts/wna-next`](scripts/wna-next/README.md) | WNA-Next | Trakt Watch Now Alternative - Next: a button on a Trakt episode/movie card that searches Jackett, TorrServer or a site from the built-in directory; the repository contains legal sources only, the directory of streaming/DDL/torrent sites is pulled from fmhy.net at build time |

## Commands

Run from the repository root.

```bash
pnpm install     # once
pnpm build       # build every script into dist/ (tsup)
pnpm dev         # watch-build every script
pnpm typecheck   # tsc without emit, strict
pnpm test        # unit tests for every script
pnpm test:e2e    # build + e2e in headless Chrome
pnpm check       # build + types + unit + e2e — run before committing
```

Sources are TypeScript (`strict`) and never need a separate build step to run:
tests go through `node --test` (Node 22.18+ strips types on its own) and the
bundle is produced by `tsup`. Imports inside `src` are written with an explicit
`.ts` extension — that is how both Node and tsup resolve them.

Adding a script: create a `scripts/<name>/` folder with `src/meta.ts`,
`src/index.ts` and `package.json` — `pnpm build` picks it up automatically. If the
script needs network data, it ships a `tools/pregenerate.ts` exporting
`export async function pregenerate()`; the build calls that hook before bundling,
and a network error does not break the build. Order and requirements are
described in [AGENTS.md](AGENTS.md).

## Brand

The UI follows the MoonCellar brand: purple accent `#6951ee`, dark surfaces,
logos from `brand/`. Full rules — [docs/branding.md](docs/branding.md), the source
of truth is `MoonCellar/docs/branding.md`.

## Installing a script

Grab `dist/<name>.user.js` from the [latest release](https://github.com/MoonCellar-Team/mooncellar-userscripts/releases/latest)
and open it in Tampermonkey / Violentmonkey (or drag it into the window), then
follow the README of that script.

Builds are not committed: a `v<version>` git tag runs `.github/workflows/release.yml`,
which builds every script, runs `pnpm check` and attaches the files to a GitHub
Release. Each banner carries `@downloadURL`/`@updateURL` pointing at
`releases/latest/download/<name>.user.js`, so the userscript manager updates the
script by itself. Local builds (`pnpm build`) point at the same URL.
