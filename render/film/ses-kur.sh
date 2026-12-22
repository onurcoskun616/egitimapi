#!/bin/bash
# Müzik için FluidSynth + çalgı örnekleri. Paketler ~/film-apt'te saklanır (GitHub önbelleği); ayna takılırsa kısa denemelerle kaldığı yerden sürer.
SF=/usr/share/sounds/sf2/FluidR3_GM.sf2; D="$HOME/film-apt"; mkdir -p "$D/partial"
exec 9>"$D/.kilit"; flock 9
if [ ! -f $SF ] || ! command -v fluidsynth >/dev/null; then
  ls "$D"/*.deb >/dev/null 2>&1 && sudo dpkg -i "$D"/*.deb >/dev/null 2>&1
  if [ ! -f $SF ] || ! fluidsynth --version >/dev/null 2>&1; then
    for i in 1 2 3 4 5 6; do
      [ $i -le 2 ] && sudo timeout -k 5 60 apt-get update -qq
      sudo timeout -k 5 150 apt-get install -y -q --no-install-recommends -o Dir::Cache::archives="$D" -o APT::Keep-Downloaded-Packages=true -o Acquire::Retries=3 -o Acquire::http::Timeout=15 -o Acquire::https::Timeout=15 fluidsynth fluid-soundfont-gm && break
      echo "ses paketi: $i. deneme olmadı, sürdürülüyor"; sudo dpkg --configure -a >/dev/null 2>&1; sleep 3
    done
    sudo chown -R "$(id -u):$(id -g)" "$D"; rm -f "$D/lock"
  fi
fi
python3 -c 'import scipy, mido' 2>/dev/null || python3 -m pip install -q --break-system-packages scipy numpy mido || python3 -m pip install -q scipy numpy mido
[ -f $SF ] && fluidsynth --version >/dev/null 2>&1 && python3 -c 'import scipy, mido'
