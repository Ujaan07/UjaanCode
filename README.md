# UjaanCode

UjaanCode is a coding CLI that runs open-weight Qwen models locally.

The Windows x64 Python launcher starts the real Codex CLI with a local llama.cpp server and Qwen2.5 Coder. Codex retains its own name in the interface. Install Python 3.12 with pip and Scripts on PATH, then open PowerShell in the folder containing the wheel.

```powershell
py -m pip install .\ujaancode-0.2.0-py3-none-any.whl
UjaanCode doctor
UjaanCode
UjaanCode --model 7b
UjaanCode --model 1.5b
UjaanCode resume
```

First use downloads missing binaries from GitHub and the selected model from Hugging Face. The default preference is installed 3B, 1.5B, then 7B. A new laptop starts with 3B. Use `UjaanCode pull 7b` to prefetch. Settings and sessions live under `~/.ujaancode/codex`. Model inference runs locally. Codex tool support varies by model. Review changes and command approvals.

Build the wheel with `py -m pip wheel . --no-deps -w dist`. This project has not been published to PyPI. Remove the launcher with `py -m pip uninstall ujaancode`.

## Legacy Node frontend

The original crimson frontend requires Node.js 18+. Its npm command can conflict with the Python launcher on Windows.

### Run from a checkout

```powershell
npm test
node bin/ujaancode.js doctor
node bin/ujaancode.js models
node bin/ujaancode.js .
```

The first interactive launch downloads the selected model and llama.cpp runtime into `%USERPROFILE%\.ujaancode`. Model files are several gigabytes. Use `/mode ask` for read-only help, `/mode edit` for workspace edits, `/model` to show the active model, and `/quit` to exit. Shell commands require confirmation.

Do not bundle downloaded weights or the llama.cpp executable. They are downloaded on the tester's machine. The current release is Windows CPU-only.
