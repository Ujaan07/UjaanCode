#!/usr/bin/env node
import { main } from "../src/cli.js";

main().catch((error) => {
  const message = error && error.message ? error.message : String(error);
  process.stderr.write(`\n${message}\n`);
  process.exit(1);
});
