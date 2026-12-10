import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { askApiOrigin, askRemote } from "../assets/chat/chat.js";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const ok = (body) => async () => new Response(JSON.stringify(body), { status: 200 });

test("askApi stays off until config.js names an https origin", () => {
  assert.equal(askApiOrigin({}), "");
  assert.equal(askApiOrigin({ askApi: "" }), "");
  assert.equal(askApiOrigin({ askApi: "http://ask.example.com" }), "");
  assert.equal(askApiOrigin({ askApi: "https://ask.example.com/ask" }), "");
  assert.equal(askApiOrigin({ askApi: "javascript:alert(1)" }), "");
  assert.equal(askApiOrigin({ askApi: "https://ask.ram.vellamsetti.com/" }), "https://ask.ram.vellamsetti.com");
});

test("the published config keeps Claude answers off", () => {
  assert.match(read("config.js"), /askApi: ""/);
});

test("askRemote posts the question and a short history, without cookies", async () => {
  let call;
  const fetchImpl = async (url, init) => { call = { url, init }; return new Response(JSON.stringify({ answer: " Ram led it. ", link: "#work-projects", topic: "Corsair" }), { status: 200 }); };
  const earlier = [1, 2, 3, 4].map((n) => ({ question: `q${n}`, answer: `a${n}`, sources: [], timestamp: "x" }));
  const reply = await askRemote("https://ask.example.com", "What did he do?", earlier, fetchImpl);
  assert.deepEqual(reply, { kind: "answer", answer: "Ram led it.", link: "#work-projects", topic: "Corsair" });
  assert.equal(call.url, "https://ask.example.com/ask");
  assert.equal(call.init.method, "POST");
  assert.equal(call.init.credentials, "omit");
  const body = JSON.parse(call.init.body);
  assert.equal(body.question, "What did he do?");
  assert.deepEqual(body.history, [{ question: "q2", answer: "a2" }, { question: "q3", answer: "a3" }, { question: "q4", answer: "a4" }]);
});

test("askRemote drops links that are not page anchors", async () => {
  const reply = await askRemote("https://ask.example.com", "q", [], ok({ answer: "Hi", link: "https://evil.example" }));
  assert.equal(reply.link, undefined);
});

test("askRemote returns null so the keyword guide can answer instead", async () => {
  assert.equal(await askRemote("https://a.example", "q", [], async () => new Response("{}", { status: 503 })), null);
  assert.equal(await askRemote("https://a.example", "q", [], ok({ answer: "" })), null);
  assert.equal(await askRemote("https://a.example", "q", [], async () => { throw new Error("offline"); }), null);
  assert.equal(await askRemote("https://a.example", "q", [], async () => new Response("not json", { status: 200 })), null);
});
