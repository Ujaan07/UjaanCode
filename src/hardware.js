import os from "node:os";

export function machineProfile() {
  const cpu = os.cpus()[0]?.model || "CPU";
  const logical = Math.max(1, os.cpus().length);
  const threads = Math.max(2, Math.min(8, Math.floor(logical / 2)));
  const ramGB = os.totalmem() / 1024 ** 3;
  const freeGB = os.freemem() / 1024 ** 3;
  return {
    cpu: cpu.replace(/\s+/g, " ").trim(),
    shortCpu: shortCpu(cpu),
    threads,
    ramGB,
    freeGB,
    line: `${shortCpu(cpu)} · ${threads} threads · ${ramGB.toFixed(0)} GB RAM · CPU`,
  };
}

function shortCpu(cpu) {
  const match = cpu.match(/i\d-\d+\w*/i) || cpu.match(/Ryzen\s+\d+\s+\w+/i);
  if (match) return match[0].replace(/\s+/g, " ").trim();
  return cpu.split("@")[0].replace(/\s+/g, " ").trim();
}
