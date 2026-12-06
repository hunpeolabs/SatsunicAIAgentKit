import readline from "node:readline";

export const LANGUAGE_CHOICES = [
  { id: "python", label: "Python", profile: "python" },
  { id: "typescript", label: "TypeScript", profile: "typescript-javascript" },
  { id: "javascript", label: "JavaScript", profile: "typescript-javascript" },
  { id: "rust", label: "Rust", profile: "rust" },
  { id: "java", label: "Java", profile: "java" },
  { id: "c", label: "C", profile: "c-cpp" },
  { id: "cpp", label: "C++", profile: "c-cpp" },
  { id: "dart", label: "Dart / Flutter", profile: "dart" },
  { id: "swift", label: "Swift", profile: "swift" },
  { id: "mendix", label: "Mendix", profile: "mendix" },
  { id: "go", label: "Go", profile: "go" },
  { id: "html-css", label: "HTML / CSS", profile: "frontend-html-css" }
];

export function parseLanguages(value) {
  const aliases = { "c++": "cpp", flutter: "dart" };
  const values = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
  const ids = [...new Set(values.map(item => { const id = String(item).trim().toLowerCase(); return aliases[id] ?? id; }))];
  if (!ids.length || ids.some(id => !LANGUAGE_CHOICES.some(choice => choice.id === id))) {
    throw new Error(`Select at least one supported language: ${LANGUAGE_CHOICES.map(choice => choice.id).join(", ")}.`);
  }
  return ids;
}

export function languageSelectionRequired() {
  return new Error(`Language selection required — no project language was detected. No kit files were written.
Available: ${LANGUAGE_CHOICES.map(choice => choice.label).join(", ")}.
In a terminal, use npm install --foreground-scripts @hunpeolabs/ai-agent-kit for the arrow-key picker, or rerun your npx bootstrap command.
In agent chat, tell your agent which languages to use; it can pass --languages python,typescript to bootstrap. Unattended npm installs can set AI_AGENT_KIT_LANGUAGES=python,typescript.
Choose one or more languages; SDKs are not installed by this selection.`);
}

export async function pickLanguages({ input = process.stdin, output = process.stdout } = {}) {
  if (!input.isTTY || !output.isTTY || typeof input.setRawMode !== "function") throw languageSelectionRequired();
  return new Promise((resolve, reject) => {
    const selected = new Set(); let cursor = 0, rendered = 0, settled = false;
    const wasRaw = Boolean(input.isRaw), wasFlowing = input.readableFlowing === true;
    const draw = (message = "Select at least one language.") => {
      if (rendered) { readline.moveCursor(output, 0, -rendered); readline.cursorTo(output, 0); readline.clearScreenDown(output); }
      const lines = ["Choose languages for this project", "↑/↓ move · Space select · Enter continue · Esc cancel", "",
        ...LANGUAGE_CHOICES.map((choice, index) => `${index === cursor ? ">" : " "} [${selected.has(choice.id) ? "x" : " "}] ${choice.label}`), "", message];
      output.write(lines.join("\n") + "\n"); rendered = lines.length;
    };
    const finish = (error) => {
      if (settled) return; settled = true;
      input.off("keypress", onKey); input.off("end", onEnd); input.off("close", onEnd); input.off("error", onError);
      try { input.setRawMode(wasRaw); if (!wasFlowing) input.pause(); output.write("\x1b[?25h"); } catch { /* Preserve the original cancellation or I/O error. */ }
      if (error) reject(error);
      else { const ids = LANGUAGE_CHOICES.filter(choice => selected.has(choice.id)).map(choice => choice.id); output.write(`Selected: ${LANGUAGE_CHOICES.filter(choice => selected.has(choice.id)).map(choice => choice.label).join(", ")}\n`); resolve(ids); }
    };
    const onEnd = () => finish(new Error("Language selection cancelled. No kit files were written."));
    const onError = error => finish(error);
    const onKey = (text, key = {}) => {
      if ((key.ctrl && ["c", "d"].includes(key.name)) || key.name === "escape") return onEnd();
      if (key.name === "up") cursor = (cursor + LANGUAGE_CHOICES.length - 1) % LANGUAGE_CHOICES.length;
      else if (key.name === "down") cursor = (cursor + 1) % LANGUAGE_CHOICES.length;
      else if (key.name === "space" || text === " ") { const id = LANGUAGE_CHOICES[cursor].id; if (selected.has(id)) selected.delete(id); else selected.add(id); }
      else if (key.name === "return" || key.name === "enter") { if (selected.size) return finish(); return draw("Select at least one language before continuing."); }
      else return;
      draw(selected.size ? `${selected.size} selected. Press Enter to continue.` : undefined);
    };
    try {
      readline.emitKeypressEvents(input); input.on("keypress", onKey); input.once("end", onEnd); input.once("close", onEnd); input.once("error", onError);
      input.setRawMode(true); input.resume(); output.write("\x1b[?25l"); draw();
    } catch (error) { finish(error); }
  });
}
