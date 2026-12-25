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

shade() {
  adb shell cmd statusbar expand-notifications
  sleep 2
}
# How many things on screen say this.
seen() {
  adb shell uiautomator dump /sdcard/w.xml > /dev/null 2>&1
  adb exec-out cat /sdcard/w.xml | tr '>' '\n' | grep -cE "(text|content-desc)=\"$1\"" || true
}
noticed() { adb shell dumpsys notification --noredact | sed -n '/Notification List/,/^  *$/p' | grep -c "String ($1)" || true; }

adb root > /dev/null 2>&1
adb wait-for-device

# It goes on away from the app, with nobody touching the phone, until it asks whether they are still there.
join ada.rings
shot joined
row 'joined: the ongoing notification' "$(service)" -ge 1
row 'joined: the microphone open' "$(recording)" -ge 1
key 3
row 'the home screen, 60 s: beats' "$(beats_in 60)" -ge 5
shade
shot away
tap Mute
sleep 2
shot away-muted
row 'muted on its notification: it says Unmute' "$(seen Unmute)" -ge 1
row 'muted there: the microphone still the call'"'"'s' "$(recording)" -ge 1
tap Unmute
adb shell cmd statusbar collapse
key 223
row 'the screen off, 180 s: beats' "$(beats_in 180)" -ge 17
sleep 45
row 'alone and quiet: Still here? asked' "$(noticed 'Still here?')" -ge 1
key 224
adb shell wm dismiss-keyguard
sleep 1
shade
shot still-here
tap 'Still here?'
sleep 4
shot still-here-tapped
row 'Still here? pressed: its call on screen' "$(seen '#launch')" -ge 1
row 'and still in the call 70 s later: beats' "$(beats_in 70)" -ge 5

# The app swiped away.
pid=$(adb shell pidof "$pkg")
key 187
sleep 2
adb shell input swipe 540 1200 540 100 200
sleep 2
shot swiped
key 3
row 'swiped away: its task gone' "$(adb shell dumpsys activity recents | grep -c "A=.*:$pkg" || true)" -eq 0
row 'swiped away, 60 s: beats' "$(beats_in 60)" -ge 5
row 'swiped away: the same process' "$(adb shell pidof "$pkg")" = "$pid"
shade
tap '#launch'
sleep 8
shot swiped-back
row 'its notification pressed: the call on screen' "$(seen '#launch')" -ge 1

# The other side ends it while the app is away.
join ada.rings.ends30
key 3
sleep 30
row 'ended by the other side, away: no notification' "$(service)" -eq 0
row 'ended by the other side, away: the microphone closed' "$(recording)" -eq 0

# Another workspace on screen.
join ada.rings
open "link?org=$acme&to=/"
sleep 6
shot elsewhere
row "another workspace on screen: the call's line has its name" "$(seen "Back to the call in #launch")" -ge 1
shade
shot elsewhere-shade
tap '#launch'
sleep 6
shot elsewhere-back
row 'its notification pressed there: the call in its own workspace' "$(seen '#launch')" -ge 1
row 'asked of another workspace' "$(lines astray | wc -l | tr -d ' ')" -eq 0
row 'joined once' "$(lines open | wc -l | tr -d ' ')" -eq 1

# Locked, on a phone that hides what is sensitive there.
adb shell settings put secure lock_screen_allow_private_notifications 0
adb shell locksettings set-pin 1234 > /dev/null
key 223
sleep 3
key 224
sleep 2
shot locked
tap 'Hang up'
sleep 4
row 'hung up on the locked phone: the server told' "$(lines leave | wc -l | tr -d ' ')" -eq 1
row 'hung up on the locked phone: no notification' "$(service)" -eq 0
adb shell locksettings clear --old 1234 > /dev/null
adb shell settings put secure lock_screen_allow_private_notifications 1
adb shell wm dismiss-keyguard

# It never comes back: two minutes of trying, one more for the person, then it ends and says so.
join ada.rings.lost20
key 3
sleep 220
row "couldn't reconnect, away: ended" "$(service)" -eq 0
row "couldn't reconnect, away: said" "$(noticed 'Call ended')" -ge 1

adb shell am force-stop "$pkg"
adb logcat -d -v time '*:W' ReactNativeJS:V > "$out/calls-log.txt" 2>&1 || true
adb logcat -b crash -d > "$out/calls-crash.txt" 2>&1 || true
exit $((failures > 0))
