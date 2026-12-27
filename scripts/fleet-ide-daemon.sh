#!/usr/bin/env bash
# Daemon lifecycle helpers sourced by bin/fleet-ide (persistent systemd unit, systemd-run, or nohup).

health_up() { curl -fsS --max-time 2 "${URL}api/health" >/dev/null 2>&1; }

pid_file_pid() {
  [ -f "${PID_FILE}" ] || return 1
  local raw
  raw="$(tr -d '[:space:]' < "${PID_FILE}" 2>/dev/null || true)"
  [[ "${raw}" =~ ^[0-9]+$ ]] || return 1
  printf '%s' "${raw}"
}

# True only when the pid is alive and its command line (and, when readable, its port env)
# match this checkout's daemon. A reused pid or a stranger is never signalled.
process_is_our_daemon() {
  local pid="$1"
  kill -0 "${pid}" 2>/dev/null || return 1
  local cmdline
  cmdline="$(tr '\0' ' ' < "/proc/${pid}/cmdline" 2>/dev/null || true)"
  [[ "${cmdline}" == *"${HERE}/server/src/main.ts"* ]] || return 1
  if [ -r "/proc/${pid}/environ" ]; then
    local envs
    envs="$(tr '\0' '\n' < "/proc/${pid}/environ" 2>/dev/null || true)"
    case $'\n'"${envs}"$'\n' in
      *$'\n'"FLEET_IDE_PORT=${PORT}"$'\n'*) ;;
      *) return 1 ;;
    esac
  fi
  return 0
}

systemd_unit_active() {
  command -v systemctl >/dev/null 2>&1 && systemctl --user is-active --quiet "${NAME}" >/dev/null 2>&1
}

systemd_unit_installed() {
  [ "${NAME}" = "fleet-ide" ] || return 1
  [ -z "${FLEET_IDE_DATA:-}" ] && [ -z "${FLEET_IDE_WEB:-}" ] && [ -z "${FLEET_IDE_FX:-}" ] || return 1
  command -v systemctl >/dev/null 2>&1 || return 1
  [ -f "${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/${NAME}.service" ]
}

ensure_server() {
  health_up && return 0
  if [ -z "${NODE}" ]; then echo "fleet-ide: node was not found on PATH" >&2; return 1; fi
  local node_version
  node_version="$("${NODE}" --version 2>/dev/null || echo "")"
  if [[ "${node_version}" =~ ^v([0-9]+)\. ]] && [ "${BASH_REMATCH[1]}" -lt 26 ]; then
    echo "fleet-ide: Node >= 26 is required (found ${node_version})" >&2; return 1
  fi
  if [ ! -f "${FLEET_IDE_WEB:-${HERE}/web/dist}/index.html" ]; then
    echo "fleet-ide: web/dist is missing — the daemon will serve build instructions; run 'npm run build' in ${HERE} for the full UI" >&2
  fi
  mkdir -p "${STATE_DIR}" "${CACHE_DIR}"
  rm -f "${PID_FILE}"
  local vars=("FLEET_IDE_PORT=${PORT}" "NODE_COMPILE_CACHE=${CACHE_DIR}") var
  for var in FLEET_IDE_DATA FLEET_IDE_WEB FLEET_IDE_FX; do [ -z "${!var:-}" ] || vars+=("${var}=${!var}"); done
  local mode="nohup"
  if systemd_unit_installed; then
    if systemctl --user start "${NAME}.service" >/dev/null 2>&1; then mode="systemd-unit"
    else echo "fleet-ide: persistent systemd unit failed to start; falling back" >&2; fi
  fi
  if [ "${mode}" = "nohup" ] && command -v systemd-run >/dev/null 2>&1; then
    local set=(--setenv="HOME=${HOME}" --setenv="PATH=${PATH}")
    for var in "${vars[@]}"; do set+=(--setenv="${var}"); done
    if systemd-run --user --unit="${NAME}" --collect --property=Restart=on-failure "${set[@]}" \
      "${NODE}" "${NODE_FLAGS[@]}" "${HERE}/server/src/main.ts" >/dev/null 2>&1; then mode="systemd"
    else echo "fleet-ide: systemd-run failed; falling back to nohup" >&2; fi
  fi
  if [ "${mode}" = "nohup" ]; then
    env "${vars[@]}" nohup "${NODE}" "${NODE_FLAGS[@]}" "${HERE}/server/src/main.ts" >>"${LOG}" 2>&1 &
    printf '%s\n' "$!" > "${PID_FILE}"
  fi
  local _i
  for _i in $(seq 1 100); do health_up && return 0; sleep 0.05; done
  echo "fleet-ide: server did not come up on ${URL}" >&2; return 1
}

stop_daemon() {
  local pid=""
  if [ -f "${PID_FILE}" ]; then
    if pid="$(pid_file_pid)"; then
      if process_is_our_daemon "${pid}"; then
        kill -TERM "${pid}" 2>/dev/null || true
        local ticks=$(( (STOP_TIMEOUT > 0 ? STOP_TIMEOUT : 5) * 10 ))
        local _i
        for ((_i = 0; _i < ticks; _i++)); do
          kill -0 "${pid}" 2>/dev/null || break
          sleep 0.1
        done
        if kill -0 "${pid}" 2>/dev/null; then
          kill -KILL "${pid}" 2>/dev/null || true
          for ((_i = 0; _i < 20; _i++)); do
            kill -0 "${pid}" 2>/dev/null || break
            sleep 0.05
          done
        fi
      elif kill -0 "${pid}" 2>/dev/null; then
        echo "fleet-ide: pid file points to a process that is not the Fleet daemon (pid ${pid}); refusing to signal it" >&2
      fi
    fi
    rm -f "${PID_FILE}"
  fi
  if command -v systemctl >/dev/null 2>&1; then
    systemctl --user stop "${NAME}" >/dev/null 2>&1 || true
  fi
  if health_up; then
    echo "fleet-ide: daemon is still running on ${URL}" >&2
    exit 1
  fi
  echo "fleet-ide daemon stopped"
}

status_daemon() {
  local out
  if ! out="$(curl -fsS --max-time 5 "${URL}api/health")"; then
    echo "fleet-ide: daemon is not answering on ${URL}" >&2
    return 1
  fi
  printf '%s\n' "${out}"
  local pid=""
  if pid="$(pid_file_pid)" && process_is_our_daemon "${pid}"; then
    echo "fleet-ide: mode nohup (pid ${pid})"
  elif systemd_unit_active; then
    if systemd_unit_installed; then
      echo "fleet-ide: mode systemd (unit ${NAME}.service, persistent)"
    else
      echo "fleet-ide: mode systemd (unit ${NAME})"
    fi
  else
    echo "fleet-ide: mode unknown (started outside fleet-ide)"
  fi
}
