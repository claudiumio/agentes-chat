#!/usr/bin/env bash
# Trial only: the emulator gets an earpiece.
set -uo pipefail
out="$1"
look=light
if [ "$look" = light ]; then
  adb root > /dev/null 2>&1
  adb wait-for-device
  adb shell setenforce 0
  adb shell "ls -la /vendor/etc | grep -i audio; ls /vendor/etc/audio /vendor/apex 2>/dev/null; ps -A | grep -i audio" > "$out/audio-files.txt" 2>&1
  policy=$(adb shell "grep -lr AUDIO_DEVICE_OUT_SPEAKER /vendor/etc /vendor/apex 2>/dev/null" | tr -d '\r' | grep '\.xml$')
  echo "policies: $policy" >> "$out/audio-files.txt"
  for file in $policy; do
    base=$(basename "$file")
    adb exec-out cat "$file" > "$out/$base"
    python3 - "$out/$base" "$out/ear-$base" << 'PY'
import copy, sys
import xml.etree.ElementTree as ET
tree = ET.parse(sys.argv[1])
root = tree.getroot()
for module in root.iter("module"):
    if module.get("name") != "primary":
        continue
    attached = module.find("attachedDevices")
    item = ET.SubElement(attached, "item")
    item.text = "Earpiece"
    ports = module.find("devicePorts")
    speaker = next(p for p in ports if p.get("type") == "AUDIO_DEVICE_OUT_SPEAKER")
    ear = copy.deepcopy(speaker)
    ear.set("tagName", "Earpiece")
    ear.set("type", "AUDIO_DEVICE_OUT_EARPIECE")
    ports.append(ear)
    routes = module.find("routes")
    for route in list(routes):
        if route.get("sink") == speaker.get("tagName"):
            other = copy.deepcopy(route)
            other.set("sink", "Earpiece")
            routes.append(other)
tree.write(sys.argv[2], encoding="UTF-8", xml_declaration=True)
PY
    [ -s "$out/ear-$base" ] || continue
    adb push "$out/ear-$base" "/data/local/tmp/$base" > /dev/null
    adb shell "chmod 644 /data/local/tmp/$base; chcon --reference=$file /data/local/tmp/$base; mount -o bind /data/local/tmp/$base $file" >> "$out/audio-files.txt" 2>&1
  done
  adb shell "stop audioserver; for s in \$(getprop | grep -oE 'init.svc.[a-z.-]*audio[a-z0-9.-]*' | sed 's/init.svc.//' | sort -u); do echo restart \$s; stop \$s; start \$s; done; start audioserver" >> "$out/audio-files.txt" 2>&1
  sleep 12
  adb shell dumpsys media.audio_policy > "$out/audio-policy.txt" 2>&1
  # The media server's first player after the restart fails.
  adb shell "stop media; start media"
  sleep 3
  adb logcat -d | grep -iE "APM|AudioPolicy|audiohal|audioserver" | tail -150 > "$out/audio-log.txt"
fi
