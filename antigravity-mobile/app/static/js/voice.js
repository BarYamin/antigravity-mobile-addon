/* ==========================================================================
   Antigravity Mobile — Opt-In Voice Input (Dictation + Native Voice Notes)
   Never auto-sends: Dictation writes to the prompt box; Voice Notes attach
   an audio clip (ACP audio block) with inline playback preview before Send.
   ========================================================================== */

(() => {
  "use strict";

  const VOICE_INPUT_KEY = "agy_voice_input";
  const VOICE_LANG_KEY = "agy_voice_lang";
  const VOICE_MODE_KEY = "agy_voice_mode";
  const VOICE_SILENCE_MS = 4000;
  const VOICE_INITIAL_SILENCE_MS = 8000;
  const VOICE_LONG_PRESS_MS = 450;
  const VOICE_NOTE_MAX_SEC = 300;
  const VOICE_NOTE_MAX_BYTES = 10 * 1024 * 1024;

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

  const VOICE_MODE_OPTIONS = [
    ["dictation", "Dictation (speech-to-text)"],
    ["note", "Voice Note (native audio)"],
  ];

  const RECORDER_MIME_CANDIDATES = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
    "audio/ogg",
  ];

  function getSpeechRecognitionCtor() {
    if (typeof window === "undefined" || window.isSecureContext === false) return null;
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function isSpeechDictationSupported() {
    return Boolean(getSpeechRecognitionCtor());
  }

  function isVoiceNoteSupported() {
    if (typeof window === "undefined" || window.isSecureContext === false) return false;
    if (typeof MediaRecorder === "undefined") return false;
    return Boolean(
      typeof navigator !== "undefined" &&
        navigator.mediaDevices &&
        typeof navigator.mediaDevices.getUserMedia === "function"
    );
  }

  function isVoiceInputSupported() {
    return isSpeechDictationSupported() || isVoiceNoteSupported();
  }

  function getVoiceInputEnabled() {
    try {
      return localStorage.getItem(VOICE_INPUT_KEY) === "1";
    } catch (_) {
      return false;
    }
  }

  function getVoiceLangPreference() {
    try {
      return String(localStorage.getItem(VOICE_LANG_KEY) || "").trim();
    } catch (_) {
      return "";
    }
  }

  function getVoiceModePreference() {
    try {
      const v = String(localStorage.getItem(VOICE_MODE_KEY) || "").trim().toLowerCase();
      return v === "note" || v === "dictation" ? v : "";
    } catch (_) {
      return "";
    }
  }

  function getEffectiveVoiceMode() {
    const pref = getVoiceModePreference();
    const canSpeech = isSpeechDictationSupported();
    const canNote = isVoiceNoteSupported();
    if (pref === "note" && canNote) return "note";
    if (pref === "dictation" && canSpeech) return "dictation";
    if (canSpeech) return "dictation";
    if (canNote) return "note";
    return pref || "dictation";
  }

  function getEffectiveVoiceLang() {
    return getVoiceLangPreference() || (typeof navigator !== "undefined" && navigator.language) || "en-US";
  }

  function shortVoiceLangCode(lang) {
    const base = String(lang || "en").split(/[-_]/)[0].trim();
    return (base || "EN").slice(0, 3).toUpperCase();
  }

  function pickRecorderMimeType() {
    if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
      return "";
    }
    for (const mime of RECORDER_MIME_CANDIDATES) {
      try {
        if (MediaRecorder.isTypeSupported(mime)) return mime;
      } catch (_) {}
    }
    return "";
  }

  function normalizeAudioMime(raw) {
    const clean = String(raw || "").split(";")[0].trim().toLowerCase();
    return clean.startsWith("audio/") ? clean : "audio/webm";
  }

  function extForAudioMime(mime) {
    const m = normalizeAudioMime(mime);
    if (m === "audio/mp4" || m === "audio/aac" || m === "audio/x-m4a") return "m4a";
    if (m === "audio/ogg") return "ogg";
    if (m === "audio/wav" || m === "audio/x-wav") return "wav";
    if (m === "audio/mpeg") return "mp3";
    return "webm";
  }

  function formatRecordingTime(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    return `${mins}:${String(rem).padStart(2, "0")}`;
  }

  function joinVoiceTranscript(base, spoken) {
    const cleanSpoken = String(spoken || "").trim();
    if (!cleanSpoken) return base;
    if (!base) return cleanSpoken;
    return /\s$/.test(base) ? base + cleanSpoken : `${base} ${cleanSpoken}`;
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => {
        const result = String(reader.result || "");
        const commaIdx = result.indexOf(",");
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.readAsDataURL(blob);
    });
  }

  function createVoiceController({
    els,
    onUpdateRunningUI,
    onAttachAudio,
    showToast,
    autoResizeInput,
    updateSendEnabled,
  }) {
    const voiceState = {
      listening: false,
      recording: false,
      recognition: null,
      recorder: null,
      stream: null,
      chunks: [],
      recStartMs: 0,
      recTimer: null,
      recDiscard: false,
      silenceTimer: null,
      baseText: "",
      langMenuOpen: false,
      longPressTimer: null,
      longPressTriggered: false,
      pressStartX: 0,
      pressStartY: 0,
    };

    function isActive() {
      return Boolean(voiceState.listening || voiceState.recording);
    }

    function clearLongPressTimer() {
      if (voiceState.longPressTimer) {
        clearTimeout(voiceState.longPressTimer);
        voiceState.longPressTimer = null;
      }
    }

    function clearRecordingTimer() {
      if (voiceState.recTimer) {
        clearInterval(voiceState.recTimer);
        voiceState.recTimer = null;
      }
    }

    function stopMediaStream(stream) {
      if (!stream || typeof stream.getTracks !== "function") return;
      try {
        stream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch (_) {}
        });
      } catch (_) {}
    }

    function closeLangPopover() {
      if (!voiceState.langMenuOpen) return;
      voiceState.langMenuOpen = false;
      if (els.voiceLangPopover) {
        els.voiceLangPopover.classList.add("hidden");
      }
      if (els.btnMic) {
        els.btnMic.setAttribute("aria-expanded", "false");
      }
    }

    function renderLangPopover() {
      if (!els.voiceLangPopover) return;
      const currentMode = getEffectiveVoiceMode();
      const canSpeech = isSpeechDictationSupported();
      const canNote = isVoiceNoteSupported();
      const currentPref = getVoiceLangPreference();
      const browserLang = (typeof navigator !== "undefined" && navigator.language) || "en-US";
      const frag = document.createDocumentFragment();

      const modeHdr = document.createElement("div");
      modeHdr.className = "voice-lang-popover-hdr";
      modeHdr.textContent = "Voice mode";
      frag.appendChild(modeHdr);

      VOICE_MODE_OPTIONS.forEach(([modeId, label]) => {
        const supported = modeId === "note" ? canNote : canSpeech;
        const isSelected = currentMode === modeId;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "voice-lang-opt" + (isSelected ? " active" : "");
        btn.disabled = !supported;
        btn.setAttribute("role", "option");
        btn.setAttribute("aria-selected", isSelected ? "true" : "false");

        const nameSpan = document.createElement("span");
        nameSpan.className = "voice-lang-opt-label";
        nameSpan.textContent = label;

        const codeSpan = document.createElement("span");
        codeSpan.className = "voice-lang-opt-code";
        codeSpan.textContent = supported ? (modeId === "note" ? "audio" : "text") : "unavailable";

        const checkSpan = document.createElement("span");
        checkSpan.className = "voice-lang-opt-check";
        checkSpan.textContent = isSelected ? "✓" : "";

        btn.append(nameSpan, codeSpan, checkSpan);
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          if (!supported) return;
          setVoiceModePreference(modeId);
          closeLangPopover();
          if (isActive()) {
            stopVoiceInput({ reason: "mode_change" });
          }
          showToast(
            modeId === "note"
              ? "Voice mode: Voice Note — tap mic to record audio"
              : "Voice mode: Dictation — tap mic to dictate text"
          );
        });
        frag.appendChild(btn);
      });

      if (canSpeech) {
        const divider = document.createElement("div");
        divider.className = "voice-mode-divider";
        frag.appendChild(divider);

        const hdr = document.createElement("div");
        hdr.className = "voice-lang-popover-hdr";
        hdr.textContent = "Dictation language";
        frag.appendChild(hdr);

        VOICE_LANG_OPTIONS.forEach(([code, label]) => {
          const isSelected = currentPref === code;
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "voice-lang-opt" + (isSelected ? " active" : "");
          btn.setAttribute("role", "option");
          btn.setAttribute("aria-selected", isSelected ? "true" : "false");

          const nameSpan = document.createElement("span");
          nameSpan.className = "voice-lang-opt-label";
          nameSpan.textContent = label;

          const codeSpan = document.createElement("span");
          codeSpan.className = "voice-lang-opt-code";
          codeSpan.textContent = code || browserLang;

          const checkSpan = document.createElement("span");
          checkSpan.className = "voice-lang-opt-check";
          checkSpan.textContent = isSelected ? "✓" : "";

          btn.append(nameSpan, codeSpan, checkSpan);
          btn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            setVoiceLangPreference(code);
            closeLangPopover();
            if (voiceState.listening) {
              stopVoiceInput({ reason: "lang_change" });
              showToast(`Language: ${label} — tap mic to dictate`);
            } else {
              showToast(`Voice language: ${label}`);
            }
          });
          frag.appendChild(btn);
        });
      }

      els.voiceLangPopover.innerHTML = "";
      els.voiceLangPopover.appendChild(frag);
    }

    function openLangPopover() {
      if (!els.voiceLangPopover) return;
      renderLangPopover();
      voiceState.langMenuOpen = true;
      els.voiceLangPopover.classList.remove("hidden");
      if (els.btnMic) {
        els.btnMic.setAttribute("aria-expanded", "true");
      }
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

    function updateVoiceButtonUI() {
      if (!els.btnMic) return;
      const mode = getEffectiveVoiceMode();
      const active = isActive();
      const recording = voiceState.recording;
      const lang = getEffectiveVoiceLang();
      const badgeText = mode === "note" ? "REC" : shortVoiceLangCode(lang);

      els.btnMic.classList.toggle("listening", active);
      els.btnMic.classList.toggle("recording-note", recording);
      els.btnMic.setAttribute("aria-pressed", active ? "true" : "false");
      if (mode === "note") {
        els.btnMic.setAttribute(
          "aria-label",
          recording
            ? "Stop and attach voice note"
            : "Record voice note. Hold to switch voice mode."
        );
        els.btnMic.title = recording
          ? "Tap to finish and attach voice note"
          : "Record voice note (native audio) — hold or right-click to switch mode";
      } else {
        els.btnMic.setAttribute(
          "aria-label",
          active ? `Stop voice dictation (${lang})` : `Voice dictation (${lang}). Hold to change mode or language.`
        );
        els.btnMic.title = active
          ? `Tap to pause dictation (${lang})`
          : `Voice dictation (${lang}) — hold or right-click to change mode or language`;
      }

      if (els.micLangBadge) {
        els.micLangBadge.textContent = badgeText;
      }
      const composer = els.btnMic.closest(".composer");
      if (composer) composer.classList.toggle("listening", active);
      if (els.voiceStatusBar) {
        els.voiceStatusBar.classList.toggle("hidden", !active);
      }
      if (els.voiceStatusLabel) {
        els.voiceStatusLabel.textContent = recording ? "Recording voice note" : "Listening";
      }
      if (els.voiceStatusLang) {
        if (recording) {
          const elapsed = Math.max(0, Math.floor((Date.now() - voiceState.recStartMs) / 1000));
          els.voiceStatusLang.textContent = formatRecordingTime(elapsed);
        } else {
          els.voiceStatusLang.textContent = lang;
        }
      }
      if (els.btnVoiceCancel) {
        els.btnVoiceCancel.classList.toggle("hidden", !recording);
      }
      if (els.btnVoicePause) {
        els.btnVoicePause.textContent = recording ? "Attach" : "Pause";
      }
      if (voiceState.langMenuOpen) {
        renderLangPopover();
      }
      if (typeof onUpdateRunningUI === "function") onUpdateRunningUI();
    }

    function syncVoiceButtonVisibility() {
      if (!els.btnMic) return;
      const show = getVoiceInputEnabled() && isVoiceInputSupported();
      els.btnMic.classList.toggle("hidden", !show);
      if (!show) closeLangPopover();
      updateVoiceButtonUI();
    }

    function setVoiceInputEnabled(enabled) {
      const on = Boolean(enabled);
      try {
        if (on) localStorage.setItem(VOICE_INPUT_KEY, "1");
        else localStorage.removeItem(VOICE_INPUT_KEY);
      } catch (_) {}
      if (!on && isActive()) {
        stopVoiceInput({ reason: "disabled", attach: false });
      }
      syncVoiceButtonVisibility();
    }

    function setVoiceLangPreference(lang) {
      const clean = String(lang || "").trim();
      try {
        if (clean) localStorage.setItem(VOICE_LANG_KEY, clean);
        else localStorage.removeItem(VOICE_LANG_KEY);
      } catch (_) {}
      updateVoiceButtonUI();
    }

    function setVoiceModePreference(mode) {
      const clean = String(mode || "").trim().toLowerCase();
      try {
        if (clean === "note" || clean === "dictation") localStorage.setItem(VOICE_MODE_KEY, clean);
        else localStorage.removeItem(VOICE_MODE_KEY);
      } catch (_) {}
      updateVoiceButtonUI();
    }

    function stopVoiceNote({ attach = true, reason = "manual" } = {}) {
      clearRecordingTimer();
      const rec = voiceState.recorder;
      const stream = voiceState.stream;
      voiceState.recDiscard = !attach;
      voiceState.recording = false;
      voiceState.recorder = null;
      voiceState.stream = null;
      updateVoiceButtonUI();

      if (rec && rec.state !== "inactive") {
        try {
          rec.stop();
        } catch (_) {
          stopMediaStream(stream);
        }
      } else {
        stopMediaStream(stream);
      }
      if (!attach && reason === "cancel") {
        showToast("Voice note discarded");
      }
    }

    async function startVoiceNote() {
      if (!isVoiceNoteSupported()) {
        showToast("Voice notes require HTTPS and microphone support");
        return;
      }
      if (voiceState.recording) {
        stopVoiceNote({ attach: true, reason: "manual" });
        return;
      }

      let stream = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (err) {
        const name = (err && err.name) || "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          showToast("Microphone blocked — allow mic access over HTTPS");
        } else if (name === "NotFoundError") {
          showToast("No microphone available");
        } else {
          showToast("Could not access microphone");
        }
        return;
      }

      const preferredMime = pickRecorderMimeType();
      let rec;
      try {
        rec = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime })
          : new MediaRecorder(stream);
      } catch (_) {
        try {
          rec = new MediaRecorder(stream);
        } catch (_) {
          stopMediaStream(stream);
          showToast("Could not start audio recorder");
          return;
        }
      }

      voiceState.stream = stream;
      voiceState.recorder = rec;
      voiceState.chunks = [];
      voiceState.recDiscard = false;
      voiceState.recStartMs = Date.now();
      voiceState.recording = true;
      updateVoiceButtonUI();

      clearRecordingTimer();
      voiceState.recTimer = setInterval(() => {
        if (!voiceState.recording) {
          clearRecordingTimer();
          return;
        }
        const elapsed = Math.floor((Date.now() - voiceState.recStartMs) / 1000);
        if (els.voiceStatusLang) {
          els.voiceStatusLang.textContent = formatRecordingTime(elapsed);
        }
        if (elapsed >= VOICE_NOTE_MAX_SEC) {
          showToast("Voice note reached 5 min limit — attaching");
          stopVoiceNote({ attach: true, reason: "max_duration" });
        }
      }, 500);

      rec.ondataavailable = (ev) => {
        if (ev && ev.data && ev.data.size > 0) {
          voiceState.chunks.push(ev.data);
        }
      };

      rec.onerror = () => {
        stopMediaStream(stream);
        if (voiceState.recording) {
          clearRecordingTimer();
          voiceState.recording = false;
          voiceState.recorder = null;
          voiceState.stream = null;
          updateVoiceButtonUI();
        }
        showToast("Voice recording failed");
      };

      rec.onstop = async () => {
        stopMediaStream(stream);
        const chunks = voiceState.chunks.slice();
        const discard = voiceState.recDiscard;
        const durationSec = Math.max(1, Math.round((Date.now() - voiceState.recStartMs) / 1000));
        voiceState.chunks = [];
        if (discard || !chunks.length) return;

        const rawMime = rec.mimeType || preferredMime || (chunks[0] && chunks[0].type) || "audio/webm";
        const mimeType = normalizeAudioMime(rawMime);
        const blob = new Blob(chunks, { type: mimeType });
        if (!blob.size) return;
        if (blob.size > VOICE_NOTE_MAX_BYTES) {
          showToast("Voice note exceeds 10 MB limit");
          return;
        }
        try {
          const base64 = await blobToBase64(blob);
          const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, "");
          const ext = extForAudioMime(mimeType);
          const blobUrl =
            typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
              ? URL.createObjectURL(blob)
              : "";
          if (typeof onAttachAudio === "function") {
            onAttachAudio({
              kind: "audio",
              name: `voice-note-${stamp}.${ext}`,
              size: blob.size,
              mimeType,
              base64,
              durationSec,
              blobUrl,
              isVoiceNote: true,
            });
          }
        } catch (_) {
          showToast("Could not encode voice note");
        }
      };

      try {
        rec.start(250);
      } catch (_) {
        stopVoiceNote({ attach: false, reason: "error" });
        showToast("Could not start voice note");
      }
    }

    function stopVoiceInput({ reason = "manual", attach = true } = {}) {
      if (voiceState.recording) {
        const shouldAttach = attach && reason !== "cancel" && reason !== "hidden" && reason !== "disabled" && reason !== "send";
        stopVoiceNote({ attach: shouldAttach, reason });
        return;
      }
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
      if (getEffectiveVoiceMode() === "note") {
        void startVoiceNote();
        return;
      }
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        if (isVoiceNoteSupported()) {
          void startVoiceNote();
          return;
        }
        showToast("Voice input requires HTTPS and a supported browser");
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
      els.btnMic.addEventListener("pointerdown", (ev) => {
        if (ev.button && ev.button !== 0) return;
        clearLongPressTimer();
        voiceState.longPressTriggered = false;
        voiceState.pressStartX = ev.clientX || 0;
        voiceState.pressStartY = ev.clientY || 0;
        voiceState.longPressTimer = setTimeout(() => {
          voiceState.longPressTimer = null;
          voiceState.longPressTriggered = true;
          try {
            if (navigator.vibrate) navigator.vibrate(12);
          } catch (_) {}
          openLangPopover();
        }, VOICE_LONG_PRESS_MS);
      });
      els.btnMic.addEventListener("pointermove", (ev) => {
        if (!voiceState.longPressTimer) return;
        const dx = (ev.clientX || 0) - voiceState.pressStartX;
        const dy = (ev.clientY || 0) - voiceState.pressStartY;
        if (Math.hypot(dx, dy) > 12) {
          clearLongPressTimer();
        }
      });
      ["pointerup", "pointercancel", "pointerleave"].forEach((evtName) => {
        els.btnMic.addEventListener(evtName, clearLongPressTimer);
      });
      els.btnMic.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        clearLongPressTimer();
        if (!voiceState.langMenuOpen) openLangPopover();
      });
      els.btnMic.addEventListener("click", () => {
        clearLongPressTimer();
        if (voiceState.longPressTriggered) {
          voiceState.longPressTriggered = false;
          return;
        }
        if (voiceState.langMenuOpen) {
          closeLangPopover();
          return;
        }
        if (isActive()) stopVoiceInput({ reason: "manual", attach: true });
        else startVoiceInput();
      });
    }
    if (els.btnVoicePause) {
      els.btnVoicePause.addEventListener("click", () => {
        if (isActive()) stopVoiceInput({ reason: "manual", attach: true });
      });
    }
    if (els.btnVoiceCancel) {
      els.btnVoiceCancel.addEventListener("click", () => {
        if (voiceState.recording) stopVoiceNote({ attach: false, reason: "cancel" });
        else if (voiceState.listening) stopVoiceInput({ reason: "manual" });
      });
    }
    document.addEventListener("click", (ev) => {
      if (!voiceState.langMenuOpen) return;
      const target = ev.target;
      if (
        (els.voiceLangPopover && els.voiceLangPopover.contains(target)) ||
        (els.btnMic && els.btnMic.contains(target))
      ) {
        return;
      }
      closeLangPopover();
    });
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && voiceState.langMenuOpen) {
        closeLangPopover();
      }
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        clearLongPressTimer();
        closeLangPopover();
        if (isActive()) {
          stopVoiceInput({ reason: "hidden", attach: false });
        }
      }
    });

    return {
      isListening: isActive,
      isRecording: () => voiceState.recording,
      setEnabled: setVoiceInputEnabled,
      setLang: setVoiceLangPreference,
      setMode: setVoiceModePreference,
      syncButtonVisibility: syncVoiceButtonVisibility,
      updateButtonUI: updateVoiceButtonUI,
      start: startVoiceInput,
      stop: stopVoiceInput,
    };
  }

  window.AgVoice = {
    VOICE_INPUT_KEY,
    VOICE_LANG_KEY,
    VOICE_MODE_KEY,
    VOICE_SILENCE_MS,
    VOICE_LANG_OPTIONS,
    VOICE_MODE_OPTIONS,
    isSpeechDictationSupported,
    isVoiceNoteSupported,
    isVoiceInputSupported,
    getVoiceInputEnabled,
    getVoiceLangPreference,
    getVoiceModePreference,
    getEffectiveVoiceMode,
    getEffectiveVoiceLang,
    pickRecorderMimeType,
    normalizeAudioMime,
    extForAudioMime,
    formatRecordingTime,
    createVoiceController,
  };
})();
