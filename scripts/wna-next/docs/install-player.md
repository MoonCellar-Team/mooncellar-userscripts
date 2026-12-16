# Player handler (`wna://`)

WNA-Next opens video with a system player (mpv or VLC). A web page cannot start
a program by path, so Play does not run `mpv` itself: it hands a
`wna://open?player=mpv&target=…` link to a small handler registered with the
operating system. The userscript cannot install that handler — it is done once
per machine, and this guide covers it.

Without the handler Play opens nothing. A plain `mpv://` link is not enough
either: the player receives the URL itself and shows an empty window, which is
why the handler exists.

## Requirements

- Linux. The installer uses `xdg-mime` and `update-desktop-database`, so macOS
  and Windows are not supported.
- `mpv` or VLC installed.
- `bash`, and `curl` (or `wget`) for the download below.
- `python3` — only for Trakt scrobbling. Without it Play still works; the
  Scrobble tab stays silent.

## Install

One command in a terminal:

```bash
tmp=$(mktemp -d) &&
base=https://raw.githubusercontent.com/MoonCellar-Team/mooncellar-userscripts/main/scripts/wna-next/tools &&
curl -fsSL "$base/wna-player" -o "$tmp/wna-player" &&
curl -fsSL "$base/wna-scrobbler" -o "$tmp/wna-scrobbler" &&
curl -fsSL "$base/install-player.sh" -o "$tmp/install-player.sh" &&
bash "$tmp/install-player.sh"
```

The browser will ask for confirmation the first time a `wna://` link is opened
("Open xdg-open?" or "Allow this site to open the wna-player link?"). Allow it.

### Download links

The files the installer needs:

- [`wna-player`](https://raw.githubusercontent.com/MoonCellar-Team/mooncellar-userscripts/main/scripts/wna-next/tools/wna-player) — the handler itself;
- [`wna-scrobbler`](https://raw.githubusercontent.com/MoonCellar-Team/mooncellar-userscripts/main/scripts/wna-next/tools/wna-scrobbler) — reports mpv's or VLC's position for scrobbling (optional, needs `python3`);
- [`install-player.sh`](https://raw.githubusercontent.com/MoonCellar-Team/mooncellar-userscripts/main/scripts/wna-next/tools/install-player.sh) — the installer.

Save them into one folder, then run:

```bash
bash install-player.sh
```

## What the installer does

1. Copies `wna-player` (and `wna-scrobbler`, when present) to `~/.local/bin`
   (or `$XDG_BIN_HOME`, if set) and makes them executable.
2. Writes `~/.local/share/applications/wna-player.desktop` with
   `MimeType=x-scheme-handler/wna`.
3. Registers it as the default handler for `wna://` with `xdg-mime`.

Re-running is safe: the files are overwritten, so this is also how you update
the handler.

Streams from TorrServer keep `?link=…&index=…` in the address, and a player
would title its window with the whole address. The userscript therefore passes a
`title` label, and the handler applies it: `--force-media-title` for mpv,
`--meta-title` for VLC. An older handler ignores the parameter and shows the
address with the query — re-run the install command to get the clean title.

Each Play click also passes a unique `session` id so multiple mpv or VLC windows
can run and scrobble at the same time: `wna-player` opens a dedicated mpv IPC
socket per session, and `wna-scrobbler` multiplexes all active players over the
single local HTTP port `127.0.0.1:47654` via a `0600` Unix control socket.
When a TorrServer torrent includes external `.srt`/`.ass`/`.ssa`/`.vtt`
subtitles matching the selected video file, Play also passes them as repeating
`sub` parameters (`--sub-file` in mpv, staged local files in VLC).
Re-run the installer to upgrade from an older helper.

## Configure

In the userscript settings (gear ⚙):

- **Playback** — the player used by the Play button: mpv or VLC.
- **Local files** — *Player path*, if the player lives somewhere unusual or is
  not in `PATH`. The path only tells the handler which program to run; Play
  itself always goes through the handler.
- **Local files** — *Folder path*, if a folder with videos cannot be found by
  name.

## Check the install

```bash
xdg-mime query default x-scheme-handler/wna      # should print wna-player.desktop
WNA_PLAYER_DRY=1 ~/.local/bin/wna-player 'wna://open?player=mpv&target=%2Ftmp%2Fa.mkv'
```

The second command prints the exact command the handler would run, without
starting anything.

## Log and troubleshooting

The handler writes to `~/.local/state/wna-player.log`.

- **Play does nothing.** The scheme is not registered or the browser blocked it.
  Check `xdg-mime query default x-scheme-handler/wna`, re-run the installer, and
  reload the page (on some desktops log out and back in).
- **An empty player window.** The handler did not run and the player received a
  `mpv://` link. The log shows the last call; if there is no entry, the scheme
  is not registered.
- **"player not found".** Install mpv/VLC or set *Player path* in the settings.
  For a player inside a container point the path at a small wrapper script that
  runs it.
- **"folder … not found".** The browser sends only the folder name; set *Folder
  path* if the folder is outside `~`, `~/Videos`, `~/Media`, `/mnt`, `/media`
  and `/run/media`.

## Update

Run the installer again (the one command above, or `bash install-player.sh`).
The userscript updates itself through its manager; the handler does not, so
re-run the installer after a handler change.

## Uninstall

```bash
rm -f ~/.local/bin/wna-player
rm -f ~/.local/bin/wna-scrobbler
rm -f ~/.local/share/applications/wna-player.desktop
update-desktop-database ~/.local/share/applications
```

After that the `wna://` scheme has no handler; the userscript keeps working for
Jackett and the sites directory.
