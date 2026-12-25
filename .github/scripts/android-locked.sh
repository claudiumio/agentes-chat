#!/usr/bin/env bash
# Trial only: pictures of each row of the locked call's page.
set -uo pipefail
out="$1"
pkg="$2"
north=00000000-0000-4000-8000-000000000002
launch=00000000-0000-4000-8000-0000000000c9
ada=00000000-0000-4000-8000-0000000000a1
key() { adb shell input keyevent "$1"; }
shot() { adb exec-out screencap -p > "$out/locked-$look-$1.png"; }
open() { adb shell "am start -W -a android.intent.action.VIEW -d 'agenteschat://$1' $pkg" > /dev/null; }
adb root > /dev/null 2>&1
adb wait-for-device
# The emulator's phone has no earpiece: its audio policy gets one, which sounds where its loudspeaker does.
adb shell setenforce 0
for file in $(adb shell "grep -lr AUDIO_DEVICE_OUT_SPEAKER /vendor/etc /vendor/apex 2>/dev/null" | tr -d '\r' | grep '\.xml$'); do
  base=$(basename "$file")
  adb exec-out cat "$file" | python3 -c '
import copy, sys
import xml.etree.ElementTree as ET
tree = ET.parse(sys.stdin.buffer)
for module in tree.getroot().iter("module"):
    if module.get("name") != "primary":
        continue
    ports = module.find("devicePorts")
    speaker = next(p for p in ports if p.get("type") == "AUDIO_DEVICE_OUT_SPEAKER")
    ET.SubElement(module.find("attachedDevices"), "item").text = "Earpiece"
    ear = copy.deepcopy(speaker)
    ear.set("tagName", "Earpiece")
    ear.set("type", "AUDIO_DEVICE_OUT_EARPIECE")
    ports.append(ear)
    routes = module.find("routes")
    for route in [r for r in routes if r.get("sink") == speaker.get("tagName")]:
        other = copy.deepcopy(route)
        other.set("sink", "Earpiece")
        routes.append(other)
tree.write(sys.argv[1], encoding="UTF-8", xml_declaration=True)
' "$out/$base" || continue
  adb push "$out/$base" "/data/local/tmp/$base" > /dev/null
  adb shell "chmod 644 /data/local/tmp/$base; chcon --reference=$file /data/local/tmp/$base; mount -o bind /data/local/tmp/$base $file"
done
# The media server's first player after the audio server restarts fails, so it starts over too.
adb shell "stop audioserver; for s in \$(getprop | grep -oE 'init.svc.[a-z.-]*audio[a-z0-9.-]*' | sed 's/init.svc.//' | sort -u); do stop \$s; start \$s; done; start audioserver"
sleep 12
adb shell "stop media; start media"
sleep 3


prefs="/data/data/$pkg/shared_prefs/chat.agentes.call_rings.xml"
# The app opened once: it keeps the faces and the ring's words.
adb shell am force-stop "$pkg"
open "link?org=$north&to=/"
sleep 40
adb shell "cat $prefs" > "$out/locked-prefs.txt" 2>&1
adb shell "ls -l /data/data/$pkg/files/push-faces" > "$out/locked-faces.txt" 2>&1
key 3
adb shell locksettings set-pin 1234 > /dev/null
word() { adb shell "sed -i 's|name=\"word.$1\">[^<]*<|name=\"word.$1\">$2<|' $prefs"; }
words() {
  adb shell am force-stop "$pkg"
  word decline "$3"
  word answer "$4"
  word connecting "$5"
  word leave "$6"
  word ringingIn "$1"
  word ringing "$2"
  adb shell "cat $prefs" >> "$out/locked-prefs.txt" 2>&1
}
ring() {
  call="north_${launch}_$1"
  answer="$2"
  more="${3:-}"
  adb shell am force-stop "$pkg"
  adb shell cmd deviceidle tempwhitelist -d 60000 "$pkg" > /dev/null
  key 223
  sleep 1
  adb shell "am start-service -n $pkg/chat.agentes.pushfaces.RingPreviewService -d 'agentesring://start?after=1&name=Ada&kind=agent&id=$ada&org=$north&call=$call$more'" > /dev/null
  sleep 5
  shot "$4-ring"
  adb shell "rm -f /sdcard/w.xml; uiautomator dump /sdcard/w.xml" > /dev/null 2>&1
  at=$(adb exec-out cat /sdcard/w.xml | tr '>' '\n' | grep 'clickable="true"' | grep -E "content-desc=\"(Answer|Annehmen|Atender)\"" | head -1 |
    sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/')
  # shellcheck disable=SC2086
  set -- $at
  if [ $# = 4 ]; then adb shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2)); else echo "no $answer: $look $call" >> "$out/locked.txt"; fi
}
every() {
  lang="$1"
  answer="$2"
  reason="$3"
  ring "ada_joao_rings_slow5_$lang" "$answer" "&reason=$reason" 1
  shot 2-connecting-a
  sleep 1
  shot 2-connecting-b
  sleep 1.5
  shot 2-connecting-c
  sleep 9
  shot 3-three-in-it
  ring "ada_rings_thinks_records1_$lang" "$answer" "" 4
  sleep 15
  shot 5-thinks-records
  sleep 8
  shot 5-mic-trouble
  ring "ada_rings_lost12_$lang" "$answer" "" 6
  sleep 22
  for i in 1 2 3 4 5; do
    sleep 2.5
    shot "7-reconnecting-$i"
  done
  sleep 14
  shot 9-lost
  ring "ada_rings_ends35_$lang" "$answer" "" 10
  sleep 10
  adb emu gsm call 5550100 > /dev/null
  sleep 2
  key 5
  sleep 3
  shot 11-phone-call
  key 6
  adb emu gsm cancel 5550100 > /dev/null
  sleep 4
  shot 12-after-phone-call
  sleep 17
  for i in 1 2 3 4 5 6 7; do
    sleep 1
    shot "14-end-$i"
  done
  ring "ada_rings_records1_$lang" "$answer" "" 15
  sleep 44
  shot 16-still-here
}
en_words() { words 'A call in %s' 'Calling you' Decline Answer Connecting Leave; }
de_words() { words 'Ein Anruf in %s' 'Ruft dich an' Ablehnen Annehmen Verbinden Verlassen; }
pt_words() { words 'Uma chamada em %s' 'Ligando para você' Recusar Atender Conectando Sair; }
en=The%20weekly%20report%20is%20ready%20for%20you
de=Der%20Wochenbericht%20ist%20fertig%20und%20wartet%20auf%20deine%20Freigabe
pt=O%20relat%C3%B3rio%20da%20semana%20est%C3%A1%20pronto
small() { adb shell wm size 720x1280; adb shell wm density 320; }
normal() { adb shell wm density reset; adb shell wm size reset; }
night() { adb shell cmd uimode night "$1"; }
en_words
look=frames
ring "ada_rings_en" Answer "" 0
sleep 25
for i in 1 2; do
  adb shell dumpsys gfxinfo "$pkg" reset > /dev/null
  sleep 20
  echo "frames in 20 s: $(adb shell dumpsys gfxinfo "$pkg" | grep -m1 'Total frames')" >> "$out/locked.txt"
done
top() { adb shell dumpsys activity activities | grep -E "topResumedActivity|mResumedActivity" | head -1; }
key 224
adb shell wm dismiss-keyguard
for i in 1 2 3 4; do sleep 1; shot "unlock-$i"; done
echo "after dismiss: $(top)" >> "$out/locked.txt"
adb shell input text 1234
key 66
for i in 5 6 7 8; do sleep 1; shot "unlock-$i"; echo "$i: $(top)" >> "$out/locked.txt"; done
if ! top | grep -q MainActivity; then
  adb shell locksettings clear --old 1234 >> "$out/locked.txt" 2>&1
  adb shell wm dismiss-keyguard
  for i in 9 10 11 12; do sleep 1; shot "unlock-$i"; echo "$i: $(top)" >> "$out/locked.txt"; done
  adb shell locksettings set-pin 1234 > /dev/null
fi
look=light-en; every en Answer "$en"
night yes; look=dark-en; every en Answer "$en"
pt_words
look=dark-pt; every pt Atender "$pt"
night no
small; adb shell settings put system font_scale 2.0
look=small-large-pt; every pt Atender "$pt"
de_words
look=small-large-de; every de Annehmen "$de"
adb shell settings put system font_scale 1.0
look=small-de; every de Annehmen "$de"
normal
adb shell settings put system font_scale 2.0
look=large-en; en_words; every en Answer "$en"
adb shell settings put system font_scale 1.0
adb shell locksettings clear --old 1234 > /dev/null
adb logcat -d -v time '*:W' ReactNativeJS:V > "$out/locked-log.txt" 2>&1 || true
adb logcat -b crash -d > "$out/locked-crash.txt" 2>&1 || true
exit 0
