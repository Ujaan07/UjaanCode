import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { MODELS } from "./models.js";
import { machineProfile } from "./hardware.js";
import { ensureEngine, ensureModel, modelInstalled } from "./runtime.js";
import { startServer, streamChat } from "./server.js";
import { runTool } from "./tools.js";
import { runAgentTurn } from "./agent.js";
import { systemPrompt } from "./parse.js";
import { ensureDataDirs, loadConfig, saveConfig } from "./paths.js";
import { renderFrame } from "./render.js";

export async function main(argv = process.argv.slice(2)) {
  const command = argv[0];
  if (["--help", "-h", "help"].includes(command)) return help();
  if (command === "--version" || command === "-v") { console.log("ujaancode 0.1.0"); return; }
  if (command === "models") { MODELS.forEach((m, i) => console.log(`${i+1}. ${m.id}  ${m.quant}  ${modelInstalled(m) ? "installed" : "not installed"}`)); return; }
  if (command === "doctor") { console.log(`${machineProfile().line}\nData: ${os.homedir()}\\.ujaancode\nNode ${process.version}`); return; }
  if (command && command.startsWith("-")) throw new Error(`unknown option ${command}`);
  await startChat(path.resolve(command || process.cwd()));
}

function help() {
  console.log(`UjaanCode local coding agent\n\nUsage: ujaancode [workspace]\n       ujaancode models | doctor | --help | --version\n\nChat commands: /help /quit /mode ask|edit /model /clear\nTools: read/search/list, edit/write, and confirmed shell commands.`);
}

async function startChat(root) {
  ensureDataDirs();
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("Interactive terminal required. Run ujaancode in Windows Terminal.");
  const config = loadConfig();
  let model = MODELS.find((m) => m.id === config.model && modelInstalled(m)) || MODELS.find((m) => m.recommended && modelInstalled(m));
  if (!model) {
    model = MODELS.find((m) => machineProfile().freeGB >= m.ramGB) || MODELS.at(-1);
    console.log(`Selected ${model.label}. Downloading model and CPU runtime on first launch.`);
    await ensureModel(model, { onProgress: (p) => process.stdout.write(`\r${p.label} ${Math.round(p.received / Math.max(1,p.total) * 100)}%`) });
  }
  saveConfig({ ...config, model: model.id });
  const exe = await ensureEngine();
  const server = await startServer({ exe, modelFile: (await import("./paths.js")).modelPath(model), threads: machineProfile().threads, ctx: 4096 });
  try { await interactive(root, model, server.baseUrl); } finally { await server.stop(); }
}

async function interactive(root, model, baseUrl) {
  const readline = await import("node:readline/promises");
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  let mode = "edit";
  const messages = [];
  const chat = [];
  const terminal = process.stdout;
  const draw = (status = "ready") => {
    const cols = Math.max(60, terminal.columns || 100);
    const rows = Math.max(16, terminal.rows || 28);
    const frame = renderFrame({ cols, rows, phase: "chat", mode, modelLabel: `${model.label} · ${model.quant}`,
      machine: machineProfile().line, cwd: root, slateOn: cols >= 96, messages: chat,
      footer: `CPU · ctx 4096 · ${machineProfile().threads} threads · ${status}    /help  /mode  /model  /clear  /quit` });
    terminal.write("\x1b[2J\x1b[H" + frame.lines.join("\n") + "\x1b[0m");
  };
  draw("local model ready");
  try {
    while (true) {
      draw();
      const input = (await rl.question("")).trim();
      if (!input) continue;
      if (input === "/quit" || input === "/exit") break;
      if (input === "/help") { chat.push({ role:"note", parts:[{type:"text",text:"Commands  /help · /quit · /mode ask|edit · /model · /clear. Ask mode is read-only. Edit mode may change workspace files. Shell commands always ask first."}] }); continue; }
      if (input.startsWith("/mode ")) { const next = input.slice(6).trim(); if (["ask","edit"].includes(next)) mode = next; else chat.push({role:"note",parts:[{type:"text",text:"Use /mode ask or /mode edit."}]}); continue; }
      if (input === "/model") { chat.push({role:"note",parts:[{type:"text",text:`${model.label} (${model.quant}) · CPU · ${machineProfile().threads} threads`}]}); continue; }
      if (input === "/clear") { messages.length = 0; chat.length = 0; continue; }
      messages.push({ role: "user", content: input });
      chat.push({role:"user",parts:[{type:"text",text:input}]});
      draw("thinking");
      try {
        const listing = fs.readdirSync(root).slice(0, 100).join("\n");
        const system = systemPrompt(root, mode, listing);
        const result = await runAgentTurn({ messages: [{ role: "system", content: system }, ...messages], mode,
          stream: (turn, onDelta) => streamChat({ baseUrl, messages: turn, onDelta }),
          runTool: async (name, args) => {
            const result = await runTool(name, args, { root, confirm: async (cmd) => (await rl.question(`\nRun '${cmd}'? [y/N] `)).toLowerCase() === "y" });
            chat.push({role:"assistant",parts:[{type:"tool",name,args,status:result.ok?"done":"error",result:result.display}]});
            return result;
          },
          confirm: async (cmd) => (await rl.question(`\nRun '${cmd}'? [y/N] `)).toLowerCase() === "y" });
        const answer = result.answer || "";
        chat.push({role:"assistant",parts:[{type:"text",text:answer}]});
        messages.push({ role: "assistant", content: answer });
      } catch (error) { chat.push({role:"note",parts:[{type:"text",text:error.message}]}); }
    }
  } finally { rl.close(); }
}
