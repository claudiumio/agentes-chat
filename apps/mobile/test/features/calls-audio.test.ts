import { beforeEach, expect, mock, test } from "bun:test";
import type { Sound, SoundKind } from "../../src/lib/call-audio";

const platform = { OS: "ios" };
mock.module("react-native", () => ({ Platform: platform }));
const calls: unknown[][] = [];
/** The phone, as modules/call-audio says it; null in a build without it. */
let phone: Sound | null = null;
let heard: ((sound: Sound) => void) | null = null;
const sensor: boolean[] = [];
mock.module("../../src/lib/call-audio", () => ({
  phoneSound: () => phone,
  watchPhoneSound: (hear: typeof heard) => {
    heard = hear;
    return () => {
      heard = null;
    };
  },
  setNearEar: (on: boolean) => void sensor.push(on),
  playInCall: () => false,
  pickSystemOutput: () => void calls.push(["list"]),
}));
mock.module("../../src/lib/sounds", () => ({ playSoundsInCall: () => void calls.push(["sounds"]) }));
mock.module("../../src/lib/voice-session", () => ({
  allowFeedbackWhileRecording: () => void calls.push(["taps"]),
  playSystemSound: () => false,
  systemSounds: false,
}));
const configured: { preferredOutputList: SoundKind[]; audioTypeOptions: unknown }[] = [];
// Required as the call starts, not imported: that is another file of the package.
mock.module(require.resolve("@livekit/react-native"), () => ({
  AndroidAudioTypePresets: { communication: { audioMode: "inCommunication", audioFocusMode: "gain" } },
  setupIOSAudioManagement: (_speaker: boolean, policy: unknown) => void calls.push(["engine", policy]),
  AudioSession: {
    configureAudio: async (c: { android: (typeof configured)[number] }) => void configured.push(c.android),
    setAppleAudioConfiguration: async (c: unknown) => void calls.push(["session", c]),
    startAudioSession: async () => void calls.push(["start"]),
    stopAudioSession: async () => void calls.push(["stop"]),
    selectAudioOutput: async (to: string) => void calls.push(["output", to]),
  },
}));
const {
  chooseInSystemList,
  chooseSound,
  leaveEar,
  noteAtCall,
  routeToSpeaker,
  soundNow,
  startCallAudioSession,
  stopCallAudioSession,
} = await import("../../src/features/calls/audio-route");

const session = (audioCategoryOptions: string[]) => ({
  audioCategory: "playAndRecord",
  audioCategoryOptions,
  audioMode: "voiceChat",
});
const EAR = session(["allowBluetooth"]);
const LOUD = session(["allowBluetooth", "defaultToSpeaker"]);
const at = (now: SoundKind, ...kinds: SoundKind[]): Sound => ({ now, outputs: kinds.map((kind) => ({ kind })) });
/** The phone says so, and whatever that sets off has run. */
const says = async (sound: Sound) => {
  phone = sound;
  heard?.(sound);
  await Bun.sleep(0);
};
const outputs = () => calls.filter(([what]) => what === "output").map(([, to]) => to);
const inCall = { running: true, camera: false, fullScreen: false };

beforeEach(async () => {
  await stopCallAudioSession();
  noteAtCall({ ...inCall, running: false });
  for (const list of [calls, configured, sensor]) list.length = 0;
  platform.OS = "ios";
  phone = null;
});

test("on an iPhone a call can record before its session starts, and the audio engine keeps it so", async () => {
  await startCallAudioSession();
  expect(calls).toEqual([
    ["sounds"],
    ["engine", { recording: LOUD, playout: LOUD }],
    ["session", LOUD],
    ["start"],
    // Taps felt while the microphone is open: asked for once the session runs, again with each one.
    ["taps"],
  ]);
});

test("off the loudspeaker, the engine starting again doesn't bring it back", async () => {
  await routeToSpeaker(false);
  expect(calls).toEqual([
    ["engine", { recording: EAR, playout: EAR }],
    ["session", EAR],
  ]);
});

test("an iPhone with something connected starts there: the loudspeaker is never asked for over it", async () => {
  phone = at("bluetooth", "earpiece", "speaker", "bluetooth");
  await startCallAudioSession();
  expect(calls).toContainEqual(["session", EAR]);
  calls.length = 0;
  // Chosen all the same, it goes over the headset; off again, back to it.
  await chooseSound("speaker");
  expect(calls).toEqual([["output", "force_speaker"]]);
  await routeToSpeaker(false);
  expect(outputs()).toEqual(["force_speaker", "default"]);
});

test("Android routes the sound by its output and keeps the iPhone's session out of it", async () => {
  platform.OS = "android";
  await startCallAudioSession();
  await routeToSpeaker(false);
  expect(calls).toEqual([["sounds"], ["start"], ["taps"], ["output", "earpiece"]]);
  expect(configured).toEqual([
    {
      preferredOutputList: ["bluetooth", "headset", "speaker", "earpiece"],
      // The person's music comes back after the call.
      audioTypeOptions: { audioMode: "inCommunication", audioFocusMode: "gainTransient" },
    },
  ]);
});

test("a call that starts at the ear prefers it to the loudspeaker, and what is connected to both", async () => {
  platform.OS = "android";
  await startCallAudioSession({ speaker: false });
  expect(configured[0]?.preferredOutputList).toEqual(["bluetooth", "headset", "earpiece", "speaker"]);
});

test("with headphones in, the loudspeaker off goes to them: Android has no earpiece to give then", async () => {
  platform.OS = "android";
  phone = at("speaker", "speaker", "headset");
  await startCallAudioSession();
  await routeToSpeaker(false);
  expect(outputs()).toEqual(["headset"]);
});

test("where the sound is comes from the phone, never from the press", async () => {
  platform.OS = "android";
  phone = at("earpiece", "earpiece", "speaker");
  await startCallAudioSession({ speaker: false });
  await routeToSpeaker(true);
  expect(soundNow().now).toBe("earpiece");
  await says(at("speaker", "earpiece", "speaker"));
  expect(soundNow().now).toBe("speaker");
});

test("headphones in, earbuds late, headphones out: the sound goes with them and comes back to the ear", async () => {
  platform.OS = "android";
  phone = at("earpiece", "earpiece", "speaker");
  await startCallAudioSession({ speaker: false });
  await says(at("headset", "speaker", "headset"));
  await says(at("speaker", "earpiece", "speaker"));
  await says(at("earpiece", "earpiece", "speaker"));
  await says(at("earpiece", "earpiece", "speaker", "bluetooth"));
  expect(outputs()).toEqual(["headset", "earpiece", "bluetooth"]);
});

test("a call that comes back stays where it was: at the ear, no loudspeaker in between", async () => {
  platform.OS = "android";
  phone = at("speaker", "earpiece", "speaker");
  await startCallAudioSession({ speaker: true });
  await chooseSound("earpiece");
  await says(at("earpiece", "earpiece", "speaker"));
  calls.length = 0;
  await startCallAudioSession({ speaker: true, again: true });
  expect(configured.at(-1)?.preferredOutputList).toEqual(["earpiece", "bluetooth", "headset", "speaker"]);
  expect(outputs()).toEqual([]);
  // Still the person's choice.
  await leaveEar();
  expect(outputs()).toEqual([]);
});

test("the camera on takes a call from the ear, unless the person chose where it sounds", async () => {
  platform.OS = "android";
  phone = at("earpiece", "earpiece", "speaker");
  await startCallAudioSession({ speaker: false });
  await leaveEar();
  expect(outputs()).toEqual(["speaker"]);
  await startCallAudioSession({ speaker: false });
  chooseInSystemList();
  await leaveEar();
  expect(outputs()).toEqual(["speaker"]);
});

test("the proximity sensor is on only at the ear, and off with any end of the call", async () => {
  platform.OS = "android";
  phone = at("earpiece", "earpiece", "speaker");
  await startCallAudioSession({ speaker: false });
  noteAtCall(inCall);
  noteAtCall({ ...inCall });
  expect(sensor).toEqual([true]);
  await says(at("speaker", "earpiece", "speaker"));
  await says(at("earpiece", "earpiece", "speaker"));
  noteAtCall({ ...inCall, camera: true });
  noteAtCall(inCall);
  noteAtCall({ ...inCall, running: false });
  expect(sensor).toEqual([true, false, true, false, true, false]);
});

test("a build without the module: the button shows what was pressed, and nothing else breaks", async () => {
  platform.OS = "android";
  await startCallAudioSession({ speaker: false });
  expect(soundNow()).toEqual(at("earpiece", "earpiece", "speaker"));
  await routeToSpeaker(true);
  expect(soundNow().now).toBe("speaker");
});
