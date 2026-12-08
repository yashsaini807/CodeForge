const $ = (id) => document.getElementById(id);
const language = $("language");
const code = $("code");
const promptBox = $("prompt");
const output = $("output");
const ai = $("ai");
const preview = $("preview");
let lastError = "";

const files = { python: "main.py", java: "Main.java", rust: "main.rs", html: "index.html" };
const starter = {
  python: 'print("Hello from CodePilot!")',
  java: 'public class Main {\\n    public static void main(String[] args) {\\n        System.out.println("Hello from CodePilot!");\\n    }\\n}',
  rust: 'fn main() {\\n    println!("Hello from CodePilot!");\\n}',
  html: '<!doctype html>\\n<html>\\n<head><title>My page</title></head>\\n<body>\\n  <h1>Hello from CodePilot!</h1>\\n</body>\\n</html>'
};

function showToast(message) {
  $("toast").textContent = message;
  $("toast").classList.add("show");
  setTimeout(() => $("toast").classList.remove("show"), 3200);
}
function setBusy(button, busy, label) {
  button.disabled = busy;
  if (busy) { button.dataset.old = button.textContent; button.textContent = label; }
  else if (button.dataset.old) button.textContent = button.dataset.old;
}
function setTab(name) {
  document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t.dataset.tab === name));
  output.classList.toggle("hidden", name !== "output");
  ai.classList.toggle("hidden", name !== "ai");
  preview.classList.toggle("hidden", name !== "preview");
}
document.querySelectorAll(".tab").forEach(t => t.addEventListener("click", () => setTab(t.dataset.tab)));

language.addEventListener("change", () => {
  $("filetype").textContent = files[language.value];
  $("stdin-wrap").classList.toggle("hidden", language.value === "html");
  if (!code.value.trim() || Object.values(starter).includes(code.value)) code.value = starter[language.value];
});
$("clear").addEventListener("click", () => { code.value = ""; output.textContent = "Editor cleared."; lastError = ""; });
code.value = starter.python;

async function post(url, payload) {
  const response = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

function renderMarkdownLite(text) {
  // Render only fenced code blocks safely; all text is escaped before insertion.
  const escape = s => s.replace(/[&<>"]/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c]));
  const parts = text.split(/```(?:[a-zA-Z0-9_-]+)?\\s*\\n?/);
  ai.innerHTML = parts.map((part, i) => i % 2
    ? `<pre>${escape(part.replace(/\\n?```\\s*$/,""))}</pre>`
    : `<p>${escape(part).replace(/\\n/g,"<br>")}</p>`).join("");
}

$("generate").addEventListener("click", async () => {
  const prompt = promptBox.value.trim();
  if (!prompt) return showToast("Describe what you want the AI to build first.");
  const btn = $("generate"); setBusy(btn, true, "Generating...");
  try {
    const data = await post("/api/generate", { prompt, language: language.value });
    renderMarkdownLite(data.result);
    const match = data.result.match(/```(?:[a-zA-Z0-9_-]+)?\\s*\\n([\\s\\S]*?)```/);
    if (match) code.value = match[1].trim();
    setTab("ai"); showToast("Code generated. Review it before running.");
  } catch (e) { showToast(e.message); }
  finally { setBusy(btn, false); }
});

$("debug").addEventListener("click", async () => {
  if (!code.value.trim()) return showToast("Add code to the editor first.");
  const btn = $("debug"); setBusy(btn, true, "Debugging...");
  try {
    const data = await post("/api/debug", { code: code.value, language: language.value, error: lastError });
    renderMarkdownLite(data.result);
    const match = data.result.match(/```(?:[a-zA-Z0-9_-]+)?\\s*\\n([\\s\\S]*?)```/);
    if (match) {
      const apply = document.createElement("button");
      apply.className = "secondary"; apply.textContent = "Use corrected code";
      apply.addEventListener("click", () => { code.value = match[1].trim(); showToast("Corrected code copied into editor."); });
      ai.appendChild(apply);
    }
    setTab("ai");
  } catch (e) { showToast(e.message); }
  finally { setBusy(btn, false); }
});

$("run").addEventListener("click", async () => {
  const lang = language.value;
  if (!code.value.trim()) return showToast("Add code to the editor first.");
  if (lang === "html") {
    preview.srcdoc = code.value;
    setTab("preview");
    output.textContent = "HTML loaded in the isolated preview.";
    return;
  }
  const btn = $("run"); setBusy(btn, true, "Running...");
  output.textContent = "Sending code to the isolated runner...";
  try {
    const data = await post("/api/run", { code: code.value, language: lang, stdin: $("stdin").value });
    const compileText = data.compileOutput ? `COMPILE\\n${data.compileOutput}\\n\\n` : "";
    const runText = data.output || "(No output)";
    output.textContent = `${data.success ? "✓ Finished successfully" : "⚠ Program reported an error"}\\nRuntime: ${data.version || "unknown"}\\nExit code: ${data.exitCode}\\n\\n${compileText}${runText}`;
    lastError = data.success ? "" : (data.compileOutput + "\\n" + data.stderr + "\\n" + data.output).trim();
    setTab("output");
  } catch (e) {
    lastError = e.message;
    output.textContent = `Runner error:\\n${e.message}\\n\\nCheck that Piston is running and the selected language runtime is installed.`;
    setTab("output");
  } finally { setBusy(btn, false); }
});
