#!/usr/bin/env python3
"""Safari Q3 matrix adapter; no browser, server or HTTP on import."""
import argparse
import base64
import hashlib
import importlib.util
import json
import math
import os
from pathlib import Path
import plistlib
import re
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlencode, urlsplit

import bounded_session as b
import trusted_service as t

ROOT = Path(__file__).resolve().parents[2]
CODE = "3213067b88e5f8474eb71a9580cb00d45c48a22d"
MAIN = "39b64f04c4273e44fc9a667b04c063a3e42f7cb6"
VIEWS = ((1280, 720), (390, 844))
WORK_SECONDS, TOTAL_SECONDS = 600, 660
BOOT_HOOK = """<script>
window.__Q3_INPUTS=[];window.__Q3_ERRORS=[];window.__SAFARI_INPUT_EVENTS=[];window.__SAFARI_EVENT_SEQ=0;window.__SAFARI_CALIBRATING=false;
for(const n of ['click','pointerdown','pointerup','pointermove','keydown','keyup'])
 addEventListener(n,e=>{const v={seq:++__SAFARI_EVENT_SEQ,calibration:__SAFARI_CALIBRATING,type:n,trusted:e.isTrusted,target:e.target?.id||e.target?.tagName||'',tokens:e.composedPath().map(el=>el?.dataset?.safariQaInputToken).filter(Boolean),key:e.key||'',pointer:e.pointerType||'',x:e.clientX??null,y:e.clientY??null,buttons:e.buttons??null,t:performance.now()};if(__SAFARI_INPUT_EVENTS.length>=256)__SAFARI_INPUT_EVENTS.shift();__SAFARI_INPUT_EVENTS.push(v);if(!v.calibration){if(__Q3_INPUTS.length>=256)__Q3_INPUTS.shift();__Q3_INPUTS.push(v)}},true);
addEventListener('error',e=>__Q3_ERRORS.push(String(e.message||e.error||'resource error')));
addEventListener('unhandledrejection',e=>__Q3_ERRORS.push(String(e.reason)));
</script>"""


class GameBlocked(RuntimeError):
    pass


def source_check(root, expected, deadline, expected_main=MAIN):
    if not all(isinstance(s, str) and re.fullmatch(r"[0-9a-f]{40}", s) for s in (expected, expected_main)):
        raise ValueError("expected candidate/main must be full SHA1")
    def git(*args):
        result = b.command(["git", "-C", str(root), *args], deadline=deadline)
        if result["exitCode"] != 0: raise RuntimeError("source git check failed")
        return result["stdout"].strip()
    head = git("rev-parse", "HEAD")
    if head != expected or git("status", "--porcelain"):
        raise RuntimeError("candidate HEAD/clean mismatch")
    cached_main = git("rev-parse", "refs/remotes/origin/main")
    if cached_main != expected_main:
        raise RuntimeError("local origin/main differs from QA1 expected main; no network fetch in runner")
    manifest = json.loads((root/"runtime-manifest.json").read_text())
    paths = ["runtime-manifest.json"]+[entry["path"] for entry in manifest["files"]]
    if len(paths) != 44 or len(set(paths)) != 44:
        raise RuntimeError("unexpected runtime manifest count")
    payload = {}
    for path in paths:
        if path.startswith("/") or ".." in Path(path).parts or (root/path).is_symlink():
            raise RuntimeError("unsafe runtime path")
        data = (root/path).read_bytes()
        blob = hashlib.sha1(b"blob "+str(len(data)).encode()+b"\0"+data).hexdigest()
        if blob != git("rev-parse", CODE+":"+path) or blob != git("rev-parse", head+":"+path) or blob != git("rev-parse", expected_main+":"+path):
            raise RuntimeError("runtime byte drift: "+path)
        payload["/"+path] = data
    info = json.loads(payload["/build-info.json"])
    if info.get("version") != "12.6.2" or info.get("source_commit") != "bd791180888d120eb1eadc59cc71d694c938fe6d":
        raise RuntimeError("build-info mismatch")
    return {"head": head, "mainBaseline": expected_main, "cachedOriginMain": cached_main,
            "mainFreshness": "local ref only; QA1 must independently verify remote main before live",
            "code": CODE, "runtimeCount": len(paths),
            "allRuntimeEqual": True, "buildInfo": info,
            "hashes": {path: hashlib.sha256(data).hexdigest() for path, data in payload.items()}}, payload


def wrapper(query):
    params = parse_qs(query, strict_parsing=True)
    size, marker = params.get("size", [""])[0], params.get("marker", [""])[0]
    if size not in ("1280x720", "390x844") or not re.fullmatch(r"[A-Za-z0-9_-]{1,120}", marker):
        raise ValueError("invalid wrapper request")
    width, height = map(int, size.split("x"))
    return (f'<!doctype html><html><head><meta charset="utf-8"><style>'
            f'html,body{{margin:0;padding:0;overflow:hidden;background:#111}}'
            f'iframe{{position:absolute;left:0;top:0;border:0;margin:0;padding:0;width:{width}px;height:{height}px;transform:none}}'
            f'</style></head><body><iframe id="safari-game-frame" name="{marker}" '
            f'title="Isolated Q3 game" src="/index.html"></iframe></body></html>').encode()


class RuntimeServer:
    def __init__(self, payload, report, persist):
        self.payload, self.report, self.persist = payload, report, persist
        self.server = self.thread = None
    def start(self):
        payload, report = self.payload, self.report
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args): pass
            def do_GET(self):
                parsed = urlsplit(self.path)
                try:
                    if parsed.path == "/__safari_view":
                        data, mime = wrapper(parsed.query), "text/html; charset=utf-8"
                    elif parsed.query or parsed.path not in payload:
                        self.send_error(404); return
                    else:
                        data = payload[parsed.path]
                        if parsed.path == "/index.html":
                            # Explicit QA response transform: execute capture before app modules.
                            data = data.replace(b"<head>", b"<head>"+BOOT_HOOK.encode(), 1)
                        mime = ("text/html" if parsed.path.endswith(".html") else
                                "application/javascript" if parsed.path.endswith(".js") else
                                "text/css" if parsed.path.endswith(".css") else
                                "application/json" if parsed.path.endswith(".json") else
                                "image/png" if parsed.path.endswith(".png") else "application/octet-stream")
                    self.send_response(200)
                    self.send_header("Content-Type", mime)
                    self.send_header("Content-Length", str(len(data)))
                    self.send_header("Cache-Control", "no-store")
                    self.end_headers(); self.wfile.write(data)
                except ValueError:
                    self.send_error(400)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": .1}, daemon=True)
        self.thread.start()
        self.origin = "http://127.0.0.1:"+str(self.server.server_port)
        self.report["gameServer"] = {"origin": self.origin, "port": self.server.server_port,
                                      "servedPaths": sorted(payload), "qaOrReportsServed": False,
                                      "qaResponseTransform": {"path": "/index.html", "purpose": "early input/error observation before app modules",
                                        "sourceSHA256": hashlib.sha256(payload["/index.html"]).hexdigest(),
                                        "servedSHA256": hashlib.sha256(payload["/index.html"].replace(b"<head>", b"<head>"+BOOT_HOOK.encode(), 1)).hexdigest(),
                                        "hookSHA256": hashlib.sha256(BOOT_HOOK.encode()).hexdigest()}}
        self.persist()
        return self.origin
    def stop(self, deadline):
        if self.server is None:
            self.report["gameServerCleanup"] = {"verified": True, "notStarted": True}
            self.persist(); return
        if self.server:
            # shutdown may wait for serve_forever; bound the wait in an owned thread.
            stopper = threading.Thread(target=self.server.shutdown, daemon=True)
            stopper.start(); stopper.join(timeout=b.budget(deadline, 2))
            self.server.server_close()
            if stopper.is_alive(): raise TimeoutError("game server shutdown deadline")
            self.thread.join(timeout=b.budget(deadline, 1))
            if self.thread.is_alive(): raise RuntimeError("game server thread still alive")
            audit = b.port_audit(self.server.server_port, deadline)
            clean = (audit["connectEx"] == 61 and audit["bindable"] and audit["listener"]["exitCode"] == 1)
            self.report["gameServerCleanup"] = {"verified": clean, "audit": audit}
            self.persist()
            if not clean: raise GameBlocked("game server port not verified released")


class GameEndpoint(t.TrustedEndpoint):
    """Same trusted identity checks; more commands only for adopted session ID."""
    def allowed_command(self, method, path, payload):
        if super().allowed_command(method, path, payload): return True
        sid, origin = self.report.get("acceptedSessionId"), self.report.get("gameServer", {}).get("origin")
        if not sid or not path.startswith("/session/"+sid+"/"): return False
        rel = path[len("/session/"+sid):]
        if method == "GET" and rel in ("/window/rect", "/screenshot"): return True
        if method == "POST" and rel == "/url":
            url = payload.get("url") if isinstance(payload, dict) else None
            if not isinstance(url, str) or not origin: return False
            parsed, own = urlsplit(url), urlsplit(origin)
            return (parsed.scheme, parsed.netloc) == (own.scheme, own.netloc) and parsed.path == "/__safari_view" and not parsed.fragment
        if method == "POST" and rel in ("/window/rect", "/frame", "/actions", "/element", "/timeouts", "/execute/sync"):
            return True
        return method == "POST" and re.fullmatch(r"/element/[A-Za-z0-9:_-]{1,160}/click", rel) is not None

    def __call__(self, method, path, payload, deadline, soft_at=None):
        result = super().__call__(method, path, payload, deadline, soft_at)
        if path.endswith("/screenshot") and self.report.get("trustedRequests"):
            self.report["trustedRequests"][-1]["response"] = screenshot_summary(result)
            self.persist()
        return result


def screenshot_summary(response):
    data = b.value(response)
    if not isinstance(data, str): return response
    return {"httpStatus": response.get("httpStatus"), "screenshotBase64Bytes": len(data),
            "screenshotBase64SHA256": hashlib.sha256(data.encode()).hexdigest(),
            "note": "PNG saved by adapter; large base64 omitted from JSON progress"}


class GameTransport(b.HTTPTransport):
    def __call__(self, method, path, payload, deadline, soft_at=None):
        result = super().__call__(method, path, payload, deadline, soft_at)
        if path.endswith("/screenshot"):
            record = self.records[-1]
            record.pop("json", None)
            record.update(screenshot_summary(result))
        return result


class SafariDriver:
    def __init__(self, gate, sid, origin, report, persist, deadline):
        self.gate, self.session, self.origin = gate, sid, origin
        self.report, self.persist, self.deadline = report, persist, deadline
        self.width = self.height = None
        self.context, self.document_deadline = "top", None
        self.errors_armed = False
        self.element_selectors = {}
        self.input_token = 0
    def _command(self, path, method="GET", body=None, timeout=8):
        end = min(self.deadline, time.monotonic()+timeout,
                  self.document_deadline if self.document_deadline is not None else float("inf"))
        b.budget(end, timeout)
        result = self.gate(method, "/session/"+self.session+path, body, end)
        if (result.get("httpStatus") != 200 or "error" in result
                or isinstance(b.value(result), dict) and b.value(result).get("error")):
            raise RuntimeError("Safari WebDriver command failed: "+method+" "+path+" "+json.dumps(result)[:1000])
        self.report.setdefault("commandProgress", []).append({"at": b.utc(), "method": method, "path": path})
        self.persist()
        return result.get("json", {})
    def raw(self, path, method="GET", body=None, timeout=8):
        input_command = self.errors_armed and method == "POST" and (path == "/actions" or re.fullmatch(r"/element/[A-Za-z0-9:_-]{1,160}/click", path))
        if not input_command: return self._command(path, method, body, timeout)
        cursor = self._command("/execute/sync", "POST", {"script": "return window.__SAFARI_EVENT_SEQ", "args": []}).get("value")
        if type(cursor) is not int: raise GameBlocked("trusted input monotonic cursor unavailable")
        expected = {"kind": "actions", "body": body}
        if path != "/actions":
            element = path.split("/")[2]
            selector = self.element_selectors.get(element)
            if not selector: raise GameBlocked("element click lacks registered selector")
            self.input_token += 1
            token = "safari-input-"+str(self.input_token)
            geometry = self._command("/execute/sync", "POST", {"script": "const e=document.querySelector(arguments[0]);if(!e)return null;e.dataset.safariQaInputToken=arguments[1];const r=e.getBoundingClientRect();return {selector:arguments[0],token:arguments[1],rect:[r.x,r.y,r.width,r.height]}", "args": [selector, token]}).get("value")
            if not geometry: raise GameBlocked("click target geometry unavailable")
            expected = {"kind": "element-click", "token": token, "geometry": geometry}
        result = self._command(path, method, body, timeout)
        events = self._command("/execute/sync", "POST", {"script": "return window.__SAFARI_INPUT_EVENTS.filter(e=>e.seq>arguments[0])", "args": [cursor]}).get("value")
        evidence = {"at": b.utc(), "cursor": cursor, "expected": expected, "events": events}
        self.report.setdefault("trustedInputSteps", []).append(evidence)
        self.persist()
        verify_input_step(expected, events)
        evidence["verified"] = True
        self.persist()
        return result
    def script(self, source, args=None):
        result = self.raw("/execute/sync", "POST", {"script": source, "args": args or []}).get("value")
        if self.errors_armed:
            errors = self.raw("/execute/sync", "POST", {"script": "return window.__Q3_ERRORS||[]", "args": []}).get("value")
            if errors: raise AssertionError("JavaScript error: "+json.dumps(errors))
        return result
    def cmd(self, path, method="GET", body=None):
        prefix = "/session/"+self.session
        if not path.startswith(prefix): raise ValueError("foreign session path")
        rel = path[len(prefix):]
        if method == "POST" and rel in ("/url", "/refresh"):
            if rel == "/url" and body != {"url": self.origin+"/index.html"}:
                raise ValueError("unexpected game navigation")
            marker = self.script("return window.name")
            if self.errors_armed:
                inputs = self.script("return {events:window.__Q3_INPUTS||[],errors:window.__Q3_ERRORS||[],origin:location.origin,timeOrigin:performance.timeOrigin}")
                self.report.setdefault("documentInputsBeforeNavigation", []).append(inputs)
                self.persist()
            self.navigate(marker)
            return {"value": None}
        return self.raw(rel, method, body)
    def element(self, selector):
        element = self.raw("/element", "POST", {"using": "css selector", "value": selector}).get("value", {}).get("element-6066-11e4-a52e-4f735466cecf")
        if element: self.element_selectors[element] = selector
        return element
    def click(self, selector):
        element = self.element(selector)
        if not element: raise AssertionError("element missing: "+selector)
        return self.raw("/element/"+element+"/click", "POST", {})
    def pointer(self, x, y, click=False):
        actions = [{"type": "pointerMove", "duration": 80, "x": int(x), "y": int(y)}]
        if click: actions += [{"type": "pointerDown", "button": 0}, {"type": "pause", "duration": 90}, {"type": "pointerUp", "button": 0}]
        self.raw("/actions", "POST", {"actions": [{"type": "pointer", "id": "q3-mouse", "parameters": {"pointerType": "mouse"}, "actions": actions}]})
    def key(self, value):
        self.raw("/actions", "POST", {"actions": [{"type": "key", "id": "q3-key", "actions": [{"type": "keyDown", "value": value}, {"type": "keyUp", "value": value}]}]})
    def keys(self, value, count=1):
        for _ in range(count): self.key(value)
    def refresh(self): self.cmd("/session/"+self.session+"/refresh", "POST", {})
    def screenshot(self, path):
        data = self.raw("/screenshot").get("value", "")
        raw = base64.b64decode(data, validate=True)
        if not raw.startswith(b"\x89PNG\r\n\x1a\n"): raise ValueError("screenshot is not PNG")
        path.write_bytes(raw)
    def navigate(self, marker):
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,120}", marker): raise ValueError("unsafe marker")
        self.errors_armed = False
        self.document_deadline = min(self.deadline, time.monotonic()+20)
        self.raw("/frame", "POST", {"id": None})
        self.context = "top"
        url = self.origin+"/__safari_view?"+urlencode({"size": str(self.width)+"x"+str(self.height), "marker": marker})
        self.raw("/url", "POST", {"url": url}, timeout=20)
        frame = self.element("#safari-game-frame")
        if not frame: raise AssertionError("game iframe missing")
        top = self.script("const f=document.querySelector('#safari-game-frame'),r=f.getBoundingClientRect();f.focus();return {origin:location.origin,inner:[innerWidth,innerHeight],rect:[r.x,r.y,r.width,r.height],scroll:[scrollX,scrollY],transform:getComputedStyle(f).transform}")
        if top["origin"] != self.origin or top["rect"] != [0, 0, self.width, self.height] or top["scroll"] != [0, 0] or top["transform"] != "none" or top["inner"][0] < self.width or top["inner"][1] < self.height:
            raise GameBlocked("top/frame viewport geometry mismatch: "+json.dumps(top))
        self.raw("/frame", "POST", {"id": {"element-6066-11e4-a52e-4f735466cecf": frame}})
        self.context = "child"
        self.report.setdefault("documentGeometry", []).append({"marker": marker, "top": top})
    def set_viewport(self, width, height):
        self.width, self.height = width, height
        # Outer window may remain wider for Safari minimums; child must be exact.
        self.document_deadline = None
        self.errors_armed = False
        self.raw("/frame", "POST", {"id": None})
        self.raw("/window/rect", "POST", {"width": max(width+120, 900), "height": height+180, "x": 0, "y": 0})
        marker = "safari-initial-"+str(time.time_ns())
        self.navigate(marker)
        self.verify_document(marker, -1, self.capture_module)
    def verify_document(self, marker, previous_origin, module):
        if self.document_deadline is None: self.document_deadline = min(self.deadline, time.monotonic()+20)
        try:
            strict_wait(self, "document.readyState==='complete' && window.name==="+json.dumps(marker)+" && !!window.__PLUSH_QA__?.renderer", 20)
            strict_wait(self, "__PLUSH_QA__.shaderWarmup.ready || !!__PLUSH_QA__.shaderWarmup.error", 20)
            data = self.script("return {marker:window.name,timeOrigin:performance.timeOrigin,origin:location.origin,inner:[innerWidth,innerHeight],dpr:devicePixelRatio,canvas:[document.querySelector('#world').width,document.querySelector('#world').height]}")
            if data["marker"] != marker or data["timeOrigin"] == previous_origin or data["origin"] != self.origin or data["inner"] != [self.width, self.height] or not math.isfinite(data["dpr"]) or data["dpr"] <= 0 or len(data["canvas"]) != 2 or not all(isinstance(x, (int, float)) and x > 0 for x in data["canvas"]):
                raise GameBlocked("new child document identity/viewport mismatch")
            module.add_capture(self)
            self.errors_armed = True
            self.script("window.__SAFARI_CALIBRATING=true;window.__SAFARI_CAL=[];addEventListener('pointermove',e=>{if(__SAFARI_CAL.length<8)__SAFARI_CAL.push({trusted:e.isTrusted,x:e.clientX,y:e.clientY})},true)")
            try:
                self.pointer(32, 32)
                self.pointer(96, 96)
                calibration = strict_wait(self, "window.__SAFARI_CAL.find(e=>e.trusted && Math.abs(e.x-96)<=2 && Math.abs(e.y-96)<=2)", 2)
            finally:
                self._command("/execute/sync", "POST", {"script": "window.__SAFARI_CALIBRATING=false", "args": []})
            self.report.setdefault("newDocuments", []).append({**data, "trustedCalibration": calibration})
            self.persist()
            return {"marker": marker, "timeOrigin": data["timeOrigin"]}
        finally:
            self.document_deadline = None


def strict_wait(driver, expr, timeout=8):
    deadline = min(driver.deadline, time.monotonic()+timeout,
                   driver.document_deadline if driver.document_deadline is not None else float("inf"))
    while time.monotonic() < deadline:
        old = driver.document_deadline
        driver.document_deadline = deadline
        try: value = driver.script("return ("+expr+");")
        finally: driver.document_deadline = old
        if value: return value
        time.sleep(min(.1, b.budget(deadline, .1)))
    raise TimeoutError("Timed out waiting for: "+expr)


def verify_input_step(expected, events):
    if not isinstance(events, list): raise GameBlocked("trusted input events unavailable")
    trusted = [e for e in events if isinstance(e, dict) and e.get("trusted") is True]
    def has(kind, **fields):
        return any(e.get("type") == kind and all(e.get(key) == value for key, value in fields.items()) for e in trusted)
    if expected["kind"] == "element-click":
        if not any(e.get("type") == "click" and expected["token"] in e.get("tokens", []) for e in trusted):
            raise GameBlocked("element click lacks new trusted target event")
        return
    sources = (expected.get("body") or {}).get("actions", [])
    required = 0
    for source in sources:
        point = None
        for action in source.get("actions", []):
            kind = action.get("type")
            if kind == "pointerMove":
                required += 1
                point = (action["x"], action["y"])
                if not any(e.get("type") == "pointermove" and e.get("pointer") == "mouse" and isinstance(e.get("x"), (int,float)) and isinstance(e.get("y"), (int,float)) and abs(e["x"]-point[0]) <= 2 and abs(e["y"]-point[1]) <= 2 for e in trusted):
                    raise GameBlocked("pointer move lacks trusted projected-coordinate event")
            elif kind in ("pointerDown", "pointerUp"):
                required += 1
                if point is None or not any(e.get("type") == kind.lower() and e.get("pointer") == "mouse" and isinstance(e.get("x"), (int,float)) and isinstance(e.get("y"), (int,float)) and abs(e["x"]-point[0]) <= 2 and abs(e["y"]-point[1]) <= 2 for e in trusted):
                    raise GameBlocked("pointer button lacks trusted coordinate event")
            elif kind in ("keyDown", "keyUp"):
                required += 1
                key = {"\ue011": "Home", "\ue014": "ArrowRight"}.get(action.get("value"), action.get("value"))
                if not has(kind.lower(), key=key): raise GameBlocked("key action lacks matching trusted key event")
    if required == 0: raise GameBlocked("input action has no verified event requirement")


def matrix(driver, report, artifacts, persist, module=None):
    if module is None:
        spec = importlib.util.spec_from_file_location("safari_q3_core", ROOT/"qa/q3-prep4/q3_runner.py")
        module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
    module.set_viewport = lambda wd, w, h: wd.set_viewport(w, h)
    module.js_wait = strict_wait
    # BOOT_HOOK already installed exactly once in this document before app modules.
    def capture(wd):
        wd.script("if(!Array.isArray(window.__Q3_INPUTS)||!Array.isArray(window.__Q3_ERRORS))throw Error('early input/error capture absent')")
    module.add_capture = capture
    driver.capture_module = module
    module.wait_new_document = lambda wd, marker, previous, timeout=20: wd.verify_document(marker, previous, module)
    def checkpoint(wd, folder, name, raw):
        path = folder/(name.replace(" ", "_")+".png")
        wd.screenshot(path)
        raw.setdefault("screenshots", []).append(str(path)); persist()
    module.save_checkpoint = checkpoint
    raw = report.setdefault("gameMatrix", {"origin": driver.origin, "checks": [], "fullMatrix": False})
    for width, height in VIEWS:
        stage = {"viewport": [width, height], "startedAt": b.utc(), "status": "running"}
        raw["checks"].append(stage); persist()
        try:
            module.run_view(driver, width, height, raw, artifacts)
            stage["status"] = "PASS"
        except Exception as exc:
            stage.update({"status": "FAIL" if isinstance(exc, AssertionError) else "BLOCK", "error": b.error_evidence(exc)})
            try:
                raw["failureState"] = driver.raw("/execute/sync", "POST", {"script": "return {origin:location.origin,status:window.__PLUSH_QA__?.game?.status,inputs:window.__Q3_INPUTS||[],errors:window.__Q3_ERRORS||[]}", "args": []}).get("value")
            except Exception as probe_error:
                raw["failureStateError"] = b.error_evidence(probe_error)
            try:
                driver.screenshot(artifacts/(str(width)+"x"+str(height)+"-failure.png"))
            except Exception as shot_error:
                raw["failureScreenshotError"] = b.error_evidence(shot_error)
            raise
        finally:
            stage["finishedAt"] = b.utc(); persist()
    raw["fullMatrix"] = True; persist()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run-game-matrix", action="store_true")
    parser.add_argument("--accept-trusted-local-service", action="store_true")
    parser.add_argument("--expected-head", required=True)
    parser.add_argument("--expected-main", required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if not args.run_game_matrix or not args.accept_trusted_local_service:
        parser.error("explicit game matrix and trusted-local-service opt in required")
    preflight_start = time.monotonic()
    try:
        source, payload = source_check(ROOT, args.expected_head, preflight_start+20, args.expected_main)
        if b"<head>" not in payload["/index.html"]: raise GameBlocked("index head missing for early QA capture")
        safari_version = plistlib.loads(Path("/Applications/Safari.app/Contents/Info.plist").read_bytes()).get("CFBundleShortVersionString")
        driver_version = b.command(["/usr/bin/safaridriver", "--version"], deadline=preflight_start+20)
        if safari_version != "27.2" or driver_version["exitCode"] != 0 or not driver_version["stdout"].startswith("Included with Safari 27.2"):
            raise RuntimeError("Safari/driver version drift")
    except Exception as exc:
        args.output.mkdir(mode=0o700, parents=False, exist_ok=False)
        b.save_report(args.output/"report.json", {"outcome": "BLOCK", "phase": "source-version-preflight", "error": b.error_evidence(exc), "sessionState": "not-requested", "fullMatrix": False})
        return 2
    def callback(sid, result, report, persist, gate, work_deadline, cleanup_deadline):
        if len(result.get("ownedWindowHandles", [])) != 1:
            raise RuntimeError("new Safari session does not have exactly one automation window")
        report["sourceCheck"] = source
        report["safariVersion"], report["driverVersion"] = safari_version, driver_version
        report["preflightElapsedSeconds"] = time.monotonic()-preflight_start
        server = RuntimeServer(payload, report, persist)
        report["additionalCleanupVerified"] = False
        try:
            origin = server.start()
            driver = SafariDriver(gate, sid, origin, report, persist, work_deadline)
            driver.raw("/timeouts", "POST", {"script": 20000, "pageLoad": 20000, "implicit": 0})
            matrix(driver, report, args.output, persist)
            result["fullMatrix"] = report["gameMatrix"]["fullMatrix"]
        finally:
            try:
                server.stop(cleanup_deadline-10)
                report["additionalCleanupVerified"] = report["gameServerCleanup"]["verified"]
            except Exception as cleanup_error:
                report["gameServerCleanup"] = {"verified": False, "error": b.error_evidence(cleanup_error)}
                persist()
                raise GameBlocked("game server cleanup unverified") from cleanup_error
    elapsed = time.monotonic()-preflight_start
    return t.run(args.output, session_callback=callback, total_seconds=TOTAL_SECONDS-elapsed,
                 work_seconds=WORK_SECONDS-elapsed, endpoint_class=GameEndpoint, max_response=4_000_000,
                 transport_class=GameTransport)


if __name__ == "__main__":
    sys.exit(main())
