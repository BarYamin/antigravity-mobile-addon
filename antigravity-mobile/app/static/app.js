/* ==========================================================================
   Antigravity Mobile for Home Assistant — WebSocket ACP Client & UI
   Ingress-safe relative paths (./ws, ./terminal/)
   ========================================================================== */

(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);

  const els = {
    drawer: $("drawer"),
    drawerBackdrop: $("drawer-backdrop"),
    btnOpenDrawer: $("btn-open-drawer"),
    btnCloseDrawer: $("btn-close-drawer"),
    btnNewChat: $("btn-new-chat"),
    btnTopNew: $("btn-top-new"),
    btnRefreshSessions: $("btn-refresh-sessions"),
    sessionSearch: $("session-search"),
    sessionsList: $("sessions-list"),
    selectModel: $("select-model"),
    selectThinking: $("select-thinking"),
    selectMode: $("select-mode"),
    usageLabel: $("usage-label"),
    usageFill: $("usage-fill"),
    agentVersion: $("agent-version"),
    btnOpenLogin: $("btn-open-login"),
    btnOpenTerminal: $("btn-open-terminal"),
    btnTheme: $("btn-theme"),
    themeLabel: $("theme-label"),
    btnReconnect: $("btn-reconnect"),
    loginModal: $("login-modal"),
    btnCloseLogin: $("btn-close-login"),
    loginLoading: $("login-loading"),
    loginBody: $("login-body"),
    loginOpenLink: $("login-open-link"),
    btnCopyLoginUrl: $("btn-copy-login-url"),
    btnNewLoginUrl: $("btn-new-login-url"),
    loginUrlRaw: $("login-url-raw"),
    loginCodeInput: $("login-code-input"),
    btnSubmitLoginCode: $("btn-submit-login-code"),
    loginError: $("login-error"),
    chatView: $("chat-view"),
    terminalView: $("terminal-view"),
    terminalFrame: $("terminal-frame"),
    btnBackChat: $("btn-back-chat"),
    btnReloadTerminal: $("btn-reload-terminal"),
    connDot: $("conn-dot"),
    chatTitle: $("chat-title"),
    pillModel: $("pill-model"),
    pillMode: $("pill-mode"),
    statusBanner: $("status-banner"),
    statusBannerText: $("status-banner-text"),
    statusBannerActions: $("status-banner-actions"),
    messagesScroll: $("messages-scroll"),
    emptyState: $("empty-state"),
    timeline: $("timeline"),
    permissionsSlot: $("permissions-slot"),
    typingIndicator: $("typing-indicator"),
    btnScrollBottom: $("btn-scroll-bottom"),
    slashPopover: $("slash-popover"),
    attachmentsPreview: $("attachments-preview"),
    fileInput: $("file-input"),
    btnAttach: $("btn-attach"),
    btnSlash: $("btn-slash"),
    promptInput: $("prompt-input"),
    btnSend: $("btn-send"),
    btnStop: $("btn-stop"),
    toast: $("toast"),
  };

  const state = {
    ws: null,
    wsConnected: false,
    reconnectTimer: null,
    reconnectAttempt: 0,
    acpConnected: false,
    sessionId: null,
    title: "New Chat",
    isRunning: false,
    modes: {},
    turboMode: false,
    configOptions: [],
    availableCommands: [],
    usage: {},
    timeline: [],
    timelineOffset: 0,
    timelineTotal: 0,
    loadingOlderHistory: false,
    pendingPermissions: [],
    sessions: [],
    confirmDeleteSessionId: null,
    confirmDeleteTimer: null,
    deletingSessionId: null,
    attachments: [],
    autoScroll: true,
    terminalLoaded: false,
    login: { active: false, status: "idle", url: "", error: "" },
  };

  // ========================================================================
  // Theme Handling (syncs with OS / HA Companion App + manual override)
  // ========================================================================

  function initTheme() {
    const saved = localStorage.getItem("agy_theme");
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    applyTheme(saved || (prefersDark ? "dark" : "light"));
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "light" ? "#ffffff" : "#111318");
    els.themeLabel.textContent = theme === "light" ? "Dark" : "Light";
  }

  els.btnTheme.addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme") || "dark";
    const next = cur === "dark" ? "light" : "dark";
    localStorage.setItem("agy_theme", next);
    applyTheme(next);
  });

  // ========================================================================
  // Toast & Banners
  // ========================================================================

  let toastTimer = null;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.add("hidden"), 2400);
  }

  function showBanner(text, { isError = false, actions = [] } = {}) {
    els.statusBannerText.textContent = text;
    els.statusBanner.classList.toggle("error", isError);
    els.statusBannerActions.innerHTML = "";
    actions.forEach((act) => {
      const btn = document.createElement("button");
      btn.className = "secondary-btn compact";
      btn.textContent = act.label;
      btn.addEventListener("click", act.onClick);
      els.statusBannerActions.appendChild(btn);
    });
    els.statusBanner.classList.remove("hidden");
  }

  function hideBanner() {
    els.statusBanner.classList.add("hidden");
  }

  // ========================================================================
  // Drawer & Terminal View Switching
  // ========================================================================

  function openDrawer() {
    els.drawer.classList.add("open");
    els.drawerBackdrop.classList.add("open");
    if (state.wsConnected) sendWS({ type: "list_sessions" });
  }

  function clearDeleteConfirm() {
    if (state.confirmDeleteTimer) {
      clearTimeout(state.confirmDeleteTimer);
      state.confirmDeleteTimer = null;
    }
    state.confirmDeleteSessionId = null;
  }

  function closeDrawer() {
    clearDeleteConfirm();
    els.drawer.classList.remove("open");
    els.drawerBackdrop.classList.remove("open");
  }

  els.btnOpenDrawer.addEventListener("click", openDrawer);
  els.btnCloseDrawer.addEventListener("click", closeDrawer);
  els.drawerBackdrop.addEventListener("click", closeDrawer);
  els.pillModel.addEventListener("click", openDrawer);
  els.pillMode.addEventListener("click", openDrawer);

  function openTerminalView() {
    closeDrawer();
    els.chatView.classList.add("hidden");
    els.terminalView.classList.remove("hidden");
    if (!state.terminalLoaded) {
      els.terminalFrame.src = "./terminal/";
      state.terminalLoaded = true;
    }
  }

  function closeTerminalView() {
    els.terminalView.classList.add("hidden");
    els.chatView.classList.remove("hidden");
  }

  els.btnOpenTerminal.addEventListener("click", openTerminalView);
  els.btnBackChat.addEventListener("click", closeTerminalView);
  els.btnReloadTerminal.addEventListener("click", () => {
    els.terminalFrame.src = "./terminal/?t=" + Date.now();
    state.terminalLoaded = true;
  });

  // ========================================================================
  // Native Google OAuth Sign-In Modal
  // ========================================================================

  function startGoogleLogin() {
    closeDrawer();
    els.loginModal.classList.remove("hidden");
    els.loginLoading.classList.remove("hidden");
    els.loginBody.classList.add("hidden");
    els.loginError.classList.add("hidden");
    els.loginCodeInput.value = "";
    sendWS({ type: "start_login" });
  }

  function closeLoginModal() {
    els.loginModal.classList.add("hidden");
    if (state.login && state.login.active) {
      sendWS({ type: "cancel_login" });
    }
  }

  function applyLoginState(login) {
    if (!login) return;
    const prevStatus = state.login?.status;
    state.login = login;

    if (login.status === "success") {
      els.loginModal.classList.add("hidden");
      hideBanner();
      if (prevStatus !== "success") {
        showToast("Signed in to Google Antigravity!");
      }
      return;
    }

    if (login.active || login.status === "error") {
      els.loginModal.classList.remove("hidden");
    }

    const hasUrl = Boolean(login.url);
    els.loginLoading.classList.toggle("hidden", hasUrl || login.status === "error");
    els.loginBody.classList.toggle("hidden", !hasUrl);

    if (hasUrl) {
      els.loginOpenLink.href = login.url;
      els.loginUrlRaw.value = login.url;
    }

    const verifying = login.status === "verifying";
    els.btnSubmitLoginCode.disabled = verifying;
    els.btnSubmitLoginCode.textContent = verifying ? "Verifying…" : "Complete Sign-In";

    if (login.error) {
      els.loginError.textContent = login.error;
      els.loginError.classList.remove("hidden");
    } else {
      els.loginError.classList.add("hidden");
    }
  }

  async function copyTextFallback(text) {
    if (!text) return false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // fall through to execCommand fallback for plain-HTTP LAN Ingress
    }
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }

  els.btnOpenLogin.addEventListener("click", startGoogleLogin);
  els.btnCloseLogin.addEventListener("click", closeLoginModal);
  els.btnNewLoginUrl.addEventListener("click", startGoogleLogin);
  els.btnCopyLoginUrl.addEventListener("click", async () => {
    const ok = await copyTextFallback(state.login?.url || els.loginUrlRaw.value);
    showToast(ok ? "Sign-in link copied!" : "Select the URL box below to copy");
  });
  els.loginUrlRaw.addEventListener("focus", () => els.loginUrlRaw.select());
  els.btnSubmitLoginCode.addEventListener("click", () => {
    const code = els.loginCodeInput.value.trim();
    if (!code) {
      showToast("Paste the authorization code or callback URL first");
      return;
    }
    sendWS({ type: "submit_login_code", code });
  });
  els.loginCodeInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      els.btnSubmitLoginCode.click();
    }
  });

  // ========================================================================
  // WebSocket Connection (Ingress-Relative ./ws)
  // ========================================================================

  function getWebSocketURL() {
    const url = new URL("./ws", window.location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    return url.toString();
  }

  function connectWS() {
    if (state.ws && (state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    setConnStatus("connecting");
    const ws = new WebSocket(getWebSocketURL());
    state.ws = ws;

    ws.addEventListener("open", () => {
      state.wsConnected = true;
      state.reconnectAttempt = 0;
      setConnStatus(state.acpConnected ? "online" : "connecting");
      sendWS({ type: "list_sessions" });
    });

    ws.addEventListener("message", (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        handleServerEvent(msg);
      } catch (err) {
        console.error("Bad WS message", err);
      }
    });

    ws.addEventListener("close", () => {
      state.wsConnected = false;
      setConnStatus("offline");
      scheduleReconnect();
    });

    ws.addEventListener("error", () => {
      ws.close();
    });
  }

  function scheduleReconnect() {
    clearTimeout(state.reconnectTimer);
    const delay = Math.min(1000 * Math.pow(1.6, state.reconnectAttempt), 10000);
    state.reconnectAttempt += 1;
    state.reconnectTimer = setTimeout(connectWS, delay);
  }

  function sendWS(payload) {
    if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
      showToast("Reconnecting…");
      connectWS();
      return false;
    }
    state.ws.send(JSON.stringify(payload));
    return true;
  }

  function setConnStatus(mode) {
    els.connDot.className = "conn-dot " + mode;
    els.connDot.title =
      mode === "online" ? "Connected" : mode === "connecting" ? "Connecting…" : "Disconnected";
  }

  // Re-sync cleanly when mobile app returns from background
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      if (!state.wsConnected) {
        connectWS();
      } else {
        sendWS({ type: "sync" });
      }
    }
  });

  // ========================================================================
  // Server Event Handling
  // ========================================================================

  function handleServerEvent(msg) {
    switch (msg.type) {
      case "state_sync":
        applyStateSync(msg.state || {});
        break;
      case "status":
        state.acpConnected = Boolean(msg.connected);
        setConnStatus(state.acpConnected ? "online" : "offline");
        if (msg.agentInfo && msg.agentInfo.version) {
          els.agentVersion.textContent = "ACP v" + msg.agentInfo.version;
        }
        if (msg.error) {
          showBanner(msg.error, {
            isError: true,
            actions: [
              { label: "Reconnect", onClick: () => sendWS({ type: "restart_acp" }) },
              { label: "Terminal", onClick: openTerminalView },
            ],
          });
        } else if (state.acpConnected) {
          hideBanner();
        }
        break;
      case "auth_required":
        showBanner("Sign in with Google to start chatting.", {
          isError: false,
          actions: [
            { label: "Sign in with Google", onClick: startGoogleLogin },
            { label: "Terminal", onClick: openTerminalView },
          ],
        });
        break;
      case "login_update":
        applyLoginState(msg.login);
        break;
      case "sessions_list":
        state.sessions = msg.sessions || [];
        if (
          state.deletingSessionId &&
          !state.sessions.some((s) => s.sessionId === state.deletingSessionId)
        ) {
          state.deletingSessionId = null;
        }
        renderSessions();
        break;
      case "session_deleted":
        state.deletingSessionId = null;
        clearDeleteConfirm();
        if (Array.isArray(msg.sessions)) {
          state.sessions = msg.sessions;
        } else if (msg.sessionId) {
          state.sessions = state.sessions.filter((s) => s.sessionId !== msg.sessionId);
        }
        renderSessions();
        showToast("Conversation deleted");
        break;
      case "session_info":
        if (msg.title) {
          state.title = msg.title;
          els.chatTitle.textContent = msg.title;
        }
        break;
      case "mode_update":
        if (msg.modes) state.modes = msg.modes;
        if (msg.currentModeId) state.modes.currentModeId = msg.currentModeId;
        renderControls();
        break;
      case "config_update":
        state.configOptions = msg.configOptions || [];
        renderControls();
        break;
      case "commands_update":
        state.availableCommands = msg.commands || [];
        break;
      case "usage_update":
        state.usage = msg.usage || {};
        renderUsage();
        break;
      case "turn_start":
        state.isRunning = true;
        if (msg.userItem) {
          state.timeline.push(msg.userItem);
        }
        renderTimeline();
        updateRunningUI();
        scrollToBottom(true);
        break;
      case "thought_chunk":
        appendTimelineText("thought", msg.text || "");
        renderTimeline();
        scrollToBottom();
        break;
      case "assistant_chunk":
        appendTimelineText("assistant", msg.text || "");
        renderTimeline();
        scrollToBottom();
        break;
      case "user_chunk":
        appendTimelineText("user", msg.text || "");
        renderTimeline();
        break;
      case "tool_call":
        upsertToolCall(msg.toolCall);
        renderTimeline();
        scrollToBottom();
        break;
      case "plan_update":
        upsertPlan(msg.entries || []);
        renderTimeline();
        scrollToBottom();
        break;
      case "permission_request":
        if (msg.permission) {
          state.pendingPermissions = state.pendingPermissions.filter(
            (p) => p.requestId !== msg.permission.requestId
          );
          state.pendingPermissions.push(msg.permission);
          renderPermissions();
          scrollToBottom(true);
        }
        break;
      case "permission_resolved":
        state.pendingPermissions = state.pendingPermissions.filter(
          (p) => p.requestId !== msg.requestId
        );
        renderPermissions();
        break;
      case "turn_end":
        state.isRunning = false;
        updateRunningUI();
        sendWS({ type: "list_sessions" });
        break;
      case "turn_error":
        state.isRunning = false;
        updateRunningUI();
        showBanner(msg.error || "Agent turn failed", { isError: true });
        break;
      case "error":
        if (state.deletingSessionId) {
          state.deletingSessionId = null;
          clearDeleteConfirm();
          renderSessions();
        }
        if (state.loadingOlderHistory) {
          state.loadingOlderHistory = false;
          renderTimeline();
        }
        showToast(msg.error || "Error");
        break;
      case "older_history": {
        const items = Array.isArray(msg.items) ? msg.items : [];
        const prevHeight = els.messagesScroll.scrollHeight;
        const prevTop = els.messagesScroll.scrollTop;
        state.loadingOlderHistory = false;
        state.timelineOffset = Number(msg.timelineOffset || 0);
        if (msg.timelineTotal !== undefined) {
          state.timelineTotal = Number(msg.timelineTotal || 0);
        }
        if (items.length) {
          state.timeline = items.concat(state.timeline);
        }
        renderTimeline();
        requestAnimationFrame(() => {
          const addedHeight = els.messagesScroll.scrollHeight - prevHeight;
          els.messagesScroll.scrollTop = prevTop + Math.max(0, addedHeight);
        });
        break;
      }
    }
  }

  function applyStateSync(s) {
    state.acpConnected = Boolean(s.connected);
    setConnStatus(state.wsConnected ? (state.acpConnected ? "online" : "connecting") : "offline");
    if (s.agentInfo && s.agentInfo.version) {
      els.agentVersion.textContent = "ACP v" + s.agentInfo.version;
    }
    state.sessionId = s.sessionId || null;
    state.title = s.title || "New Chat";
    state.isRunning = Boolean(s.isRunning);
    state.modes = s.modes || {};
    state.turboMode = Boolean(s.turboMode);
    state.configOptions = s.configOptions || [];
    state.availableCommands = s.availableCommands || [];
    state.usage = s.usage || {};
    state.timeline = Array.isArray(s.timeline) ? s.timeline : [];
    state.timelineOffset = Number(s.timelineOffset || 0);
    state.timelineTotal = Number(s.timelineTotal || state.timeline.length);
    state.loadingOlderHistory = false;
    state.pendingPermissions = Array.isArray(s.pendingPermissions) ? s.pendingPermissions : [];

    els.chatTitle.textContent = state.title;
    renderControls();
    renderUsage();
    renderTimeline();
    renderPermissions();
    renderSessions();
    updateRunningUI();

    if (s.login && (s.login.active || s.login.status === "error")) {
      applyLoginState(s.login);
    }

    if (s.authRequired) {
      showBanner("Sign in with Google to start chatting.", {
        actions: [
          { label: "Sign in with Google", onClick: startGoogleLogin },
          { label: "Terminal", onClick: openTerminalView },
        ],
      });
    } else if (s.lastError && !s.connected) {
      showBanner(s.lastError, {
        isError: true,
        actions: [
          { label: "Reconnect", onClick: () => sendWS({ type: "restart_acp" }) },
          { label: "Terminal", onClick: openTerminalView },
        ],
      });
    } else {
      hideBanner();
    }

    scrollToBottom(true);
  }

  function appendTimelineText(role, text) {
    if (!text) return;
    const last = state.timeline[state.timeline.length - 1];
    if (last && last.type === role) {
      last.text += text;
    } else {
      state.timeline.push({ type: role, text });
    }
  }

  function upsertToolCall(tc) {
    if (!tc) return;
    for (let i = state.timeline.length - 1; i >= 0; i--) {
      if (state.timeline[i].type === "tool_call" && state.timeline[i].toolCallId === tc.toolCallId) {
        state.timeline[i] = tc;
        return;
      }
    }
    state.timeline.push(tc);
  }

  function upsertPlan(entries) {
    for (let i = state.timeline.length - 1; i >= 0; i--) {
      if (state.timeline[i].type === "user") {
        break;
      }
      if (state.timeline[i].type === "plan") {
        state.timeline[i].entries = entries;
        return;
      }
    }
    state.timeline.push({ type: "plan", entries });
  }

  // ========================================================================
  // Controls, Usage & Sessions Rendering
  // ========================================================================

  function renderControls() {
    const modelOpt = state.configOptions.find((c) => c.id === "model");
    const thinkOpt = state.configOptions.find((c) => c.id === "thought_level");
    const modeOpt = state.configOptions.find((c) => c.id === "mode");

    populateSelect(
      els.selectModel,
      modelOpt ? modelOpt.options : [],
      modelOpt ? modelOpt.currentValue : ""
    );
    populateSelect(
      els.selectThinking,
      thinkOpt ? thinkOpt.options : [],
      thinkOpt ? thinkOpt.currentValue : ""
    );

    const rawModeOptions =
      modeOpt && modeOpt.options
        ? modeOpt.options
        : (state.modes.availableModes || []).map((m) => ({ value: m.id, name: m.name }));
    const modeOptions = rawModeOptions.map((m) =>
      state.turboMode && m.value === "default"
        ? { ...m, name: "⚡ Turbo" }
        : m
    );
    const currentMode =
      (modeOpt && modeOpt.currentValue) || state.modes.currentModeId || "default";
    populateSelect(els.selectMode, modeOptions, currentMode);

    const activeModelObj = (modelOpt?.options || []).find((o) => o.value === modelOpt?.currentValue);
    const activeThinkObj = (thinkOpt?.options || []).find((o) => o.value === thinkOpt?.currentValue);
    const activeModeObj = modeOptions.find((o) => o.value === currentMode);

    const modelText = activeModelObj ? activeModelObj.name : "Model";
    const thinkShort = activeThinkObj ? ` · ${activeThinkObj.name}` : "";
    els.pillModel.textContent = modelText + thinkShort;
    const isTurboActive = state.turboMode && currentMode !== "plan";
    els.pillMode.textContent = isTurboActive
      ? "⚡ Turbo"
      : activeModeObj
      ? activeModeObj.name
      : currentMode;
    els.pillMode.classList.toggle("turbo", isTurboActive);
  }

  function populateSelect(selectEl, options, currentValue) {
    selectEl.innerHTML = "";
    if (!options || !options.length) {
      const opt = document.createElement("option");
      opt.textContent = "—";
      selectEl.appendChild(opt);
      selectEl.disabled = true;
      return;
    }
    selectEl.disabled = false;
    options.forEach((o) => {
      const opt = document.createElement("option");
      opt.value = o.value;
      opt.textContent = o.name || o.value;
      if (o.value === currentValue) opt.selected = true;
      selectEl.appendChild(opt);
    });
  }

  els.selectModel.addEventListener("change", () => {
    sendWS({ type: "set_config", configId: "model", value: els.selectModel.value });
  });

  els.selectThinking.addEventListener("change", () => {
    sendWS({ type: "set_config", configId: "thought_level", value: els.selectThinking.value });
  });

  els.selectMode.addEventListener("change", () => {
    sendWS({ type: "set_mode", modeId: els.selectMode.value });
  });

  function renderUsage() {
    const used = Number(state.usage.used || 0);
    const size = Number(state.usage.size || 0);
    const pct = size > 0 ? Math.min(100, Math.round((used / size) * 100)) : 0;
    els.usageFill.style.width = pct + "%";
    els.usageLabel.textContent =
      size > 0 ? `${pct}% (${formatCompactNum(used)} / ${formatCompactNum(size)})` : "0%";
  }

  function formatCompactNum(n) {
    if (n >= 1000000) return (n / 1000000).toFixed(1) + "M";
    if (n >= 1000) return Math.round(n / 1000) + "k";
    return String(n);
  }

  function renderSessions() {
    const q = (els.sessionSearch.value || "").trim().toLowerCase();
    const filtered = state.sessions.filter((s) => {
      if (!q) return true;
      return (s.title || "").toLowerCase().includes(q) || (s.sessionId || "").toLowerCase().includes(q);
    });

    els.sessionsList.innerHTML = "";
    if (!filtered.length) {
      const empty = document.createElement("div");
      empty.className = "sessions-empty";
      empty.textContent = q ? "No matching threads" : "No saved conversations yet";
      els.sessionsList.appendChild(empty);
      return;
    }

    filtered.forEach((s) => {
      const isActive = s.sessionId === state.sessionId;
      const isConfirming = state.confirmDeleteSessionId === s.sessionId;
      const isDeleting = state.deletingSessionId === s.sessionId;

      const row = document.createElement("div");
      row.className =
        "session-item" +
        (isActive ? " active" : "") +
        (isConfirming ? " confirming" : "") +
        (isDeleting ? " deleting" : "");

      const mainBtn = document.createElement("button");
      mainBtn.type = "button";
      mainBtn.className = "session-item-main";
      mainBtn.disabled = isDeleting;
      const title = document.createElement("div");
      title.className = "session-item-title";
      title.textContent = s.title || "Untitled conversation";
      const meta = document.createElement("div");
      meta.className = "session-item-meta";
      meta.textContent = formatRelativeTime(s.updatedAt);
      mainBtn.appendChild(title);
      mainBtn.appendChild(meta);
      mainBtn.addEventListener("click", () => {
        if (isDeleting) return;
        closeDrawer();
        sendWS({ type: "load_session", sessionId: s.sessionId, title: s.title });
      });

      const actions = document.createElement("div");
      actions.className = "session-item-actions";

      if (isDeleting) {
        const lbl = document.createElement("span");
        lbl.className = "session-deleting-label";
        lbl.textContent = "Deleting…";
        actions.appendChild(lbl);
      } else if (isConfirming) {
        const confirmBtn = document.createElement("button");
        confirmBtn.type = "button";
        confirmBtn.className = "session-confirm-btn";
        confirmBtn.textContent = "Delete";
        confirmBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          clearDeleteConfirm();
          state.deletingSessionId = s.sessionId;
          renderSessions();
          sendWS({ type: "delete_session", sessionId: s.sessionId });
        });

        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "session-cancel-btn";
        cancelBtn.textContent = "Cancel";
        cancelBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          clearDeleteConfirm();
          renderSessions();
        });

        actions.append(confirmBtn, cancelBtn);
      } else {
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "session-delete-btn";
        delBtn.title = "Delete conversation";
        delBtn.setAttribute("aria-label", `Delete ${s.title || "conversation"}`);
        delBtn.innerHTML =
          '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';
        delBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          clearDeleteConfirm();
          state.confirmDeleteSessionId = s.sessionId;
          state.confirmDeleteTimer = setTimeout(() => {
            if (state.confirmDeleteSessionId === s.sessionId) {
              clearDeleteConfirm();
              renderSessions();
            }
          }, 6000);
          renderSessions();
        });
        actions.appendChild(delBtn);
      }

      row.append(mainBtn, actions);
      els.sessionsList.appendChild(row);
    });
  }

  els.sessionSearch.addEventListener("input", renderSessions);
  els.btnRefreshSessions.addEventListener("click", () => sendWS({ type: "list_sessions" }));

  function startNewChat() {
    closeDrawer();
    sendWS({ type: "new_session" });
  }
  els.btnNewChat.addEventListener("click", startNewChat);
  els.btnTopNew.addEventListener("click", startNewChat);
  els.btnReconnect.addEventListener("click", () => {
    closeDrawer();
    showToast("Restarting ACP…");
    sendWS({ type: "restart_acp" });
  });

  function formatRelativeTime(iso) {
    if (!iso) return "";
    const diff = Math.max(0, Date.now() - new Date(iso).getTime());
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "Just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
  }

  // ========================================================================
  // Timeline & Markdown Rendering
  // ========================================================================

  function renderTimeline() {
    const hasItems = state.timeline.length > 0;
    els.emptyState.classList.toggle("hidden", hasItems);

    // Track which <details> elements were manually opened by the user
    const openKeys = new Set();
    els.timeline.querySelectorAll("details[data-key][open]").forEach((el) => {
      openKeys.add(el.getAttribute("data-key"));
    });

    const frag = document.createDocumentFragment();
    if (state.timelineOffset > 0) {
      const wrap = document.createElement("div");
      wrap.className = "older-history-bar";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "older-history-btn";
      btn.disabled = state.loadingOlderHistory;
      btn.textContent = state.loadingOlderHistory
        ? "Loading earlier messages…"
        : `Load earlier messages (${state.timelineOffset} more)`;
      btn.addEventListener("click", () => {
        if (state.loadingOlderHistory || state.timelineOffset <= 0) return;
        state.loadingOlderHistory = true;
        renderTimeline();
        sendWS({ type: "load_older_history", beforeOffset: state.timelineOffset });
      });
      wrap.appendChild(btn);
      frag.appendChild(wrap);
    }
    for (let idx = 0; idx < state.timeline.length; idx++) {
      const item = state.timeline[idx];

      // Group multi-step operation sequences (including interspersed reasoning thoughts)
      // whenever a contiguous run of thought/tool_call items contains 2+ tool calls.
      if (item.type === "tool_call" || item.type === "thought") {
        let end = idx;
        let toolCount = item.type === "tool_call" ? 1 : 0;
        while (
          end + 1 < state.timeline.length &&
          (state.timeline[end + 1].type === "tool_call" || state.timeline[end + 1].type === "thought")
        ) {
          end += 1;
          if (state.timeline[end].type === "tool_call") toolCount += 1;
        }
        if (toolCount >= 2) {
          const run = state.timeline.slice(idx, end + 1);
          frag.appendChild(renderToolGroup(run, idx, openKeys));
          idx = end;
          continue;
        }
      }

      if (item.type === "tool_call") {
        frag.appendChild(renderToolCard(item, openKeys));
        continue;
      }

      if (item.type === "user") {
        const div = document.createElement("div");
        div.className = "msg-user";
        div.textContent = item.text || "";
        if (item.images && item.images.length) {
          const badges = document.createElement("div");
          badges.className = "msg-user-images";
          item.images.forEach((im) => {
            const b = document.createElement("span");
            b.className = "msg-user-img-badge";
            b.textContent = "📎 " + (im.name || "image");
            badges.appendChild(b);
          });
          div.appendChild(badges);
        }
        frag.appendChild(div);
      } else if (item.type === "thought") {
        const key = "thought-" + idx;
        const details = document.createElement("details");
        details.className = "thought-card";
        details.setAttribute("data-key", key);
        if (openKeys.has(key)) details.open = true;

        const sum = document.createElement("summary");
        sum.textContent = "💭 Reasoning";
        const body = document.createElement("div");
        body.className = "thought-body";
        body.textContent = item.text || "";
        details.appendChild(sum);
        details.appendChild(body);
        frag.appendChild(details);
      } else if (item.type === "assistant") {
        const div = document.createElement("div");
        div.className = "msg-assistant";
        div.innerHTML = renderMarkdown(item.text || "");
        wireCopyButtons(div);
        frag.appendChild(div);
      } else if (item.type === "plan") {
        frag.appendChild(renderPlanCard(item));
      }
    }

    els.timeline.innerHTML = "";
    els.timeline.appendChild(frag);
  }

  function renderToolGroup(items, baseIdx, openKeys) {
    const toolItems = items.filter((it) => it.type === "tool_call");
    const firstTool = toolItems[0] || items[0];
    const key = "tool-group-" + (firstTool.toolCallId || firstTool.title || baseIdx);
    const details = document.createElement("details");
    details.className = "tool-group";
    details.setAttribute("data-key", key);
    if (openKeys.has(key)) details.open = true;

    const hasFailed = toolItems.some((tc) => tc.status === "failed");
    const activeItem = [...toolItems].reverse().find(
      (tc) => tc.status === "in_progress" || tc.status === "pending"
    );
    const completedCount = toolItems.filter((tc) => tc.status === "completed").length;
    const aggStatus = activeItem ? "in_progress" : hasFailed ? "failed" : "completed";

    const sum = document.createElement("summary");
    const dot = document.createElement("span");
    dot.className = "tool-status-dot " + aggStatus;

    const title = document.createElement("span");
    title.className = "tool-title";
    if (activeItem) {
      title.textContent = summarizeToolTitle(activeItem);
    } else {
      const names = [];
      toolItems.forEach((tc) => {
        const label = tc.name || tc.kind || "tool";
        if (!names.includes(label)) names.push(label);
      });
      const preview = names.slice(0, 3).join(", ") + (names.length > 3 ? "…" : "");
      title.textContent = preview
        ? `${toolItems.length} operations · ${preview}`
        : `${toolItems.length} operations`;
    }

    const badge = document.createElement("span");
    badge.className = "tool-badge";
    badge.textContent = activeItem
      ? `${completedCount}/${toolItems.length} ops`
      : `${toolItems.length} ops`;

    const chev = document.createElement("span");
    chev.className = "tool-group-chevron";
    chev.textContent = "▸";

    sum.append(dot, title, badge, chev);
    details.appendChild(sum);

    const list = document.createElement("div");
    list.className = "tool-group-list";
    items.forEach((entry, offset) => {
      if (entry.type === "tool_call") {
        list.appendChild(renderToolCard(entry, openKeys));
      } else if (entry.type === "thought") {
        const tKey = "thought-" + (baseIdx + offset);
        const tDetails = document.createElement("details");
        tDetails.className = "thought-card";
        tDetails.setAttribute("data-key", tKey);
        if (openKeys.has(tKey)) tDetails.open = true;
        const tSum = document.createElement("summary");
        tSum.textContent = "💭 Reasoning";
        const tBody = document.createElement("div");
        tBody.className = "thought-body";
        tBody.textContent = entry.text || "";
        tDetails.append(tSum, tBody);
        list.appendChild(tDetails);
      }
    });
    details.appendChild(list);
    return details;
  }

  function renderToolCard(tc, openKeys) {
    const key = "tool-" + (tc.toolCallId || tc.title);
    const details = document.createElement("details");
    details.className = "tool-card";
    details.setAttribute("data-key", key);
    if (openKeys.has(key)) details.open = true;

    const sum = document.createElement("summary");
    const dot = document.createElement("span");
    dot.className = "tool-status-dot " + (tc.status || "in_progress");
    const title = document.createElement("span");
    title.className = "tool-title";
    title.textContent = summarizeToolTitle(tc);
    const badge = document.createElement("span");
    badge.className = "tool-badge";
    badge.textContent = tc.name || tc.kind || "tool";
    sum.append(dot, title, badge);
    details.appendChild(sum);

    const body = document.createElement("div");
    body.className = "tool-body";

    if (tc.args && Object.keys(tc.args).length) {
      const pre = document.createElement("pre");
      pre.className = "tool-pre";
      pre.textContent =
        typeof tc.args === "string" ? tc.args : JSON.stringify(tc.args, null, 2);
      body.appendChild(pre);
    }

    // Render ACP content blocks (diffs or text)
    if (Array.isArray(tc.content)) {
      tc.content.forEach((c) => {
        if (c && c.type === "diff") {
          body.appendChild(renderDiffBlock(c));
        } else if (c && c.type === "content" && c.content && c.content.text) {
          const pre = document.createElement("pre");
          pre.className = "tool-pre";
          pre.textContent = c.content.text;
          body.appendChild(pre);
        }
      });
    }

    if (tc.rawOutput !== undefined && tc.rawOutput !== null) {
      const pre = document.createElement("pre");
      pre.className = "tool-pre";
      pre.textContent =
        typeof tc.rawOutput === "string" ? tc.rawOutput : JSON.stringify(tc.rawOutput, null, 2);
      body.appendChild(pre);
    }

    details.appendChild(body);
    return details;
  }

  function summarizeToolTitle(tc) {
    if (tc.title && tc.title !== tc.name) return tc.title;
    const args = tc.args || {};
    if (args.CommandLine) return args.CommandLine;
    if (args.Path) return `${tc.name || "file"}: ${args.Path}`;
    if (args.toolSummary) return args.toolSummary;
    return tc.title || tc.name || "Running tool…";
  }

  function renderDiffBlock(diff) {
    const wrap = document.createElement("div");
    wrap.className = "diff-view";
    const hdr = document.createElement("div");
    hdr.className = "diff-file";
    hdr.textContent = diff.path || "File diff";
    wrap.appendChild(hdr);

    const oldLines = (diff.oldText || "").split("\n");
    const newLines = (diff.newText || "").split("\n");
    if (diff.oldText) {
      oldLines.slice(0, 40).forEach((ln) => {
        const div = document.createElement("div");
        div.className = "diff-line del";
        div.textContent = "- " + ln;
        wrap.appendChild(div);
      });
    }
    if (diff.newText) {
      newLines.slice(0, 40).forEach((ln) => {
        const div = document.createElement("div");
        div.className = "diff-line add";
        div.textContent = "+ " + ln;
        wrap.appendChild(div);
      });
    }
    return wrap;
  }

  function renderPlanCard(plan) {
    const entries = Array.isArray(plan.entries) ? plan.entries : [];
    const total = entries.length;
    const doneCount = entries.filter(
      (e) => e.status === "completed" || e.status === "done" || e.status === "skipped"
    ).length;
    const allDone = total > 0 && doneCount === total && !entries.some((e) => e.status === "failed");

    const card = document.createElement("div");
    card.className = "plan-card" + (allDone ? " all-done" : "");

    const header = document.createElement("div");
    header.className = "plan-card-header";
    const title = document.createElement("span");
    title.className = "plan-card-title";
    title.textContent = "Steps";
    const count = document.createElement("span");
    count.className = "plan-card-count" + (allDone ? " done" : "");
    count.textContent = allDone ? `${doneCount}/${total} ✓` : `${doneCount}/${total}`;
    header.append(title, count);
    card.appendChild(header);

    if (total > 0) {
      const bar = document.createElement("div");
      bar.className = "plan-progress-bar";
      const fill = document.createElement("div");
      fill.className = "plan-progress-fill" + (allDone ? " done" : "");
      fill.style.width = `${Math.round((doneCount / total) * 100)}%`;
      bar.appendChild(fill);
      card.appendChild(bar);
    }

    const list = document.createElement("div");
    list.className = "plan-list";
    entries.forEach((e) => {
      const st = (e.status || "pending").toLowerCase();
      const norm = st === "done" ? "completed" : st;
      const row = document.createElement("div");
      row.className = "plan-item status-" + norm;

      const icon = document.createElement("span");
      icon.className = "plan-item-icon";
      if (norm === "completed") {
        icon.textContent = "✓";
      } else if (norm === "in_progress") {
        icon.textContent = "●";
      } else if (norm === "failed") {
        icon.textContent = "✕";
      } else if (norm === "skipped") {
        icon.textContent = "—";
      } else {
        icon.textContent = "○";
      }

      const text = document.createElement("span");
      text.className = "plan-item-text";
      text.textContent = e.content || e.title || "";

      row.append(icon, text);
      list.appendChild(row);
    });
    card.appendChild(list);
    return card;
  }

  function renderPermissions() {
    els.permissionsSlot.innerHTML = "";
    state.pendingPermissions.forEach((perm) => {
      const card = document.createElement("div");
      card.className = "perm-card";

      const hdr = document.createElement("div");
      hdr.className = "perm-header";
      hdr.textContent = "⚠️ Approval Required";
      card.appendChild(hdr);

      const tc = perm.toolCall || {};
      const detail = document.createElement("div");
      detail.className = "perm-detail";
      detail.textContent = summarizeToolTitle(tc);
      card.appendChild(detail);

      if (tc.rawInput || tc.args) {
        const pre = document.createElement("pre");
        pre.className = "tool-pre";
        const raw = tc.rawInput || tc.args;
        pre.textContent = typeof raw === "string" ? raw : JSON.stringify(raw, null, 2);
        card.appendChild(pre);
      }

      const actions = document.createElement("div");
      actions.className = "perm-actions";

      const opts = perm.options || [];
      if (opts.length) {
        opts.forEach((opt) => {
          const btn = document.createElement("button");
          const kind = opt.kind || "";
          btn.className =
            "perm-btn " +
            (kind.includes("reject")
              ? "reject"
              : kind.includes("always")
              ? "allow-always"
              : "allow");
          btn.textContent = opt.name || opt.optionId;
          btn.addEventListener("click", () => {
            sendWS({
              type: "permission_response",
              requestId: perm.requestId,
              optionId: opt.optionId,
            });
          });
          actions.appendChild(btn);
        });
      } else {
        const cancelBtn = document.createElement("button");
        cancelBtn.className = "perm-btn reject";
        cancelBtn.textContent = "Cancel";
        cancelBtn.addEventListener("click", () => {
          sendWS({
            type: "permission_response",
            requestId: perm.requestId,
            cancelled: true,
          });
        });
        actions.appendChild(cancelBtn);
      }

      card.appendChild(actions);
      els.permissionsSlot.appendChild(card);
    });
  }

  function updateRunningUI() {
    els.typingIndicator.classList.toggle("hidden", !state.isRunning);
    els.btnStop.classList.toggle("hidden", !state.isRunning);
    els.btnSend.classList.toggle("hidden", state.isRunning);
    updateSendEnabled();
  }

  // ========================================================================
  // Lightweight, XSS-Safe Markdown Renderer (Zero External Dependencies)
  // ========================================================================

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderMarkdown(md) {
    const codeBlocks = [];
    let text = md.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
      const idx = codeBlocks.length;
      codeBlocks.push({ lang: lang || "code", code: code.replace(/\n$/, "") });
      return `\u0000CODEBLOCK_${idx}\u0000`;
    });

    const lines = text.split("\n");
    const out = [];
    let inUl = false;
    let inOl = false;

    const closeLists = () => {
      if (inUl) { out.push("</ul>"); inUl = false; }
      if (inOl) { out.push("</ol>"); inOl = false; }
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      if (/^\u0000CODEBLOCK_(\d+)\u0000$/.test(line.trim())) {
        closeLists();
        const idx = Number(line.trim().match(/(\d+)/)[1]);
        const blk = codeBlocks[idx];
        out.push(
          `<div class="code-block"><div class="code-header"><span>${escapeHtml(blk.lang)}</span>` +
            `<button type="button" class="copy-code-btn">Copy</button></div>` +
            `<pre><code>${escapeHtml(blk.code)}</code></pre></div>`
        );
        continue;
      }

      // Markdown table detection
      if (line.includes("|") && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])) {
        closeLists();
        const headerCells = splitTableRow(line);
        i += 1; // skip separator
        let html = '<div class="md-table-wrap"><table class="md-table"><thead><tr>';
        headerCells.forEach((c) => (html += `<th>${renderInline(c)}</th>`));
        html += "</tr></thead><tbody>";
        while (i + 1 < lines.length && lines[i + 1].includes("|") && lines[i + 1].trim() !== "") {
          i += 1;
          const cells = splitTableRow(lines[i]);
          html += "<tr>";
          cells.forEach((c) => (html += `<td>${renderInline(c)}</td>`));
          html += "</tr>";
        }
        html += "</tbody></table></div>";
        out.push(html);
        continue;
      }

      const heading = line.match(/^(#{1,4})\s+(.*)$/);
      if (heading) {
        closeLists();
        const lvl = heading[1].length;
        out.push(`<h${lvl}>${renderInline(heading[2])}</h${lvl}>`);
        continue;
      }

      const ulMatch = line.match(/^\s*[-*+]\s+(.*)$/);
      if (ulMatch) {
        if (inOl) { out.push("</ol>"); inOl = false; }
        if (!inUl) { out.push("<ul>"); inUl = true; }
        out.push(`<li>${renderInline(ulMatch[1])}</li>`);
        continue;
      }

      const olMatch = line.match(/^\s*\d+\.\s+(.*)$/);
      if (olMatch) {
        if (inUl) { out.push("</ul>"); inUl = false; }
        if (!inOl) { out.push("<ol>"); inOl = true; }
        out.push(`<li>${renderInline(olMatch[1])}</li>`);
        continue;
      }

      if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
        closeLists();
        out.push("<hr>");
        continue;
      }

      const bqMatch = line.match(/^>\s?(.*)$/);
      if (bqMatch) {
        closeLists();
        out.push(`<blockquote>${renderInline(bqMatch[1])}</blockquote>`);
        continue;
      }

      if (line.trim() === "") {
        closeLists();
        continue;
      }

      closeLists();
      out.push(`<p>${renderInline(line)}</p>`);
    }
    closeLists();
    return out.join("");
  }

  function splitTableRow(line) {
    return line
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((c) => c.trim());
  }

  function renderInline(raw) {
    let s = escapeHtml(raw);

    // Protect inline code spans first so link/emphasis regexes never touch them
    const inlineCodes = [];
    s = s.replace(/`([^`]+)`/g, (_, code) => {
      const idx = inlineCodes.length;
      inlineCodes.push(`<code>${code}</code>`);
      return `\u0000IC_${idx}\u0000`;
    });

    // Render Markdown links (both http(s):// and file://) into placeholders
    const links = [];
    s = s.replace(/\[([^\]]+)\]\(((?:https?:\/\/|file:\/\/)[^\s)]+)\)/g, (_, label, url) => {
      const idx = links.length;
      if (url.startsWith("file://")) {
        const cleanPath = url.replace(/^file:\/\//, "");
        links.push(
          `<button type="button" class="md-file-link" data-file-path="${cleanPath}" title="${cleanPath}">${label}</button>`
        );
      } else {
        links.push(`<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`);
      }
      return `\u0000LK_${idx}\u0000`;
    });

    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");

    s = s.replace(/\u0000LK_(\d+)\u0000/g, (_, i) => links[Number(i)] || "");
    s = s.replace(/\u0000IC_(\d+)\u0000/g, (_, i) => inlineCodes[Number(i)] || "");
    return s;
  }

  function wireCopyButtons(root) {
    root.querySelectorAll(".copy-code-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const codeEl = btn.closest(".code-block")?.querySelector("code");
        if (!codeEl) return;
        try {
          await navigator.clipboard.writeText(codeEl.textContent || "");
          btn.textContent = "Copied";
          setTimeout(() => (btn.textContent = "Copy"), 1500);
        } catch {
          showToast("Copy unavailable");
        }
      });
    });

    root.querySelectorAll(".md-file-link").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const filePath = btn.getAttribute("data-file-path") || btn.textContent || "";
        try {
          await navigator.clipboard.writeText(filePath);
          showToast("Copied " + filePath);
        } catch {
          showToast(filePath);
        }
      });
    });
  }

  // ========================================================================
  // Scrolling Behavior (Auto-scroll unless user scrolled up)
  // ========================================================================

  els.messagesScroll.addEventListener("scroll", () => {
    const el = els.messagesScroll;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    state.autoScroll = distFromBottom < 80;
    els.btnScrollBottom.classList.toggle("hidden", state.autoScroll || el.scrollHeight <= el.clientHeight + 80);
  });

  els.btnScrollBottom.addEventListener("click", () => {
    state.autoScroll = true;
    scrollToBottom(true);
  });

  function scrollToBottom(force = false) {
    if (!force && !state.autoScroll) return;
    requestAnimationFrame(() => {
      els.messagesScroll.scrollTop = els.messagesScroll.scrollHeight;
    });
  }

  // ========================================================================
  // Composer, Slash Commands, Quick Chips & Image Attachments
  // ========================================================================

  function updateSendEnabled() {
    const hasText = els.promptInput.value.trim().length > 0;
    const hasAtts = state.attachments.length > 0;
    els.btnSend.disabled = state.isRunning || (!hasText && !hasAtts);
  }

  function autoResizeInput() {
    const ta = els.promptInput;
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 150) + "px";
  }

  els.promptInput.addEventListener("input", () => {
    autoResizeInput();
    updateSendEnabled();
    updateSlashPopover();
  });

  els.promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      // On desktop Enter sends; on mobile soft keyboards Enter inserts newline unless enterkeyhint triggers
      const isTouch = window.matchMedia("(pointer: coarse)").matches;
      if (!isTouch) {
        e.preventDefault();
        submitPrompt();
      }
    }
  });

  els.btnSend.addEventListener("click", submitPrompt);
  els.btnStop.addEventListener("click", () => sendWS({ type: "cancel" }));

  function submitPrompt() {
    const text = els.promptInput.value.trim();
    if ((!text && !state.attachments.length) || state.isRunning) return;

    const ok = sendWS({
      type: "prompt",
      text,
      images: state.attachments.map((a) => ({
        mimeType: a.mimeType,
        data: a.base64,
        name: a.name,
      })),
    });
    if (!ok) return;

    els.promptInput.value = "";
    autoResizeInput();
    state.attachments = [];
    renderAttachments();
    hideSlashPopover();
    updateSendEnabled();
  }

  // Quick-action chips
  document.querySelectorAll(".chip[data-prompt]").forEach((chip) => {
    chip.addEventListener("click", () => {
      els.promptInput.value = chip.getAttribute("data-prompt") || "";
      autoResizeInput();
      updateSendEnabled();
      submitPrompt();
    });
  });

  // Slash command menu
  const haQuickCommands = [
    { name: "status", description: "Check status of HA entities (e.g. /status climate)" },
    { name: "debug", description: "Inspect recent Home Assistant error logs" },
    { name: "reload", description: "Check and hot-reload HA automations & scripts" },
    { name: "toggle", description: "Toggle a Home Assistant entity" },
  ];

  function updateSlashPopover() {
    const val = els.promptInput.value;
    if (!val.startsWith("/") || val.includes(" ")) {
      hideSlashPopover();
      return;
    }
    const q = val.slice(1).toLowerCase();
    const merged = [...state.availableCommands, ...haQuickCommands];
    const seen = new Set();
    const list = merged.filter((c) => {
      if (!c.name || seen.has(c.name)) return false;
      seen.add(c.name);
      return c.name.toLowerCase().includes(q);
    });

    if (!list.length) {
      hideSlashPopover();
      return;
    }

    els.slashPopover.innerHTML = "";
    list.slice(0, 12).forEach((cmd) => {
      const btn = document.createElement("button");
      btn.className = "slash-item";
      const n = document.createElement("div");
      n.className = "slash-name";
      n.textContent = "/" + cmd.name;
      const d = document.createElement("div");
      d.className = "slash-desc";
      d.textContent = cmd.description || "";
      btn.append(n, d);
      btn.addEventListener("click", () => {
        els.promptInput.value = "/" + cmd.name + " ";
        els.promptInput.focus();
        autoResizeInput();
        updateSendEnabled();
        hideSlashPopover();
      });
      els.slashPopover.appendChild(btn);
    });
    els.slashPopover.classList.remove("hidden");
  }

  function hideSlashPopover() {
    els.slashPopover.classList.add("hidden");
  }

  els.btnSlash.addEventListener("click", () => {
    if (!els.slashPopover.classList.contains("hidden")) {
      hideSlashPopover();
      return;
    }
    if (!els.promptInput.value.startsWith("/")) {
      els.promptInput.value = "/" + els.promptInput.value;
    }
    els.promptInput.focus();
    updateSlashPopover();
  });

  // Image attachments
  els.btnAttach.addEventListener("click", () => els.fileInput.click());
  els.fileInput.addEventListener("change", async () => {
    const files = Array.from(els.fileInput.files || []);
    for (const file of files.slice(0, 4)) {
      try {
        const att = await readImageAsBase64(file);
        state.attachments.push(att);
      } catch {
        showToast("Could not read image");
      }
    }
    els.fileInput.value = "";
    renderAttachments();
    updateSendEnabled();
  });

  function readImageAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || "");
        const commaIdx = result.indexOf(",");
        resolve({
          name: file.name,
          mimeType: file.type || "image/jpeg",
          dataUrl: result,
          base64: commaIdx >= 0 ? result.slice(commaIdx + 1) : result,
        });
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function renderAttachments() {
    els.attachmentsPreview.innerHTML = "";
    els.attachmentsPreview.classList.toggle("hidden", state.attachments.length === 0);
    state.attachments.forEach((att, idx) => {
      const chip = document.createElement("div");
      chip.className = "att-chip";
      const img = document.createElement("img");
      img.src = att.dataUrl;
      img.alt = att.name;
      const rm = document.createElement("button");
      rm.className = "att-remove";
      rm.textContent = "×";
      rm.addEventListener("click", () => {
        state.attachments.splice(idx, 1);
        renderAttachments();
        updateSendEnabled();
      });
      chip.append(img, rm);
      els.attachmentsPreview.appendChild(chip);
    });
  }

  // Boot
  initTheme();
  connectWS();
})();
