

const state = {
  user: null,
  authMode: "login",
  chats: [],
  activeChatId: null,
  lastRunError: ""
};

const els = {
  userBadge: document.getElementById("user-badge"),
  openAuthBtn: document.getElementById("open-auth-btn"),
  logoutBtn: document.getElementById("logout-btn"),
  authModal: document.getElementById("auth-modal"),
  closeAuthBtn: document.getElementById("close-auth-btn"),
  tabLogin: document.getElementById("tab-login"),
  tabRegister: document.getElementById("tab-register"),
  authTitle: document.getElementById("auth-title"),
  authForm: document.getElementById("auth-form"),
  authUsername: document.getElementById("auth-username"),
  authPassword: document.getElementById("auth-password"),
  authSubmit: document.getElementById("auth-submit"),
  authError: document.getElementById("auth-error"),
  newChatBtn: document.getElementById("new-chat-btn"),
  historyList: document.getElementById("history-list"),
  prompt: document.getElementById("prompt"),
  language: document.getElementById("language"),
  generate: document.getElementById("generate"),
  filetype: document.getElementById("filetype"),
  code: document.getElementById("code"),
  run: document.getElementById("run"),
  debug: document.getElementById("debug"),
  clear: document.getElementById("clear"),
  stdin: document.getElementById("stdin"),
  stdinWrap: document.getElementById("stdin-wrap"),
  output: document.getElementById("output"),
  ai: document.getElementById("ai"),
  preview: document.getElementById("preview"),
  toast: document.getElementById("toast")
};

const fileMap = {
  python: "main.py",
  java: "Main.java",
  rust: "main.rs",
  html: "index.html"
};

function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add("show");
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => els.toast.classList.remove("show"), 2600);
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function setTab(tabName) {
  document.querySelectorAll(".right-panel .tab").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });
  els.output.classList.toggle("hidden", tabName !== "output");
  els.ai.classList.toggle("hidden", tabName !== "ai");
  els.preview.classList.toggle("hidden", tabName !== "preview");
  if (tabName === "preview") {
    els.preview.srcdoc = els.code.value || "<!doctype html><html><body><p>No HTML yet.</p></body></html>";
  }
}

function syncLanguageUI() {
  const lang = els.language.value;
  els.filetype.textContent = fileMap[lang] || "main.txt";
  els.stdinWrap.classList.toggle("hidden", lang === "html");
}

function renderAIResponse(text) {
  const fenceRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let html = "";
  let firstCode = "";
  let match;

  while ((match = fenceRegex.exec(text)) !== null) {
    const prose = text.slice(lastIndex, match.index).trim();
    if (prose) {
      html += `<p>${escapeHtml(prose).replace(/\n/g, "<br>")}</p>`;
    }
    const blockCode = match[2].trimEnd();
    if (!firstCode) firstCode = blockCode;
    html += `<pre><code>${escapeHtml(blockCode)}</code></pre>`;
    lastIndex = fenceRegex.lastIndex;
  }

  const tail = text.slice(lastIndex).trim();
  if (tail) {
    html += `<p>${escapeHtml(tail).replace(/\n/g, "<br>")}</p>`;
  }

  if (firstCode) {
    html += `<button type="button" class="secondary small-btn" id="apply-ai-code">Load code into editor</button>`;
  }

  els.ai.innerHTML = html || escapeHtml(text);
  const applyBtn = document.getElementById("apply-ai-code");
  if (applyBtn && firstCode) {
    applyBtn.addEventListener("click", () => {
      els.code.value = firstCode;
      if (els.language.value === "html") {
        setTab("preview");
      }
      showToast("Code loaded into editor.");
    });
  }
}

function updateAuthUI() {
  if (state.user) {
    els.userBadge.innerHTML = `<i></i> ${escapeHtml(state.user.username)}`;
    els.openAuthBtn.classList.add("hidden");
    els.logoutBtn.classList.remove("hidden");
  } else {
    els.userBadge.innerHTML = `<i></i> Guest`;
    els.openAuthBtn.classList.remove("hidden");
    els.logoutBtn.classList.add("hidden");
    state.chats = [];
    state.activeChatId = null;
    renderHistory();
  }
}

function renderHistory() {
  if (!state.user) {
    els.historyList.innerHTML = `<p class="muted">Log in to save and reopen your AI chat history.</p>`;
    return;
  }
  if (!state.chats.length) {
    els.historyList.innerHTML = `<p class="muted">No saved history yet. Generate or debug code to save it here.</p>`;
    return;
  }

  els.historyList.innerHTML = state.chats
    .map(item => {
      const active = item.id === state.activeChatId ? "active" : "";
      return `
        <div class="history-item ${active}" data-id="${escapeHtml(item.id)}">
          <div class="history-main">
            <span class="history-tag">${escapeHtml(item.mode)} · ${escapeHtml(item.language)}</span>
            <div class="history-title">${escapeHtml(item.title)}</div>
          </div>
          <button type="button" class="history-del" data-del="${escapeHtml(item.id)}" title="Delete">✕</button>
        </div>
      `;
    })
    .join("");

  els.historyList.querySelectorAll(".history-item").forEach(row => {
    row.addEventListener("click", e => {
      if (e.target.dataset.del) return;
      const item = state.chats.find(c => c.id === row.dataset.id);
      if (!item) return;
      state.activeChatId = item.id;
      if (item.prompt && item.mode === "generate") els.prompt.value = item.prompt;
      if (item.language && fileMap[item.language]) {
        els.language.value = item.language;
        syncLanguageUI();
      }
      if (item.code) els.code.value = item.code;
      renderAIResponse(item.response);
      setTab("ai");
      renderHistory();
    });
  });

  els.historyList.querySelectorAll(".history-del").forEach(btn => {
    btn.addEventListener("click", async e => {
      e.stopPropagation();
      const id = btn.dataset.del;
      const res = await fetch(`/api/chats/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (res.ok) {
        state.chats = state.chats.filter(c => c.id !== id);
        if (state.activeChatId === id) state.activeChatId = null;
        renderHistory();
        showToast("Removed from history.");
      }
    });
  });
}

async function loadSessionAndHistory() {
  const meRes = await fetch("/api/auth/me");
  const meData = await meRes.json();
  state.user = meData.user || null;
  updateAuthUI();

  if (state.user) {
    const chatRes = await fetch("/api/chats");
    if (chatRes.ok) {
      const chatData = await chatRes.json();
      state.chats = chatData.chats || [];
      renderHistory();
    }
  }
}

function openAuthModal(mode = "login") {
  state.authMode = mode;
  els.authError.classList.add("hidden");
  els.authError.textContent = "";
  const isLogin = mode === "login";
  els.tabLogin.classList.toggle("active", isLogin);
  els.tabRegister.classList.toggle("active", !isLogin);
  els.authTitle.textContent = isLogin ? "Log in to CodePilot" : "Create a CodePilot account";
  els.authSubmit.textContent = isLogin ? "Log in" : "Sign up";
  els.authModal.classList.remove("hidden");
  els.authUsername.focus();
}

function closeAuthModal() {
  els.authModal.classList.add("hidden");
}

els.openAuthBtn.addEventListener("click", () => openAuthModal("login"));
els.closeAuthBtn.addEventListener("click", closeAuthModal);
els.tabLogin.addEventListener("click", () => openAuthModal("login"));
els.tabRegister.addEventListener("click", () => openAuthModal("register"));

els.authForm.addEventListener("submit", async e => {
  e.preventDefault();
  els.authError.classList.add("hidden");
  els.authSubmit.disabled = true;

  const endpoint = state.authMode === "login" ? "/api/auth/login" : "/api/auth/register";
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: els.authUsername.value.trim(),
        password: els.authPassword.value
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Authentication failed.");
    state.user = data.user;
    els.authPassword.value = "";
    closeAuthModal();
    await loadSessionAndHistory();
    showToast(`Signed in as ${state.user.username}`);
  } catch (err) {
    els.authError.textContent = err.message;
    els.authError.classList.remove("hidden");
  } finally {
    els.authSubmit.disabled = false;
  }
});

els.logoutBtn.addEventListener("click", async () => {
  await fetch("/api/auth/logout", { method: "POST" });
  state.user = null;
  updateAuthUI();
  showToast("Logged out.");
});

els.newChatBtn.addEventListener("click", () => {
  state.activeChatId = null;
  els.prompt.value = "";
  els.ai.innerHTML = "AI-generated code and debugging explanations will appear here.";
  renderHistory();
});

els.language.addEventListener("change", syncLanguageUI);

document.querySelectorAll(".right-panel .tab").forEach(btn => {
  btn.addEventListener("click", () => setTab(btn.dataset.tab));
});

els.generate.addEventListener("click", async () => {
  if (!state.user) {
    openAuthModal("login");
    showToast("Please log in to use AI generation.");
    return;
  }
  const prompt = els.prompt.value.trim();
  const language = els.language.value;
  if (!prompt) return showToast("Describe what you want to build first.");

  els.generate.disabled = true;
  setTab("ai");
  els.ai.innerHTML = "<p>Generating code...</p>";

  try {
    const res = await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt, language })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "AI request failed.");

    renderAIResponse(data.result);
    if (data.chat) {
      state.chats = [data.chat, ...state.chats.filter(c => c.id !== data.chat.id)];
      state.activeChatId = data.chat.id;
      renderHistory();
    }
  } catch (err) {
    els.ai.innerHTML = `<p class="err-text">${escapeHtml(err.message)}</p>`;
    showToast(err.message);
  } finally {
    els.generate.disabled = false;
  }
});

els.debug.addEventListener("click", async () => {
  if (!state.user) {
    openAuthModal("login");
    showToast("Please log in to use AI debugging.");
    return;
  }
  const code = els.code.value;
  if (!code.trim()) return showToast("Add some code in the editor first.");

  els.debug.disabled = true;
  setTab("ai");
  els.ai.innerHTML = "<p>Debugging code...</p>";

  try {
    const res = await fetch("/api/debug", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code,
        language: els.language.value,
        error: state.lastRunError || els.output.textContent
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Debug request failed.");

    renderAIResponse(data.result);
    if (data.chat) {
      state.chats = [data.chat, ...state.chats.filter(c => c.id !== data.chat.id)];
      state.activeChatId = data.chat.id;
      renderHistory();
    }
  } catch (err) {
    els.ai.innerHTML = `<p class="err-text">${escapeHtml(err.message)}</p>`;
    showToast(err.message);
  } finally {
    els.debug.disabled = false;
  }
});

els.run.addEventListener("click", async () => {
  const lang = els.language.value;
  const code = els.code.value;
  if (!code.trim()) return showToast("Add code to run first.");

  if (lang === "html") {
    setTab("preview");
    return;
  }

  els.run.disabled = true;
  setTab("output");
  els.output.textContent = "Running code...";
  state.lastRunError = "";

  try {
    const res = await fetch("/api/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, language: lang, stdin: els.stdin.value })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Execution failed.");

    const combined = [data.compileOutput, data.output].filter(Boolean).join("\n").trim();
    els.output.textContent = combined || "(Program finished with no output.)";
    if (!data.success) {
      state.lastRunError = combined || `Exit code: ${data.exitCode}`;
    }
  } catch (err) {
    state.lastRunError = err.message;
    els.output.textContent = `Error: ${err.message}`;
  } finally {
    els.run.disabled = false;
  }
});

els.clear.addEventListener("click", () => {
  els.code.value = "";
  els.output.textContent = "Your program output will appear here.";
  state.lastRunError = "";
});

syncLanguageUI();
loadSessionAndHistory();
