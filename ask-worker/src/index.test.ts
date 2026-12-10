import { beforeEach, describe, expect, it } from "vitest";
import kb from "../../assets/chat/kb.json";
import { createHandler, resetCache, type Deps } from "./index";
import { formatNotes, SYSTEM_PROMPT } from "./claude";
import { createRanker } from "./retrieve";
import type { Env, KbEntry, KvStore } from "./types";

const KB = kb as KbEntry[];
const SITE = "https://ram.vellamsetti.com";

class MemoryKv implements KvStore {
  data = new Map<string, string>();
  async get(key: string) { return this.data.get(key) ?? null; }
  async put(key: string, value: string) { this.data.set(key, value); }
}

function env(overrides: Partial<Env> = {}): Env {
  return { ANTHROPIC_API_KEY: "test-key", RATE: new MemoryKv(), CORS_ORIGINS: SITE, ...overrides };
}

function deps(overrides: Partial<Deps> = {}): Deps & { calls: Parameters<Deps["askClaude"]>[0][] } {
  const calls: Parameters<Deps["askClaude"]>[0][] = [];
  return {
    calls,
    askClaude: async (input) => { calls.push(input); return { kind: "answer", text: "Ram led the migration." }; },
    loadKb: async () => KB,
    now: () => Date.UTC(2026, 11, 10, 12),
    ...overrides
  };
}

function ask(body: unknown, init: { origin?: string | null; method?: string; path?: string; ip?: string } = {}) {
  const headers = new Headers({ "content-type": "application/json", "cf-connecting-ip": init.ip ?? "203.0.113.5" });
  if (init.origin !== null) headers.set("origin", init.origin ?? SITE);
  return new Request(`https://ask.example${init.path ?? "/ask"}`, {
    method: init.method ?? "POST",
    headers,
    body: init.method === "OPTIONS" || init.method === "GET" ? undefined : JSON.stringify(body)
  });
}

beforeEach(() => resetCache());

describe("ask worker", () => {
  it("answers with Claude using the matching portfolio notes", async () => {
    const d = deps();
    const response = await createHandler(d)(ask({ question: "What did he do at Corsair?" }), env());
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe(SITE);
    const body = await response.json();
    expect(body.answer).toBe("Ram led the migration.");
    expect(body.link).toMatch(/^#[a-z0-9-]+$/);
    expect(d.calls).toHaveLength(1);
    expect(d.calls[0].model).toBe("claude-opus-5-5");
    expect(d.calls[0].notes.length).toBeGreaterThan(0);
    expect(d.calls[0].notes.length).toBeLessThanOrEqual(8);
    expect(d.calls[0].notes.some((note) => /corsair/i.test(note.answer))).toBe(true);
  });

  it("uses the model named in the MODEL setting", async () => {
    const d = deps();
    await createHandler(d)(ask({ question: "Which clouds has he used?" }), env({ MODEL: "claude-sonnet-5-5" }));
    expect(d.calls[0].model).toBe("claude-sonnet-5-5");
  });

  it("rejects other sites and requests with no origin", async () => {
    const d = deps();
    expect((await createHandler(d)(ask({ question: "hi" }, { origin: "https://evil.example" }), env())).status).toBe(403);
    expect((await createHandler(d)(ask({ question: "hi" }, { origin: null }), env())).status).toBe(403);
    expect(d.calls).toHaveLength(0);
  });

  it("answers the CORS preflight for the site", async () => {
    const response = await createHandler(deps())(ask(null, { method: "OPTIONS" }), env());
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-methods")).toContain("POST");
  });

  it("keeps private questions away from Claude", async () => {
    const d = deps();
    const response = await createHandler(d)(ask({ question: "What is his salary?" }), env());
    expect((await response.json()).kind).toBe("privacy");
    expect(d.calls).toHaveLength(0);
  });

  it("tells the page to fall back when no key is set", async () => {
    const d = deps();
    const response = await createHandler(d)(ask({ question: "What are his skills?" }), env({ ANTHROPIC_API_KEY: undefined }));
    expect(response.status).toBe(503);
    expect((await response.json()).fallback).toBe(true);
    expect(d.calls).toHaveLength(0);
  });

  it("limits each visitor and fails closed without KV", async () => {
    const d = deps();
    const e = env({ RATE_LIMIT_MAX: "2" });
    const handle = createHandler(d);
    expect((await handle(ask({ question: "skills" }), e)).status).toBe(200);
    expect((await handle(ask({ question: "skills" }), e)).status).toBe(200);
    expect((await handle(ask({ question: "skills" }), e)).status).toBe(429);
    expect((await handle(ask({ question: "skills" }, { ip: "198.51.100.9" }), e)).status).toBe(200);
    expect((await handle(ask({ question: "skills" }), env({ RATE: undefined }))).status).toBe(429);
  });

  it("caps questions for the whole site per day", async () => {
    const d = deps();
    const e = env({ DAILY_LIMIT: "1" });
    const handle = createHandler(d);
    expect((await handle(ask({ question: "skills" }, { ip: "192.0.2.1" }), e)).status).toBe(200);
    expect((await handle(ask({ question: "skills" }, { ip: "192.0.2.2" }), e)).status).toBe(429);
  });

  it("falls back when Claude declines or errors", async () => {
    const declined = await createHandler(deps({ askClaude: async () => ({ kind: "declined" }) }))(ask({ question: "skills" }), env());
    expect(declined.status).toBe(422);
    expect((await declined.json()).fallback).toBe(true);
    const failed = await createHandler(deps({ askClaude: async () => { throw new Error("boom"); } }))(ask({ question: "skills" }), env());
    expect(failed.status).toBe(502);
    expect((await failed.json()).fallback).toBe(true);
  });

  it("passes only a short, cleaned history", async () => {
    const d = deps();
    const history = [
      { question: "q1", answer: "a1" }, { question: "q2", answer: "a2" },
      { question: "What is his phone number?", answer: "x" }, { question: "q4", answer: "a4" }, { question: "q5", answer: "" }
    ];
    await createHandler(d)(ask({ question: "And at JPMorgan?", history }), env());
    expect(d.calls[0].history).toEqual([{ question: "q4", answer: "a4" }]);
  });

  it("rejects empty questions and bad JSON", async () => {
    const handle = createHandler(deps());
    expect((await handle(ask({ question: "   " }), env())).status).toBe(400);
    const bad = new Request("https://ask.example/ask", { method: "POST", headers: { origin: SITE }, body: "{" });
    expect((await handle(bad, env())).status).toBe(400);
  });

  it("serves health and 404s other paths", async () => {
    const handle = createHandler(deps());
    expect((await handle(ask(null, { method: "GET", path: "/health" }), env())).status).toBe(200);
    expect((await handle(ask({ question: "x" }, { path: "/other" }), env())).status).toBe(404);
  });
});

describe("prompt and retrieval", () => {
  it("ranks the most relevant notes first", () => {
    const rank = createRanker(KB);
    const top = rank("Kubernetes", 5);
    expect(top.length).toBeGreaterThan(0);
    expect(top.every((entry) => /kubernetes/i.test(JSON.stringify(entry)))).toBe(true);
    expect(rank("the and of")).toEqual([]);
  });

  it("formats notes so Claude can tell them apart from the question", () => {
    const text = formatNotes([KB[0]]);
    expect(text.startsWith("<notes>")).toBe(true);
    expect(text).toContain(KB[0].answer);
    expect(formatNotes([])).toContain("no matching notes");
    expect(SYSTEM_PROMPT).toMatch(/only from the portfolio notes/i);
  });
});
