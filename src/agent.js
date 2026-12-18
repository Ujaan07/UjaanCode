import { splitToolCall } from "./parse.js";

export async function runAgentTurn({ messages, mode = "edit", stream, runTool, confirm, onText, maxSteps = 8 }) {
  const transcript = [...messages];
  let steps = 0;
  while (steps <= maxSteps) {
    const raw = await stream(transcript, (text) => onText?.(splitToolCall(text).text));
    const parsed = splitToolCall(raw);
    if (!parsed.call) {
      transcript.push({ role: "assistant", content: parsed.text || "I couldn't produce a response." });
      return { messages: transcript, answer: parsed.text, steps };
    }
    if (parsed.error) return { messages: transcript, answer: parsed.text, steps, error: parsed.error };
    const { name, arguments: args = {} } = parsed.call;
    if (mode === "ask" && ["edit_file", "write_file", "run_command"].includes(name)) {
      transcript.push({ role: "user", content: "That action is unavailable in ask mode. Continue read-only." });
      steps += 1;
      continue;
    }
    if (name === "run_command" && !(await confirm(args.command || ""))) {
      transcript.push({ role: "user", content: "The user declined that command. Continue without running it." });
      steps += 1;
      continue;
    }
    const result = await runTool(name, args);
    transcript.push({ role: "assistant", content: parsed.text });
    transcript.push({ role: "user", content: `Tool ${name} ${result.ok ? "result" : "error"}:\n${result.modelText}` });
    steps += 1;
  }
  return { messages: transcript, answer: "Stopped after the tool step limit. Continue with a narrower request.", steps, error: "tool step limit reached" };
}
