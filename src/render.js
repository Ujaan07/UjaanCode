import os from "node:os";
import path from "node:path";
import { BOLD, RESET, fit, paint, theme, visibleLength } from "./theme.js";
import { formatBytes } from "./models.js";

const TONES = {
  paper: theme.paper,
  dim: theme.dim,
  red: theme.red,
  gold: theme.gold,
  deep: theme.deep,
};

export function renderFrame(state) {
  const cols = Math.max(20, state.cols || 80);
  const rows = Math.max(12, state.rows || 24);
  const lines = [];
  const cwd = shortPath(state.cwd || "", Math.max(8, Math.floor(cols * 0.28)));
  const brand = fit("  UJAANCODE", Math.max(12, cols - cwd.length - 4));
  const gap = " ".repeat(Math.max(1, cols - brand.length - cwd.length - 2));
  lines.push(paint(`${brand}${gap}${cwd}  `, cols, theme.band, theme.bandFg, BOLD));

  const sub = fit(`  ${state.mode || "edit"}   ${state.modelLabel || "no model"}   ${state.machine || ""}`, cols);
  lines.push(paint(sub, cols, theme.sub, theme.dim));

  const bodyHeight = Math.max(1, rows - 5);
  const slateOn = Boolean(state.slateOn) && cols >= 96 && state.phase === "chat";
  const slateW = slateOn ? Math.min(36, Math.floor(cols * 0.32)) : 0;
  const rule = slateW ? 1 : 0;
  const mainW = cols - slateW - rule;
  const main = padRows(mainLines(state, mainW, bodyHeight), bodyHeight);
  const slate = padRows(slateLines(state, slateW), bodyHeight);

  for (let i = 0; i < bodyHeight; i += 1) {
    const left = paint(main[i].text, mainW, theme.bg, TONES[main[i].tone] || theme.paper);
    if (!slateW) {
      lines.push(left);
      continue;
    }
    const divider = theme.bg + theme.red + "│" + RESET;
    const rightTone = i === 0 ? theme.red : TONES[slate[i].tone] || theme.dim;
    lines.push(left + divider + paint(slate[i].text, slateW, theme.bg, rightTone));
  }

  lines.push(paint(` ${"━".repeat(Math.max(0, cols - 2))} `, cols, theme.bg, theme.deep));

  const input = inputLine(state, cols);
  lines.push(input.line);
  const hint = fit(`  ${state.footer || "/help   /mode   /model   /quit"}`, cols);
  lines.push(paint(hint, cols, theme.bg, theme.dim));

  while (lines.length < rows) lines.push(paint("", cols, theme.bg, theme.paper));
  return { lines: lines.slice(0, rows), cursor: input.cursor };
}

function mainLines(state, width, height) {
  if (state.phase === "pick") return pickerLines(state, width);
  if (state.phase === "boot" || state.phase === "download") return bootLines(state, width);
  if (state.phase === "error") return noteLines(state.error || "something failed", width);
  if (state.phase === "confirm") return confirmLines(state, width);
  return transcriptLines(state, width, height);
}

function bootLines(state, width) {
  const progress = state.progress;
  const lines = [
    line(""),
    line("  ┃", "red"),
    line("  ┃  local models for this machine", "paper"),
    line(`  ┃  ${state.machine || ""}`, "dim"),
    line("  ┃", "red"),
    line(""),
    line(`  ${state.status || "preparing"}`, "gold"),
  ];
  if (progress) {
    lines.push(line(`  ${bar(progress, Math.max(10, width - 4))}`, "red"));
    lines.push(line(`  ${progressDetail(progress)}`, "dim"));
  }
  if (state.error) lines.push(line(`  ${state.error}`, "red"));
  return lines.map((item) => ({ ...item, text: fit(item.text, width) }));
}

function pickerLines(state, width) {
  const lines = [
    line(""),
    line("  Weights run on the CPU. Iris Xe stays on graphics.", "dim"),
    line(`  ${state.machine || ""} · ${Number(state.freeGB || 0).toFixed(1)} GB free`, "dim"),
    line(""),
  ];
  (state.catalog || []).forEach((model, index) => {
    const mark = index === state.pick ? ">" : " ";
    const installed = model.installed ? "on disk" : formatBytes(model.bytes);
    const text = fit(
      ` ${mark} ${index + 1}  ${pad(model.label, 22)} ${pad(model.params, 5)} ${pad(model.quant, 7)} ${pad(installed, 8)} ${model.blurb}`,
      width,
    );
    lines.push({ text, tone: index === state.pick ? "paper" : "dim", selected: index === state.pick });
  });
  const chosen = state.catalog?.[state.pick];
  lines.push(line(""));
  if (chosen) {
    lines.push(line(`  ${chosen.repo}`, "dim"));
    lines.push(line(`  ${chosen.license} · wants about ${chosen.ramGB} GB once loaded`, "dim"));
    if (state.freeGB && state.freeGB < chosen.ramGB) {
      lines.push(line("  Free RAM is tight. Close other apps before loading.", "gold"));
    }
  }
  lines.push(line(""));
  lines.push(line("  14B weights are about 9 GB at Q4, too tight for 16 GB.", "dim"));
  lines.push(line("  Enter loads the highlighted row. 1-3 jump there.", "dim"));
  return lines;
}

function confirmLines(state, width) {
  return [
    line(""),
    line("  Run this command?", "gold"),
    line(""),
    line(fit(`  ${state.confirm?.command || ""}`, width), "paper"),
    line(""),
    line("  y run    n cancel", "red"),
  ];
}

function transcriptLines(state, width, height) {
  const all = [];
  let turn = 0;
  for (const message of state.messages || []) {
    if (message.role === "note") {
      for (const part of message.parts || []) {
        all.push(...wrap(part.text, width - 2).map((text) => line(`  ${text}`, "dim")));
      }
      all.push(line(""));
      continue;
    }
    if (message.role === "user" || message.role === "assistant") turn += 1;
    const who = message.role === "user" ? "you" : "ujaan";
    const tone = message.role === "user" ? "red" : "gold";
    all.push(line(fit(`  ${String(turn).padStart(2, "0")}   ${who}`, width), tone));
    for (const part of message.parts || []) {
      if (part.type === "text" && part.text) {
        all.push(...wrap(part.text, width - 4).map((text) => line(fit(`    ${text}`, width), "paper")));
      }
      if (part.type === "tool") {
        const summary = summarize(part.args);
        all.push(line(fit(`    ${part.name}  ${summary}`, width), "red"));
        const result = part.result || part.status || "";
        const shown = wrap(result, width - 6).slice(0, 8);
        for (const text of shown) all.push(line(fit(`    │ ${text}`, width), "dim"));
      }
    }
    all.push(line(""));
  }
  if (!all.length) {
    all.push(line(""));
    all.push(line("  Ask about this folder, or tell it what to change.", "dim"));
    all.push(line("  edit can write files. ask only reads.", "dim"));
  }
  const viewHeight = height;
  const maxScroll = Math.max(0, all.length - viewHeight);
  const scroll = Math.min(state.scroll || 0, maxScroll);
  const start = Math.max(0, all.length - viewHeight - scroll);
  return all.slice(start, start + viewHeight);
}

function slateLines(state, width) {
  if (!width) return [];
  const slate = state.slate;
  const lines = [line("SLATE", "red")];
  if (!slate) {
    lines.push(line(""));
    lines.push(...wrap("Reads, searches, and edits show up here.", width).map((text) => line(text, "dim")));
    return lines;
  }
  lines.push(line(fit(slate.title || "", width), "gold"));
  lines.push(line(""));
  for (const text of wrap(slate.body || "", width)) {
    let tone = "dim";
    if (text.startsWith("+ ")) tone = "gold";
    else if (text.startsWith("- ")) tone = "red";
    lines.push(line(text, tone));
  }
  return lines;
}

function noteLines(text, width) {
  return [line(""), ...wrap(text, width - 2).map((item) => line(`  ${item}`, "red"))];
}

function inputLine(state, cols) {
  if (state.phase === "confirm") {
    return { line: paint("  y run    n cancel", cols, theme.input, theme.paper), cursor: null };
  }
  if (state.phase === "pick") {
    return { line: paint("  enter load    1-3 jump    ctrl+c quit", cols, theme.input, theme.dim), cursor: null };
  }
  if (state.phase !== "chat") {
    return { line: paint("  ctrl+c cancel", cols, theme.input, theme.dim), cursor: null };
  }
  const label = ` ${(state.mode || "edit").toUpperCase()} `;
  const caret = "› ";
  const room = Math.max(1, cols - label.length - caret.length);
  const cursor = Math.min(state.cursor || 0, (state.input || "").length);
  const window = inputWindow(state.input || "", cursor, room);
  const left = paint(label, label.length, theme.input, theme.red, BOLD);
  const right = paint(caret + window.view, cols - label.length, theme.input, theme.paper);
  return {
    line: left + right,
    cursor: { row: (state.rows || 24) - 1, col: label.length + caret.length + window.cursor + 1 },
  };
}

function inputWindow(input, cursor, width) {
  if (input.length <= width) return { view: input, cursor };
  const start = Math.max(0, Math.min(cursor, input.length) - width + 1);
  return { view: input.slice(start, start + width), cursor: cursor - start };
}

function line(text, tone = "paper") {
  return { text, tone };
}

function padRows(items, height) {
  const rows = items.slice(0, height);
  while (rows.length < height) rows.push(line(""));
  return rows;
}

function wrap(text, width) {
  const size = Math.max(8, width);
  const lines = [];
  for (const para of String(text || "").split("\n")) {
    if (!para) {
      lines.push("");
      continue;
    }
    let rest = para;
    while (rest.length > size) {
      lines.push(rest.slice(0, size));
      rest = rest.slice(size);
    }
    lines.push(rest);
  }
  return lines;
}

function bar(progress, width) {
  const total = progress.total || 0;
  const ratio = total ? Math.max(0, Math.min(1, progress.received / total)) : 0;
  const cells = Math.max(8, width - 8);
  const filled = Math.round(cells * ratio);
  return `${"█".repeat(filled)}${"░".repeat(cells - filled)}  ${Math.round(ratio * 100)}%`;
}

function progressDetail(progress) {
  const received = formatBytes(progress.received || 0);
  const total = progress.total ? formatBytes(progress.total) : "?";
  const speed = progress.bps ? `${formatBytes(progress.bps)}/s` : "";
  return `${progress.label || ""}  ${received} / ${total}  ${speed}`.trim();
}

function summarize(args) {
  if (!args || typeof args !== "object") return "";
  if (args.path) return args.path;
  if (args.query) return args.query;
  if (args.command) return args.command;
  return "";
}

function pad(text, width) {
  const value = String(text);
  if (value.length >= width) return value.slice(0, width);
  return value + " ".repeat(width - value.length);
}

function shortPath(cwd, max) {
  if (!cwd) return "";
  const home = os.homedir();
  const shown = cwd.startsWith(home) ? `~${cwd.slice(home.length)}` : cwd;
  if (shown.length <= max) return shown;
  return fit(path.basename(cwd), max);
}

export function sampleState() {
  return {
    cols: 104,
    rows: 28,
    phase: "chat",
    mode: "edit",
    modelLabel: "Qwen2.5 Coder 7B · Q4_K_M",
    machine: "i5-11300H · 4 threads · 16 GB RAM · CPU",
    cwd: "C:\\Users\\Ujaan\\experimentation",
    slateOn: true,
    scroll: 0,
    input: "explain the red layout",
    cursor: 22,
    footer: "cpu · ctx 4096 · 4 threads · 8.4 tok/s    /help",
    messages: [
      { role: "user", parts: [{ type: "text", text: "Where is the prompt drawn?" }] },
      {
        role: "assistant",
        parts: [
          { type: "text", text: "The composer is the full-width band above the footer." },
          { type: "tool", name: "read_file", args: { path: "src/render.js" }, status: "ok", result: "120  export function renderFrame" },
        ],
      },
    ],
    slate: { title: "src/render.js", body: "120  export function renderFrame\n121  const cols = state.cols" },
  };
}

export { visibleLength };
