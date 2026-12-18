import test from "node:test";
import assert from "node:assert/strict";
import { runAgentTurn } from "../src/agent.js";
import { splitToolCall } from "../src/parse.js";

test("tool call parser handles valid and malformed blocks", () => {
  assert.equal(splitToolCall('<tool_call>{"name":"search","arguments":{"query":"x"}}</tool_call>').call.name, "search");
  assert.match(splitToolCall("<tool_call>{bad}</tool_call>").error, /valid JSON/);
});

test("agent runs tools and then returns the final answer", async () => {
  const calls = [];
  const outputs = [
    '<tool_call>{"name":"search","arguments":{"query":"needle"}}</tool_call>',
    "Found it.",
  ];
  const result = await runAgentTurn({ messages: [{ role: "user", content: "find it" }],
    stream: async () => outputs.shift(), runTool: async (...args) => { calls.push(args); return { ok: true, modelText: "file.js:1: needle" }; }, confirm: async () => true });
  assert.equal(calls.length, 1);
  assert.equal(result.answer, "Found it.");
});

test("ask mode blocks edits and shell commands", async () => {
  let ran = false;
  const outputs = ['<tool_call>{"name":"write_file","arguments":{"path":"x"}}</tool_call>', "Read only response"];
  const result = await runAgentTurn({ messages: [], mode: "ask", stream: async () => outputs.shift(), runTool: async () => { ran = true; return { ok: true, modelText: "" }; }, confirm: async () => true });
  assert.equal(ran, false);
  assert.equal(result.answer, "Read only response");
});

test("shell commands require confirmation", async () => {
  let ran = false;
  const outputs = ['<tool_call>{"name":"run_command","arguments":{"command":"npm test"}}</tool_call>', "Cancelled safely"];
  const result = await runAgentTurn({ messages: [], stream: async () => outputs.shift(), runTool: async () => { ran = true; return { ok: true, modelText: "" }; }, confirm: async () => false });
  assert.equal(ran, false);
  assert.equal(result.answer, "Cancelled safely");
});
