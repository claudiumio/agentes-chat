/** Trial only: walks a call through its page and its bar, on the made-up workspace. */

import { useEffect, useMemo, useState } from "react";
import { Linking, Platform, Settings } from "react-native";
import { setLocale } from "@/providers/i18n";
import { keys } from "@agenteschat/client";
import { useQueryClient } from "@tanstack/react-query";
import { useOrg } from "@/providers/org";
import { closeToHome, router } from "@/ui/navigation";
import { ADA_ID, ENG_ID, ORG_ID } from "../../../../web/test/fake-api";
import { sayInCall } from "../../../pictures/calls";
import { DM_ADA_ID } from "../../../pictures/worlds";
import { callNow, leaveCall, markActive, setCamera, setCaptions, setMic } from "../calls/session";
import { type TourStep, useTour } from "./tour";

const askedOf = (url: unknown) => /callTour=([a-z-]+)/.exec(String(url ?? ""))?.[1] ?? null;

export function CallTour() {
  const [tour, setTour] = useState<string | null>(() =>
    Platform.OS === "ios" ? askedOf(Settings.get("perfOpen")) : null,
  );
  useEffect(() => {
    void Linking.getInitialURL().then((url) => {
      const asked = askedOf(url);
      if (asked) setTour(asked);
    });
  }, []);
  return tour ? <Walk tour={tour} /> : null;
}

const org = "acme";
const DM = `${org}_${DM_ADA_ID}`;
const ENG = `${org}_${ENG_ID}`;
const go = (to: string) => () => router.push(to as never);
const join = (id: string) => go(`/call/${id}?answer=1`);
const LONG = 7000;
const says = (id: string, state: string) => () =>
  sayInCall(id, { from: `a:${ADA_ID}`, kind: "activity", activity: state });
const caption = (id: string, n: number, speaker: string, text: string) =>
  sayInCall(id, {
    from: `a:${ADA_ID}`,
    kind: "caption",
    caption: { id: `c${n}`, speaker, text, final: true, lang: "en" },
  });

function Walk({ tour }: { tour: string }) {
  const { setOrgId } = useOrg();
  const qc = useQueryClient();
  useEffect(() => setOrgId(ORG_ID), [setOrgId]);
  const steps = useMemo((): TourStep[] => {
    const [kind, lang] = tour.split("-");
    const speak: TourStep[] = lang
      ? [{ name: "lang", ms: 500, quiet: true, run: () => setLocale((lang === "pt" ? "pt-BR" : lang) as never) }]
      : [];
    const end: TourStep[] = [
      { name: "ended", ms: 4500, run: () => void leaveCall("ended") },
      { name: "ended-gone", ms: 1000 },
      { name: "done", ms: 0 },
    ];
    const one = `${DM}_ada_rings`;
    if (kind === "one")
      return [
        ...speak,
        { name: "ring", ms: 1500, run: go(`/call/${one}`) },
        { name: "answering", ms: LONG, run: join(one) },
        { name: "one", ms: 1000 },
        { name: "one-thinking", ms: 1000, run: says(one, "thinking") },
        { name: "one-muted", ms: 1000, run: () => void setMic(false) },
        {
          name: "one-captions",
          ms: 1000,
          run: () => {
            setCaptions(true);
            says(one, "listening")();
            caption(one, 1, "u:u-walter", "What do we have today?");
            caption(
              one,
              2,
              `a:${ADA_ID}`,
              "Three things: the login fix, the weekly report and a call with the design team at four.",
            );
          },
        },
        { name: "bar-home", ms: 1000, run: () => router.back() },
        { name: "bar-chat", ms: 5000, run: go(`/chat/${ENG_ID}`) },
        { name: "bar-settings", ms: 1000, run: go("/settings") },
        { name: "bar-general", ms: 1000, run: go("/settings/general") },
        { name: "bar-file", ms: 1000, run: go("/file/file-first") },
        { name: "bar-agent", ms: 1000, run: go(`/agent/${ADA_ID}`) },
        { name: "bar-me", ms: 1000, run: go("/me") },
        { name: "bar-drive", ms: 1000, run: go("/drive") },
        { name: "bar-chats-dm", ms: 1000, run: go(`/chat/${DM_ADA_ID}`) },
        { name: "bar-invite", ms: 1000, run: go("/invite/abcdefgh12345678abcdefgh12345678") },
        { name: "one-back", ms: 1000, run: () => router.dismissTo(`/call/${one}` as never) },
        { name: "one-twice", ms: 1000, run: go(`/call/${one}`) },
        { name: "under-it", ms: 1000, run: () => router.back() },
        { name: "bar-sheet", ms: 1000, run: go("/new") },
        { name: "one-over-sheet", ms: 1000, run: go(`/call/${one}`) },
        ...end,
      ];
    if (kind === "edge")
      return [
        { name: "ring", ms: 1500, run: go(`/call/${one}`) },
        { name: "answering", ms: LONG, run: join(one) },
        {
          name: "captions",
          ms: 1000,
          run: () => {
            setCaptions(true);
            caption(one, 1, "u:u-walter", "What do we have today?");
            caption(one, 2, `a:${ADA_ID}`, "Three things: the login fix, the weekly report and a call at four.");
          },
        },
        { name: "home", ms: 1000, run: () => router.back() },
        { name: "sheet", ms: 1000, run: go("/new") },
        { name: "invite", ms: 1000, run: go("/invite/abcdefgh12345678abcdefgh12345678") },
        {
          name: "from-invite",
          ms: 1000,
          run: () => {
            closeToHome();
            router.push(`/call/${one}` as never);
          },
        },
        { name: "back-home", ms: 1000, run: () => router.back() },
        ...end,
      ];
    if (kind === "susp")
      return [
        { name: "one", ms: LONG, run: join(one), quiet: true },
        { name: "home", ms: 1500, run: () => router.back() },
        {
          name: "suspended",
          ms: 3000,
          run: () => {
            const orgs = (globalThis as any).trialState.me.organizations;
            const north = orgs.find((o: any) => o.name === "Northwind");
            north.standing = { state: "suspended", reason: null, cloud: true };
            void qc.invalidateQueries({ queryKey: keys.me }).then(() => setOrgId(north.id));
          },
        },
        { name: "suspended-later", ms: 1500 },
        { name: "suspended-pressed", ms: 3000, run: go(`/call/${one}`) },
        { name: "suspended-call", ms: 500 },
        { name: "done", ms: 0 },
      ];
    if (kind === "chat")
      return [
        { name: "chat-eng", ms: 2000, run: go(`/chat/${ENG_ID}`) },
        { name: "chat-dm", ms: 2000, run: go(`/chat/${DM_ADA_ID}`) },
        { name: "done", ms: 0 },
      ];
    if (kind === "lang")
      return [
        ...speak,
        { name: "one", ms: LONG, run: join(one), quiet: true },
        { name: "one-thinking", ms: 1000, run: says(one, "thinking") },
        { name: "bar-chat", ms: 5000, run: go(`/chat/${ENG_ID}`) },
        { name: "left", ms: 1500, quiet: true, run: () => void leaveCall("left") },
        { name: "three", ms: LONG, run: join(`${ENG}_ada_joao_rings`), quiet: true },
        { name: "three-shown", ms: 5000 },
        ...end,
      ];
    const three = `${ENG}_ada_joao_rings`;
    const seven = `${ENG}_ada_atlas_joao_p1_p2_p3_rings`;
    const joao = `${ENG}_joao_films_rings`;
    const lost = `${DM}_ada_lost9_rings`;
    return [
      ...speak,
      { name: "three-joins", ms: LONG, run: join(three), quiet: true },
      { name: "three", ms: 5000 },
      { name: "alone-left", ms: 1500, quiet: true, run: () => void leaveCall("left") },
      { name: "seven-joins", ms: LONG, run: join(seven), quiet: true },
      { name: "seven", ms: 5000 },
      { name: "seven-left", ms: 1500, quiet: true, run: () => void leaveCall("left") },
      { name: "filmed-joins", ms: LONG, run: join(joao), quiet: true },
      { name: "filmed", ms: 5000 },
      { name: "filmed-mine", ms: 5000, run: () => void setCamera(true) },
      { name: "filmed-bar", ms: 5000, run: () => router.back() },
      { name: "filmed-left", ms: 1500, quiet: true, run: () => void leaveCall("left") },
      { name: "alone-joins", ms: LONG, run: join(`${ENG}_rings`), quiet: true },
      { name: "alone", ms: 5000 },
      { name: "alone-left2", ms: 1500, quiet: true, run: () => void leaveCall("left") },
      { name: "lost-joins", ms: 14000, run: join(lost), quiet: true },
      { name: "reconnecting", ms: 5000 },
      { name: "reconnecting-bar", ms: 1000, run: () => router.back() },
      {
        name: "elsewhere",
        ms: 3000,
        run: () => Platform.OS === "android" && setOrgId("00000000-0000-4000-8000-000000000002"),
      },
      { name: "elsewhere-bar", ms: 500 },
      {
        name: "failed",
        ms: 1000,
        run: () => {
          markActive();
          if (callNow()) void leaveCall("failed");
        },
      },
      { name: "done", ms: 0 },
    ];
  }, [tour, setOrgId, qc]);
  useTour(steps, 4000);
  return null;
}
