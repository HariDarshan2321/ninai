"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
const endpoint = "https://eu.i.posthog.com/i/v0/e/";
const choiceCookie = "ninai_setup_analytics";
const idCookie = "ninai_setup_analytics_id";
const stages = [
  ["sign_in", "Sign-up or sign-in"],
  ["download", "Downloading the installer"],
  ["install", "Running the Mac installer"],
  ["connect", "Connecting the assistants"],
  ["recall", "Recalling the first decision"],
  ["completed", "I completed the handoff"],
] as const;

type Choice = "allow" | "decline";
type Stage = (typeof stages)[number][0];
type SetupEvent = "setup_guide_viewed" | "setup_signup_clicked" | "setup_signin_clicked"
  | "setup_walkthrough_started" | "setup_step_tried" | "setup_outcome_reported";

function readCookie(name: string) {
  return document.cookie.split("; ").find((entry) => entry.startsWith(name + "="))?.slice(name.length + 1);
}

function writeCookie(name: string, value: string, age = 30 * 86400) {
  document.cookie = `${name}=${value}; Path=/install; Max-Age=${age}; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
}

function referralSource() {
  if (!document.referrer) return "direct_or_unknown";
  const hostname = new URL(document.referrer).hostname.replace(/^www\./, "");
  if (hostname === "reddit.com" || hostname === "old.reddit.com" || hostname === "out.reddit.com") return "reddit";
  if (hostname === "producthunt.com") return "product_hunt";
  if (hostname === "peerpush.com") return "peerpush";
  if (hostname === location.hostname.replace(/^www\./, "")) return "ninai";
  return "other";
}

async function capture(event: SetupEvent, properties: { step_number?: number; stage?: Stage } = {}) {
  const id = readCookie(idCookie);
  if (!token || readCookie(choiceCookie) !== "allow" || !id) return false;
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "omit",
      referrerPolicy: "no-referrer",
      keepalive: true,
      body: JSON.stringify({
        api_key: token,
        distinct_id: id,
        event,
        properties: { "$process_person_profile": false, "$geoip_disable": true, source: referralSource(), ...properties },
      }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export function recordSetupStep(step: number) {
  void capture("setup_step_tried", { step_number: step });
}

export function recordWalkthroughStart() {
  void capture("setup_walkthrough_started");
}

export function SetupAccountLink({ mode, href, className, children }: {
  mode: "signup" | "signin";
  href: string;
  className: string;
  children: ReactNode;
}) {
  return <a href={href} className={className} onClick={() => {
    void capture(mode === "signup" ? "setup_signup_clicked" : "setup_signin_clicked");
  }}>{children}</a>;
}

export default function InstallAnalytics() {
  const [choice, setChoice] = useState<Choice>();
  const [stage, setStage] = useState<Stage | "">("");
  const [report, setReport] = useState("");
  const [sending, setSending] = useState(false);
  const viewed = useRef(false);

  function recordView() {
    if (!viewed.current) {
      viewed.current = true;
      void capture("setup_guide_viewed");
    }
  }

  useEffect(() => {
    if (!token) return;
    const saved = readCookie(choiceCookie);
    if (saved === "allow" && readCookie(idCookie)) {
      setChoice(saved);
      recordView();
    } else if (saved === "decline") {
      setChoice(saved);
    }
  }, []);

  function choose(next: Choice) {
    if (next === "allow") {
      if (!readCookie(idCookie)) writeCookie(idCookie, crypto.randomUUID());
    } else {
      writeCookie(idCookie, "", 0);
      viewed.current = false;
    }
    writeCookie(choiceCookie, next);
    if (readCookie(choiceCookie) !== next || (next === "allow" && !readCookie(idCookie))) {
      setReport("Your browser did not save the choice.");
      return;
    }
    setChoice(next);
    setReport("");
    if (next === "allow") recordView();
  }

  async function reportOutcome(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!stage || sending) return;
    setSending(true);
    const sent = await capture("setup_outcome_reported", { stage });
    setSending(false);
    setReport(sent ? "Thanks for reporting your setup result." : "Could not send your result. Please try again.");
  }

  if (!token) return null;

  return <section className="mode-section shell" id="analytics" aria-labelledby="setup-analytics-title">
    <div className="mode-card">
      <h2 id="setup-analytics-title">Help improve setup</h2>
      <p>Optional analytics use a cookie for up to 30 days. They measure this guide’s signup links, walkthrough steps, and any setup result you choose to report. <a href="/privacy/#setup-analytics">Read about setup analytics</a>.</p>
      <div className="hero-actions">
        {choice !== "allow" && <button className="button button--ink" type="button" onClick={() => choose("allow")}>Allow analytics</button>}
        {choice !== "decline" && <button className="button button--ink" type="button" onClick={() => choose("decline")}>
          {choice === "allow" ? "Turn off analytics" : "Decline analytics"}
        </button>}
      </div>
      {choice === "allow" && <form onSubmit={reportOutcome}>
        <p><label htmlFor="setup-result">Where did you get stuck?</label></p>
        <select id="setup-result" value={stage} onChange={(event) => {
          const selected = stages.find(([value]) => value === event.target.value);
          setStage(selected?.[0] ?? "");
          setReport("");
        }}>
          <option value="">Choose a step or report success</option>
          {stages.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>{" "}
        <button className="button button--ink" type="submit" disabled={!stage || sending}>Send setup result</button>
      </form>}
      <p role="status">{report || (choice === "allow" ? "Analytics are on." : choice === "decline" ? "Analytics are off." : "")}</p>
    </div>
  </section>;
}
