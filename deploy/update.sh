#!/usr/bin/env bash
# GitHub'daki main dalında değişiklik varsa kodu çeker ve uygulamayı yeniden başlatır (2 dakikada bir).
set -e
# Podcast karışımı için ffmpeg (yoksa bir kez kurulur; başarısız olursa günde bir dener)
if ! command -v ffmpeg >/dev/null 2>&1; then
  M=/var/tmp/ffmpeg-denendi
  if [ ! -e "$M" ] || [ -n "$(find "$M" -mmin +1440 2>/dev/null)" ]; then
    touch "$M"
    (DEBIAN_FRONTEND=noninteractive apt-get install -y -q ffmpeg >/dev/null 2>&1 || { apt-get update -qq >/dev/null 2>&1 && DEBIAN_FRONTEND=noninteractive apt-get install -y -q ffmpeg >/dev/null 2>&1; }) && echo "ffmpeg kuruldu" || echo "ffmpeg kurulamadı"
  fi
fi
D=/srv/egitim/app
old=$(sudo -u app git -C $D rev-parse HEAD)
sudo -u app git -C $D fetch -q origin main
new=$(sudo -u app git -C $D rev-parse origin/main)
[ "$old" = "$new" ] && exit 0
sudo -u app git -C $D reset -q --hard origin/main
systemctl restart egitim
echo "Güncellendi: $old -> $new"
