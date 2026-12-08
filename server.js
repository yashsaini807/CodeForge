require("dotenv").config();
const express = require("express");
const OpenAI = require("openai");

const app = express();
app.use(express.json({ limit: "200kb" }));
app.use(express.static("public"));

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const MODEL = process.env.OPENAI_MODEL || "gpt-6";
const PISTON_URL = (process.env.PISTON_URL || "http://localhost:2000/api/v2").replace(/\/$/, "");

const languageInfo = {
  python: { label: "Python", file: "main.py", piston: "python" },
  java:   { label: "Java", file: "Main.java", piston: "java" },
  rust:   { label: "Rust", file: "main.rs", piston: "rust" }
};

function validLanguage(language) {
  return Object.prototype.hasOwnProperty.call(languageInfo, language);
}

async function askAI(instructions) {
  if (!process.env.OPENAI_API_KEY || process.env.OPENAI_API_KEY === "put_your_api_key_here") {
    const err = new Error("Add your OpenAI API key to the .env file, then restart the app.");
    err.status = 400;
    throw err;
  }
  const response = await openai.chat.completions.create({
    model: MODEL,
    messages: [
      { role: "system", content:
        "You are CodePilot, a careful programming assistant. Help with the user's coding task. " +
        "When asked to generate or fix code, return the complete code in one fenced code block, " +
        "then a short explanation. Do not claim code was run unless execution results are provided. " +
        "Prefer clear, beginner-friendly solutions. If the language is HTML, return a complete HTML document."
      },
      { role: "user", content: instructions }
    ],
    temperature: 0.2
  });
  return response.choices?.[0]?.message?.content || "The AI returned an empty response.";
}

app.post("/api/generate", async (req, res) => {
  try {
    const { prompt, language } = req.body || {};
    if (!prompt || typeof prompt !== "string" || prompt.length > 12000) {
      return res.status(400).json({ error: "Enter a prompt (maximum 12,000 characters)." });
    }
    if (!["python", "java", "rust", "html"].includes(language)) {
      return res.status(400).json({ error: "Choose a supported language." });
    }
    const result = await askAI(`Create a solution in ${language.toUpperCase()} for this request:\n\n${prompt}`);
    res.json({ result });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message || "AI request failed." });
  }
});

app.post("/api/debug", async (req, res) => {
  try {
    const { code, language, error } = req.body || {};
    if (!code || typeof code !== "string" || code.length > 30000) {
      return res.status(400).json({ error: "Add code to debug (maximum 30,000 characters)." });
    }
    const result = await askAI(
      `Debug this ${String(language || "unknown").toUpperCase()} code.\n` +
      `Runtime/compiler output (if any):\n${String(error || "No error output supplied.")}\n\n` +
      `Explain the likely cause, then provide the complete corrected code in a fenced code block.\n\n` +
      `CODE:\n${code}`
    );
    res.json({ result });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message || "Debug request failed." });
  }
});

app.post("/api/run", async (req, res) => {
  try {
    const { code, language, stdin = "" } = req.body || {};
    if (!validLanguage(language)) {
      return res.status(400).json({ error: "Choose Python, Java, or Rust to run." });
    }
    if (typeof code !== "string" || !code.trim() || code.length > 30000) {
      return res.status(400).json({ error: "Add code to run (maximum 30,000 characters)." });
    }
    if (typeof stdin !== "string" || stdin.length > 5000) {
      return res.status(400).json({ error: "Input is too long." });
    }

    const runtimesResponse = await fetch(`${PISTON_URL}/runtimes`);
    if (!runtimesResponse.ok) throw new Error(`Runner unavailable (${runtimesResponse.status}). Check PISTON_URL.`);
    const runtimes = await runtimesResponse.json();
    const info = languageInfo[language];
    const runtime = runtimes.find(r => r.language === info.piston);
    if (!runtime) throw new Error(`${info.label} runtime is not installed in your Piston instance.`);

    const executionResponse = await fetch(`${PISTON_URL}/execute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        language: runtime.language,
        version: runtime.version,
        files: [{ name: info.file, content: code }],
        stdin,
        compile_timeout: 10000,
        run_timeout: 3000
      })
    });
    const data = await executionResponse.json().catch(() => ({}));
    if (!executionResponse.ok) {
      throw new Error(data.message || `Code runner returned ${executionResponse.status}.`);
    }
    const compile = data.compile || {};
    const run = data.run || {};
    res.json({
      success: compile.code === 0 && run.code === 0,
      compileOutput: compile.output || "",
      output: run.output || "",
      stdout: run.stdout || "",
      stderr: run.stderr || "",
      exitCode: run.code,
      signal: run.signal,
      version: data.version
    });
  } catch (e) {
    res.status(500).json({ error: e.message || "Could not run this code." });
  }
});

app.get("/api/health", (_req, res) => res.json({ ok: true }));

app.listen(process.env.PORT || 3000, () => {
  console.log(`CodePilot AI is running at http://localhost:${process.env.PORT || 3000}`);
});
