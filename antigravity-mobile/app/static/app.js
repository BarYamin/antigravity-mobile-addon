/* ==========================================================================
   Antigravity Mobile for Home Assistant — WebSocket ACP Client & UI
   Ingress-safe relative paths (./ws, ./terminal/)
   ========================================================================== */

(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);

  const els = {
    appShell: $("app"),
    drawer: $("drawer"),
    drawerBackdrop: $("drawer-backdrop"),
    btnOpenDrawer: $("btn-open-drawer"),
    btnCloseDrawer: $("btn-close-drawer"),
    btnNewChat: $("btn-new-chat"),
    btnTopNew: $("btn-top-new"),
    btnRefreshSessions: $("btn-refresh-sessions"),
    sessionSearch: $("session-search"),
    sessionsList: $("sessions-list"),
    agentVersion: $("agent-version"),
    btnOpenTerminal: $("btn-open-terminal"),
    btnOpenSettings: $("btn-open-settings"),
    settingsRowMeta: $("settings-row-meta"),
    settingsView: $("settings-view"),
    settingsScroll: $("settings-scroll"),
    settingsBody: $("settings-body"),
    settingsTitle: $("settings-title"),
    btnSettingsBack: $("btn-settings-back"),
    settingsBackLabel: $("settings-back-label"),
    btnSettingsDone: $("btn-settings-done"),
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
    infoModal: $("info-modal"),
    infoModalTitle: $("info-modal-title"),
    infoModalBody: $("info-modal-body"),
    btnCloseInfo: $("btn-close-info"),
    btnRefreshInfo: $("btn-refresh-info"),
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
    bgActivitySlot: $("bg-activity-slot"),
    typingIndicator: $("typing-indicator"),
    typingLabel: $("typing-label"),
    btnScrollBottom: $("btn-scroll-bottom"),
    slashPopover: $("slash-popover"),
    queuePreview: $("queue-preview"),
    attachmentsPreview: $("attachments-preview"),
    fileInput: $("file-input"),
    btnAttach: $("btn-attach"),
    btnSlash: $("btn-slash"),
    btnMic: $("btn-mic"),
    voiceStatusBar: $("voice-status-bar"),
    voiceStatusLang: $("voice-status-lang"),
    btnVoicePause: $("btn-voice-pause"),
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
    allowTurbo: false,
    turboMode: false,
    configOptions: [],
    availableCommands: [],
    usage: {},
    timeline: [],
    timelineOffset: 0,
    timelineTotal: 0,
    loadingOlderHistory: false,
    queuedPrompts: [],
    backgroundActivities: [],
    bgTickTimer: null,
    pendingPermissions: [],
    sessions: [],
    runningSessionIds: [],
    waitingSessionIds: [],
    unreadSessionIds: [],
    slashItems: [],
    slashIndex: 0,
    activeInfoCommand: null,
    openSessionMenuId: null,
    renamingSessionId: null,
    confirmDeleteSessionId: null,
    confirmDeleteTimer: null,
    deletingSessionId: null,
    attachments: [],
    autoScroll: true,
    terminalLoaded: false,
    login: { active: false, status: "idle", url: "", error: "" },
    authRequired: false,
    agentVersion: "",
    settings: {
      page: null,
      data: null,
      usage: null,
      usageLoading: false,
      busy: {},
      confirmKey: null,
      confirmTimer: null,
      notice: null,
      addonChanged: false,
    },
  };

  const VOICE_INPUT_KEY = "agy_voice_input";
  const VOICE_LANG_KEY = "agy_voice_lang";
  const VOICE_SILENCE_MS = 4000;
  const VOICE_INITIAL_SILENCE_MS = 8000;
  const VOICE_LANG_OPTIONS = [
    ["", "Browser default"],
    ["en-US", "English (US)"],
    ["en-GB", "English (UK)"],
    ["he-IL", "עברית (Hebrew)"],
    ["es-ES", "Español"],
    ["fr-FR", "Français"],
    ["de-DE", "Deutsch"],
    ["it-IT", "Italiano"],
    ["pt-BR", "Português (BR)"],
    ["nl-NL", "Nederlands"],
    ["ru-RU", "Русский"],
    ["ar-SA", "العربية"],
    ["ja-JP", "日本語"],
    ["zh-CN", "中文 (简体)"],
  ];

  const voiceState = {
    listening: false,
    recognition: null,
    silenceTimer: null,
    baseText: "",
  };

  // ========================================================================
  // Safe-Area Handling inside Home Assistant Ingress Iframe
  // ========================================================================

  function isEmbeddedIframe() {
    try {
      return window.self !== window.top;
    } catch (_) {
      return true;
    }
  }

  function syncIframeSafeArea() {
    const rootStyle = document.documentElement.style;
    if (!isEmbeddedIframe()) {
      rootStyle.removeProperty("--safe-top-offset");
      rootStyle.removeProperty("--safe-bottom-offset");
      rootStyle.removeProperty("--safe-top");
      rootStyle.removeProperty("--safe-bottom");
      return;
    }

    try {
      const frame = window.frameElement;
      if (frame && typeof frame.getBoundingClientRect === "function") {
        const rect = frame.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const topOffset = Math.max(0, Math.round(rect.top));
          rootStyle.setProperty("--safe-top-offset", `${topOffset}px`);
          rootStyle.removeProperty("--safe-top");

          const topHeight = window.top && window.top.innerHeight;
          if (typeof topHeight === "number" && topHeight > 0) {
            const bottomOffset = Math.max(0, Math.round(topHeight - rect.bottom));
            rootStyle.setProperty("--safe-bottom-offset", `${bottomOffset}px`);
            rootStyle.removeProperty("--safe-bottom");
          }
          return;
        }
      }
    } catch (_) {
      // Cross-origin embed: fall back to suppressing redundant top safe-area inset.
    }

    // Embedded in an iframe where the host frame bounds are unavailable:
    // the parent shell owns the top safe-area header.
    rootStyle.setProperty("--safe-top", "0px");
  }

  function initSafeArea() {
    syncIframeSafeArea();
    window.addEventListener("resize", syncIframeSafeArea);
    window.addEventListener("orientationchange", syncIframeSafeArea);
    window.addEventListener("load", syncIframeSafeArea);
    try {
      if (window.frameElement && typeof ResizeObserver === "function") {
        const ro = new ResizeObserver(syncIframeSafeArea);
        ro.observe(window.frameElement);
      }
    } catch (_) {}
  }

  // ========================================================================
  // Theme Handling (syncs with OS / HA Companion App + manual override)
  // ========================================================================

  const colorSchemeMQ = window.matchMedia("(prefers-color-scheme: dark)");

  const UI_THEMES = [
    {
      id: "default",
      label: "Default",
      desc: "Classic Home Assistant palette, system fonts, and emoji accents.",
      emoji: true,
      themeColor: { dark: "#111318", light: "#ffffff" },
    },
    {
      id: "minimal",
      label: "Minimal",
      desc: "Warm neutral palette, amber accent, IBM Plex fonts, and clean text labels.",
      emoji: false,
      themeColor: { dark: "#111110", light: "#f6f5f1" },
    },
  ];

  const BG_ACTIVITY_ICONS = {
    timer: { emoji: "⏱️", text: "timer" },
    subagent: { emoji: "🤖", text: "agent" },
    task: { emoji: "⚙️", text: "task" },
  };

  function getThemePreference() {
    try {
      const saved = localStorage.getItem("agy_theme");
      if (saved === "light" || saved === "dark") return saved;
    } catch (_) {}
    return "system";
  }

  function getUiThemeId() {
    try {
      const saved = localStorage.getItem("agy_ui_theme");
      if (UI_THEMES.some((t) => t.id === saved)) return saved;
    } catch (_) {}
    return UI_THEMES[0].id;
  }

  function activeUiTheme() {
    const id = getUiThemeId();
    return UI_THEMES.find((t) => t.id === id) || UI_THEMES[0];
  }

  function uiLabel(emojiPrefix, text) {
    return activeUiTheme().emoji ? `${emojiPrefix} ${text}` : text;
  }

  function setThemePreference(pref) {
    try {
      if (pref === "system") localStorage.removeItem("agy_theme");
      else localStorage.setItem("agy_theme", pref);
    } catch (_) {}
    applyTheme();
  }

  function setUiTheme(id) {
    const target = UI_THEMES.find((t) => t.id === id) || UI_THEMES[0];
    try {
      if (target.id === UI_THEMES[0].id) localStorage.removeItem("agy_ui_theme");
      else localStorage.setItem("agy_ui_theme", target.id);
    } catch (_) {}
    applyUiTheme();
    renderControls();
    renderSessions();
    renderTimeline();
    renderPermissions();
    renderBackgroundActivities();
    renderQueue();
  }

  function applyTheme() {
    const pref = getThemePreference();
    const theme = pref === "system" ? (colorSchemeMQ.matches ? "dark" : "light") : pref;
    document.documentElement.setAttribute("data-theme", theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      const palette = activeUiTheme().themeColor || UI_THEMES[0].themeColor;
      meta.setAttribute("content", palette[theme] || palette.dark);
    }
  }

  function applyUiTheme() {
    const uiTheme = activeUiTheme();
    document.documentElement.setAttribute("data-ui-theme", uiTheme.id);
    document.documentElement.setAttribute("data-ui-emoji", uiTheme.emoji ? "true" : "false");
    applyTheme();
  }

  function initTheme() {
    applyUiTheme();
    const onChange = () => {
      if (getThemePreference() === "system") applyTheme();
    };
    if (colorSchemeMQ.addEventListener) colorSchemeMQ.addEventListener("change", onChange);
    else if (colorSchemeMQ.addListener) colorSchemeMQ.addListener(onChange);
  }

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

  const DESKTOP_SIDEBAR_KEY = "ag_desktop_sidebar_collapsed";
  const desktopMQ = window.matchMedia("(min-width: 960px)");

  function setDesktopSidebarCollapsed(collapsed) {
    if (!els.appShell) return;
    els.appShell.classList.toggle("sidebar-collapsed", collapsed);
    try {
      localStorage.setItem(DESKTOP_SIDEBAR_KEY, collapsed ? "1" : "0");
    } catch (_) {}
  }

  try {
    if (localStorage.getItem(DESKTOP_SIDEBAR_KEY) === "1" && els.appShell) {
      els.appShell.classList.add("sidebar-collapsed");
    }
  } catch (_) {}

  function openDrawer() {
    if (desktopMQ.matches) {
      setDesktopSidebarCollapsed(false);
    } else {
      els.drawer.classList.add("open");
      els.drawerBackdrop.classList.add("open");
    }
    if (state.wsConnected) sendWS({ type: "list_sessions" });
  }

  function toggleDrawer() {
    if (desktopMQ.matches) {
      const nextCollapsed = !(els.appShell && els.appShell.classList.contains("sidebar-collapsed"));
      setDesktopSidebarCollapsed(nextCollapsed);
      if (!nextCollapsed && state.wsConnected) sendWS({ type: "list_sessions" });
      return;
    }
    openDrawer();
  }

  function clearDeleteConfirm() {
    if (state.confirmDeleteTimer) {
      clearTimeout(state.confirmDeleteTimer);
      state.confirmDeleteTimer = null;
    }
    state.confirmDeleteSessionId = null;
  }

  function clearSessionRowStates() {
    clearDeleteConfirm();
    state.openSessionMenuId = null;
    state.renamingSessionId = null;
  }

  function closeDrawer() {
    clearSessionRowStates();
    els.drawer.classList.remove("open");
    els.drawerBackdrop.classList.remove("open");
  }

  els.btnOpenDrawer.addEventListener("click", toggleDrawer);
  els.btnCloseDrawer.addEventListener("click", closeDrawer);
  els.drawerBackdrop.addEventListener("click", closeDrawer);
  els.pillModel.addEventListener("click", () => openSettings("session"));
  els.pillMode.addEventListener("click", () => openSettings("session"));

  function openTerminalView() {
    closeDrawer();
    closeSettingsView({ silent: true });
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
      if (state.settings.page) sendWS({ type: "settings_get" });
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
          setAgentVersion(msg.agentInfo.version);
        }
        if (state.settings.page) renderSettings();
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
        state.authRequired = true;
        if (state.settings.page) renderSettings();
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
        clearSessionRowStates();
        if (Array.isArray(msg.sessions)) {
          state.sessions = msg.sessions;
        } else if (msg.sessionId) {
          state.sessions = state.sessions.filter((s) => s.sessionId !== msg.sessionId);
        }
        renderSessions();
        showToast("Conversation deleted");
        break;
      case "session_pinned":
        if (Array.isArray(msg.sessions)) {
          state.sessions = msg.sessions;
        }
        clearSessionRowStates();
        renderSessions();
        showToast(msg.pinned ? "Conversation pinned" : "Conversation unpinned");
        break;
      case "session_renamed":
        if (Array.isArray(msg.sessions)) {
          state.sessions = msg.sessions;
        }
        clearSessionRowStates();
        renderSessions();
        showToast(msg.title ? "Conversation renamed" : "Title reset");
        break;
      case "session_info":
        if (msg.title) {
          state.title = msg.title;
          els.chatTitle.textContent = msg.title;
        }
        break;
      case "mode_update":
        if (msg.modes) state.modes = msg.modes;
        if (msg.currentModeId) {
          state.modes.currentModeId = msg.currentModeId;
          const modeOpt = state.configOptions.find((c) => c.id === "mode");
          if (modeOpt) modeOpt.currentValue = msg.currentModeId;
        }
        if (typeof msg.turboMode === "boolean") state.turboMode = msg.turboMode;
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
        renderTimeline();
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
      case "local_command_result":
        if (msg.command === "usage" && state.settings.usageLoading) {
          state.settings.usageLoading = false;
          state.settings.usage = msg.data || { text: msg.text || "" };
          if (state.settings.page) renderSettings();
          break;
        }
        renderLocalCommandResult(msg);
        break;
      case "artifacts_list":
        renderArtifactsList(msg);
        break;
      case "artifact_content":
        if (msg.artifact) renderArtifactContent(msg.artifact);
        break;
      case "settings_state":
        state.settings.data = msg.settings || null;
        state.settings.busy = {};
        if (state.settings.page) renderSettings();
        break;
      case "settings_result":
        if (msg.ok && msg.action === "addon") state.settings.addonChanged = true;
        if (!msg.ok && msg.action === "agy") state.settings.agyChanged = false;
        state.settings.notice = { ok: Boolean(msg.ok), text: msg.message || (msg.ok ? "Saved" : "Something went wrong") };
        if (msg.ok && msg.action === "logout") {
          state.authRequired = true;
          sendWS({ type: "restart_acp" });
        }
        if (msg.ok) showToast(msg.message || "Saved");
        if (state.settings.page) renderSettings();
        break;
      case "queue_update":
        if (!msg.sessionId || msg.sessionId === state.sessionId) {
          state.queuedPrompts = Array.isArray(msg.queuedPrompts) ? msg.queuedPrompts : [];
          renderQueue();
        }
        break;
      case "prompt_queued":
        showToast("Follow-up queued");
        break;
      case "background_update":
        if (!msg.sessionId || msg.sessionId === state.sessionId) {
          state.backgroundActivities = Array.isArray(msg.backgroundActivities)
            ? msg.backgroundActivities
            : [];
          renderBackgroundActivities();
          updateRunningUI();
        }
        break;
      case "running_sessions": {
        const prevWaitingActive = state.waitingSessionIds.includes(state.sessionId);
        state.runningSessionIds = Array.isArray(msg.runningSessionIds) ? msg.runningSessionIds : [];
        if (Array.isArray(msg.waitingSessionIds)) {
          state.waitingSessionIds = msg.waitingSessionIds;
        }
        if (Array.isArray(msg.unreadSessionIds)) {
          state.unreadSessionIds = msg.unreadSessionIds;
        }
        updateBackgroundRunningBadge();
        renderSessions();
        if (prevWaitingActive !== state.waitingSessionIds.includes(state.sessionId)) {
          renderTimeline();
        }
        break;
      }
    }
  }

  function applyStateSync(s) {
    state.acpConnected = Boolean(s.connected);
    setConnStatus(state.wsConnected ? (state.acpConnected ? "online" : "connecting") : "offline");
    if (s.agentInfo && s.agentInfo.version) {
      setAgentVersion(s.agentInfo.version);
    }
    state.authRequired = Boolean(s.authRequired);
    state.workingDir = s.workingDir || "";
    state.sessionId = s.sessionId || null;
    state.title = s.title || "New Chat";
    state.isRunning = Boolean(s.isRunning);
    state.runningSessionIds = Array.isArray(s.runningSessionIds) ? s.runningSessionIds : [];
    state.waitingSessionIds = Array.isArray(s.waitingSessionIds) ? s.waitingSessionIds : [];
    state.unreadSessionIds = Array.isArray(s.unreadSessionIds) ? s.unreadSessionIds : [];
    state.modes = s.modes || {};
    state.allowTurbo = Boolean(s.allowTurbo);
    state.turboMode = Boolean(s.turboMode);
    state.configOptions = s.configOptions || [];
    state.availableCommands = s.availableCommands || [];
    state.usage = s.usage || {};
    state.timeline = Array.isArray(s.timeline) ? s.timeline : [];
    state.timelineOffset = Number(s.timelineOffset || 0);
    state.timelineTotal = Number(s.timelineTotal || state.timeline.length);
    state.loadingOlderHistory = false;
    state.queuedPrompts = Array.isArray(s.queuedPrompts) ? s.queuedPrompts : [];
    state.backgroundActivities = Array.isArray(s.backgroundActivities) ? s.backgroundActivities : [];
    state.pendingPermissions = Array.isArray(s.pendingPermissions) ? s.pendingPermissions : [];

    els.chatTitle.textContent = state.title;
    renderControls();
    renderUsage();
    renderTimeline();
    renderPermissions();
    renderBackgroundActivities();
    renderQueue();
    renderSessions();
    updateRunningUI();
    updateBackgroundRunningBadge();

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

    if (state.settings.page) renderSettings();
    scrollToBottom(true);
  }

  function setAgentVersion(version) {
    state.agentVersion = String(version || "");
    els.agentVersion.textContent = state.agentVersion ? `agy ${state.agentVersion} · Home Assistant` : "Home Assistant";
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

  function getSessionControls() {
    const modelOpt = state.configOptions.find((c) => c.id === "model");
    const thinkOpt = state.configOptions.find((c) => c.id === "thought_level");
    const modeOpt = state.configOptions.find((c) => c.id === "mode");
    const rawModeOptions =
      modeOpt && modeOpt.options
        ? modeOpt.options
        : (state.modes.availableModes || []).map((m) => ({ value: m.id, name: m.name, description: m.description }));
    const modeOptions = rawModeOptions.map((m) => ({ ...m }));
    if (state.allowTurbo && !modeOptions.some((m) => m.value === "turbo")) {
      modeOptions.push({ value: "turbo", name: uiLabel("⚡", "Turbo") });
    }
    const rawCurrentMode =
      state.modes.currentModeId || (modeOpt && modeOpt.currentValue) || "default";
    const isTurboActive = state.turboMode && rawCurrentMode !== "plan";
    const effectiveMode = isTurboActive ? "turbo" : rawCurrentMode;
    const activeModel = (modelOpt?.options || []).find((o) => o.value === modelOpt?.currentValue) || null;
    const activeThink = (thinkOpt?.options || []).find((o) => o.value === thinkOpt?.currentValue) || null;
    const activeMode = modeOptions.find((o) => o.value === effectiveMode) || null;
    return { modelOpt, thinkOpt, modeOptions, effectiveMode, isTurboActive, activeModel, activeThink, activeMode };
  }

  function contextPercent() {
    const used = Number(state.usage.used || 0);
    const size = Number(state.usage.size || 0);
    return size > 0 ? Math.min(100, Math.round((used / size) * 100)) : null;
  }

  function renderControls() {
    const c = getSessionControls();
    const modelText = c.activeModel ? c.activeModel.name : "Model";
    els.pillModel.textContent = modelText + (c.activeThink ? ` · ${c.activeThink.name}` : "");
    els.pillMode.textContent = c.isTurboActive
      ? uiLabel("⚡", "Turbo")
      : c.activeMode
      ? c.activeMode.name
      : c.effectiveMode;
    els.pillMode.classList.toggle("turbo", c.isTurboActive);
    updateSettingsRowMeta();
    if (state.settings.page === "session" || state.settings.page === "index") renderSettings();
  }

  function updateSettingsRowMeta() {
    if (!els.settingsRowMeta) return;
    const c = getSessionControls();
    const model = c.activeModel ? c.activeModel.name.replace(/\s*\(.*\)$/, "") : "";
    const mode = c.isTurboActive ? "Turbo" : c.activeMode ? c.activeMode.name : "";
    els.settingsRowMeta.textContent = [model, mode].filter(Boolean).join(" · ");
  }

  function setSessionModel(value) {
    sendWS({ type: "set_config", configId: "model", value });
  }

  function setSessionEffort(value) {
    sendWS({ type: "set_config", configId: "thought_level", value });
  }

  function setSessionMode(chosen) {
    if (chosen === "turbo" && !state.turboMode) {
      showToast("Switching to Turbo…");
    } else if (state.turboMode && chosen !== "plan" && chosen !== "turbo") {
      showToast("Switching out of Turbo…");
    }
    sendWS({ type: "set_mode", modeId: chosen });
  }

  function renderUsage() {
    updateSettingsRowMeta();
    if (state.settings.page === "session" || state.settings.page === "index") renderSettings();
  }

  function formatCompactNum(n) {
    if (n >= 1000000) return (n / 1000000).toFixed(1) + "M";
    if (n >= 1000) return Math.round(n / 1000) + "k";
    return String(n);
  }

  function updateBackgroundRunningBadge() {
    const bgWaiting = state.waitingSessionIds.filter((id) => id && id !== state.sessionId).length;
    const bgRunning = state.runningSessionIds.filter((id) => id && id !== state.sessionId).length;
    const bgUnread = state.unreadSessionIds.filter((id) => id && id !== state.sessionId).length;
    els.btnOpenDrawer.classList.toggle("has-bg-waiting", bgWaiting > 0);
    els.btnOpenDrawer.classList.toggle("has-bg-running", bgWaiting === 0 && bgRunning > 0);
    els.btnOpenDrawer.classList.toggle("has-bg-ready", bgWaiting === 0 && bgRunning === 0 && bgUnread > 0);
    if (bgWaiting > 0) {
      els.btnOpenDrawer.title = `${bgWaiting} conversation(s) waiting for input`;
    } else if (bgRunning > 0) {
      els.btnOpenDrawer.title = `${bgRunning} conversation(s) working in background`;
    } else if (bgUnread > 0) {
      els.btnOpenDrawer.title = `${bgUnread} conversation(s) have a reply ready`;
    } else {
      els.btnOpenDrawer.title = "Open menu";
    }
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
      const isPinned = Boolean(s.pinned);
      const isWaiting = state.waitingSessionIds.includes(s.sessionId);
      const isRunningBg = state.runningSessionIds.includes(s.sessionId);
      const isUnread = state.unreadSessionIds.includes(s.sessionId);
      const isMenuOpen = state.openSessionMenuId === s.sessionId;
      const isRenaming = state.renamingSessionId === s.sessionId;
      const isConfirming = state.confirmDeleteSessionId === s.sessionId;
      const isDeleting = state.deletingSessionId === s.sessionId;

      const row = document.createElement("div");
      row.className =
        "session-item" +
        (isActive ? " active" : "") +
        (isPinned ? " pinned" : "") +
        (isWaiting ? " waiting" : isRunningBg ? " running" : isUnread ? " ready" : "") +
        (isConfirming ? " confirming" : "") +
        (isDeleting ? " deleting" : "");

      const topRow = document.createElement("div");
      topRow.className = "session-item-top";

      const mainBtn = document.createElement("button");
      mainBtn.type = "button";
      mainBtn.className = "session-item-main";
      mainBtn.disabled = isDeleting;
      const title = document.createElement("div");
      title.className = "session-item-title";
      if (isPinned) {
        const pinIcon = document.createElement("span");
        pinIcon.className = "session-pin-icon";
        if (activeUiTheme().emoji) {
          pinIcon.textContent = "📌";
        } else {
          pinIcon.innerHTML =
            '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5M9 3h6l-1 6 3 3H7l3-3-1-6Z"/></svg>';
          pinIcon.setAttribute("aria-label", "Pinned");
        }
        pinIcon.title = "Pinned";
        title.appendChild(pinIcon);
      }
      const titleText = document.createElement("span");
      titleText.className = "session-item-title-text";
      titleText.textContent = s.title || "Untitled conversation";
      title.appendChild(titleText);

      const meta = document.createElement("div");
      meta.className = "session-item-meta";
      if (isWaiting) {
        const pill = document.createElement("span");
        pill.className = "session-status-pill waiting";
        const dot = document.createElement("span");
        dot.className = "session-status-dot waiting";
        pill.append(dot, document.createTextNode("Needs input"));
        meta.appendChild(pill);
      } else if (isRunningBg) {
        const pill = document.createElement("span");
        pill.className = "session-status-pill working";
        const dot = document.createElement("span");
        dot.className = "session-status-dot working";
        pill.append(dot, document.createTextNode("Working"));
        meta.appendChild(pill);
      } else if (isUnread) {
        const pill = document.createElement("span");
        pill.className = "session-status-pill ready";
        const dot = document.createElement("span");
        dot.className = "session-status-dot ready";
        pill.append(dot, document.createTextNode("Ready"));
        meta.appendChild(pill);
      }
      const timeSpan = document.createElement("span");
      timeSpan.textContent = formatRelativeTime(s.updatedAt);
      meta.appendChild(timeSpan);
      mainBtn.appendChild(title);
      mainBtn.appendChild(meta);
      mainBtn.addEventListener("click", () => {
        if (isDeleting || isRenaming) return;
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
      } else {
        const moreBtn = document.createElement("button");
        moreBtn.type = "button";
        moreBtn.className = "session-more-btn" + (isMenuOpen || isRenaming || isConfirming ? " open" : "");
        moreBtn.title = "Conversation options";
        moreBtn.setAttribute("aria-label", `Options for ${s.title || "conversation"}`);
        moreBtn.innerHTML =
          '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';
        moreBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const wasOpen = isMenuOpen || isRenaming || isConfirming;
          clearSessionRowStates();
          if (!wasOpen) {
            state.openSessionMenuId = s.sessionId;
          }
          renderSessions();
        });
        actions.appendChild(moreBtn);
      }

      topRow.append(mainBtn, actions);
      row.appendChild(topRow);

      if (isRenaming) {
        const renameRow = document.createElement("div");
        renameRow.className = "session-rename-row";

        const input = document.createElement("input");
        input.type = "text";
        input.className = "session-rename-input";
        input.value = s.title || "";
        input.placeholder = "Conversation title (blank = reset)";
        input.maxLength = 120;

        const saveRename = () => {
          const val = input.value.trim();
          clearSessionRowStates();
          renderSessions();
          sendWS({ type: "rename_session", sessionId: s.sessionId, title: val });
        };

        input.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") {
            ev.preventDefault();
            ev.stopPropagation();
            saveRename();
          } else if (ev.key === "Escape") {
            ev.preventDefault();
            ev.stopPropagation();
            clearSessionRowStates();
            renderSessions();
          }
        });

        const saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.className = "session-save-btn";
        saveBtn.textContent = "Save";
        saveBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          saveRename();
        });

        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "session-cancel-btn";
        cancelBtn.textContent = "Cancel";
        cancelBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          clearSessionRowStates();
          renderSessions();
        });

        renameRow.append(input, saveBtn, cancelBtn);
        row.appendChild(renameRow);
        setTimeout(() => {
          input.focus();
          input.select();
        }, 0);
      } else if (isConfirming) {
        const confirmBar = document.createElement("div");
        confirmBar.className = "session-menu-bar";

        const confirmBtn = document.createElement("button");
        confirmBtn.type = "button";
        confirmBtn.className = "session-confirm-btn";
        confirmBtn.textContent = "Confirm Delete";
        confirmBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          clearSessionRowStates();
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
          clearSessionRowStates();
          renderSessions();
        });

        confirmBar.append(confirmBtn, cancelBtn);
        row.appendChild(confirmBar);
      } else if (isMenuOpen) {
        const menuBar = document.createElement("div");
        menuBar.className = "session-menu-bar";

        const pinBtn = document.createElement("button");
        pinBtn.type = "button";
        pinBtn.className = "session-menu-btn";
        pinBtn.textContent = isPinned ? "Unpin" : uiLabel("📌", "Pin");
        pinBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          clearSessionRowStates();
          renderSessions();
          sendWS({ type: "pin_session", sessionId: s.sessionId, pinned: !isPinned });
        });

        const renameBtn = document.createElement("button");
        renameBtn.type = "button";
        renameBtn.className = "session-menu-btn";
        renameBtn.textContent = uiLabel("✏️", "Rename");
        renameBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          clearSessionRowStates();
          state.renamingSessionId = s.sessionId;
          renderSessions();
        });

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "session-menu-btn danger";
        delBtn.textContent = "Delete";
        delBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          clearSessionRowStates();
          state.confirmDeleteSessionId = s.sessionId;
          state.confirmDeleteTimer = setTimeout(() => {
            if (state.confirmDeleteSessionId === s.sessionId) {
              clearDeleteConfirm();
              renderSessions();
            }
          }, 6000);
          renderSessions();
        });

        menuBar.append(pinBtn, renameBtn, delBtn);
        row.appendChild(menuBar);
      }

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
            b.textContent = uiLabel("📎", im.name || "image");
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
        sum.textContent = uiLabel("💭", "Reasoning");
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

    const activeAsk = findActiveAskQuestion();
    if (activeAsk) {
      frag.appendChild(renderAskQuestionCard(activeAsk));
    }

    els.timeline.innerHTML = "";
    els.timeline.appendChild(frag);
  }

  function findActiveAskQuestion() {
    if (state.isRunning || !state.sessionId || !state.waitingSessionIds.includes(state.sessionId)) {
      return null;
    }
    for (let i = state.timeline.length - 1; i >= 0; i--) {
      const it = state.timeline[i];
      if (it.type === "user") break;
      if (
        it.type === "tool_call" &&
        String(it.name || "").toLowerCase().includes("ask_question") &&
        it.args &&
        Array.isArray(it.args.questions) &&
        it.args.questions.length
      ) {
        return it.args.questions;
      }
    }
    return null;
  }

  function renderAskQuestionCard(questions) {
    const card = document.createElement("div");
    card.className = "ask-options-card";
    const singleQuestion = questions.length === 1;

    questions.forEach((q, qIdx) => {
      const opts = Array.isArray(q.options) ? q.options : [];
      if (!opts.length) return;
      const isMulti = Boolean(q.is_multi_select);

      const block = document.createElement("div");
      block.className = "ask-question-block";

      const hdr = document.createElement("div");
      hdr.className = "ask-question-label";
      hdr.textContent = singleQuestion
        ? "Choose an option:"
        : `Q${qIdx + 1}: ${q.question || "Choose an option"}`;
      block.appendChild(hdr);

      const btnWrap = document.createElement("div");
      btnWrap.className = "ask-options-list";
      opts.forEach((optText) => {
        const label = String(optText || "");
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className =
          "ask-option-btn" + (label.toLowerCase().startsWith("(recommended)") ? " recommended" : "");
        btn.textContent = label;
        btn.addEventListener("click", () => {
          if (singleQuestion && !isMulti) {
            els.promptInput.value = label;
            submitPrompt();
          } else {
            const cur = els.promptInput.value.trim();
            els.promptInput.value = cur ? `${cur}\n${label}` : label;
            els.promptInput.focus();
            autoResizeInput();
            updateSendEnabled();
          }
        });
        btnWrap.appendChild(btn);
      });
      block.appendChild(btnWrap);
      card.appendChild(block);
    });
    return card;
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
        tSum.textContent = uiLabel("💭", "Reasoning");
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
      hdr.textContent = uiLabel("⚠️", "Approval Required");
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

  function formatDurationSec(secs) {
    const s = Math.max(0, Math.round(secs));
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    const rem = s % 60;
    if (m < 60) return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
    const h = Math.floor(m / 60);
    return `${h}h ${m % 60}m`;
  }

  function renderBackgroundActivities() {
    if (!els.bgActivitySlot) return;
    const items = state.isRunning ? state.backgroundActivities || [] : [];
    els.bgActivitySlot.innerHTML = "";
    els.bgActivitySlot.classList.toggle("hidden", items.length === 0);

    if (items.length === 0) {
      if (state.bgTickTimer) {
        clearInterval(state.bgTickTimer);
        state.bgTickTimer = null;
      }
      return;
    }

    const nowSec = Date.now() / 1000;
    items.forEach((act) => {
      const pill = document.createElement("div");
      pill.className = "bg-activity-pill kind-" + (act.kind || "task");

      const icon = document.createElement("span");
      icon.className = "bg-activity-icon";
      const bgIcon = BG_ACTIVITY_ICONS[act.kind] || BG_ACTIVITY_ICONS.task;
      icon.textContent = activeUiTheme().emoji ? bgIcon.emoji : bgIcon.text;

      const lbl = document.createElement("span");
      lbl.className = "bg-activity-label";
      lbl.textContent = act.label || "Background task";

      const meta = document.createElement("span");
      meta.className = "bg-activity-meta";
      if (act.fireAt) {
        const rem = act.fireAt - nowSec;
        meta.textContent = rem > 0.5 ? `${formatDurationSec(rem)} left` : "waking…";
      } else if (act.startedAt) {
        meta.textContent = formatDurationSec(nowSec - act.startedAt);
      }

      pill.append(icon, lbl, meta);
      els.bgActivitySlot.appendChild(pill);
    });

    if (!state.bgTickTimer) {
      state.bgTickTimer = setInterval(() => {
        if (!state.isRunning || !(state.backgroundActivities || []).length) {
          clearInterval(state.bgTickTimer);
          state.bgTickTimer = null;
          return;
        }
        renderBackgroundActivities();
      }, 1000);
    }
  }

  function updateRunningUI() {
    els.typingIndicator.classList.toggle("hidden", !state.isRunning);
    els.btnStop.classList.toggle("hidden", !state.isRunning);
    els.btnSend.classList.toggle("queue-mode", state.isRunning);
    els.btnSend.title = state.isRunning ? "Queue follow-up message" : "Send message";
    els.promptInput.placeholder = voiceState.listening
      ? `Listening (${getEffectiveVoiceLang()})…`
      : state.isRunning
      ? "Queue follow-up…"
      : "Message Antigravity…";
    if (els.typingLabel) {
      const bgs = state.backgroundActivities || [];
      if (state.isRunning && bgs.length > 0) {
        const kinds = new Set(bgs.map((b) => b.kind));
        if (kinds.has("timer") && kinds.size === 1) {
          els.typingLabel.textContent = "Waiting on timer…";
        } else if (kinds.has("subagent") && kinds.size === 1) {
          els.typingLabel.textContent =
            bgs.length > 1 ? `Waiting on ${bgs.length} subagents…` : "Waiting on subagent…";
        } else if (kinds.has("task") && kinds.size === 1) {
          els.typingLabel.textContent = "Waiting on background task…";
        } else {
          els.typingLabel.textContent = `Waiting on ${bgs.length} background tasks…`;
        }
      } else {
        els.typingLabel.textContent = "Thinking…";
      }
    }
    renderBackgroundActivities();
    updateSendEnabled();
  }

  function renderQueue() {
    if (!els.queuePreview) return;
    els.queuePreview.innerHTML = "";
    const items = state.queuedPrompts || [];
    els.queuePreview.classList.toggle("hidden", items.length === 0);
    items.forEach((q, idx) => {
      const chip = document.createElement("div");
      chip.className = "queue-chip";

      const badge = document.createElement("span");
      badge.className = "queue-chip-badge";
      badge.textContent = uiLabel("⏳", items.length > 1 ? `#${idx + 1}` : "Queued");

      const txt = document.createElement("span");
      txt.className = "queue-chip-text";
      const preview = (q.text || "").trim() || (q.imageCount ? `[${q.imageCount} image(s)]` : "");
      txt.textContent = preview;

      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "queue-chip-remove";
      rm.title = "Remove queued message";
      rm.setAttribute("aria-label", "Remove queued message");
      rm.textContent = "×";
      rm.addEventListener("click", () => {
        sendWS({ type: "remove_queued_prompt", id: q.id });
      });

      chip.append(badge, txt, rm);
      els.queuePreview.appendChild(chip);
    });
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
        const artMatch = filePath.match(
          /\/brain\/([A-Za-z0-9][A-Za-z0-9_-]{1,127})\/([A-Za-z0-9][A-Za-z0-9._-]{0,199})(?:#.*)?$/
        );
        if (artMatch && !artMatch[2].endsWith(".metadata.json") && !artMatch[2].includes("..")) {
          openArtifactDetail(artMatch[2], artMatch[1]);
          return;
        }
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
    els.btnSend.disabled = !hasText && !hasAtts;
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
    const slashOpen = !els.slashPopover.classList.contains("hidden") && state.slashItems.length > 0;
    if (slashOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSlashIndex((state.slashIndex + 1) % state.slashItems.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSlashIndex((state.slashIndex - 1 + state.slashItems.length) % state.slashItems.length);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        hideSlashPopover();
        return;
      }
      if (e.key === "Tab") {
        e.preventDefault();
        const chosen = state.slashItems[state.slashIndex];
        if (chosen) applySlashCommand(chosen, { executeInstant: false });
        return;
      }
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        const chosen = state.slashItems[state.slashIndex];
        if (chosen) applySlashCommand(chosen, { executeInstant: true });
        return;
      }
    }

    if (e.key === "Enter" && !e.shiftKey) {
      // On desktop Enter sends; on mobile soft keyboards Enter inserts newline unless enterkeyhint triggers
      const isTouch = window.matchMedia("(pointer: coarse)").matches;
      if (!isTouch) {
        e.preventDefault();
        submitPrompt();
      }
    }
  });

  // Global Escape handler for modals, drawer, and slash menu
  // ========================================================================
  // Voice Dictation (Opt-In Browser SpeechRecognition — Never Auto-Sends)
  // ========================================================================

  function getSpeechRecognitionCtor() {
    if (typeof window === "undefined" || window.isSecureContext === false) return null;
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function isVoiceInputSupported() {
    return Boolean(getSpeechRecognitionCtor());
  }

  function getVoiceInputEnabled() {
    try {
      return localStorage.getItem(VOICE_INPUT_KEY) === "1";
    } catch (_) {
      return false;
    }
  }

  function setVoiceInputEnabled(enabled) {
    const on = Boolean(enabled);
    try {
      if (on) localStorage.setItem(VOICE_INPUT_KEY, "1");
      else localStorage.removeItem(VOICE_INPUT_KEY);
    } catch (_) {}
    if (!on && voiceState.listening) {
      stopVoiceInput({ reason: "disabled" });
    }
    syncVoiceButtonVisibility();
  }

  function getVoiceLangPreference() {
    try {
      return String(localStorage.getItem(VOICE_LANG_KEY) || "").trim();
    } catch (_) {
      return "";
    }
  }

  function setVoiceLangPreference(lang) {
    const clean = String(lang || "").trim();
    try {
      if (clean) localStorage.setItem(VOICE_LANG_KEY, clean);
      else localStorage.removeItem(VOICE_LANG_KEY);
    } catch (_) {}
    updateVoiceButtonUI();
  }

  function getEffectiveVoiceLang() {
    return getVoiceLangPreference() || (typeof navigator !== "undefined" && navigator.language) || "en-US";
  }

  function syncVoiceButtonVisibility() {
    if (!els.btnMic) return;
    const show = getVoiceInputEnabled() && isVoiceInputSupported();
    els.btnMic.classList.toggle("hidden", !show);
    updateVoiceButtonUI();
  }

  function clearVoiceSilenceTimer() {
    if (voiceState.silenceTimer) {
      clearTimeout(voiceState.silenceTimer);
      voiceState.silenceTimer = null;
    }
  }

  function armVoiceSilenceTimer(ms) {
    clearVoiceSilenceTimer();
    voiceState.silenceTimer = setTimeout(() => {
      if (voiceState.listening) {
        stopVoiceInput({ reason: "silence" });
      }
    }, ms);
  }

  function joinVoiceTranscript(base, spoken) {
    const cleanSpoken = String(spoken || "").trim();
    if (!cleanSpoken) return base;
    if (!base) return cleanSpoken;
    return /\s$/.test(base) ? base + cleanSpoken : `${base} ${cleanSpoken}`;
  }

  function updateVoiceButtonUI() {
    if (!els.btnMic) return;
    const active = voiceState.listening;
    const lang = getEffectiveVoiceLang();
    els.btnMic.classList.toggle("listening", active);
    els.btnMic.setAttribute("aria-pressed", active ? "true" : "false");
    els.btnMic.setAttribute("aria-label", active ? `Stop voice dictation (${lang})` : `Voice dictation (${lang})`);
    els.btnMic.title = active ? `Tap to pause dictation (${lang})` : `Voice dictation (${lang})`;
    const composer = els.btnMic.closest(".composer");
    if (composer) composer.classList.toggle("listening", active);
    if (els.voiceStatusBar) {
      els.voiceStatusBar.classList.toggle("hidden", !active);
    }
    if (els.voiceStatusLang) {
      els.voiceStatusLang.textContent = lang;
    }
    updateRunningUI();
  }

  function stopVoiceInput({ reason = "manual" } = {}) {
    clearVoiceSilenceTimer();
    const rec = voiceState.recognition;
    voiceState.listening = false;
    voiceState.recognition = null;
    updateVoiceButtonUI();
    if (rec) {
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.stop();
      } catch (_) {}
    }
    if (reason === "silence") {
      showToast("Dictation paused (silence) — tap Send when ready");
    }
  }

  function startVoiceInput() {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      showToast("Voice dictation requires HTTPS and a supported browser");
      return;
    }
    if (voiceState.listening) {
      stopVoiceInput({ reason: "manual" });
      return;
    }

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = getEffectiveVoiceLang();

    voiceState.baseText = els.promptInput.value || "";
    voiceState.recognition = rec;
    voiceState.listening = true;
    updateVoiceButtonUI();
    armVoiceSilenceTimer(VOICE_INITIAL_SILENCE_MS);

    rec.onresult = (ev) => {
      if (!voiceState.listening) return;
      armVoiceSilenceTimer(VOICE_SILENCE_MS);
      let finalChunk = "";
      let interimChunk = "";
      for (let i = 0; i < ev.results.length; i++) {
        const res = ev.results[i];
        const txt = res && res[0] ? String(res[0].transcript || "") : "";
        if (res && res.isFinal) {
          finalChunk += txt;
        } else {
          interimChunk += txt;
        }
      }
      const combined = (finalChunk + interimChunk).trim();
      els.promptInput.value = joinVoiceTranscript(voiceState.baseText, combined);
      autoResizeInput();
      updateSendEnabled();
    };

    rec.onerror = (ev) => {
      const err = (ev && ev.error) || "";
      if (err === "not-allowed" || err === "service-not-allowed") {
        showToast("Microphone blocked — allow mic access over HTTPS");
      } else if (err === "audio-capture") {
        showToast("No microphone available");
      } else if (err && err !== "no-speech" && err !== "aborted") {
        showToast(`Dictation error: ${err}`);
      }
      if (voiceState.listening) {
        stopVoiceInput({ reason: "error" });
      }
    };

    rec.onend = () => {
      if (voiceState.listening) {
        clearVoiceSilenceTimer();
        voiceState.listening = false;
        voiceState.recognition = null;
        updateVoiceButtonUI();
      }
    };

    try {
      rec.start();
    } catch (_) {
      stopVoiceInput({ reason: "error" });
      showToast("Could not start voice dictation");
    }
  }

  if (els.btnMic) {
    els.btnMic.addEventListener("click", () => {
      if (voiceState.listening) {
        stopVoiceInput({ reason: "manual" });
      } else {
        startVoiceInput();
      }
    });
  }
  if (els.btnVoicePause) {
    els.btnVoicePause.addEventListener("click", () => {
      if (voiceState.listening) stopVoiceInput({ reason: "manual" });
    });
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && voiceState.listening) {
      stopVoiceInput({ reason: "hidden" });
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (voiceState.listening) {
      stopVoiceInput({ reason: "manual" });
      e.preventDefault();
      return;
    }
    if (els.infoModal && !els.infoModal.classList.contains("hidden")) {
      closeInfoModal();
      e.preventDefault();
    } else if (els.loginModal && !els.loginModal.classList.contains("hidden")) {
      closeLoginModal();
      e.preventDefault();
    } else if (els.drawer && els.drawer.classList.contains("open")) {
      closeDrawer();
      e.preventDefault();
    } else if (state.settings.page) {
      settingsGoBack();
      e.preventDefault();
    } else if (els.slashPopover && !els.slashPopover.classList.contains("hidden")) {
      hideSlashPopover();
      e.preventDefault();
    }
  });

  els.btnSend.addEventListener("click", submitPrompt);
  els.btnStop.addEventListener("click", () => sendWS({ type: "cancel" }));

  function submitPrompt() {
    if (voiceState.listening) {
      stopVoiceInput({ reason: "send" });
    }
    const text = els.promptInput.value.trim();
    if (!text && !state.attachments.length) return;

    // Intercept instant local slash commands even when sent manually via button/Enter
    if (!state.attachments.length && text.startsWith("/")) {
      const cmdToken = text.slice(1).split(/\s+/)[0].toLowerCase();
      const rest = text.slice(1 + cmdToken.length).trim();
      if (cmdToken === "artifact" || cmdToken === "artifacts") {
        els.promptInput.value = "";
        autoResizeInput();
        hideSlashPopover();
        updateSendEnabled();
        runLocalSlashCommand("artifact", rest);
        return;
      }
      const localCmd = localSlashCommands.find((c) => c.name === cmdToken);
      if (localCmd && !rest) {
        els.promptInput.value = "";
        autoResizeInput();
        hideSlashPopover();
        updateSendEnabled();
        runLocalSlashCommand(localCmd.name);
        return;
      }
    }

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

  // Slash command menu (Local instant menus + ACP skills/workflows + HA shortcuts)
  const localSlashCommands = [
    { name: "artifact", description: "View artifacts produced in this conversation", tag: "app", instant: true },
    { name: "usage", description: "Show account quota usage & reset timers", tag: "app", instant: true },
    { name: "model", description: "Open model & thinking level selector", tag: "app", instant: true },
    { name: "mode", description: "Open execution mode selector", tag: "app", instant: true },
    { name: "settings", description: "Open settings for agy, this chat and the add-on", tag: "app", instant: true },
    { name: "conversations", description: "Browse, resume, or delete conversations", tag: "app", instant: true },
    { name: "new", description: "Start a new conversation", tag: "app", instant: true },
    { name: "clear", description: "Clear screen and start a new conversation", tag: "app", instant: true },
    { name: "mcp", description: "List configured MCP servers", tag: "cli", instant: true },
    { name: "plugins", description: "List installed Antigravity plugins", tag: "cli", instant: true },
    { name: "changelog", description: "View Antigravity CLI release notes", tag: "cli", instant: true },
    { name: "terminal", description: "Switch to fallback Terminal shell", tag: "app", instant: true },
    { name: "restart", description: "Restart Antigravity ACP backend", tag: "app", instant: true },
    { name: "help", description: "Show all slash commands & keyboard shortcuts", tag: "app", instant: true },
  ];

  const haQuickCommands = [
    { name: "status", description: "Check status of HA entities (e.g. /status climate)", tag: "ha" },
    { name: "debug", description: "Inspect recent Home Assistant error logs", tag: "ha" },
    { name: "reload", description: "Check and hot-reload HA automations & scripts", tag: "ha" },
    { name: "toggle", description: "Toggle a Home Assistant entity", tag: "ha" },
  ];

  function openInfoModal(title, bodyNodeOrHtml, { refreshCmd = null } = {}) {
    state.activeInfoCommand = refreshCmd;
    els.infoModalTitle.textContent = title;
    els.infoModalBody.innerHTML = "";
    if (typeof bodyNodeOrHtml === "string") {
      els.infoModalBody.innerHTML = bodyNodeOrHtml;
    } else if (bodyNodeOrHtml) {
      els.infoModalBody.appendChild(bodyNodeOrHtml);
    }
    els.btnRefreshInfo.classList.toggle("hidden", !refreshCmd);
    els.infoModal.classList.remove("hidden");
  }

  function closeInfoModal() {
    els.infoModal.classList.add("hidden");
    state.activeInfoCommand = null;
  }

  els.btnCloseInfo.addEventListener("click", closeInfoModal);
  els.infoModal.addEventListener("click", (e) => {
    if (e.target === els.infoModal) closeInfoModal();
  });
  els.btnRefreshInfo.addEventListener("click", () => {
    if (state.activeInfoCommand) {
      runLocalSlashCommand(state.activeInfoCommand);
    }
  });

  function runLocalSlashCommand(name, arg = "") {
    if (name === "artifact" || name === "artifacts") {
      const targetName = String(arg || "").trim();
      if (targetName) {
        openArtifactDetail(targetName, state.sessionId);
      } else {
        openArtifactsModal(state.sessionId);
      }
      return;
    }
    if (name === "new" || name === "clear") {
      startNewChat();
      return;
    }
    if (name === "model" || name === "mode") {
      openSettings("session");
      return;
    }
    if (name === "settings") {
      openSettings("index");
      return;
    }
    if (name === "conversations") {
      openDrawer();
      setTimeout(() => els.sessionSearch.focus(), 120);
      return;
    }
    if (name === "terminal") {
      openTerminalView();
      return;
    }
    if (name === "restart") {
      showToast("Restarting ACP…");
      sendWS({ type: "restart_acp" });
      return;
    }
    if (name === "help") {
      renderHelpModal();
      return;
    }
    if (name === "usage" || name === "mcp" || name === "plugins" || name === "changelog") {
      const titles = {
        usage: "Quota & Usage",
        mcp: "MCP Servers",
        plugins: "Installed Plugins",
        changelog: "Antigravity CLI Changelog",
      };
      openInfoModal(
        titles[name],
        `<p class="modal-muted">Loading /${escapeHtml(name)}…</p>`,
        { refreshCmd: name }
      );
      sendWS({ type: "run_local_command", command: name });
    }
  }

  function formatByteSize(bytes) {
    const n = Number(bytes || 0);
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }

  function openArtifactsModal(sessionId) {
    openInfoModal(
      "Conversation Artifacts",
      `<p class="modal-muted">Loading artifacts…</p>`,
      { refreshCmd: "artifact" }
    );
    sendWS({ type: "list_artifacts", sessionId: sessionId || state.sessionId || "" });
  }

  function openArtifactDetail(name, sessionId) {
    openInfoModal(
      name,
      `<p class="modal-muted">Loading ${escapeHtml(name)}…</p>`,
      { refreshCmd: null }
    );
    sendWS({ type: "get_artifact", name, sessionId: sessionId || state.sessionId || "" });
  }

  function renderArtifactsList(msg) {
    const items = Array.isArray(msg.artifacts) ? msg.artifacts : [];
    const sid = msg.sessionId || state.sessionId || "";
    const wrap = document.createElement("div");
    wrap.className = "artifacts-list";

    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "modal-muted";
      empty.textContent = "No artifacts have been produced in this conversation yet.";
      wrap.appendChild(empty);
      openInfoModal("Conversation Artifacts", wrap, { refreshCmd: "artifact" });
      return;
    }

    items.forEach((a) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "artifact-row";
      row.addEventListener("click", () => openArtifactDetail(a.name, sid));

      const top = document.createElement("div");
      top.className = "artifact-row-top";

      const badge = document.createElement("span");
      badge.className = `artifact-kind artifact-kind-${a.kind || "text"}`;
      badge.textContent = a.kind === "image" ? "IMG" : a.kind === "markdown" ? "MD" : "TXT";
      top.appendChild(badge);

      const title = document.createElement("span");
      title.className = "artifact-name";
      title.textContent = a.name;
      top.appendChild(title);

      if (a.requestFeedback) {
        const fb = document.createElement("span");
        fb.className = "artifact-feedback-pill";
        fb.textContent = "Needs feedback";
        top.appendChild(fb);
      }

      row.appendChild(top);

      if (a.summary) {
        const sum = document.createElement("div");
        sum.className = "artifact-summary";
        sum.textContent = a.summary;
        row.appendChild(sum);
      }

      const meta = document.createElement("div");
      meta.className = "artifact-meta";
      const parts = [formatByteSize(a.size)];
      if (a.mtime) {
        try {
          parts.push(new Date(a.mtime * 1000).toLocaleString());
        } catch (_) {}
      }
      meta.textContent = parts.join(" · ");
      row.appendChild(meta);

      wrap.appendChild(row);
    });

    openInfoModal(`Artifacts (${items.length})`, wrap, { refreshCmd: "artifact" });
  }

  function renderArtifactContent(art) {
    const wrap = document.createElement("div");
    wrap.className = "artifact-viewer";

    const bar = document.createElement("div");
    bar.className = "artifact-toolbar";

    const backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "secondary-btn compact";
    backBtn.textContent = "← All artifacts";
    backBtn.addEventListener("click", () => openArtifactsModal(art.sessionId));
    bar.appendChild(backBtn);

    const actions = document.createElement("div");
    actions.className = "artifact-toolbar-actions";

    if (art.kind !== "image" && typeof art.content === "string") {
      const copyRaw = document.createElement("button");
      copyRaw.type = "button";
      copyRaw.className = "secondary-btn compact";
      copyRaw.textContent = "Copy raw";
      copyRaw.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(art.content);
          showToast("Copied artifact text");
        } catch {
          showToast("Copy unavailable");
        }
      });
      actions.appendChild(copyRaw);
    }

    if (art.path) {
      const copyPath = document.createElement("button");
      copyPath.type = "button";
      copyPath.className = "secondary-btn compact";
      copyPath.textContent = "Copy path";
      copyPath.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(art.path);
          showToast("Copied " + art.path);
        } catch {
          showToast(art.path);
        }
      });
      actions.appendChild(copyPath);
    }

    bar.appendChild(actions);
    wrap.appendChild(bar);

    if (art.summary) {
      const sum = document.createElement("div");
      sum.className = "artifact-detail-summary";
      sum.textContent = art.summary;
      wrap.appendChild(sum);
    }

    if (art.truncated) {
      const note = document.createElement("div");
      note.className = "artifact-truncated-note";
      note.textContent = "Large artifact truncated to 256 KB for mobile preview.";
      wrap.appendChild(note);
    }

    if (art.kind === "image") {
      const img = document.createElement("img");
      img.className = "artifact-image";
      img.alt = art.name || "Artifact image";
      img.src =
        `./api/artifact-file?session=${encodeURIComponent(art.sessionId || "")}` +
        `&name=${encodeURIComponent(art.name || "")}`;
      wrap.appendChild(img);
    } else if (art.kind === "markdown") {
      const mdBox = document.createElement("div");
      mdBox.className = "msg-assistant artifact-md-view";
      mdBox.innerHTML = renderMarkdown(art.content || "");
      wireCopyButtons(mdBox);
      wrap.appendChild(mdBox);
    } else {
      const pre = document.createElement("pre");
      pre.className = "info-pre";
      pre.textContent = art.content || "";
      wrap.appendChild(pre);
    }

    openInfoModal(art.name || "Artifact", wrap, { refreshCmd: null });
  }

  function renderLocalCommandResult(msg) {
    const cmd = msg.command || "";
    if (cmd === "usage") {
      const wrap = document.createElement("div");
      wrap.className = "usage-modal-content";
      const groups = msg.data && Array.isArray(msg.data.groups) ? msg.data.groups : [];
      if (groups.length) {
        groups.forEach((g) => {
          const grp = document.createElement("div");
          grp.className = "usage-group";
          const hdr = document.createElement("div");
          hdr.className = "usage-group-title";
          hdr.textContent = g.name || "Models";
          grp.appendChild(hdr);
          if (g.description) {
            const sub = document.createElement("div");
            sub.className = "usage-group-desc";
            sub.textContent = g.description;
            grp.appendChild(sub);
          }
          (g.buckets || []).forEach((b) => {
            const pct = Math.max(0, Math.min(100, Math.round(Number(b.remaining_fraction ?? 0) * 100)));
            const lvl = pct <= 20 ? "low" : pct <= 50 ? "mid" : "high";
            const row = document.createElement("div");
            row.className = "usage-bucket";

            const top = document.createElement("div");
            top.className = "usage-bucket-top";
            const label = document.createElement("span");
            label.textContent = b.name || b.window || "Limit";
            const val = document.createElement("span");
            val.className = "usage-bucket-pct " + lvl;
            val.textContent = `${pct}%`;
            top.append(label, val);

            const bar = document.createElement("div");
            bar.className = "usage-bucket-bar";
            const fill = document.createElement("div");
            fill.className = "usage-bucket-fill " + lvl;
            fill.style.width = `${pct}%`;
            bar.appendChild(fill);

            row.append(top, bar);
            const resetNote = b.description || (b.reset_time ? `Resets ${formatResetTime(b.reset_time)}` : "");
            if (resetNote) {
              const note = document.createElement("div");
              note.className = "usage-bucket-note";
              note.textContent = resetNote;
              row.appendChild(note);
            }
            grp.appendChild(row);
          });
          wrap.appendChild(grp);
        });
        if (msg.data && msg.data.description) {
          const foot = document.createElement("p");
          foot.className = "usage-footnote";
          foot.textContent = msg.data.description;
          wrap.appendChild(foot);
        }
      } else {
        const pre = document.createElement("pre");
        pre.className = "info-pre";
        pre.textContent = msg.text || "No usage data available.";
        wrap.appendChild(pre);
      }
      openInfoModal("Quota & Usage", wrap, { refreshCmd: "usage" });
      return;
    }

    const titles = {
      mcp: "MCP Servers",
      plugins: "Installed Plugins",
      changelog: "Antigravity CLI Changelog",
    };
    const pre = document.createElement("pre");
    pre.className = "info-pre";
    pre.textContent = msg.text || "(empty output)";
    openInfoModal(titles[cmd] || "/" + cmd, pre, { refreshCmd: cmd });
  }

  function formatResetTime(iso) {
    try {
      const dt = new Date(iso);
      const diffMs = dt.getTime() - Date.now();
      if (diffMs > 0) {
        const mins = Math.round(diffMs / 60000);
        const hrs = Math.floor(mins / 60);
        const remMins = mins % 60;
        if (hrs >= 24) return `in ${Math.floor(hrs / 24)}d ${hrs % 24}h`;
        if (hrs > 0) return `in ${hrs}h ${remMins}m`;
        return `in ${remMins}m`;
      }
      return dt.toLocaleString();
    } catch {
      return iso;
    }
  }

  function renderHelpModal() {
    const wrap = document.createElement("div");
    wrap.className = "help-modal-content";

    const kbd = document.createElement("div");
    kbd.className = "help-shortcuts";
    kbd.innerHTML =
      "<strong>Slash Menu Navigation:</strong> <code>↑</code> / <code>↓</code> move · <code>Enter</code> select/run · <code>Tab</code> autocomplete · <code>Esc</code> close";
    wrap.appendChild(kbd);

    const all = getAllSlashCommands();
    const list = document.createElement("div");
    list.className = "help-cmd-list";
    all.forEach((cmd) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "help-cmd-row";
      const left = document.createElement("span");
      left.className = "slash-name";
      left.textContent = "/" + cmd.name;
      const right = document.createElement("span");
      right.className = "slash-desc";
      right.textContent = cmd.description || "";
      btn.append(left, right);
      btn.addEventListener("click", () => {
        closeInfoModal();
        applySlashCommand(cmd, { executeInstant: true });
      });
      list.appendChild(btn);
    });
    wrap.appendChild(list);
    openInfoModal("Slash Commands & Shortcuts", wrap);
  }

  function getAllSlashCommands() {
    const acpCmds = state.availableCommands.map((c) => ({
      name: c.name,
      description: c.description || "",
      tag: "agy",
      instant: false,
    }));
    const merged = [...localSlashCommands, ...acpCmds, ...haQuickCommands];
    const seen = new Set();
    return merged.filter((c) => {
      if (!c.name || seen.has(c.name)) return false;
      seen.add(c.name);
      return true;
    });
  }

  function applySlashCommand(cmd, { executeInstant = true } = {}) {
    hideSlashPopover();
    if (cmd.instant && executeInstant) {
      els.promptInput.value = "";
      autoResizeInput();
      updateSendEnabled();
      runLocalSlashCommand(cmd.name);
      return;
    }
    els.promptInput.value = "/" + cmd.name + (cmd.instant ? "" : " ");
    els.promptInput.focus();
    autoResizeInput();
    updateSendEnabled();
  }

  function setSlashIndex(idx) {
    if (!state.slashItems.length) return;
    state.slashIndex = Math.max(0, Math.min(idx, state.slashItems.length - 1));
    const nodes = els.slashPopover.querySelectorAll(".slash-item");
    nodes.forEach((el, i) => {
      const active = i === state.slashIndex;
      el.classList.toggle("selected", active);
      if (active) {
        el.scrollIntoView({ block: "nearest" });
      }
    });
  }

  function updateSlashPopover() {
    const val = els.promptInput.value;
    if (!val.startsWith("/") || val.includes(" ")) {
      hideSlashPopover();
      return;
    }
    const q = val.slice(1).toLowerCase();
    const list = getAllSlashCommands().filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.description || "").toLowerCase().includes(q)
    );

    if (!list.length) {
      hideSlashPopover();
      return;
    }

    state.slashItems = list;
    state.slashIndex = 0;

    els.slashPopover.innerHTML = "";
    list.forEach((cmd, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "slash-item" + (idx === 0 ? " selected" : "");
      const top = document.createElement("div");
      top.className = "slash-item-top";
      const n = document.createElement("span");
      n.className = "slash-name";
      n.textContent = "/" + cmd.name;
      top.appendChild(n);
      if (cmd.tag) {
        const tag = document.createElement("span");
        tag.className = "slash-tag " + cmd.tag;
        tag.textContent = cmd.tag;
        top.appendChild(tag);
      }
      const d = document.createElement("div");
      d.className = "slash-desc";
      d.textContent = cmd.description || "";
      btn.append(top, d);
      btn.addEventListener("mouseenter", () => setSlashIndex(idx));
      btn.addEventListener("click", () => applySlashCommand(cmd, { executeInstant: true }));
      els.slashPopover.appendChild(btn);
    });
    els.slashPopover.classList.remove("hidden");
  }

  function hideSlashPopover() {
    els.slashPopover.classList.add("hidden");
    state.slashItems = [];
    state.slashIndex = 0;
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


  // ========================================================================
  // Settings View: this chat, agy settings.json, add-on options, agy CLI
  // ========================================================================

  const SETTINGS_PAGES = {
    index: "Settings",
    session: "This chat",
    permissions: "Permissions",
    integrations: "Integrations",
    account: "Account & system",
  };

  const MODE_DESCRIPTIONS = {
    default: "Asks before every file edit and command.",
    "accept-edits": "Approves workspace file edits; still asks before commands and MCP calls.",
    auto: "Approves edits and safe commands; asks before irreversible actions.",
    plan: "Reads only and proposes a plan before changing anything.",
    turbo: "Skips every permission prompt (--dangerously-skip-permissions).",
  };

  const RULE_TYPES = ["command", "read_file", "write_file", "read_url", "mcp"];
  const PERMISSION_PRESETS = [
    {
      id: "read_ha",
      label: "Read files in workspace",
      desc: "Read YAML, logs, and config in /homeassistant without asking.",
      rules: ["read_file(/homeassistant)"],
    },
    {
      id: "write_ha",
      label: "Edit files in workspace",
      desc: "Create and edit files in /homeassistant (YAML backups still run).",
      rules: ["write_file(/homeassistant)"],
    },
    {
      id: "ha_read",
      label: "Read-only Home Assistant queries",
      desc: "Check states, logs, templates, dashboards, and config (ha-api / ha).",
      rules: [
        "command(ha-api states)",
        "command(ha-api state)",
        "command(ha-api services)",
        "command(ha-api logs)",
        "command(ha-api check)",
        "command(ha-api template)",
        "command(ha-api cache)",
        "command(ha-api dashboards)",
        "command(ha core check)",
        "read_file(/tmp/ha_entity_cache.tsv)",
      ],
    },
    {
      id: "ha_control",
      label: "Device control & reloads",
      desc: "Toggle entities, call HA services, and hot-reload YAML (ha-api).",
      rules: [
        "command(ha-api toggle)",
        "command(ha-api quick-call)",
        "command(ha-api call)",
        "command(ha-api reload)",
      ],
    },
    {
      id: "shell_read",
      label: "Read-only shell inspection",
      desc: "List files, search YAML, and lint syntax (ls, cat, head, tail, grep, rg, yamllint).",
      rules: [
        "command(ls)",
        "command(cat)",
        "command(head)",
        "command(tail)",
        "command(grep)",
        "command(rg)",
        "command(yamllint)",
      ],
    },
    {
      id: "ha_mcp",
      label: "Home Assistant MCP tools",
      desc: "Run built-in Home Assistant MCP server tools without asking.",
      rules: ["mcp(home-assistant/*)"],
    },
  ];
  const CHEVRON =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
  const CROSS =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>';

  const settingsDrafts = {};

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) {
      Object.entries(props).forEach(([k, v]) => {
        if (v === null || v === undefined || v === false) return;
        if (k === "class") el.className = v;
        else if (k === "text") el.textContent = v;
        else if (k === "html") el.innerHTML = v;
        else if (k === "value") el.value = v;
        else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (v === true) el.setAttribute(k, "");
        else el.setAttribute(k, String(v));
      });
    }
    kids.flat(Infinity).forEach((c) => {
      if (c === null || c === undefined || c === false) return;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    });
    return el;
  }

  function sData() {
    return state.settings.data || {};
  }

  function openSettings(page = "index") {
    closeDrawer();
    els.terminalView.classList.add("hidden");
    els.chatView.classList.add("hidden");
    els.settingsView.classList.remove("hidden");
    const changedPage = state.settings.page !== page;
    state.settings.page = page;
    sendWS({ type: "settings_get" });
    if ((page === "account" || page === "index") && !state.settings.usage && !state.settings.usageLoading) {
      requestSettingsUsage();
    }
    renderSettings();
    if (changedPage) els.settingsScroll.scrollTop = 0;
  }

  function closeSettingsView({ silent = false } = {}) {
    if (!state.settings.page) return;
    state.settings.page = null;
    els.settingsView.classList.add("hidden");
    if (!silent) els.chatView.classList.remove("hidden");
  }

  function settingsGoBack() {
    if (state.settings.page && state.settings.page !== "index") openSettings("index");
    else closeSettingsView();
  }

  function requestSettingsUsage() {
    state.settings.usageLoading = true;
    sendWS({ type: "run_local_command", command: "usage" });
  }

  function agyUpdate(patch) {
    const d = sData();
    if (d.agy) Object.assign(d.agy, patch);
    const keys = Object.keys(patch || {});
    if (keys.some((k) => k !== "model")) {
      state.settings.agyChanged = true;
    }
    sendWS({ type: "settings_update", scope: "agy", patch });
    renderSettings();
  }

  function addonUpdate(patch) {
    const d = sData();
    if (d.addon) Object.assign(d.addon, patch);
    sendWS({ type: "settings_update", scope: "addon", patch });
    renderSettings();
  }

  function settingsAction(action, args = {}) {
    state.settings.busy[action + ":" + (args.name || "")] = true;
    state.settings.confirmKey = null;
    sendWS({ type: "settings_action", action, args });
    renderSettings();
  }

  function isBusy(action, name) {
    if (name !== undefined) return Boolean(state.settings.busy[action + ":" + name]);
    return Object.keys(state.settings.busy).some((k) => k.startsWith(action + ":"));
  }

  // --- building blocks ---------------------------------------------------

  function setHeader(title, key) {
    return h("div", { class: "set-h" }, h("h2", { text: title }), key ? h("span", { class: "set-key", text: key }) : null);
  }

  function setGroup(...rows) {
    return h("div", { class: "set-group" }, rows);
  }

  function setNote(text, cls = "") {
    return h("p", { class: "set-note " + cls, text });
  }

  function labelBlock(label, key, desc) {
    return h(
      "span",
      { class: "set-label" },
      label,
      key ? h("span", { class: "set-key", text: key }) : null,
      desc ? h("span", { class: "set-desc", text: desc }) : null
    );
  }

  function linkRow(label, value, page, key) {
    return h(
      "button",
      { class: "set-row set-link", type: "button", onclick: () => openSettings(page) },
      labelBlock(label, key),
      value !== undefined && value !== null && value !== "" ? h("span", { class: "set-value", text: value }) : null,
      h("span", { class: "set-chevron", html: CHEVRON })
    );
  }

  function valueRow(label, value, key, desc) {
    return h("div", { class: "set-row" }, labelBlock(label, key, desc), h("span", { class: "set-value", text: value }));
  }

  function switchEl(on, label, onToggle, disabled) {
    return h(
      "button",
      {
        class: "set-switch" + (on ? " on" : ""),
        type: "button",
        role: "switch",
        "aria-checked": on ? "true" : "false",
        "aria-label": label,
        disabled: Boolean(disabled),
        onclick: () => onToggle(!on),
      },
      h("i")
    );
  }

  function toggleRow(label, key, on, onToggle, { disabled = false, desc = "" } = {}) {
    return h("div", { class: "set-row" }, labelBlock(label, key, desc), switchEl(on, label, onToggle, disabled));
  }

  function segmented(label, options, current, onPick, { disabled = false } = {}) {
    return h(
      "div",
      { class: "set-seg", role: "group", "aria-label": label },
      options.map((o) =>
        h("button", {
          type: "button",
          class: o.value === current ? "on" : "",
          "aria-pressed": o.value === current ? "true" : "false",
          disabled: disabled || Boolean(o.disabled),
          text: o.name,
          onclick: () => onPick(o.value),
        })
      )
    );
  }

  function radioRow(title, desc, tag, selected, onPick, { disabled = false } = {}) {
    return h(
      "button",
      {
        class: "set-row set-radio" + (selected ? " on" : ""),
        type: "button",
        role: "radio",
        "aria-checked": selected ? "true" : "false",
        disabled,
        onclick: onPick,
      },
      h("span", { class: "set-radio-dot", "aria-hidden": "true" }, h("i")),
      labelBlock(title, null, desc),
      tag ? h("span", { class: "set-key set-tag", text: tag }) : null
    );
  }

  function btn(label, onClick, { cls = "", disabled = false, busy = false } = {}) {
    return h("button", {
      type: "button",
      class: "set-btn " + cls,
      disabled: disabled || busy,
      text: busy ? "Working…" : label,
      onclick: onClick,
    });
  }

  // Two-tap confirm for anything that deletes or signs out.
  function confirmBtn(key, label, onConfirm, { cls = "danger", disabled = false, busy = false } = {}) {
    const armed = state.settings.confirmKey === key;
    return btn(armed ? "Tap again to confirm" : label, () => {
      if (armed) {
        clearTimeout(state.settings.confirmTimer);
        state.settings.confirmKey = null;
        onConfirm();
        return;
      }
      state.settings.confirmKey = key;
      clearTimeout(state.settings.confirmTimer);
      state.settings.confirmTimer = setTimeout(() => {
        if (state.settings.confirmKey === key) {
          state.settings.confirmKey = null;
          renderSettings();
        }
      }, 4000);
      renderSettings();
    }, { cls: cls + (armed ? " armed" : ""), disabled, busy });
  }

  function iconBtn(label, onClick, { disabled = false } = {}) {
    return h("button", { type: "button", class: "set-icon-btn", "aria-label": label, title: label, html: CROSS, disabled, onclick: onClick });
  }

  function draftInput(key, attrs = {}) {
    const input = h(attrs.multiline ? "textarea" : "input", {
      class: "set-input" + (attrs.mono === false ? "" : " mono"),
      "data-draft": key,
      id: "set-" + key,
      type: attrs.multiline ? null : attrs.type || "text",
      placeholder: attrs.placeholder || "",
      autocomplete: "off",
      autocapitalize: "off",
      spellcheck: "false",
      rows: attrs.multiline ? 3 : null,
      disabled: Boolean(attrs.disabled),
    });
    input.value = settingsDrafts[key] !== undefined ? settingsDrafts[key] : attrs.initial || "";
    input.addEventListener("input", () => {
      settingsDrafts[key] = input.value;
    });
    if (attrs.onEnter && !attrs.multiline) {
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          attrs.onEnter();
        }
      });
    }
    return input;
  }

  function takeDraft(key) {
    const v = (settingsDrafts[key] || "").trim();
    delete settingsDrafts[key];
    return v;
  }

  function fieldLabel(forKey, text, key) {
    return h("label", { class: "set-field-label", for: "set-" + forKey }, text, key ? h("span", { class: "set-key", text: key }) : null);
  }

  function pathListEditor(field, list, addPlaceholder, removeLabel) {
    const rows = list.map((path) =>
      h(
        "div",
        { class: "set-row set-list-row" },
        h("span", { class: "set-mono-text", text: path }),
        iconBtn(`${removeLabel} ${path}`, () => agyUpdate({ [field]: list.filter((x) => x !== path) }))
      )
    );
    const add = () => {
      const v = takeDraft(field);
      if (!v) return;
      if (!v.startsWith("/")) {
        state.settings.notice = { ok: false, text: "Use an absolute path, starting with /" };
        renderSettings();
        return;
      }
      agyUpdate({ [field]: [...list, v] });
    };
    rows.push(
      h(
        "div",
        { class: "set-row set-add-row" },
        draftInput(field, { placeholder: addPlaceholder, onEnter: add }),
        btn("Add", add)
      )
    );
    if (!list.length) rows.unshift(h("div", { class: "set-row set-empty", text: "None yet." }));
    return setGroup(rows);
  }

  function noticeBlock() {
    const out = [];
    const n = state.settings.notice;
    if (n && !n.ok) {
      out.push(
        h(
          "div",
          { class: "set-notice error", role: "alert" },
          h("span", { text: n.text }),
          h("button", { type: "button", class: "text-btn", text: "Dismiss", onclick: () => { state.settings.notice = null; renderSettings(); } })
        )
      );
    }
    if (state.settings.addonChanged) {
      out.push(
        h(
          "div",
          { class: "set-notice" },
          h("span", { text: "Add-on options saved. They apply after the add-on restarts." }),
          btn("Restart add-on", () => settingsAction("addon_restart"), { busy: isBusy("addon_restart") })
        )
      );
    } else if (state.settings.agyChanged) {
      out.push(
        h(
          "div",
          { class: "set-notice" },
          h("span", { text: "Saved to settings.json. Restart agy to apply it to running chats." }),
          btn("Restart agy", () => {
            state.settings.agyChanged = false;
            showToast("Restarting agy…");
            sendWS({ type: "restart_acp" });
            renderSettings();
          })
        )
      );
    }
    return out;
  }

  // --- pages -------------------------------------------------------------

  function renderSettings() {
    const page = state.settings.page;
    if (!page) return;
    els.settingsTitle.textContent = SETTINGS_PAGES[page] || "Settings";
    els.settingsBackLabel.textContent = page === "index" ? "Chat" : "Settings";
    els.btnSettingsDone.classList.toggle("hidden", page !== "index");

    const active = document.activeElement;
    const focusKey = active && active.dataset ? active.dataset.draft : null;
    const selStart = focusKey && active.selectionStart;
    const scrollTop = els.settingsScroll.scrollTop;

    const builders = {
      index: renderSettingsIndex,
      session: renderSettingsSession,
      permissions: renderSettingsPermissions,
      integrations: renderSettingsIntegrations,
      account: renderSettingsAccount,
    };
    const body = h("div", { class: "set-page" }, noticeBlock(), (builders[page] || renderSettingsIndex)());
    els.settingsBody.replaceChildren(body);
    els.settingsScroll.scrollTop = scrollTop;

    if (focusKey) {
      const again = els.settingsBody.querySelector(`[data-draft="${CSS.escape(focusKey)}"]`);
      if (again) {
        again.focus();
        try {
          if (typeof selStart === "number") again.setSelectionRange(selStart, selStart);
        } catch (_) {}
      }
    }
  }

  function loadingNote() {
    return state.settings.data ? null : setNote("Loading settings from agy…");
  }

  function usageSummary() {
    const u = state.settings.usage;
    if (!u || !Array.isArray(u.groups)) return state.settings.usageLoading ? "Loading…" : "";
    let lowest = null;
    u.groups.forEach((g) =>
      (g.buckets || []).forEach((b) => {
        const f = Number(b.remaining_fraction);
        if (!Number.isNaN(f) && (lowest === null || f < lowest)) lowest = f;
      })
    );
    return lowest === null ? "" : `${Math.round(lowest * 100)}% left`;
  }

  function renderSettingsIndex() {
    const d = sData();
    const agy = d.agy || {};
    const addon = d.addon || {};
    const c = getSessionControls();
    const pct = contextPercent();
    const addonLocked = !addon.available;
    const mcp = d.mcp || [];
    const mcpOn = mcp.filter((m) => m.enabled).length;
    const harness = d.harness || {};
    const conv = d.conversations || {};

    const status = h(
      "div",
      { class: "set-status" },
      h("span", { class: "conn-dot " + (state.acpConnected ? "online" : "offline"), "aria-hidden": "true" }),
      h("span", { class: "set-status-text", text: `agy ${d.version || state.agentVersion || ""} · ${state.acpConnected ? "connected" : "not connected"}` }),
      btn("Restart agy", () => {
        state.settings.agyChanged = false;
        showToast("Restarting agy…");
        sendWS({ type: "restart_acp" });
      })
    );

    const modeOptions = ["default", "accept-edits", "auto", "plan"].concat(addon.allow_turbo_mode ? ["turbo"] : []);

    return [
      status,
      loadingNote(),
      setHeader("This chat", "session/set_config_option"),
      setGroup(
        linkRow("Model", c.activeModel ? c.activeModel.name : "—", "session"),
        linkRow("Effort", c.activeThink ? c.activeThink.name : "—", "session"),
        linkRow("Mode", c.isTurboActive ? "Turbo" : c.activeMode ? c.activeMode.name : "—", "session"),
        contextRow(pct)
      ),

      setHeader("Agent defaults", "settings.json"),
      setGroup(
        linkRow("Default model", agy.model || "agy default", "session", "model"),
        toggleRow("Fast responses", "runningLightSpeed", agy.runningLightSpeed === "fast", (on) =>
          agyUpdate({ runningLightSpeed: on ? "fast" : "" })
        ),
        toggleRow("Access outside workspace", "allowNonWorkspaceAccess", Boolean(agy.allowNonWorkspaceAccess), (on) =>
          agyUpdate({ allowNonWorkspaceAccess: on })
        ),
        linkRow("Working directory", addon.working_directory || state.workingDir || "/homeassistant", "permissions", "working_directory"),
        linkRow("Extra directories", String((agy.additionalDirectories || []).length), "permissions", "additionalDirectories"),
        linkRow("Trusted workspaces", String((agy.trustedWorkspaces || []).length), "permissions", "trustedWorkspaces")
      ),

      setHeader("Permissions", "permissions.allow"),
      setGroup(
        linkRow("Allow rules", `${(agy.permissionsAllow || []).length} rules`, "permissions"),
        valueRow("Offer Turbo in the Mode menu", addon.allow_turbo_mode ? "On · HA config" : "Off · HA config", "allow_turbo_mode"),
        valueRow("Terminal sandbox", "Off · locked", "enableTerminalSandbox")
      ),
      setNote("Home Assistant OS blocks the nested namespaces the sandbox needs, so the add-on keeps it off. Turbo mode is managed in Home Assistant: Settings → Apps → Antigravity Mobile → Configuration."),

      setHeader("Integrations"),
      setGroup(
        linkRow("MCP servers", mcp.length ? `${mcpOn} on · ${mcp.length - mcpOn} off` : "None", "integrations"),
        linkRow("Plugins", `${(d.plugins || []).length} installed`, "integrations"),
        linkRow("Skills", String((harness.skills || []).length), "integrations"),
        linkRow("Hooks", String((harness.hooks || []).length), "integrations")
      ),

      setHeader("Home Assistant add-on", "options.json"),
      setGroup(
        h(
          "div",
          { class: "set-row" },
          labelBlock("Mode for new chats", "execution_mode"),
          h(
            "select",
            {
              class: "set-select",
              "aria-label": "Mode for new chats",
              disabled: addonLocked,
              onchange: (e) => addonUpdate({ execution_mode: e.target.value }),
            },
            modeOptions.map((m) =>
              h("option", { value: m, selected: (addon.execution_mode || "default") === m, text: m })
            )
          )
        ),
        toggleRow("Safety and validation hooks", "enable_safety_hooks", addon.enable_safety_hooks !== false, (on) => addonUpdate({ enable_safety_hooks: on }), { disabled: addonLocked }),
        toggleRow("Back up YAML before edits", "auto_backup_before_edit", addon.auto_backup_before_edit !== false, (on) => addonUpdate({ auto_backup_before_edit: on }), { disabled: addonLocked }),
        toggleRow("Connect Home Assistant MCP", "enable_ha_mcp", addon.enable_ha_mcp !== false, (on) => addonUpdate({ enable_ha_mcp: on }), { disabled: addonLocked }),
        valueRow("Terminal tab", addon.enable_terminal_tab === false ? "Off · HA config" : "On · HA config", "enable_terminal_tab")
      ),
      setNote(
        addonLocked
          ? "Add-on options can only be changed when this runs as a Home Assistant add-on."
          : "Add-on options take effect after the add-on restarts. Turbo mode and Terminal tab are managed in Home Assistant: Settings → Apps → Antigravity Mobile → Configuration."
      ),

      setHeader("Account & system"),
      setGroup(
        linkRow("Google account", state.authRequired ? "Not signed in" : "Signed in", "account"),
        linkRow("Gemini API key", addon.gemini_api_key_set ? "Set" : "Not set", "account", "gemini_api_key"),
        linkRow("Usage", usageSummary(), "account"),
        linkRow("CLI updates", addon.agy_auto_update === false ? "Manual" : "Automatic", "account", "agy_auto_update"),
        linkRow("Remote control", (d.remote || {}).active ? "On" : "Off", "account"),
        linkRow("Saved conversations", conv.count ? `${conv.count} · ${conv.size}` : "", "account"),
        linkRow("Voice dictation", getVoiceInputEnabled() ? (isVoiceInputSupported() ? `On · ${getEffectiveVoiceLang()}` : "Unavailable") : "Off", "account"),
        linkRow(
          "Appearance",
          `${{ system: "System", light: "Light", dark: "Dark" }[getThemePreference()]} · ${activeUiTheme().label}`,
          "account"
        )
      ),
      h(
        "div",
        { class: "set-actions" },
        btn("Open terminal", openTerminalView),
        btn("Slash commands", () => renderHelpModal())
      ),
    ];
  }

  function contextRow(pct) {
    return h(
      "div",
      { class: "set-row set-meter" },
      h("div", { class: "set-meter-top" }, h("span", { text: "Context window" }), h("span", { class: "set-mono-text muted", text: pct === null ? "—" : pct + "%" })),
      h("div", { class: "set-bar" }, h("div", { class: "set-bar-fill", style: `width:${pct || 0}%` }))
    );
  }

  function renderSettingsSession() {
    const c = getSessionControls();
    const agy = sData().agy || {};
    const models = (c.modelOpt && c.modelOpt.options) || [];
    const efforts = (c.thinkOpt && c.thinkOpt.options) || [];
    const modeRows = c.modeOptions.map((m) =>
      radioRow(m.name, m.description || MODE_DESCRIPTIONS[m.value] || "", m.value, m.value === c.effectiveMode, () => setSessionMode(m.value))
    );
    if (!state.allowTurbo) {
      modeRows.push(radioRow("Turbo", "Skips every permission prompt. Enable allow_turbo_mode in Home Assistant: Settings → Apps → Antigravity Mobile → Configuration.", "turbo", false, null, { disabled: true }));
    }
    const pct = contextPercent();
    const activeName = c.activeModel ? c.activeModel.name : "";
    const activeEffort = c.activeThink ? c.activeThink.name : "";
    const defaultLabel = activeName ? (activeEffort ? `${activeName} (${activeEffort})` : activeName) : "";
    const isDefault = Boolean(agy.model && defaultLabel && agy.model.toLowerCase() === defaultLabel.toLowerCase());

    return [
      !state.acpConnected && !models.length ? setNote("These load once agy is connected.") : null,
      setHeader("Model", "model"),
      models.length
        ? setGroup(models.map((m) => radioRow(m.name, "", m.value, m.value === c.modelOpt.currentValue, () => setSessionModel(m.value))))
        : setGroup(h("div", { class: "set-row set-empty", text: "No models reported by agy yet." })),

      setHeader("Effort", "thought_level"),
      efforts.length
        ? segmented("Effort", efforts.map((o) => ({ value: o.value, name: o.name })), c.thinkOpt.currentValue, setSessionEffort)
        : setGroup(h("div", { class: "set-row set-empty", text: "This model has no effort levels." })),
      setNote("Higher effort thinks longer and uses more quota."),

      setHeader("Mode", "session/set_mode"),
      setGroup(modeRows),

      setHeader("Context"),
      setGroup(contextRow(pct)),

      h(
        "div",
        { class: "set-actions" },
        btn(isDefault ? "Default for new chats" : "Use this model for new chats", () => agyUpdate({ model: defaultLabel }), {
          disabled: !defaultLabel || isDefault,
        }),
        agy.model ? btn("Reset default", () => agyUpdate({ model: "" })) : null
      ),
      setNote(`Applies to new chats automatically (saved to settings.json). Current default: ${agy.model || "agy default"}.`),
    ];
  }

  function renderSettingsPermissions() {
    const d = sData();
    const agy = d.agy || {};
    const addon = d.addon || {};
    const rules = agy.permissionsAllow || [];
    const showAll = state.settings.showAllRules;
    const shown = showAll ? rules : rules.slice(0, 12);

    const ruleRows = shown.map((rule) => {
      const type = (rule.match(/^([a-z_]+)\(/) || [])[1] || "";
      return h(
        "div",
        { class: "set-row set-list-row" },
        h("span", { class: "set-rule-type", text: type.replace("_file", "").replace("command", "cmd").replace("read_url", "url") }),
        h("span", { class: "set-mono-text", text: rule }),
        iconBtn(`Remove rule ${rule}`, () => agyUpdate({ permissionsAllow: rules.filter((r) => r !== rule) }))
      );
    });
    if (!rules.length) ruleRows.push(h("div", { class: "set-row set-empty", text: "No allow rules. agy asks before every tool call." }));
    if (rules.length > 12) {
      ruleRows.push(
        h("button", {
          type: "button",
          class: "set-row set-more",
          text: showAll ? "Show fewer" : `Show ${rules.length - 12} more`,
          onclick: () => {
            state.settings.showAllRules = !showAll;
            renderSettings();
          },
        })
      );
    }

    const addRule = () => {
      const pattern = takeDraft("rule-pattern");
      const type = settingsDrafts["rule-type"] || "command";
      if (!pattern) return;
      agyUpdate({ permissionsAllow: [...rules, `${type}(${pattern})`] });
    };
    const typeSelect = h(
      "select",
      {
        class: "set-select mono",
        "aria-label": "Rule type",
        onchange: (e) => {
          settingsDrafts["rule-type"] = e.target.value;
        },
      },
      RULE_TYPES.map((t) => h("option", { value: t, selected: (settingsDrafts["rule-type"] || "command") === t, text: t }))
    );

    const saveWorkdir = () => {
      const v = takeDraft("workdir");
      if (v) addonUpdate({ working_directory: v });
    };

    const togglePreset = (preset, enable) => {
      if (enable) {
        const next = Array.from(new Set([...rules, ...preset.rules]));
        agyUpdate({ permissionsAllow: next });
        return;
      }
      const removeSet = new Set(preset.rules);
      agyUpdate({ permissionsAllow: rules.filter((r) => !removeSet.has(r)) });
    };

    const presetRows = PERMISSION_PRESETS.map((preset) => {
      const isOn = preset.rules.every((r) => rules.includes(r));
      return toggleRow(preset.label, null, isOn, (on) => togglePreset(preset, on), { desc: preset.desc });
    });

    return [
      loadingNote(),
      setHeader("Quick presets", "default off"),
      setGroup(presetRows),
      setNote("Toggle any preset to add or remove its rules in permissions.allow below."),

      setHeader("Allow rules", "permissions.allow"),
      setGroup(ruleRows),
      h(
        "div",
        { class: "set-form" },
        fieldLabel("rule-pattern", "Add a rule"),
        h("div", { class: "set-inline" }, typeSelect, draftInput("rule-pattern", { placeholder: "ha core check", onEnter: addRule })),
        btn("Add rule", addRule)
      ),
      setNote("Rules let agy run matching tools without asking. Use * as a wildcard."),

      setHeader("Workspace"),
      setGroup(
        h(
          "div",
          { class: "set-row set-field" },
          fieldLabel("workdir", "Working directory", "working_directory"),
          h(
            "div",
            { class: "set-inline" },
            draftInput("workdir", { initial: addon.working_directory || state.workingDir || "/homeassistant", disabled: !addon.available, onEnter: saveWorkdir }),
            btn("Save", saveWorkdir, { disabled: !addon.available })
          )
        ),
        toggleRow("Access outside workspace", "allowNonWorkspaceAccess", Boolean(agy.allowNonWorkspaceAccess), (on) => agyUpdate({ allowNonWorkspaceAccess: on }))
      ),

      setHeader("Extra directories", "additionalDirectories"),
      pathListEditor("additionalDirectories", agy.additionalDirectories || [], "/share", "Remove"),

      setHeader("Trusted workspaces", "trustedWorkspaces"),
      pathListEditor("trustedWorkspaces", agy.trustedWorkspaces || [], "/homeassistant", "Untrust"),

      setHeader("Safety"),
      setGroup(
        valueRow("Offer Turbo in the Mode menu", addon.allow_turbo_mode ? "On · HA config" : "Off · HA config", "allow_turbo_mode"),
        valueRow("Terminal sandbox", "Off · locked", "enableTerminalSandbox")
      ),
      setNote("Turbo runs agy with --dangerously-skip-permissions: edits, commands and MCP calls all run without a prompt. Change allow_turbo_mode in Home Assistant: Settings → Apps → Antigravity Mobile → Configuration."),
    ];
  }

  function renderSettingsIntegrations() {
    const d = sData();
    const errors = d.errors || {};
    const harness = d.harness || {};
    const mcp = d.mcp || [];
    const plugins = d.plugins || [];

    const mcpRows = mcp.map((s) =>
      h(
        "div",
        { class: "set-row" },
        labelBlock(s.name, null, [s.type, s.target].filter(Boolean).join(" · ")),
        switchEl(s.enabled, `Enable ${s.name}`, (on) => settingsAction(on ? "mcp_enable" : "mcp_disable", { name: s.name }), isBusy("mcp_enable", s.name) || isBusy("mcp_disable", s.name)),
        confirmBtn("mcp-rm:" + s.name, "Remove", () => settingsAction("mcp_remove", { name: s.name }), { cls: "danger compact", busy: isBusy("mcp_remove", s.name) })
      )
    );
    if (!mcp.length) mcpRows.push(h("div", { class: "set-row set-empty", text: errors.mcp ? "Could not list MCP servers." : "No MCP servers configured." }));

    const addServer = () => {
      const name = takeDraft("mcp-name");
      const target = takeDraft("mcp-target");
      const headers = takeDraft("mcp-headers").split("\n").map((x) => x.trim()).filter(Boolean);
      const env = takeDraft("mcp-env").split("\n").map((x) => x.trim()).filter(Boolean);
      if (!name || !target) {
        state.settings.notice = { ok: false, text: "Enter a name and a command or URL." };
        renderSettings();
        return;
      }
      settingsAction("mcp_add", { name, target, headers, env });
    };

    const pluginRows = plugins.map((p) =>
      h(
        "div",
        { class: "set-row" },
        labelBlock(p.name, null, [p.version && "v" + p.version, p.source, p.description].filter(Boolean).join(" · ")),
        switchEl(p.enabled, `Enable ${p.name}`, (on) => settingsAction(on ? "plugin_enable" : "plugin_disable", { name: p.name })),
        confirmBtn("plugin-rm:" + p.name, "Uninstall", () => settingsAction("plugin_uninstall", { name: p.name }), { cls: "danger compact", busy: isBusy("plugin_uninstall", p.name) })
      )
    );
    if (!plugins.length) pluginRows.push(h("div", { class: "set-row set-empty", text: errors.plugins ? "Could not list plugins." : "No plugins installed." }));
    const installPlugin = () => {
      const path = takeDraft("plugin-path");
      if (path) settingsAction("plugin_install", { path });
    };

    const addon = d.addon || {};
    const skills = harness.skills || [];
    const hooks = harness.hooks || [];

    return [
      loadingNote(),
      setHeader("MCP servers", "agy mcp"),
      setGroup(mcpRows),
      errors.mcp ? setNote(errors.mcp, "error") : null,
      h(
        "div",
        { class: "set-form" },
        fieldLabel("mcp-name", "Add a server"),
        draftInput("mcp-name", { placeholder: "Name, e.g. github" }),
        draftInput("mcp-target", { placeholder: addon.enable_terminal_tab === false ? "https:// or http:// URL" : "Command, or https:// URL" }),
        fieldLabel("mcp-headers", "Headers, one per line (optional)"),
        draftInput("mcp-headers", { multiline: true, placeholder: "Authorization: Bearer …" }),
        fieldLabel("mcp-env", "Environment, one KEY=value per line (optional)"),
        draftInput("mcp-env", { multiline: true, placeholder: "GITHUB_TOKEN=…" }),
        btn("Add server", addServer, { busy: isBusy("mcp_add") })
      ),
      setNote("The home-assistant server is added at start-up while “Connect Home Assistant MCP” is on."),

      setHeader("Plugins", "agy plugin"),
      setGroup(pluginRows),
      errors.plugins ? setNote(errors.plugins, "error") : null,
      h(
        "div",
        { class: "set-form" },
        fieldLabel("plugin-path", "Install from a folder"),
        h("div", { class: "set-inline" }, draftInput("plugin-path", { placeholder: "/share/agy-plugins/my-plugin", onEnter: installPlugin }), btn("Install", installPlugin, { busy: isBusy("plugin_install") }))
      ),

      setHeader("Skills", "~/.gemini/config/skills"),
      setGroup(
        skills.length
          ? skills.map((s) => h("div", { class: "set-row" }, labelBlock(s.name, null, s.description)))
          : h("div", { class: "set-row set-empty", text: "No skills installed." })
      ),
      (harness.rules || []).length ? setNote("Rules: " + harness.rules.join(", ")) : null,

      setHeader("Hooks", "hooks.json"),
      setGroup(
        hooks.length
          ? hooks.map((hk) =>
              h(
                "div",
                { class: "set-row" },
                labelBlock(hk.name, (hk.events || []).map((e) => e.event + (e.matcher ? " · " + e.matcher.split("|")[0] : "")).join(", "))
              )
            )
          : h("div", { class: "set-row set-empty", text: "No hooks. Turn on “Safety and validation hooks” to add the Home Assistant ones." })
      ),
      setNote("Hooks follow the “Safety and validation hooks” add-on option."),
    ];
  }

  function renderSettingsAccount() {
    const d = sData();
    const addon = d.addon || {};
    const agy = d.agy || {};
    const remote = d.remote || {};
    const conv = d.conversations || {};
    const errors = d.errors || {};
    const usage = state.settings.usage;

    const usageRows = [];
    if (usage && Array.isArray(usage.groups) && usage.groups.length) {
      usage.groups.forEach((g) =>
        (g.buckets || []).forEach((b) => {
          const left = Math.max(0, Math.min(100, Math.round(Number(b.remaining_fraction ?? 0) * 100)));
          const label = `${g.name || "Models"} · ${(b.name || b.window || "Limit").replace(/ Limit Remaining$/, "")}`;
          usageRows.push(
            h(
              "div",
              { class: "set-row set-meter" },
              h("div", { class: "set-meter-top" }, h("span", { text: label }), h("span", { class: "set-mono-text muted", text: `${left}% left` })),
              h("div", { class: "set-bar" }, h("div", { class: "set-bar-fill" + (left <= 20 ? " low" : ""), style: `width:${left}%` })),
              b.reset_time ? h("span", { class: "set-desc", text: `Resets ${formatResetTime(b.reset_time)}` }) : null
            )
          );
        })
      );
    } else {
      usageRows.push(
        h("div", { class: "set-row set-empty", text: state.settings.usageLoading ? "Loading usage…" : usage && usage.text ? usage.text : "Usage not loaded." })
      );
    }

    const saveKey = () => {
      const v = takeDraft("api-key");
      if (v) addonUpdate({ gemini_api_key: v });
    };
    const ageDraft = settingsDrafts["conv-age"] || "30d";
    const scheme = agy.colorScheme || "dark";
    const schemes = Array.from(new Set(["dark", "light", scheme]));

    return [
      loadingNote(),
      setHeader("Account"),
      setGroup(
        h(
          "div",
          { class: "set-row" },
          labelBlock("Google account", null, state.authRequired ? "Not signed in" : "Signed in"),
          state.authRequired
            ? btn("Sign in with Google", startGoogleLogin, { cls: "primary" })
            : confirmBtn("logout", "Sign out", () => settingsAction("logout"), { cls: "compact", busy: isBusy("logout") })
        ),
        h(
          "div",
          { class: "set-row set-field" },
          fieldLabel("api-key", "Gemini API key", "gemini_api_key"),
          h(
            "div",
            { class: "set-inline" },
            draftInput("api-key", { type: "password", placeholder: addon.gemini_api_key_set ? "Set · enter a new key to replace" : "Not set", disabled: !addon.available, onEnter: saveKey }),
            btn("Save", saveKey, { disabled: !addon.available }),
            addon.gemini_api_key_set ? confirmBtn("clear-key", "Clear", () => addonUpdate({ gemini_api_key: "" }), { cls: "compact", disabled: !addon.available }) : null
          )
        )
      ),
      setNote("Leave the key empty to use your Google sign-in."),

      h("div", { class: "set-h" }, h("h2", { text: "Usage" }), h("button", { type: "button", class: "text-btn", text: "Refresh", onclick: () => { requestSettingsUsage(); renderSettings(); } })),
      setGroup(usageRows),

      setHeader("Antigravity CLI", "agy update"),
      setGroup(
        h("div", { class: "set-row" }, labelBlock("Version", null, d.version ? d.version : errors.version || "Unknown"), btn("Update now", () => settingsAction("cli_update"), { busy: isBusy("cli_update") })),
        toggleRow("Update on add-on start", "agy_auto_update", addon.agy_auto_update !== false, (on) => addonUpdate({ agy_auto_update: on }), { disabled: !addon.available }),
        h("button", { type: "button", class: "set-row set-link", onclick: () => runLocalSlashCommand("changelog") }, labelBlock("Release notes"), h("span", { class: "set-chevron", html: CHEVRON }))
      ),

      setHeader("Remote control", "agy remote-control"),
      setGroup(
        h(
          "div",
          { class: "set-row" },
          labelBlock(
            "Status",
            null,
            remote.active
              ? `On${remote.instance ? " · " + remote.instance : ""}. Reach this agy from Antigravity on the web or your phone.`
              : errors.remote || "Off. Start it to reach this agy from Antigravity on the web or your phone."
          ),
          remote.active
            ? btn("Stop", () => settingsAction("remote_stop"), { busy: isBusy("remote_stop") })
            : btn("Start", () => settingsAction("remote_start"), { busy: isBusy("remote_start") })
        )
      ),

      setHeader("Saved conversations", "agy conversations"),
      setGroup(
        valueRow("Stored", conv.count ? `${conv.count} · ${conv.size}` : "None"),
        h("div", { class: "set-row" }, labelBlock("Compact idle", null, "Shrinks old ones; originals kept as backups."), btn("Compact", () => settingsAction("conversations_compact"), { busy: isBusy("conversations_compact") })),
        h(
          "div",
          { class: "set-row" },
          labelBlock("Delete older than"),
          h(
            "select",
            {
              class: "set-select",
              "aria-label": "Delete conversations older than",
              onchange: (e) => {
                settingsDrafts["conv-age"] = e.target.value;
              },
            },
            [["7d", "7 days"], ["30d", "30 days"], ["90d", "90 days"], ["180d", "180 days"]].map(([v, t]) => h("option", { value: v, selected: v === ageDraft, text: t }))
          ),
          confirmBtn("conv-clean", "Delete", () => settingsAction("conversations_clean", { olderThan: settingsDrafts["conv-age"] || "30d" }), { cls: "danger compact", busy: isBusy("conversations_clean") })
        )
      ),

      setHeader("Voice dictation"),
      setGroup(
        toggleRow(
          "Voice dictation button",
          "agy_voice_input",
          getVoiceInputEnabled(),
          (on) => {
            setVoiceInputEnabled(on);
            renderSettings();
          },
          {
            disabled: !isVoiceInputSupported(),
            desc: "Show a mic button in the composer (manual pause + 4s silence auto-stop; never auto-sends).",
          }
        ),
        h(
          "div",
          { class: "set-row" },
          labelBlock("Dictation language", "agy_voice_lang", `Currently expecting: ${getEffectiveVoiceLang()}`),
          h(
            "select",
            {
              class: "set-select",
              "aria-label": "Dictation language",
              disabled: !isVoiceInputSupported(),
              onchange: (e) => {
                setVoiceLangPreference(e.target.value);
                renderSettings();
              },
            },
            VOICE_LANG_OPTIONS.map(([val, label]) =>
              h("option", {
                value: val,
                selected: val === getVoiceLangPreference(),
                text: val === "" ? `${label} (${(typeof navigator !== "undefined" && navigator.language) || "en-US"})` : `${label} (${val})`,
              })
            )
          )
        )
      ),
      setNote(
        isVoiceInputSupported()
          ? "Uses browser SpeechRecognition (on-device on Apple devices; Google Speech on Chrome/Android). Audio is never sent to this add-on or Home Assistant. Dictated text stays in the prompt box until you press Send."
          : "Unavailable in this browser or context — SpeechRecognition requires HTTPS (or localhost) and a supported browser. Your device keyboard's built-in mic still works."
      ),

      setHeader("Appearance"),
      segmented(
        "Appearance",
        [
          { value: "system", name: "System" },
          { value: "light", name: "Light" },
          { value: "dark", name: "Dark" },
        ],
        getThemePreference(),
        (v) => {
          setThemePreference(v);
          renderSettings();
        }
      ),
      setHeader("Theme"),
      setGroup(
        UI_THEMES.map((t) =>
          radioRow(t.label, t.desc, t.id, t.id === getUiThemeId(), () => {
            setUiTheme(t.id);
            renderSettings();
          })
        )
      ),
      setGroup(
        h(
          "div",
          { class: "set-row" },
          labelBlock("Terminal colour scheme", "colorScheme"),
          h(
            "select",
            { class: "set-select", "aria-label": "Terminal colour scheme", onchange: (e) => agyUpdate({ colorScheme: e.target.value }) },
            schemes.map((s) => h("option", { value: s, selected: s === scheme, text: s }))
          )
        )
      ),

      h(
        "div",
        { class: "set-actions" },
        btn("Restart agy", () => {
          showToast("Restarting agy…");
          sendWS({ type: "restart_acp" });
        }, { cls: "danger" }),
        addon.available ? confirmBtn("addon-restart", "Restart add-on", () => settingsAction("addon_restart"), { busy: isBusy("addon_restart") }) : null
      ),
      setNote("Restarting agy stops the running turn and reloads settings.json."),
    ];
  }

  els.btnOpenSettings.addEventListener("click", () => openSettings("index"));
  els.btnSettingsBack.addEventListener("click", settingsGoBack);
  els.btnSettingsDone.addEventListener("click", () => closeSettingsView());

  // Boot
  initSafeArea();
  initTheme();
  syncVoiceButtonVisibility();
  connectWS();
})();
