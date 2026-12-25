#!/usr/bin/env bash
# Trial only: where the call's sound goes, the button and the proximity sensor, on the emulator.
set -uo pipefail
out="$1"
pkg="$2"
look="$3"
said="$out/$look-sound.txt"
n=0
note() {
  n=$((n + 1))
  name="$look-sound-$(printf '%02d' "$n")-$1"
  adb exec-out screencap -p > "$out/$name.png"
  {
    echo "== $name"
    adb shell dumpsys audio | grep -E "Active communication device|mAudioModeOwner|piid.*USAGE_VOICE_COMMUNICATION_SIGNALLING" | tail -4 | cut -c1-230
    adb shell dumpsys audio | grep -E "AudioPlaybackConfiguration.*VOICE_COMMUNICATION" | tail -3 | grep -oE "piid:[0-9]+ |deviceIds?:[^ ]+|state:[a-z]+|usage=[A-Z_]+" | tr '\n' ' '
    echo
    adb shell dumpsys audio | grep -E "isSpeakerphoneOn|mForcedUseForComm|setSpeakerphoneOn|setCommunicationRouteForClient" | tail -2 | cut -c1-200
    adb shell dumpsys power | grep -E "PROXIMITY_SCREEN|mWakefulness=|mProximityPositive|mRequestWaitForNegativeProximity" | cut -c1-200
    adb shell dumpsys display | grep -E "mScreenState=|mActualState|mGlobalDisplayState|mProximity=|mWaitingForNegativeProximity" | head -5
    adb shell dumpsys audio | grep -A2 "Audio Focus stack" | grep -oE "gain: [A-Z_]+"
    adb logcat -d -s ReactNativeJS:V | grep "\[sound\]" | tail -3 | cut -c60-300
  } >> "$said" 2>&1
}
tap() {
  adb shell uiautomator dump /sdcard/w.xml > /dev/null 2>&1
  adb exec-out cat /sdcard/w.xml | tr '>' '\n' > "$out/$look-last.xml"
  at=$(grep -iE "(text|content-desc)=\"$1\"" "$out/$look-last.xml" | grep -E 'clickable="true"' | head -1 |
    sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/')
  [ -n "$at" ] || at=$(grep -iE "(text|content-desc)=\"$1\"" "$out/$look-last.xml" | head -1 |
    sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/')
  set -- "$1" $at
  if [ $# -lt 5 ]; then echo "no \"$1\" to press" >> "$said"; return 1; fi
  adb shell input tap $((($2 + $4) / 2)) $((($3 + $5) / 2))
  sleep 2
}
far() { adb emu sensor set proximity 1 >> "$said" 2>&1; sleep 2; }
near() { adb emu sensor set proximity 0 >> "$said" 2>&1; sleep 3; }
# The emulator's phone has no earpiece: its audio policy gets one, sounding where its loudspeaker does.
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
adb logcat -c
adb emu sensor status >> "$said" 2>&1
far
adb shell am force-stop "$pkg"
adb shell "am start -W -a android.intent.action.VIEW -d 'agenteschat://preview/sound?speaker=0' $pkg" > /dev/null
sleep 12
note ear
near
note ear-near
far
note ear-far
tap Speaker
note speaker
near
note speaker-near
far
tap Speaker
note ear-back
tap "Do again"
note again
tap "Do beep"
note beep
tap "Do camera"
note camera
tap "Do buds"
note buds
tap "Ada's earbuds with a long name" || tap "Ada&apos;s earbuds with a long name"
note list
adb shell input keyevent 4
sleep 2
adb shell am force-stop "$pkg"
adb shell "am start -W -a android.intent.action.VIEW -d 'agenteschat://preview/sound?speaker=0' $pkg" > /dev/null
sleep 8
tap "Do ear"
note told-ear
near
note told-ear-near
far
note told-ear-far
tap "Do end"
note told-ended
tap "Do ear"
adb shell am force-stop "$pkg"
adb shell "am start -W -a android.intent.action.VIEW -d 'agenteschat://preview/sound?speaker=0' $pkg" > /dev/null
sleep 8
tap "Do ear"
near
note near-before-end
adb logcat -d -s ReactNativeJS:V > "$out/$look-app.txt"
adb shell am force-stop "$pkg"
sleep 2
note killed-near
far
adb shell input keyevent 224
adb shell "am start -W -a android.intent.action.VIEW -d 'agenteschat://preview/sound?speaker=1' $pkg" > /dev/null
sleep 8
note loud
tap "Do end"
note ended
# On the loudspeaker with nothing played or recorded, Android takes the call's mode back after 6 seconds: it stays told.
adb shell am force-stop "$pkg"
adb shell "am start -W -a android.intent.action.VIEW -d 'agenteschat://preview/sound?speaker=1&quiet=1' $pkg" > /dev/null
sleep 6
note quiet-start
sleep 14
note quiet-20s
near
note quiet-near
far
tap "Do beep"
note quiet-beep
sleep 8
tap Speaker
note quiet-pressed
tap "Do beep"
note quiet-pressed-beep
# At the ear, left without the note of its end: stopping the call's audio lets the sensor go.
adb shell am force-stop "$pkg"
adb shell "am start -W -a android.intent.action.VIEW -d 'agenteschat://preview/sound?speaker=0' $pkg" > /dev/null
sleep 8
note stop-before
tap "Do stop"
note stop-after
adb shell am force-stop "$pkg"
for scale in 1.0 2.0; do
  adb shell settings put system font_scale "$scale"
  sleep 2
  adb shell "am start -W -a android.intent.action.VIEW -d 'agenteschat://preview/sound?speaker=1&words=1' $pkg" > /dev/null
  sleep 8
  note "words-$scale"
  adb shell am force-stop "$pkg"
done
adb shell settings put system font_scale 1.0
adb logcat -d > "$out/$look-logcat.txt" 2>&1
