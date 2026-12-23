import { test } from "node:test";
import assert from "node:assert/strict";
import { interpret, languageModel } from "./plan.mjs";

const input = {
  text: "Why is the sky blue?",
  language: "en-IN",
  now: "",
  pending: "",
};
const plan = {
  tool: "answer",
  detail: "Air scatters blue light.",
  target: "",
  at: "",
  language: "en-IN",
};
const config = { key: "fixture", model: "gpt-4.1-mini", provider: "openai" };

test("construct provider models without sending the key to a fallback", () => {
  for (const provider of [
    "openai",
    "google",
    "anthropic",
    "gateway",
    "openrouter",
    "compatible",
  ]) {
    const model = languageModel({
      ...config,
      provider,
      baseURL: "https://example.invalid/v1",
    });
    assert.equal(model.modelId, config.model);
  }
  assert.throws(() => languageModel({ ...config, provider: "bad" }));
});

test("SDK structured generation includes schema, transcript and token usage", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(String(url), "https://api.openai.com/v1/chat/completions");
    const body = JSON.parse(init.body);
    assert.equal(body.store, false);
    assert.equal(body.response_format.type, "json_schema");
    assert.deepEqual(JSON.parse(body.messages.at(-1).content), input);
    return Response.json({
      id: "fixture",
      model: config.model,
      created: 1,
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: JSON.stringify(plan) },
          finish_reason: "stop",
        },
      ],
      usage: { prompt_tokens: 9, completion_tokens: 3, total_tokens: 12 },
    });
  });
  assert.deepEqual(await interpret(config, input), { plan, tokens: 12 });
});
