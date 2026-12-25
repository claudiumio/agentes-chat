import type { AppleAudioConfiguration } from "@livekit/react-native";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import {
  phoneSound,
  pickSystemOutput,
  type Sound,
  type SoundKind,
  setNearEar,
  watchPhoneSound,
} from "@/lib/call-audio";
import { playSoundsInCall } from "@/lib/sounds";
import { allowFeedbackWhileRecording } from "@/lib/voice-session";
import { followConnected, isConnected, leavesEar, nearEar, offSpeaker } from "./sound-rules";

/** Loaded with the call: the button that reads where the sound is comes with screens the app opens without one. */
const library = () => require("@livekit/react-native") as typeof import("@livekit/react-native");

/** What a build that can't ask the phone goes by: its own two outputs, where the app last put the sound. */
const OWN: Sound["outputs"] = [{ kind: "earpiece" }, { kind: "speaker" }];
/** As the phone last said, in a call or since the last one. */
let sound: Sound = { outputs: OWN, now: "speaker" };
/** Where this call began among the phone's own two: back there once what was connected goes. */
let loud = true;
/** The person chose where it sounds: nothing else moves it from the ear. */
let chosen = false;
let atCall = { running: false, camera: false, fullScreen: false };
let sensorOn = false;
let unwatch: (() => void) | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const soundNow = () => sound;
/** Where the call's sound can go and where it is: what the phone says, never what was pressed. */
export const useSound = () => useSyncExternalStore(subscribe, soundNow, soundNow);

function setSound(next: Sound) {
  sound = next;
  for (const l of listeners) l();
  turnSensor();
}

function turnSensor() {
  const on = nearEar(atCall, sound.now);
  if (on === sensorOn) return;
  sensorOn = on;
  setNearEar(on);
}

/** The call as it is now, for the screen that goes dark at the ear. Not `running`: the sensor is off. */
export function noteAtCall(call: typeof atCall) {
  atCall = call;
  turnSensor();
}

function hear(next: Sound) {
  const to = followConnected(sound, next, loud);
  setSound(next);
  if (to) void route(to).catch(() => undefined);
}

/** Android says nothing of a new route before version 10: it is read again this long after one is asked for. */
const SETTLE_MS = 500;

async function route(to: SoundKind) {
  const known = phoneSound() !== null;
  if (!known) setSound({ outputs: OWN, now: to });
  const { AudioSession } = library();
  if (Platform.OS === "android") {
    await AudioSession.selectAudioOutput(to);
    if (known) setTimeout(() => unwatch && hear(phoneSound() ?? sound), SETTLE_MS);
    return;
  }
  const connected = sound.outputs.some((o) => isConnected(o.kind));
  // The session's option for the loudspeaker gives way to what is connected: over it, it takes the system's override.
  if (connected && to === "speaker") return AudioSession.selectAudioOutput("force_speaker");
  await appleCallAudio(to === "speaker");
  if (connected) await AudioSession.selectAudioOutput("default");
}

/** The person picked where it sounds. */
export function chooseSound(to: SoundKind) {
  chosen = true;
  return route(to);
}

export const routeToSpeaker = (on: boolean) => chooseSound(on ? "speaker" : offSpeaker(sound));

/** The iPhone's own list of what the sound can go to. */
export function chooseInSystemList() {
  chosen = true;
  pickSystemOutput();
}

/** My camera came on or a screen opened full size: from the ear to the loudspeaker, unless the person chose. */
export async function leaveEar() {
  if (leavesEar(sound, chosen)) await route("speaker");
}

/**
 * The iPhone's session for a call. WebRTC's audio engine never sets one by itself: left in the app's own category
 * (`appAudio`, which can't record), the microphone never opens and nobody hears this person. So it is set now, and kept
 * by the engine each time it starts or changes.
 */
function appleCallAudio(speaker: boolean) {
  const session: AppleAudioConfiguration = {
    audioCategory: "playAndRecord",
    audioCategoryOptions: speaker ? ["allowBluetooth", "defaultToSpeaker"] : ["allowBluetooth"],
    audioMode: "voiceChat",
  };
  const { AudioSession, setupIOSAudioManagement } = library();
  setupIOSAudioManagement(speaker, { recording: session, playout: session });
  return AudioSession.setAppleAudioConfiguration(session);
}

/**
 * The call's audio session: a voice call's mode, what is connected first, then the loudspeaker or the ear. `again`, the
 * same call coming back: where it was, whatever `speaker` says.
 */
export async function startCallAudioSession({
  speaker = true,
  again = false,
}: {
  speaker?: boolean | undefined;
  again?: boolean | undefined;
} = {}) {
  const { AndroidAudioTypePresets, AudioSession } = library();
  const kept = again ? sound.now : null;
  if (!again) {
    loud = speaker;
    chosen = false;
  }
  setSound(phoneSound() ?? { outputs: OWN, now: kept ?? (speaker ? "speaker" : "earpiece") });
  unwatch ??= watchPhoneSound(hear);
  playSoundsInCall();
  const order: SoundKind[] = [
    "bluetooth",
    "headset",
    ...(loud ? (["speaker", "earpiece"] as const) : (["earpiece", "speaker"] as const)),
  ];
  await AudioSession.configureAudio({
    android: {
      preferredOutputList: kept ? [kept, ...order.filter((kind) => kind !== kept)] : order,
      // For the call's length only: the person's music goes on after it.
      audioTypeOptions: { ...AndroidAudioTypePresets.communication, audioFocusMode: "gainTransient" },
    },
  });
  if (Platform.OS === "ios")
    await appleCallAudio((kept ? kept === "speaker" : loud) && !sound.outputs.some((o) => isConnected(o.kind)));
  await AudioSession.startAudioSession();
  allowFeedbackWhileRecording();
}

export async function stopCallAudioSession() {
  unwatch?.();
  unwatch = null;
  await library().AudioSession.stopAudioSession();
}
export const __fake = (next: Sound) => setSound(next);
