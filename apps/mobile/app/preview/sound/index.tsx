import { playSound } from "@agenteschat/client/lib/sounds";
import { useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { View } from "react-native";
import {
  __fake,
  chooseInSystemList,
  leaveEar,
  noteAtCall,
  startCallAudioSession,
  stopCallAudioSession,
  useSound,
} from "@/features/calls/audio-route";
import { RoundControl } from "@/features/calls/parts";
import { SoundControl } from "@/features/calls/SoundControl";
import { callAudio, endCallAudio } from "@/lib/audio-mode";
import { Button, Text } from "@/ui";

const say = (what: string) => console.log(`[sound] ${what}`);
const call = { running: true, camera: false, fullScreen: false };

/** Trial only: the call's sound without a call, walked by android-sound.sh. */
export default function PreviewSound() {
  const { speaker, list } = useLocalSearchParams<{ speaker?: string; list?: string }>();
  useEffect(() => {
    if (!list) return;
    const shown = setTimeout(chooseInSystemList, 20_000);
    return () => clearTimeout(shown);
  }, [list]);
  const sound = useSound();
  useEffect(() => say(`now ${JSON.stringify(sound)}`), [sound]);
  useEffect(() => {
    callAudio(() => undefined);
    startCallAudioSession({ speaker: speaker === "1" }).then(
      () => {
        noteAtCall(call);
        say("started");
      },
      (error) => say(`failed ${error}`),
    );
    // Android forgets where an app's call sounds once it has been silent for 6 seconds, which no call is.
    const heard = setInterval(() => playSound("mute"), 1_000);
    return () => clearInterval(heard);
  }, [speaker]);
  return (
    <View style={{ flex: 1, justifyContent: "center", gap: 8, padding: 16 }}>
      <Text variant="body">{JSON.stringify(sound)}</Text>
      <Button label="Do camera" onPress={() => void leaveEar().then(() => noteAtCall({ ...call, camera: true }))} />
      <Button label="Do again" onPress={() => void startCallAudioSession({ again: true }).then(() => say("again"))} />
      <Button label="Do beep" onPress={() => playSound("mute")} />
      <Button
        label="Do buds"
        onPress={() =>
          __fake({
            now: "bluetooth",
            outputs: [
              { kind: "earpiece" },
              { kind: "speaker" },
              { kind: "bluetooth", name: "Ada's earbuds with a long name" },
            ],
          })
        }
      />
      <Button
        label="Do ear"
        onPress={() => __fake({ now: "earpiece", outputs: [{ kind: "earpiece" }, { kind: "speaker" }] })}
      />
      <Button
        label="Do end"
        onPress={() => {
          noteAtCall({ ...call, running: false });
          void stopCallAudioSession()
            .then(endCallAudio)
            .then(() => say("ended"));
        }}
      />
      <View style={{ flexDirection: "row", justifyContent: "space-around" }}>
        <RoundControl icon="micOff" label="Microphone" checked={false} on onPress={() => undefined} />
        <RoundControl icon="video" label="Camera" checked={false} onPress={() => undefined} />
        <SoundControl />
        <RoundControl icon="callEnd" label="Leave" danger onPress={() => undefined} />
      </View>
    </View>
  );
}
