import { afterEach, describe, expect, it, vi } from "vitest";
import { askClaude } from "./claude";

function reply(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

const base = {
  id: "msg_test", type: "message", role: "assistant", model: "claude-opus-5-5",
  stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5 }
};
const input = {
  apiKey: "test-key", model: "claude-opus-5-5", question: "Which clouds?",
  notes: [{ id: "cloud", topic: "Cloud", answer: "AWS and Azure.", link: "#skills", questions: ["q"], tags: ["t"] }],
  history: [{ question: "Hi", answer: "Hello." }]
};

afterEach(() => vi.unstubAllGlobals());

describe("askClaude", () => {
  it("sends the notes, low effort and refusal fallbacks, and returns only text", async () => {
    const fetchMock = vi.fn(async (_url: unknown, _init?: RequestInit) => reply({
      ...base, stop_reason: "end_turn",
      content: [{ type: "thinking", thinking: "", signature: "sig" }, { type: "text", text: "Ram uses AWS and Azure." }]
    }));
    vi.stubGlobal("fetch", fetchMock);
    const outcome = await askClaude(input);
    expect(outcome).toEqual({ kind: "answer", text: "Ram uses AWS and Azure." });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/v1/messages");
    const headers = new Headers(init?.headers as HeadersInit);
    expect(headers.get("authorization")).toBe("Bearer test-key");
    expect(headers.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
    const body = JSON.parse(String(init?.body));
    expect(body.model).toBe("claude-opus-5-5");
    expect(body.fallbacks).toBe("default");
    expect(body.output_config).toEqual({ effort: "low" });
    expect(body.messages).toHaveLength(3);
    expect(body.messages[2].content).toContain("AWS and Azure.");
    expect(body.messages[2].content).toContain("<question>\nWhich clouds?\n</question>");
  });

  it("reports a refusal as declined", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply({ ...base, stop_reason: "refusal", content: [] })));
    expect(await askClaude(input)).toEqual({ kind: "declined" });
  });
});
