import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { LANGUAGE_CHOICES, parseLanguages, pickLanguages } from "../src/language-picker.mjs";

function terminal({ idle = false } = {}) {
  const input = new PassThrough(), output = new PassThrough(); let text = "";
  input.isTTY = output.isTTY = true; input.isRaw = false;
  input.setRawMode = value => { input.isRaw = value; }; if (!idle) input.pause();
  output.on("data", value => { text += value; });
  return { input, output, text: () => text };
}
test("picker displays the whole catalog, rejects empty Enter and accepts multiple Space selections", async () => {
  const term = terminal(); const pending = pickLanguages(term);
  for (const choice of LANGUAGE_CHOICES) assert.ok(term.text().includes(choice.label));
  term.input.write("\r"); assert.match(term.text(), /Select at least one language before continuing/);
  term.input.write(" \x1b[B \r");
  assert.deepEqual(await pending, ["python", "typescript"]);
  assert.equal(term.input.isRaw, false); assert.equal(term.input.isPaused(), true);
  assert.equal(term.input.listenerCount("keypress"), 0);
});
test("arrows wrap, Space toggles off and a single language is valid", async () => {
  const term = terminal(); const pending = pickLanguages(term);
  term.input.write(" \x1b[A \x1b[B \r");
  assert.deepEqual(await pending, ["html-css"]);
});
for (const key of ["\x03", "\x04"]) test(`cancellation ${JSON.stringify(key)} restores the terminal`, async () => {
  const term = terminal(); const pending = pickLanguages(term);
  term.input.write(key); await assert.rejects(pending, /cancelled/);
  assert.equal(term.input.isRaw, false); assert.match(term.text(), /\x1b\[\?25h/);
});
test("closed input cancels instead of hanging", async () => {
  const term = terminal(); const pending = pickLanguages(term);
  term.input.emit("end"); await assert.rejects(pending, /cancelled/); assert.equal(term.input.isRaw, false);
});
test("non-TTY input returns actionable setup information without waiting", async () => {
  await assert.rejects(pickLanguages({ input: new PassThrough(), output: new PassThrough() }), /foreground-scripts/);
});
test("explicit choices normalize aliases, reject missing or unknown languages and deduplicate", () => {
  assert.deepEqual(parseLanguages(" Python, C++, Flutter,python "), ["python", "cpp", "dart"]);
  for (const value of ["", [], "python,", "ruby", "all"]) assert.throws(() => parseLanguages(value), /at least one supported language/);
});


test("initially idle stdin is paused after selection so the installer can exit", async () => {
  const term = terminal({ idle: true });
  // A real process starts with readableFlowing=null, while isPaused() is false.
  assert.equal(term.input.readableFlowing, null);
  assert.equal(term.input.isPaused(), false);
  const pending = pickLanguages(term); term.input.write(" \r");
  assert.deepEqual(await pending, ["python"]);
  assert.equal(term.input.isPaused(), true);
});
