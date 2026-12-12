#!/usr/bin/with-contenv bashio
# ==============================================================================
# Home Assistant Add-on: Antigravity Mobile
# Configures persistent /data storage, installs/updates `agy`, and sets up
# the Home Assistant smart-home harness in ~/.gemini/config/
# ==============================================================================

bashio::log.info "Initializing Antigravity Mobile for Home Assistant..."

# 1. Persistent storage on /data
mkdir -p /data/.gemini/config
mkdir -p /data/.gemini/antigravity-cli
mkdir -p /data/.local/bin
mkdir -p /data/backups
mkdir -p /root/.local

if [ ! -L /root/.gemini ]; then
    rm -rf /root/.gemini
    ln -s /data/.gemini /root/.gemini
fi

if [ ! -L /root/.local/bin ]; then
    if [ -d /root/.local/bin ]; then
        cp -rn /root/.local/bin/* /data/.local/bin/ 2>/dev/null || true
        rm -rf /root/.local/bin
    fi
    ln -s /data/.local/bin /root/.local/bin
fi

# Disable nested `sbox` terminal sandbox inside the HA Docker container
# (HA OS AppArmor/seccomp blocks nested user namespaces and causes socket resets)
python3 - <<'PY' || true
import json
from pathlib import Path

cfg_path = Path("/data/.gemini/antigravity-cli/settings.json")
data = {}
if cfg_path.exists():
    try:
        loaded = json.loads(cfg_path.read_text(encoding="utf-8"))
        if isinstance(loaded, dict):
            data = loaded
    except Exception:
        data = {}
if data.get("enableTerminalSandbox") is not False:
    data["enableTerminalSandbox"] = False
    cfg_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
PY

# 2. Install or update Antigravity CLI (`agy`) safely
install_agy_safely() {
    local installer
    installer=$(mktemp /tmp/agy-install.XXXXXX.sh)
    if curl -fsSL --connect-timeout 10 https://antigravity.google/cli/install.sh -o "${installer}" \
        && timeout 60 bash "${installer}" </dev/null >/dev/null 2>&1; then
        rm -f "${installer}"
        return 0
    fi
    rm -f "${installer}"
    return 1
}

AGY_AUTO_UPDATE=$(bashio::config 'agy_auto_update')
if [ ! -x "/root/.local/bin/agy" ] && ! command -v agy >/dev/null 2>&1; then
    bashio::log.info "Installing Google Antigravity CLI (agy)..."
    if install_agy_safely; then
        bashio::log.info "Antigravity CLI installed successfully."
    else
        bashio::log.warning "Could not download Antigravity CLI at startup. Open the Terminal tab to install manually."
    fi
elif [ "${AGY_AUTO_UPDATE}" = "true" ]; then
    bashio::log.info "Checking for Antigravity CLI updates in background..."
    (install_agy_safely || true) </dev/null >/dev/null 2>&1 &
fi

# 3. Install Home Assistant Harness into ~/.gemini/config/
mkdir -p /root/.gemini/config/rules /root/.gemini/config/skills /root/.gemini/config/hooks
cp -rf /opt/ha-agy-harness/GEMINI.md /root/.gemini/config/GEMINI.md
cp -rf /opt/ha-agy-harness/rules/* /root/.gemini/config/rules/
cp -rf /opt/ha-agy-harness/skills/* /root/.gemini/config/skills/
cp -rf /opt/ha-agy-harness/hooks/* /root/.gemini/config/hooks/
chmod +x /root/.gemini/config/hooks/*.sh

ENABLE_HOOKS=$(bashio::config 'enable_safety_hooks')
if [ "${ENABLE_HOOKS}" = "true" ]; then
    cp -f /opt/ha-agy-harness/hooks.json /root/.gemini/config/hooks.json
    bashio::log.info "Home Assistant safety & validation hooks enabled."
else
    rm -f /root/.gemini/config/hooks.json
    bashio::log.info "Home Assistant safety hooks disabled."
fi

# 4. Environment configuration shared by web ACP server & fallback terminal
GEMINI_API_KEY_VAL=$(bashio::config 'gemini_api_key')
AUTO_BACKUP_VAL=$(bashio::config 'auto_backup_before_edit')
EXEC_MODE_VAL=$(bashio::config 'execution_mode')
ALLOW_TURBO_VAL=$(bashio::config 'allow_turbo_mode')
WORK_DIR_VAL=$(bashio::config 'working_directory')
TERMINAL_TAB_VAL=$(bashio::config 'enable_terminal_tab')

if [ -d "/homeassistant" ]; then
    if [ ! -e "/config" ]; then
        ln -s /homeassistant /config 2>/dev/null || true
    elif [ -d "/config" ] && [ ! -f "/config/configuration.yaml" ]; then
        rmdir /config 2>/dev/null && ln -s /homeassistant /config 2>/dev/null || true
    fi
    if [ "${WORK_DIR_VAL}" = "/config" ] && [ ! -f "/config/configuration.yaml" ]; then
        WORK_DIR_VAL="/homeassistant"
    fi
fi

cat <<EOF > /etc/profile.d/antigravity-ha.sh
export PATH="/root/.local/bin:/usr/local/bin:\${PATH}"
export SUPERVISOR_TOKEN="${SUPERVISOR_TOKEN:-}"
export HASSIO_TOKEN="${SUPERVISOR_TOKEN:-}"
export HA_AUTO_BACKUP="${AUTO_BACKUP_VAL}"
export AGY_DEFAULT_MODE="${EXEC_MODE_VAL}"
export AGY_ALLOW_TURBO="${ALLOW_TURBO_VAL:-false}"
export AGY_WORK_DIR="${WORK_DIR_VAL}"
export AGY_ENABLE_TERMINAL="${TERMINAL_TAB_VAL}"
EOF

if [ -n "${GEMINI_API_KEY_VAL}" ] && [ "${GEMINI_API_KEY_VAL}" != "null" ]; then
    echo "export GEMINI_API_KEY=\"${GEMINI_API_KEY_VAL}\"" >> /etc/profile.d/antigravity-ha.sh
    bashio::log.info "Configured GEMINI_API_KEY from add-on settings."
else
    bashio::log.info "Using interactive Google OAuth credentials stored in /data/.gemini."
fi

chmod +x /etc/profile.d/antigravity-ha.sh
bashio::log.info "Antigravity Mobile initialization complete."
