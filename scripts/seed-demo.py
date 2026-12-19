#!/usr/bin/env python3
"""Seed a clean demo run through the live Fleet IDE API (for the render check and manual review)."""
import json, os, sys, tempfile, time, urllib.request

BASE = os.environ.get("FLEET_IDE_BASE", "http://127.0.0.1:4780").rstrip("/")
FOLDER = os.environ.get("FLEET_IDE_DEMO", os.path.join(tempfile.gettempdir(), "fleet-ide-e2e", "demo"))
CHECK = "node -e \"const s=require('fs').readFileSync('hello.txt','utf8').trim(); if(s!=='pong') process.exit(1)\""
PROMPT = "Create hello.txt containing exactly pong, then run the shell command " + CHECK + " to prove it, and reply done."

def call(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method, headers={"content-type": "application/json"} if data else {})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode())

def main():
    os.makedirs(FOLDER, exist_ok=True)
    with open(os.path.join(FOLDER, "README.md"), "w") as f:
        f.write("# Demo project\nFleet IDE end-to-end run.\n")
    hello = os.path.join(FOLDER, "hello.txt")
    if os.path.exists(hello):
        os.remove(hello)
    res = call("POST", "/api/projects", {"path": FOLDER})
    project = res["project"]
    ses = call("POST", "/api/sessions", {"projectId": project["id"]})
    sid = ses["session"]["id"]
    print("session", sid, "fx", ses["session"].get("fxSessionId"))
    call("POST", f"/api/sessions/{sid}/prompt", {"text": PROMPT})
    resolved = set()
    deadline = time.time() + 300
    while time.time() < deadline:
        ev = call("GET", f"/api/sessions/{sid}")["events"]
        for e in ev:
            if e["type"] == "permission.resolved":
                resolved.add(e["data"].get("requestId"))
        pending = None
        for e in ev:
            if e["type"] == "permission.request" and e["data"].get("requestId") not in resolved:
                pending = e["data"]
        if pending:
            opts = pending.get("options", [])
            pick = next((o for o in opts if o.get("kind") == "allow_once"), opts[0] if opts else None)
            call("POST", f"/api/sessions/{sid}/permission", {"requestId": pending["requestId"], "optionId": pick["optionId"] if pick else None})
            resolved.add(pending["requestId"])
            print("approved", pending.get("tool", {}).get("name"), pick.get("kind") if pick else None)
            time.sleep(0.3)
            continue
        if any(e["type"] == "gate" for e in ev) and any(e["type"] == "turn.ended" for e in ev):
            gate = [e for e in ev if e["type"] == "gate"][-1]["data"]["result"]
            print("gate", gate["verdict"], "source", gate["source"], "checks", len(gate["checks"]), "edits", len(gate["edits"]))
            break
        time.sleep(0.6)
    else:
        print("timeout waiting for the run", file=sys.stderr)
        sys.exit(1)
    call("POST", f"/api/sessions/{sid}/close", {})
    print(json.dumps({"projectId": project["id"], "sessionId": sid}))

if __name__ == "__main__":
    main()
