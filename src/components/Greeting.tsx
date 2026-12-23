"use client";

import { useEffect, useState } from "react";

const BY_PERIOD = { night: "Burning the midnight oil", morning: "Good morning", afternoon: "Good afternoon", evening: "Good evening" } as const;
/** Greetings that fit any time of day. */
const ANY = [
  "Welcome back", "Hello there", "Hey there", "Good to see you", "Nice to see you", "Glad you're here", "Ready when you are", "Let's get to it",
  "Here we go", "Back at it", "Howdy", "Hi there", "Greetings", "Look who's here", "Let's see what's moving", "Onward",
];
const SEEN = "fs:greet-seen";
const RECENT = "fs:greet-recent";

/**
 * The Home heading (decision 236). The first visit to Home in each part of the day (morning, afternoon, evening: the first time that day,
 * and again once it turns afternoon or evening) says the time-of-day greeting; every later visit picks one of the time-free greetings at
 * random, never one of the last few it used. What it has done is remembered per browser. It is chosen after the page loads, so the heading
 * fades in instead of flashing the wrong one.
 */
export function Greeting({ period, today }: { period: keyof typeof BY_PERIOD; today: string }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let pick: string = BY_PERIOD[period];
    try {
      const key = `${today}:${period}`;
      if (localStorage.getItem(SEEN) !== key) {
        localStorage.setItem(SEEN, key);
      } else {
        const recent: string[] = JSON.parse(localStorage.getItem(RECENT) ?? "[]");
        const pool = ANY.filter((g) => !recent.includes(g));
        pick = pool[Math.floor(Math.random() * pool.length)];
        localStorage.setItem(RECENT, JSON.stringify([pick, ...recent].slice(0, 5)));
      }
    } catch { /* storage blocked: it just says the time-of-day greeting */ }
    setText(pick);
  }, [period, today]);
  return <h1 style={{ opacity: text ? 1 : 0, transition: "opacity .25s ease" }}>{text ?? BY_PERIOD[period]}</h1>;
}
