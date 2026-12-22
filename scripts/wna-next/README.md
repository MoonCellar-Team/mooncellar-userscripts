# Trakt Watch Now Alternative - Next

Short name — **WNA-Next** (that is what the userscript manager shows, `@name`);
the full project name is Trakt Watch Now Alternative - Next.

Part of the [mooncellar-userscripts](../../README.md) hub: the shared build puts
the bundle into `dist/` at the hub root.

A userscript for [Trakt](https://trakt.tv): a button on an episode or movie card
(and on a title page) opens a release search — either in your
[Jackett](https://github.com/Jackett/Jackett), or on one of the sites in the
built-in directory (torrents, streaming, DDL, databases) that opens in a new tab.
It works on both live Trakt interfaces: `app.trakt.tv` and "OG Redux" on
`og.trakt.tv` (the old `trakt.tv` is gone and serves one of them).

This is a rewritten version of `trakt-jackett.user.js` from the DSH working
folder: same logic, but split into modules, built into a single file and covered
with tests.

## Screenshots

The interface language is Russian. On title pages the overlay is shown the way it
looks while hovering the poster.

| `app.trakt.tv` — card | `og.trakt.tv` — card |
| --- | --- |
| [![Button on an app.trakt.tv card](docs/screenshots/app-card.webp)](docs/screenshots/app-card.webp) | [![Button on an og.trakt.tv card](docs/screenshots/og-card.webp)](docs/screenshots/og-card.webp) |
| Play button in the top-left corner of the poster, shows on hover | Dark translucent plate in the bottom-right corner of the poster, right above the quick-icons row |

| `app.trakt.tv` — show page | `og.trakt.tv` — movie page |
| --- | --- |
| [![Overlay on the poster in app.trakt.tv](docs/screenshots/app-title.webp)](docs/screenshots/app-title.webp) | [![Overlay on the poster in og.trakt.tv](docs/screenshots/og-title.webp)](docs/screenshots/og-title.webp) |
| Translucent overlay over the whole poster with a big play glyph | The same on OG Redux; the button never lands inside the season link |

| `og.trakt.tv` — premiere calendar | `og.trakt.tv` — dashboard schedule |
| --- | --- |
| [![Buttons in the premiere calendar](docs/screenshots/og-calendar.webp)](docs/screenshots/og-calendar.webp) | [![Button in the dashboard schedule](docs/screenshots/og-schedule.webp)](docs/screenshots/og-schedule.webp) |
| The same plate in the poster corner: these cards have no quick-icons row | The overlay covers the poster and shows on hover, next to the native "Watch Now" |

| Panel: Sites tab | Panel: settings |
| --- | --- |
| [![Sites tab](docs/screenshots/panel-sites.webp)](docs/screenshots/panel-sites.webp) | [![Script settings](docs/screenshots/panel-settings.webp)](docs/screenshots/panel-settings.webp) |
| Sites with Favorites on top, filters by language/section/type and search support | Language, default tab, availability, exclusions, Jackett/TorrServer addresses and title-source keys |

## What it does

- **A ▶ button on a card and on a title page** (like the old
  trakt-watch-now-alternative: a button with a play glyph). On `app.trakt.tv`
  cards it sits in the top-left corner of the poster and shows on hover; on
  `og.trakt.tv` cards it is a dark translucent plate in the bottom-right corner
  of the poster, right above the quick-icons row (like the old script's
  `.alternative-watch`; its top-left corner is rounded). On a movie or show page
  the button on both interfaces is a translucent overlay over the whole poster
  with a big play glyph in the middle, shown on hover; when the markup has no
  poster it floats in the bottom-right corner. The query is built from the Trakt
  link: `Mobland S02E08` for an episode, `The Matrix 1999` for a movie. The title
  is taken from the card as is, with punctuation intact:
  `Spider-Man: No Way Home`, not `Spider Man No Way Home`. For an episode the
  poster `alt` holds the episode title, so the show name comes from the link:
  `Mobland S02E08`, not `The Slap S02E08`.
- **Copying the query.** The two-sheets button next to the field puts the current
  query into the clipboard — handy to carry it into another search or tracker.
  When the browser denies clipboard access, the string is simply selected.
- **Alternative titles.** Above the search field there is a list of titles from
  Trakt (aliases) and TMDB (original, alternative titles): for anime and local
  releases the original name searches better than the English one on the card.
  Those service keys are set in the settings; an empty field disables the source.
  If Trakt is unreachable (its public key was revoked and answers 403), the id is
  resolved by a TMDB title search, so the list still gets built.
- **Absolute numbering.** The `Absolute` toggle replaces `S02E08` with the
  running episode number (`Dan Da Dan 08`, `Jojo 18`) — that is how anime
  trackers number episodes; numbers 0–9 are zero-padded, like on trackers.
- **Search settings — a small window on the right.** The sliders button next to
  the field opens a popover with the same set on every tab that has a search
  (Jackett and TorrServer): title choice, `Absolute`, `No episode number`
  (`Mobland S02` — a whole-season release), `Title only` (`Mobland` — search the
  whole show/movie), `Normalize title` (drops punctuation and lowercases:
  `Spider-Man` → `spider man`; off by default, so the query keeps punctuation)
  and the release order — by seeds, peers, size, date or name. Jackett
  re-sorts the rows without a new request; on TorrServer the order and the
  scope toggles filter and re-sort the loaded list at once. The search status
  lives in the window footer now, no longer under the search field. The chosen
  order, `Absolute`, the no-episode / title-only scope and `Normalize title` are
  remembered per title next to the tab and filters (`wna-next:views`), so
  reopening the card restores the search the way it was left; only an explicit
  click is stored, not the automatic title-only switch on the Sites tab.
- **Jackett tab.** A Torznab search across every configured indexer in parallel:
  rows appear as soon as a tracker answers and are already sorted in the chosen
  order (seeds by default), instead of waiting for all of them. Each row has a
  magnet and a `.torrent`, the size, the indexer name and an up-arrow button that
  sends the release to TorrServer. Source chips above the list show every tracker
  with its release count; click one or several to narrow the rows (All restores
  them) without another request.
- **TorrServer tab.** The search field holds the full query — the same text as on
  Jackett (`Mobland S02E08`), and the list shows torrents that contain every word
  of it in the title, the name or a file path (a season pack named `Mobland S02`
  whose files are `…S02E08…` still matches). The search button reloads the list
  and filters it by what you typed; the search settings button next to it opens
  the same set as on Jackett — title choice, scope, `Absolute`, normalization and
  order — and any change filters and re-sorts the loaded list at once, without a
  request to the server. Unlike on Sites the field is not saved as the card
  title: it carries the episode. ▶ opens the stream in mpv or VLC through the
  `wna://` handler (see Setup: it installs once; the player is chosen in the
  settings; the player
  window shows the title from the Trakt card (the search field holds the full
  query with the episode now) plus the season and episode from the same card —
  the same metadata the script sends when scrobbling, so
  the window reads `Mobland S02E08` instead of the stream address with its
  `?link=…&index=…` query; the label goes both into the `/stream` address,
  which is encoded so the browser cannot break the link, and into the `title`
  parameter that the handler turns into the window title), "copy" puts
  the link into the clipboard, "↓" saves the file through the download manager
  (that is why the script asks for `GM_download`) and shows how much is already
  downloaded, "trash" removes the release from the server (a second click on
  "Delete?" confirms). While a release is running, Play is disabled and labelled
  "Playing…"; the button becomes available again when the torrent stops, or if it
  never started within 15 seconds. For a running torrent the meta shows the
  TorrServer cache size, download and upload speed, peers (`12 / 34`) and
  connected seeds — the status refreshes by itself every 2 seconds, no need to
  reopen the tab. For a multi-file torrent the file is picked in a dropdown —
  the biggest video file by default, and the choice is remembered for that
  torrent (`wna-next:torrent-files`).
- **Sites tab.** The search field also holds only the title — the site searches by
  it; there is no search button, links update as you type. The directory of over
  500 sites (RU / EN) with filters by language, section, type and landing: a badge
  on every row says whether the site opens its search page with the query or just
  its home page, and the "Home only" chip keeps the latter. A click opens the site
  in a new tab; Ctrl/Cmd+click on the card button opens that tab straight away.
  The language filter starts with the browser locale (`ru-*` → RU, `en-*` → EN,
  anything else → All) and is saved with the other filters per title. The heart
  on a row pins the site in the Favorites block above the rest
  (`wna-next:favorites`); the pinned list is global and survives reloads. The tab
  and the filters are remembered per movie or show; when a title has no
  remembered tab yet, the default tab opens.
- **Auto search.** The `Auto search` chip runs the site search pages itself: a
  spinner with the number of checked sites while it goes, then the list shrinks
  to the sites that actually returned a title, with a `Found on X of Y checked`
  status. Only confident answers are shown — a hit in the HTML or an explicit
  "nothing found"; sites behind Cloudflare or JS-only SPAs stay unknown and are
  counted, not guessed. A note under the list names the reasons behind the
  missing rows: refused by Cloudflare or access, no clear answer (SPA, timeout),
  answered without the title, or no search page at all. Results are cached per
  host and query for 30 minutes, three requests at a time, 6 s timeout; sites
  without a search template are never checked. Entering the tab never starts a
  run.
- **Local folder.** Pick a folder with movies and shows in the settings and the
  script indexes it once: file paths, ids from the NFO files and season/episode
  numbers. The "Local files" tab (left of "Sites") then lists the matching files
  with their paths, and a click copies the path. The play button opens the file
  in mpv or VLC through the `wna-player` scheme handler. Settings → Local files
  holds both paths: the folder with videos (so the file gets an absolute path)
  and the player program (empty means "look it up in PATH"); without the folder
  path the handler finds the folder by its name. Matching goes by id first — tmdb, trakt, imdb or
  tvdb from `<uniqueid>`, with the show id taken from `tvshow.nfo`; when a file
  has no NFO with ids, the words of the card title are looked up in the file
  name (release noise like `1080p` or `x265` ignored; an episode still needs the
  same season and episode number). The index is a snapshot in
  IndexedDB: rescan after adding files, and pick the folder again on another
  origin. Chrome or Edge keeps the folder handle, so "Rescan" works without a
  dialog; Firefox and Safari read the folder through `<input webkitdirectory>`
  and ask to choose it again on every rescan.
- **FMHY online directory.** At build time the script parses
  [fmhy.net/video](https://fmhy.net/video) and adds sites from the Streaming,
  Specialty, Download and Torrent sections. There is no separate `FMHY` language:
  a site lands in RU or EN (EN by default, unless the page language or the domain
  says otherwise). For every site the build looks for a search form or route and
  substitutes the query itself — confirmed for 178 of 444 sites; the rest open
  their home page. The list and the site markup live in the repository
  (`src/data/fmhy-sources.json`), so the build works offline too.
- **Availability and exclusions.** Every site in the Sites tab has a dot: green —
  the host answered, red — it did not, yellow — the check is running. The check
  goes around CORS through `GM_xmlhttpRequest`, runs at most four requests at a
  time, times out after 6 s and caches the result for 30 minutes. The settings
  hold a "Check site availability" toggle and an "Excluded sites" multi-select:
  marked sites are hidden and not counted.
- **A custom title is remembered.** When you pick another title in the search
  settings on any tab, or type one into the field on the Sites tab and search, it
  is stored for that movie or show (`wna-next:aliases`) and used the next time
  the panel opens. Text typed into Jackett or TorrServer is a full query, episode
  included, so it is not saved as the title.
- **Both a button and Enter.** Next to the query field there is a magnifier
  button: on Jackett and TorrServer it searches the full query (title, season,
  episode). The Sites tab has no button: site links take the title from the field
  right away, without a click. Enter searches on Jackett and TorrServer, and on
  Sites it also refreshes the links without a click.
- **Settings inside the panel.** The ⚙ gear at the bottom of the left rail: language,
  default tab (auto — Jackett when its API key is set, Sites otherwise), Jackett
  address and API key, the TMDB key for alternative titles, the TorrServer
  address and the player for the Play button (mpv or VLC, mpv by default). All of
  it lives in the browser's localStorage (prefix `wna-next:`); the GM menu and GM
  storage are not used. The Trakt/TMDB keys come prefilled with the public keys of
  the old project — you can replace them with your own, and an empty field
  disables the source.

- **Scrobble tab.** Connect your Trakt account with your own Trakt API app:
  every user creates one at app.trakt.tv/settings/apps/api/new, adds the redirect
  URI `https://app.trakt.tv/oauth/callback` and pastes its Client ID. A
  Development app signs in only its owner and the people added to it, so one
  Client ID cannot serve every user. The window opens Trakt's consent popup,
  keeps the tokens in `wna-next:traktToken`, and the note about the player
  handler links to [the install guide](docs/install-player.md). While the
  browser tab stays open, Play also scrobbles: the player helper reports the
  position of one or more concurrent mpv/VLC windows and the tab posts
  start/pause/stop to Trakt (`Scrobble playback` toggle). Closing the modal
  panel does not stop running players; when a player finishes and marks an item
  watched, the Trakt page refreshes its watched status once the panel is closed
  and no other player is active. The token never leaves the browser.

## Look and feel

Colors and logo follow the MoonCellar brand: purple accent `#6951ee`, dark
surfaces `#191d24` / `#212731`, a MoonCellar wordmark at the top of the left rail. Details — the
hub's [`docs/branding.md`](../../docs/branding.md).

## Interface language

English by default — that is what everyone sees. It can be switched in the
settings (⚙ → Language); the choice is stored in this browser's `localStorage`.
The browser locale is not used for interface text; it only picks the starting
language filter in Sites. English and Russian are translated so far; how to add
your own language —
[`docs/i18n.md`](docs/i18n.md).

## Install

1. Open [wna-next.user.js from the latest release](https://github.com/MoonCellar-Team/mooncellar-userscripts/releases/latest/download/wna-next.user.js)
   — the link always points at the newest version, the release is built by CI
   from the `v<version>` tag. For a local build, run from the hub root:
   `pnpm install && pnpm build` → `dist/wna-next.user.js`.
2. Open that file in Tampermonkey / Violentmonkey (or drag it into the window).
   The header carries `@updateURL`/`@downloadURL` pointing at
   `releases/latest/download/wna-next.user.js`, so the manager updates the script
   on its own afterwards.
3. Open the card button → gear ⚙ → enter the Jackett address and API key
   (Jackett → Settings → API Key). The TMDB key is already set by default —
   change it only if you need your own; the Trakt catalog key is built in. For TorrServer enter the
   server address (`http://127.0.0.1:8090` by default); an empty field disables
   it. The player for the Play button is chosen in the same place. Play hands
   the file to the `wna://` scheme handler, because a web page cannot start a
   program by path: install it once (Linux, mpv or VLC) — see the
   [player install guide](docs/install-player.md). Without the handler Play
   opens nothing.
4. The manager will ask for access to "all sites" (`@connect *` in the header) —
   that is needed for the availability check: the directory sites live on
   different domains, and without `@connect *` Tampermonkey would ask for each one
   separately.

## Limitations

- Jackett answers on `127.0.0.1` without CORS, so requests go through
  `GM_xmlhttpRequest`; the manager has to allow that grant (it is in the meta).
- Not every site allows embedding — then the panel stays empty, and the "Open in
  a new tab" button opens the search normally.
- Jackett search uses `t=search`, not `tvsearch`/`movie`: in our measurements that
  gave more hits. Requests go to every configured indexer separately (queue of
  5) so results appear gradually; when the indexer list cannot be fetched, the
  previous request to the `all` aggregator stays.
- FMHY sites open their own search form when one was found (a GET form on the
  home page, a `/search?q=` route, WordPress `?s=`); otherwise the home page. Live
  TV / Sports from FMHY never reach the directory: those are IPTV streams and
  live events, not movies and shows.

## Development

Sources are TypeScript (`strict`); the bundle is built by `tsup` from the hub
root: `pnpm build`, checks — `pnpm check`. Tests live in `test/*.test.ts` and run
without a build step (`node --test`); imports inside `src` are written with an
explicit `.ts`.

Commands run from the hub root:

```bash
pnpm build      # every script → dist/<name>.user.js
pnpm dev        # rebuild on change
pnpm test       # unit tests for every script
pnpm check      # build + unit + e2e in headless Chrome
```

The FMHY directory refreshes at build time (the `tools/pregenerate.ts` hook): the
list every 6 hours, the site markup (language and search template,
`src/data/fmhy-meta.json`) every 30 days; force it with
`WNA_FMHY_REFRESH=1 pnpm build`. Without network the previous list stays.

Agent rules — [AGENTS.md](../../AGENTS.md); internals —
[docs/architecture.md](docs/architecture.md); site directory format —
[docs/sources.md](docs/sources.md); tests — [docs/testing.md](docs/testing.md);
translations — [docs/i18n.md](docs/i18n.md).
