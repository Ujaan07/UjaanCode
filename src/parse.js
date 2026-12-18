const OPEN = "<tool_call>";
const CLOSE = "</tool_call>";

export function visibleAssistant(text) {
  const start = text.indexOf(OPEN);
  if (start < 0) return text;
  return text.slice(0, start).trimEnd();
}

export function splitToolCall(text) {
  const start = text.indexOf(OPEN);
  if (start < 0) return { text: text.trim(), call: null, complete: true };
  const end = text.indexOf(CLOSE, start);
  const prose = text.slice(0, start).trim();
  if (end < 0) return { text: prose, call: null, complete: false };
  const raw = text.slice(start + OPEN.length, end).trim();
  try {
    const call = JSON.parse(raw);
    if (!call || typeof call.name !== "string") {
      return { text: prose, call: null, error: "tool call needs a name", complete: true };
    }
    return { text: prose, call, complete: true };
  } catch {
    return { text: prose, call: null, error: "tool call was not valid JSON", complete: true };
  }
}

export function systemPrompt(cwd, mode, listing) {
  const writeRule =
    mode === "ask"
      ? "Ask mode is read-only. Do not call edit_file, write_file, or run_command."
      : "Read a file before editing it. old must be a verbatim unique span. Prefer edit_file over write_file.";
  return `You are UjaanCode, a local coding assistant in ${cwd}.
Mode: ${mode}.

Be concise. Use markdown fences for code.

To use a tool, end your reply with exactly one block and nothing after it:
<tool_call>
{"name":"read_file","arguments":{"path":"README.md"}}
</tool_call>

Tools:
- list_dir {"path":"."}
- read_file {"path":"file","start":1,"end":200}
- search {"query":"text","path":"."}
- edit_file {"path":"file","old":"exact text","new":"replacement"}
- write_file {"path":"file","content":"full file"}
- run_command {"command":"npm test"}

${writeRule}
Never invent file contents or command output.
Workspace top:
${listing}`;
}
