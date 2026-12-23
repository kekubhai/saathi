import { interpret, streamReply } from "./plan.mjs";
import { createInterface } from "node:readline";

// A private pipe, owned by one phone session. Process requests in order, with
// fresh input and no conversation state. Provider errors may include secrets.
const write = (event) => process.stdout.write(JSON.stringify(event) + "\n");
try {
  for await (const line of createInterface({ input: process.stdin })) {
    const { config, input, stream } = JSON.parse(line);
    const result = stream
      ? await streamReply(config, input, (sentence) => write({ sentence }))
      : await interpret(config, input);
    write(result);
  }
} catch {
  process.exit(1);
}
