import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { dataRoot } from "./paths.js";
import { visibleAssistant, splitToolCall } from "./parse.js";

export async function startServer({ exe, modelFile, threads, ctx }) {
  const port = await freePort();
  const logPath = path.join(dataRoot(), "logs", "llama.log");
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  const log = fs.createWriteStream(logPath, { flags: "w" });
  const args = [
    "-m",
    modelFile,
    "-c",
    String(ctx),
    "-t",
    String(threads),
    "-ngl",
    "0",
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
    "-np",
    "1",
    "--cache-type-k",
    "q8_0",
    "--cache-type-v",
    "q8_0",
    "--jinja",
  ];
  const child = spawn(exe, args, {
    cwd: path.dirname(exe),
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await waitUntilReady(baseUrl, child, logPath);
  } catch (error) {
    await stopChild(child);
    throw error;
  }
  return {
    baseUrl,
    async stop() {
      log.end();
      await stopChild(child);
    },
  };
}

export async function streamChat({ baseUrl, messages, signal, onDelta }) {
  const response = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      model: "ujaancode",
      messages,
      temperature: 0.2,
      top_p: 0.9,
      stream: true,
      max_tokens: 1024,
    }),
  });
  if (!response.ok) {
    throw new Error((await response.text()).slice(0, 500) || `model request failed (${response.status})`);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let carry = "";
  let accumulated = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    carry += decoder.decode(value, { stream: true });
    const lines = carry.split("\n");
    carry = lines.pop() || "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const data = trimmed.slice(5).trim();
      if (data === "[DONE]") return accumulated;
      let payload;
      try {
        payload = JSON.parse(data);
      } catch {
        continue;
      }
      if (payload.error) throw new Error(payload.error.message || "model error");
      const delta = payload.choices?.[0]?.delta?.content || "";
      if (!delta) continue;
      accumulated += delta;
      onDelta?.(accumulated);
      if (splitToolCall(accumulated).call) {
        await reader.cancel();
        return accumulated;
      }
    }
  }
  return accumulated;
}

async function waitUntilReady(baseUrl, child, logPath) {
  const started = Date.now();
  let exited = null;
  child.on("exit", (code) => {
    exited = code;
  });
  while (Date.now() - started < 180000) {
    if (exited != null) {
      throw new Error(`runtime exited (${exited}). ${tail(logPath)}`);
    }
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (response.ok) {
        const body = await response.json();
        if (body.status === "ok") return;
      }
    } catch {
      // The process is still binding or loading weights.
    }
    await delay(400);
  }
  throw new Error(`runtime took too long to load. ${tail(logPath)}`);
}

function tail(file) {
  try {
    const text = fs.readFileSync(file, "utf8");
    return text.trim().split(/\r?\n/).slice(-8).join(" ");
  } catch {
    return "";
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function stopChild(child) {
  return new Promise((resolve) => {
    if (child.exitCode != null || child.killed) {
      resolve();
      return;
    }
    child.once("exit", () => resolve());
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { windowsHide: true });
    } else {
      child.kill();
    }
    setTimeout(() => resolve(), 3000);
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export { visibleAssistant };
