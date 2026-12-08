require("dotenv").config();
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const OpenAI = require("openai");

const app = express();
const PORT = process.env.PORT || 3000;
const MODEL = process.env.OPENAI_MODEL || "gpt-6.1-sol";
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const PISTON_URL = (process.env.PISTON_URL || "http://localhost:2000/api/v2").replace(/\/$/, "");

const DATA_DIR = path.join(__dirname, "data");
const STORE_FILE = path.join(DATA_DIR, "store.json");

app.use(express.json({ limit: "300kb" }));
app.use(express.static(path.join(__dirname, "public")));

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const languageInfo = {
  python: { label: "Python", file: "main.py", piston: "python" },
  java:   { label: "Java",   file: "Main.java", piston: "java" },
  rust:   { label: "Rust",   file: "main.rs", piston: "rust" }
};

function validLanguage(language) {
  return Object.prototype.hasOwnProperty.call(languageInfo, language);
}

// --- Simple JSON Persistence ---
function ensureStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(STORE_FILE)) {
    fs.writeFileSync(STORE_FILE, JSON.stringify({ users: [], chats: [] }, null, 2));
  }
}

function readStore() {
  ensureStore();
  try {
    const parsed = JSON.parse(fs.readFileSync(STORE_FILE, "utf8"));
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      chats: Array.isArray(parsed.chats) ? parsed.chats : []
    };
  } catch {
    return { users: [], chats: [] };
  }
}

function writeStore(data) {
  ensureStore();
  fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 2));
}

// --- Password & Signed Cookie Auth ---
function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const [salt, key] = String(storedHash || "").split(":");
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, "hex");
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function signToken(payloadObj) {
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data.userId || !data.exp || Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || "";
  return header.split(";").reduce((acc, part) => {
    const idx = part.indexOf("=");
    if (idx > -1) {
      acc[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
    return acc;
  }, {});
}

function setSessionCookie(res, userId) {
  const token = signToken({ userId, exp: Date.now() + 7 * 24 * 60 * 60 * 1000 });
  const isProd = process.env.NODE_ENV === "production";
  res.setHeader(
    "Set-Cookie",
    `cp_session=${encodeURIComponent(token)}; HttpOnly; Path=/; Max-Age=${7 * 24 * 60 * 60}; SameSite=Lax${isProd ? "; Secure" : ""}`
  );
}

function clearSessionCookie(res) {
  res.setHeader("Set-Cookie", "cp_session=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax");
}

function attachUser(req, _res, next) {
  const cookies = parseCookies(req);
  const session = verifyToken(cookies.cp_session);
  req.userId = session ? session.userId : null;
  next();
}

function requireAuth(req, res, next) {
  if (!req.userId) {
    return res.status(401).json({ error: "Please log in first to use AI and save history." });
  }
  const store = readStore();
  const user = store.users.find(u => u.id === req.userId);
  if (!user) {
    return res.status(401).json({ error: "Session expired. Please log in again." });
  }
  req.user = user;
  next();
}

app.use(attachUser);

// --- Auth Routes ---
app.post("/api/auth/register", (req, res) => {
  const username = String(req.body?.username || "").trim();
  const password = String(req.body?.password || "");

  if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) {
    return res.status(400).json({ error: "Username must be 3-24 characters (letters, numbers, _)." });
  }
  if (password.length < 6 || password.length > 100) {
    return res.status(400).json({ error: "Password must be at least 6 characters." });
  }

  const store = readStore();
  const exists = store.users.some(u => u.username.toLowerCase() === username.toLowerCase());
  if (exists) {
    return res.status(409).json({ error: "That username is already taken." });
  }

  const user = {
    id: crypto.randomUUID(),
    username,
    passwordHash: hashPassword(password),
    createdAt: new Date().toISOString()
  };
  store.users.push(user);
  writeStore(store);

  setSessionCookie(res, user.id);
  res.json({ user: { id: user.id, username: user.username } });
});

app.post("/api/auth/login", (req, res) => {
  const username = String(req.body?.username || "").trim();
  const password = String(req.body?.password || "");

  const store = readStore();
  const user = store.users.find(u => u.username.toLowerCase() === username.toLowerCase());
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return res.status(401).json({ error: "Invalid username or password." });
  }

  setSessionCookie(res, user.id);
  res.json({ user: { id: user.id, username: user.username } });
});

app.post("/api/auth/logout", (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get("/api/auth/me", (req, res) => {
  if (!req.userId) return res.json({ user: null });
  const store = readStore();
  const user = store.users.find(u => u.id === req.userId);
  if (!user) return res.json({ user: null });
  res.json({ user: { id: user.id, username: user.username } });
});

// --- Chat History Routes ---
app.get("/api/chats", requireAuth, (req, res) => {
  const store = readStore();
  const userChats = store.chats
    .filter(c => c.userId === req.user.id)
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  res.json({ chats: userChats });
});

app.delete("/api/chats/:id", requireAuth, (req, res) => {
  const store = readStore();
  const before = store.chats.length;
  store.chats = store.chats.filter(c => !(c.id === req.params.id && c.userId === req.user.id));
  if (store.chats.length === before) {
    return res.status(404).json({ error: "Chat item not found." });
  }
  writeStore(store);
  res.json({ ok: true });
});

function saveChatEntry(userId, { mode, language, promptText, responseText, code }) {
  const store = readStore();
  const titleSource = (promptText || code || "Untitled task").trim().replace(/\s+/g, " ");
  const entry = {
    id: crypto.randomUUID(),
    userId,
    mode,
    language: language || "python",
    title: titleSource.slice(0, 60) || "Coding session",
    prompt: promptText || "",
    response: responseText,
    code: code || "",
    updatedAt: new Date().toISOString()
  };
  store.chats.unshift(entry);
  const perUser = store.chats.filter(c => c.userId === userId).slice(0, 100);
  const others = store.chats.filter(c => c.userId !== userId);
  store.chats = [...perUser, ...others];
  writeStore(store);
  return entry;
}

// --- OpenAI Helper ---
async function askAI(instructions) {
  const apiKey = (process.env.OPENAI_API_KEY || "").trim();
  if (!apiKey || apiKey === "put_your_api_key_here") {
    const err = new Error("OPENAI_API_KEY is missing in your server environment variables.");
    err.status = 400;
    throw err;
  }

  try {
    const response = await openai.chat.completions.create({
      model: MODEL,
      messages: [
        {
          role: "system",
          content:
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
  } catch (err) {
    const wrapped = new Error(err?.message || `OpenAI request failed using model "${MODEL}".`);
    wrapped.status = err?.status || 502;
    throw wrapped;
  }
}

app.post("/api/generate", requireAuth, async (req, res) => {
  try {
    const { prompt, language } = req.body || {};
    if (!prompt || typeof prompt !== "string" || !prompt.trim() || prompt.length > 12000) {
      return res.status(400).json({ error: "Enter a prompt (maximum 12,000 characters)." });
    }
    if (!["python", "java", "rust", "html"].includes(language)) {
      return res.status(400).json({ error: "Choose a supported language." });
    }

    const result = await askAI(`Create a solution in ${language.toUpperCase()} for this request:\n\n${prompt}`);
    const chat = saveChatEntry(req.user.id, {
      mode: "generate",
      language,
      promptText: prompt,
      responseText: result
    });
    res.json({ result, chat });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message || "AI request failed." });
  }
});

app.post("/api/debug", requireAuth, async (req, res) => {
  try {
    const { code, language, error } = req.body || {};
    if (!code || typeof code !== "string" || !code.trim() || code.length > 30000) {
      return res.status(400).json({ error: "Add code to debug (maximum 30,000 characters)." });
    }

    const result = await askAI(
      `Debug this ${String(language || "unknown").toUpperCase()} code.\n` +
      `Runtime/compiler output (if any):\n${String(error || "No error output supplied.")}\n\n` +
      `Explain the likely cause, then provide the complete corrected code in a fenced code block.\n\n` +
      `CODE:\n${code}`
    );
    const chat = saveChatEntry(req.user.id, {
      mode: "debug",
      language,
      promptText: `Debug (${language || "code"}): ${String(error || "Check for bugs").slice(0, 120)}`,
      responseText: result,
      code
    });
    res.json({ result, chat });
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

app.listen(PORT, () => {
  console.log(`CodePilot AI is running at http://localhost:${PORT}`);
});
