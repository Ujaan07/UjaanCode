export const MODELS = [
  {
    id: "qwen2.5-coder-7b",
    label: "Qwen2.5 Coder 7B",
    params: "7.6B",
    quant: "Q4_K_M",
    bytes: 4683073536,
    file: "qwen2.5-coder-7b-instruct-q4_k_m.gguf",
    repo: "Qwen/Qwen2.5-Coder-7B-Instruct-GGUF",
    license: "Apache-2.0",
    blurb: "best code quality on this machine",
    recommended: true,
    ramGB: 6.5,
  },
  {
    id: "qwen2.5-coder-3b",
    label: "Qwen2.5 Coder 3B",
    params: "3.1B",
    quant: "Q5_K_M",
    bytes: 2438740416,
    file: "qwen2.5-coder-3b-instruct-q5_k_m.gguf",
    repo: "Qwen/Qwen2.5-Coder-3B-Instruct-GGUF",
    license: "Apache-2.0",
    blurb: "strong coder, quicker on 4 cores",
    recommended: false,
    ramGB: 3.5,
  },
  {
    id: "qwen2.5-coder-1.5b",
    label: "Qwen2.5 Coder 1.5B",
    params: "1.5B",
    quant: "Q8_0",
    bytes: 1894532160,
    file: "qwen2.5-coder-1.5b-instruct-q8_0.gguf",
    repo: "Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF",
    license: "Apache-2.0",
    blurb: "fast drafts and short edits",
    recommended: false,
    ramGB: 2.6,
  },
];

export function modelById(id) {
  return MODELS.find((model) => model.id === id) || null;
}

export function modelUrl(model) {
  return `https://huggingface.co/${model.repo}/resolve/main/${model.file}?download=true`;
}

export function formatBytes(bytes) {
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return `${Math.round(bytes / 1024 ** 2)} MB`;
}
