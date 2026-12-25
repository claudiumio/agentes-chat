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
    adb shell dumpsys audio | grep -E "^- (requested )?mode *=|mMode *=|requested mode|Communication device|communication device|mCommunicationDevice|preferredCommunicationDevice|isSpeakerphoneOn|mActiveCommunicationDevice|Computed Preferred|Applied preferred|mBtScoOn|USAGE_VOICE_COMMUNICATION_SIGNALLING" | tail -14 | cut -c1-260
    echo "-- power"
    adb shell dumpsys power | grep -E "PROXIMITY|mWakefulness=|mProximityPositive|Display Power|mRequestWaitForNegativeProximity" | cut -c1-200
    echo "-- focus"
    adb shell dumpsys audio | grep -A4 "Audio Focus stack" | cut -c1-220
    echo "-- app"
    adb logcat -d -s ReactNativeJS:V | grep "\[sound\]" | tail -4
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
adb logcat -d > "$out/$look-logcat.txt" 2>&1
