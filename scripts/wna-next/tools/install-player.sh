#!/usr/bin/env bash
# install-player.sh — ставит обработчик схемы wna:// для WNA-Next.
#
# Копирует wna-player и wna-scrobbler в ~/.local/bin, создаёт .desktop с
# MimeType x-scheme-handler/wna и делает его обработчиком по умолчанию.
# Повторный запуск безопасен: файлы перезаписываются.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
bin_dir=${XDG_BIN_HOME:-$HOME/.local/bin}
apps_dir=${XDG_DATA_HOME:-$HOME/.local/share}/applications

mkdir -p "$bin_dir" "$apps_dir"
install -m 755 "$here/wna-player" "$bin_dir/wna-player"
# скробблер необязателен: без него плеер работает, скробблинг — нет
if [ -f "$here/wna-scrobbler" ]; then
  install -m 755 "$here/wna-scrobbler" "$bin_dir/wna-scrobbler"
fi

desktop=$apps_dir/wna-player.desktop
cat > "$desktop" <<EOF
[Desktop Entry]
Type=Application
Name=WNA-Next player
Comment=Opens a file or stream from WNA-Next in mpv or VLC
Exec=$bin_dir/wna-player %u
MimeType=x-scheme-handler/wna;
NoDisplay=true
Terminal=false
EOF

update-desktop-database "$apps_dir" >/dev/null 2>&1 || true
xdg-mime default wna-player.desktop x-scheme-handler/wna

printf 'wna-player: %s\n' "$bin_dir/wna-player"
if [ -x "$bin_dir/wna-scrobbler" ]; then
  printf 'wna-scrobbler: %s\n' "$bin_dir/wna-scrobbler"
  if ! command -v python3 >/dev/null 2>&1; then
    printf 'warning: python3 не найден — скробблинг не заработает\n' >&2
  fi
fi
printf 'схема wna:// → %s\n' "$desktop"
