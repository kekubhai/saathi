import { interpret, streamReply } from "./plan.mjs";
import { text } from "node:stream/consumers";

// One request per process, with no listening port. The parent owns the deadline.
// Do not print SDK errors, which can contain credentials or the full prompt.
try {
  const { config, input, stream } = JSON.parse(await text(process.stdin));
  const write = (event) => process.stdout.write(JSON.stringify(event) + "\n");
  const result = stream
    ? await streamReply(config, input, (sentence) => write({ sentence }))
    : await interpret(config, input);
  write(result);
} catch {
  process.exitCode = 1;
}
