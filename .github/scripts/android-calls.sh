#!/usr/bin/env bash
# A call that goes on away from the app, walked on the emulator from android-screens.sh with the made-up workspace
# (apps/mobile/pictures/calls.ts: a call's id is its script). Each row says what it saw and what must be true in
# calls.txt, one that isn't fails the walk, and a picture is taken where there is something to look at. "Beats" are the
# call's heartbeats, one every 10 s: the voice service lets go of a phone it doesn't hear for 30.
set -uo pipefail
out="$1"
pkg="$2"
said="$out/calls.txt"
north=00000000-0000-4000-8000-000000000002
acme=00000000-0000-4000-8000-000000000001
launch=00000000-0000-4000-8000-0000000000c9
eng=00000000-0000-4000-8000-0000000000c2
failures=0

open() { adb shell "am start -W -a android.intent.action.VIEW -d 'agenteschat://$1' $pkg" > /dev/null; }
key() { adb shell input keyevent "$1"; }
shot() { adb exec-out screencap -p > "$out/calls-$1.png"; }
lines() { adb logcat -d -s ReactNativeJS:V 2> /dev/null | grep "\[call\] $1 " || true; }
beats() { lines state | wc -l | tr -d ' '; }
service() { adb shell dumpsys activity services "$pkg" | grep -c 'ServiceRecord.*CallService' || true; }
recording() { adb shell dumpsys audio | sed -n '/RecordActivityMonitor/,/^$/p' | grep -c "pack:$pkg" || true; }
# row <what it is> <what was seen> <test's operator> <what must be>
row() {
  verdict=ok
  test "$2" "$3" "$4" || { verdict=FAILED; failures=$((failures + 1)); }
  echo "$verdict  $1: $2 (must be $3 $4)" | tee -a "$said"
}
tap() {
  adb shell uiautomator dump /sdcard/w.xml > /dev/null 2>&1
  at=$(adb exec-out cat /sdcard/w.xml | tr '>' '\n' | grep -iE "(text|content-desc)=\"$1\"" | head -1 |
    sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/')
  set -- "$1" $at
  if [ $# -lt 5 ]; then echo "no \"$1\" to press" >> "$said"; return 1; fi
  adb shell input tap $((($2 + $4) / 2)) $((($3 + $5) / 2))
}
# The app from nothing, in Northwind, joining the call by its link.
join() {
  adb shell am force-stop "$pkg"
  adb logcat -c
  open "link?org=$north&to=/"
  sleep 15
  open "call/north.$launch.$1?answer=1"
  sleep 12
  if [ "$(beats)" = 0 ]; then
    echo "not in the call $1" >> "$said"
    shot "not-in-$(echo "$1" | tr . -)"
  fi
}
# The beats of so many seconds from now.
beats_in() {
  was=$(beats)
  sleep "$1"
  echo $(($(beats) - was))
}

join ada.rings
shot joined
row 'joined: the ongoing notification' "$(service)" -ge 1
key 3
row 'the home screen, 60 s: beats' "$(beats_in 60)" -ge 5
key 223
row 'the screen off, 180 s: beats' "$(beats_in 180)" -ge 17
key 224
adb shell wm dismiss-keyguard

adb shell am force-stop "$pkg"
adb logcat -d -v time '*:W' ReactNativeJS:V > "$out/calls-log.txt" 2>&1 || true
adb logcat -b crash -d > "$out/calls-crash.txt" 2>&1 || true
exit $((failures > 0))
