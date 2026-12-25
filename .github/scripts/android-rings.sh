#!/usr/bin/env bash
# A call ringing with the app closed (ADR 0298), walked on the emulator from android-screens.sh: the preview app's
# `agentesring://` links stand for the pushes, a picture is taken of each moment, and beside it (rings.txt) what
# Android says it is playing, vibrating and showing then. An agent rings with the face `preview/kit?page=ring` saved, a
# link to walk before this one.
set -uo pipefail
out="$1"
pkg="$2"
look="$3"
said="$out/$look-rings.txt"
n=0

link() { adb shell "am start -a android.intent.action.VIEW -d 'agentesring://$1'" > /dev/null; }
# The same with no screen of the app's ever up, as an urgent push finds an app that is closed: let to start something.
closed() {
  adb shell cmd deviceidle tempwhitelist -d 60000 "$pkg" > /dev/null
  adb shell "am start-service -n $pkg/chat.agentes.pushfaces.RingPreviewService -d 'agentesring://$1'" > /dev/null
}
key() { adb shell input keyevent "$1"; }
shot() {
  n=$((n + 1))
  name="$look-rings-$(printf '%02d' "$n")-$1"
  adb exec-out screencap -p > "$out/$name.png"
  {
    echo "== $name"
    adb shell dumpsys notification --noredact | grep -E "m(Sound|Vibrate)NotificationKey|^ *NotificationRecord\(.*pkg=$pkg|mFullScreenIntent" | cut -c1-200
    adb shell dumpsys audio | grep -m1 -E "^- (requested mode|mode) *=|mMode *="
    adb shell dumpsys activity activities | grep -E "topResumedActivity|mResumedActivity" | head -1
    adb shell dumpsys window | grep -E "mShowingDream|mDreamingLockscreen|isKeyguardShowing|mKeyguardShowing|KeyguardShowing" | head -2
  } >> "$said"
}
# Where the ring's own screen has them, should Android not say (its tree waits for a screen where nothing moves).
usual() {
  set -- "$1" $(adb shell wm size | tail -1 | grep -oE '[0-9]+x[0-9]+' | tr x ' ') $(adb shell wm density | tail -1 | grep -oE '[0-9]+$')
  if [ "$1" = Decline ]; then x=$(($2 / 4)); else x=$(($2 * 3 / 4)); fi
  adb shell input tap "$x" $(($3 - 106 * $4 / 160))
}
tap() {
  adb shell rm -f /sdcard/w.xml
  adb shell uiautomator dump /sdcard/w.xml >> "$said" 2>&1
  at=$(adb exec-out cat /sdcard/w.xml | tr '>' '\n' | grep -iE "(text|content-desc)=\"$1\"" | head -1 |
    sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/')
  set -- "$1" $at
  if [ $# -lt 5 ]; then echo "no \"$1\" to press" >> "$said"; usual "$1"; return; fi
  echo "tap $1: $at" >> "$said"
  adb shell input tap $((($2 + $4) / 2)) $((($3 + $5) / 2))
}
lock() {
  sleep 2
  adb shell input keyevent 223
}
unlock() {
  key 224
  adb shell wm dismiss-keyguard
  sleep 1
  adb shell input text 1234
  key 66
  sleep 2
}

adb root > /dev/null 2>&1
adb wait-for-device
adb logcat -b all -c
adb shell am force-stop "$pkg"
adb shell cmd audio set-ringer-mode NORMAL > /dev/null 2>&1 || true
# The look before this one left it withheld.
adb shell appops set --uid "$pkg" USE_FULL_SCREEN_INTENT allow > /dev/null 2>&1 || true


[ "$look" = dark ] && exit 0
adb shell setprop log.tag.InputDispatcher V
adb shell settings put secure lock_screen_lock_after_timeout 0
adb shell locksettings set-pin 1234 > /dev/null
look_at() {
  { adb shell dumpsys input | grep -E "FocusedWindows|FocusedApplications|name=.*(Ring|Locked|Shade|StatusBar|Pointer)|touchable|RecentQueue|TouchStates|obscur" | cut -c1-260 | head -60
    adb shell dumpsys window | grep -E "mCurrentFocus|mFocusedApp|mInputMethodTarget|Occluded|occluded" | head -20
    adb shell dumpsys gfxinfo "$pkg" | sed -n 1,30p; } >> "$out/$1.txt" 2>&1
  adb shell dumpsys activity top > "$out/$1-top.txt" 2>&1
  adb exec-out cat /sdcard/w.xml > "$out/$1.xml"
}
adb shell settings put global transition_animation_scale 0
link 'start?after=6&name=Ada&kind=agent'
lock
sleep 8
tap Decline
sleep 3
shot still-declined
look_at still
unlock
adb shell settings put global transition_animation_scale 1
adb shell am force-stop "$pkg"
link 'start?after=6&name=Ada&kind=agent'
lock
sleep 8
tap Answer
for i in 1 2 3 4; do sleep 1; shot "answered-$i"; done
look_at moving
usual Answer
sleep 4
shot usual
unlock
adb shell am force-stop "$pkg"
link 'start?after=6&name=Ana%20Lima'
lock
sleep 8
key 61
key 61
key 66
sleep 3
shot keys
unlock
adb logcat -d -v time '*:W' InputDispatcher:V ReactNativeJS:V ActivityTaskManager:I InputReader:I > "$out/$look-rings-log.txt" 2>&1 || true
adb logcat -b crash -d > "$out/$look-rings-crash.txt" 2>&1 || true
exit 0
