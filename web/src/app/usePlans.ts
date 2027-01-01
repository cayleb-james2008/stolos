// How full his plans are. Asked for when it is shown and every few minutes while the window is in sight; what was said last
// stays until there is an answer.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { plansOf, type Plan } from "../../../opencode/gui/side.ts";

const EVERY_MS = 120_000;
let last: Plan[] = [];
let asked = 0;

export function usePlans(): Plan[] {
  const [plans, setPlans] = useState(last);
  useEffect(() => {
    let gone = false;
    const look = () => {
      if (document.visibilityState !== "visible" || Date.now() - asked < EVERY_MS - 1000) return;
      asked = Date.now();
      api<unknown>("/api/connections").then((r) => {
        const now = plansOf(r);
        if (now.length) last = now;
        if (!gone) setPlans(last);
      }, () => {});
    };
    look();
    const timer = window.setInterval(look, EVERY_MS);
    document.addEventListener("visibilitychange", look);
    return () => {
      gone = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, []);
  return plans;
}