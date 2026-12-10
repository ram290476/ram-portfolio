import Anthropic from "@anthropic-ai/sdk";
import { isSensitive, PRIVACY_REPLY, validKnowledge } from "../../assets/chat/chat.js";
import { askClaude as defaultAskClaude, DEFAULT_MODEL, type AskClaude } from "./claude";
import { allow } from "./ratelimit";
import { createRanker, type Ranker } from "./retrieve";
import type { Env, KbEntry, Turn } from "./types";

const KB_TTL_MS = 10 * 60 * 1000;
const MAX_QUESTION = 500;
const MAX_ANSWER = 1500;
const MAX_TURNS = 3;

export interface Deps {
  askClaude: AskClaude;
  loadKb: (env: Env) => Promise<KbEntry[]>;
  now: () => number;
}

let kbCache: { at: number; entries: KbEntry[]; rank: Ranker } | null = null;

export function resetCache(): void {
  kbCache = null;
}

async function fetchKb(env: Env): Promise<KbEntry[]> {
  const origin = (env.SITE_ORIGIN || "https://ram.vellamsetti.com").replace(/\/+$/, "");
  const response = await fetch(`${origin}/assets/chat/kb.json`, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`kb.json returned ${response.status}`);
  const data: unknown = await response.json();
  if (!validKnowledge(data)) throw new Error("kb.json failed validation");
  return data as KbEntry[];
}

const defaultDeps: Deps = { askClaude: defaultAskClaude, loadKb: fetchKb, now: () => Date.now() };

function allowedOrigins(env: Env): string[] {
  return (env.CORS_ORIGINS || "https://ram.vellamsetti.com").split(",").map((item) => item.trim()).filter(Boolean);
}

function json(origin: string | null, status: number, body: unknown): Response {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    vary: "Origin"
  });
  if (origin) headers.set("access-control-allow-origin", origin);
  return new Response(JSON.stringify(body), { status, headers });
}

function clientIp(request: Request): string {
  return request.headers.get("cf-connecting-ip")
    || request.headers.get("x-forwarded-for")?.split(",")[0].trim()
    || "unknown";
}

function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function cleanHistory(value: unknown): Turn[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(-MAX_TURNS)
    .map((turn) => ({ question: cleanText(turn?.question, MAX_QUESTION), answer: cleanText(turn?.answer, MAX_ANSWER) }))
    .filter((turn) => turn.question && turn.answer && !isSensitive(turn.question));
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

async function ranker(env: Env, deps: Deps): Promise<Ranker> {
  if (kbCache && deps.now() - kbCache.at < KB_TTL_MS) return kbCache.rank;
  const entries = await deps.loadKb(env);
  kbCache = { at: deps.now(), entries, rank: createRanker(entries) };
  return kbCache.rank;
}

/** Notes for one question: the best matches, plus the overview so broad questions have context. */
function notesFor(rank: Ranker, question: string): KbEntry[] {
  const matches = rank(question, 8);
  const about = kbCache?.entries.find((entry) => entry.id === "about");
  return about && !matches.includes(about) ? [about, ...matches.slice(0, 7)] : matches;
}

export function createHandler(deps: Deps = defaultDeps) {
  return async function handle(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("origin");
    const allowed = origin !== null && allowedOrigins(env).includes(origin);
    const path = new URL(request.url).pathname;

    if (path === "/health" && request.method === "GET") return json(allowed ? origin : null, 200, { ok: true });
    if (path !== "/ask" && path !== "/api/ask") return json(allowed ? origin : null, 404, { error: "Not found." });
    if (!allowed) return json(null, 403, { error: "Origin is not allowed." });

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          vary: "Origin",
          "access-control-allow-origin": origin,
          "access-control-allow-methods": "POST, OPTIONS",
          "access-control-allow-headers": "Content-Type",
          "access-control-max-age": "86400"
        }
      });
    }
    if (request.method !== "POST") return json(origin, 405, { error: "Use POST." });

    let body: { question?: unknown; history?: unknown };
    try {
      body = await request.json();
    } catch {
      return json(origin, 400, { error: "Send JSON with a question." });
    }
    const question = cleanText(body?.question, MAX_QUESTION);
    if (!question) return json(origin, 400, { error: "Send a question." });
    if (isSensitive(question)) return json(origin, 200, { answer: PRIVACY_REPLY, kind: "privacy" });

    if (!env.ANTHROPIC_API_KEY) return json(origin, 503, { error: "Ask Ram is not set up yet.", fallback: true });

    const windowSeconds = positiveInt(env.RATE_LIMIT_WINDOW_SECONDS, 3600);
    const bucket = Math.floor(deps.now() / 1000 / windowSeconds);
    const day = new Date(deps.now()).toISOString().slice(0, 10);
    const visitorOk = await allow(env.RATE, [`ask:ip:${clientIp(request)}:${bucket}`], positiveInt(env.RATE_LIMIT_MAX, 20), windowSeconds);
    if (!visitorOk) return json(origin, 429, { error: "Too many questions for now.", fallback: true });
    const siteOk = await allow(env.RATE, [`ask:day:${day}`], positiveInt(env.DAILY_LIMIT, 300), 2 * 86400);
    if (!siteOk) return json(origin, 429, { error: "Ask Ram is resting for today.", fallback: true });

    let rank: Ranker;
    try {
      rank = await ranker(env, deps);
    } catch {
      return json(origin, 502, { error: "Portfolio notes are unavailable.", fallback: true });
    }
    const notes = notesFor(rank, question);
    const top = notes.find((entry) => entry.id !== "about") || notes[0];

    try {
      const outcome = await deps.askClaude({
        apiKey: env.ANTHROPIC_API_KEY,
        model: env.MODEL || DEFAULT_MODEL,
        question,
        notes,
        history: cleanHistory(body?.history)
      });
      if (outcome.kind === "declined") return json(origin, 422, { error: "No answer for that one.", fallback: true });
      return json(origin, 200, {
        answer: outcome.text.slice(0, 2000),
        kind: "answer",
        link: top?.link,
        topic: top?.topic,
        sources: notes.map((entry) => entry.id)
      });
    } catch (error) {
      const status = error instanceof Anthropic.RateLimitError ? 429 : 502;
      console.log(JSON.stringify({ event: "ask_error", type: error instanceof Error ? error.constructor.name : "unknown" }));
      return json(origin, status, { error: "Claude could not answer right now.", fallback: true });
    }
  };
}

const handle = createHandler();

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handle(request, env);
  }
};
