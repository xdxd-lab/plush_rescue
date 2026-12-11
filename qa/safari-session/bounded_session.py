#!/usr/bin/env python3
"""Session-only Safari probe. Importing this module never starts a browser."""
import argparse
import datetime
import http.client
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
import time
from urllib.parse import quote

MAX_RESPONSE = 65536
CREATE_SOFT = 20.0
CREATE_HARD = 40.0
TOTAL_SECONDS = 90.0


def utc():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def http_worker(config):
    """One HTTP request; parent owns the absolute wall-clock deadline.

    No proxy, redirect, retry, session discovery or browser launch is allowed.
    The parent kills/reaps this exact worker if even headers/body never finish.
    """
    conn = http.client.HTTPConnection("127.0.0.1", config["port"], timeout=config["timeout"])
    try:
        body = None if config["payload"] is None else json.dumps(config["payload"]).encode()
        conn.request(config["method"], config["path"], body=body,
                     headers={"Content-Type": "application/json", "Connection": "close"})
        response = conn.getresponse()
        maximum = config.get("maxResponse", MAX_RESPONSE)
        if type(maximum) is not int or not 1 <= maximum <= 4_000_000:
            return {"error": "invalid-response-limit"}
        raw = response.read(maximum + 1)
        if len(raw) > maximum:
            return {"error": "response-over-limit", "httpStatus": response.status}
        try:
            value = json.loads(raw)
        except (UnicodeDecodeError, ValueError):
            return {"error": "invalid-json", "httpStatus": response.status}
        return {"httpStatus": response.status, "json": value}
    except Exception as exc:
        return {"error": type(exc).__name__, "detail": str(exc)}
    finally:
        conn.close()


class HTTPTransport:
    def __init__(self, port, cleanup_deadline=None, max_response=MAX_RESPONSE):
        if not isinstance(port, int) or not 1 <= port <= 65535:
            raise ValueError("invalid loopback port")
        self.port = port
        self.cleanup_deadline = cleanup_deadline
        if type(max_response) is not int or not 1 <= max_response <= 4_000_000:
            raise ValueError("invalid response maximum")
        self.max_response = max_response
        self.records = []

    def __call__(self, method, path, payload, deadline, soft_at=None):
        started = time.monotonic()
        remaining = deadline - started
        record = {"method": method, "path": path, "startedAt": utc(),
                  "deadlineSeconds": max(0, remaining), "softDeadlineExceeded": False}
        self.records.append(record)
        if remaining <= 0:
            record["error"] = "deadline-before-request"
            return record.copy()
        config = {"port": self.port, "method": method, "path": path,
                  "payload": payload, "timeout": remaining, "maxResponse": self.max_response}
        worker = subprocess.Popen([sys.executable, str(Path(__file__).resolve()), "--http-worker"],
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  stderr=subprocess.PIPE)
        record["workerPID"] = worker.pid
        encoded = json.dumps(config).encode()
        reap_deadline = min(self.cleanup_deadline or float("inf"), deadline+.5)
        try:
            network_deadline = deadline
            first_deadline = min(network_deadline, soft_at) if soft_at is not None else network_deadline
            try:
                stdout, stderr = worker.communicate(encoded, timeout=max(.001, first_deadline-time.monotonic()))
            except subprocess.TimeoutExpired:
                if soft_at is None or time.monotonic() >= network_deadline:
                    raise
                record["softDeadlineExceeded"] = True
                # communicate continues draining the SAME request; never sends a second POST.
                stdout, stderr = worker.communicate(timeout=max(.001, network_deadline-time.monotonic()))
            if worker.returncode != 0:
                result = {"error": "http-worker-exit", "returncode": worker.returncode}
            else:
                try:
                    result = json.loads(stdout)
                except ValueError:
                    result = {"error": "invalid-worker-result"}
            record.update(result)
        except subprocess.TimeoutExpired:
            record["error"] = "absolute-deadline"
            # Exact unreaped Popen child only. No shell, process-name or group signal.
            worker.kill()
            try:
                worker.communicate(timeout=max(.001, reap_deadline-time.monotonic()))
            except subprocess.TimeoutExpired:
                record["reapError"] = "worker-reap-deadline"
        finally:
            if worker.poll() is None:
                worker.kill()
                try:
                    worker.communicate(timeout=max(.001, reap_deadline-time.monotonic()))
                except subprocess.TimeoutExpired:
                    record["reapError"] = "worker-reap-deadline"
            if soft_at is not None and time.monotonic() > soft_at:
                record["softDeadlineExceeded"] = True
            record["workerReaped"] = worker.returncode is not None
            record["elapsedSeconds"] = time.monotonic()-started
            record["finishedAt"] = utc()
        return record.copy()


def value(response):
    body = response.get("json")
    return body.get("value") if isinstance(body, dict) else None


def session_probe(request, deadline, clock=time.monotonic, on_session=None, cleanup_deadline=None):
    """No game navigation; only handles from the returned session are inspected.

    DELETE Session closes that session's top-level browsing contexts per WebDriver.
    This is protocol evidence, never an OS-wide inventory or proof about personal tabs.
    """
    started = clock()
    result = {"phase": "create-session", "outcome": "BLOCK", "sessionState": "unknown",
              "sessionCleanupVerified": False, "fullMatrix": False, "checks": []}
    created = request("POST", "/session", {"capabilities": {"alwaysMatch": {"browserName": "Safari"}}},
                      min(deadline, started+CREATE_HARD), soft_at=min(deadline, started+CREATE_SOFT))
    result["create"] = created
    data = value(created)
    sid = data.get("sessionId") if isinstance(data, dict) else None
    if (created.get("httpStatus") != 200 or not isinstance(sid, str)
            or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", sid)):
        result["reason"] = "no-valid-returned-session-id; no session/window discovery or guessed DELETE"
        return result
    result["sessionId"] = sid
    result["sessionState"] = "created"
    path = "/session/"+quote(sid, safe="")
    try:
        result["phase"] = "session-owned-handles"
        handles = request("GET", path+"/window/handles", None, min(deadline, clock()+5))
        result["handles"] = handles
        owned = value(handles)
        handles_ok = (handles.get("httpStatus") == 200 and isinstance(owned, list)
                      and bool(owned) and all(isinstance(h, str) and h for h in owned))
        result["ownedWindowHandles"] = owned if handles_ok else []
        result["handlesVerified"] = handles_ok
        if on_session is not None and handles_ok and not created.get("softDeadlineExceeded"):
            try:
                on_session(sid, result)
                result["sessionWorkCompleted"] = True
            except Exception as exc:
                result["sessionWorkError"] = error_evidence(exc)
                result["sessionWorkOutcome"] = "FAIL" if isinstance(exc, AssertionError) else "BLOCK"
    except Exception as exc:
        result["handlesVerified"] = False
        result["handlesError"] = type(exc).__name__
    finally:
        result["phase"] = "delete-exact-session"
        try:
            deleted = request("DELETE", path, None, min(cleanup_deadline or deadline, clock()+10))
            result["delete"] = deleted
            delete_ok = deleted.get("httpStatus") == 200 and value(deleted) is None and "error" not in deleted
            result["phase"] = "verify-invalid-session"
            after = request("GET", path+"/window/handles", None, min(cleanup_deadline or deadline, clock()+5))
            result["afterDelete"] = after
            after_value = value(after)
            invalid = (after.get("httpStatus") == 404 and isinstance(after_value, dict)
                       and after_value.get("error") == "invalid session id")
            result["sessionCleanupVerified"] = bool(delete_ok and invalid)
            if result["sessionCleanupVerified"]:
                result["sessionState"] = "deleted-and-invalid"
        except Exception as exc:
            result["deleteError"] = type(exc).__name__
    result["phase"] = "finished"
    if created.get("softDeadlineExceeded"):
        result["reason"] = "late-session-returned-and-cleanup-attempted; creation budget exceeded"
    elif result.get("sessionWorkError"):
        result["outcome"] = result["sessionWorkOutcome"]
        result["reason"] = "session work failed; exact session cleanup attempted"
    elif result.get("handlesVerified") and result["sessionCleanupVerified"]:
        result["outcome"] = "PASS"
    else:
        result["reason"] = "session-handles-or-deletion-unverified"
    return result


def budget(deadline, cap):
    remaining = deadline-time.monotonic()
    if remaining <= 0:
        raise TimeoutError("common deadline exhausted")
    return min(cap, remaining)


# ps/lsof print dates and headers in the user's locale (e.g. "六 12月/12 01:47:50 2026"
# on a Traditional Chinese system), so every tool subprocess runs in the C locale.
C_LOCALE = {"LC_ALL": "C", "LANG": "C"}
LSTART_C = re.compile(r"[A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2} \d{2}:\d{2}:\d{2} \d{4}")


def c_locale_env(base=None):
    env = dict(os.environ if base is None else base)
    env.update(C_LOCALE)
    return env


def command(argv, timeout=2, deadline=None):
    if deadline is not None:
        timeout = budget(deadline, timeout)
    p = subprocess.run(argv, capture_output=True, text=True, timeout=timeout, env=c_locale_env())
    return {"exitCode": p.returncode, "stdout": p.stdout, "stderr": p.stderr}


def raw_text(value, limit=65536):
    """Bound private diagnostic text and explicitly label truncated originals."""
    raw = value if isinstance(value, bytes) else str(value or "").encode("utf-8", "replace")
    return {"text": raw[:limit].decode("utf-8", "replace"), "bytes": len(raw),
            "truncated": len(raw) > limit}


def error_evidence(exc):
    result = {"type": type(exc).__name__, "message": str(exc)}
    if isinstance(exc, subprocess.TimeoutExpired):
        result.update({"argv": exc.cmd, "timeoutSeconds": exc.timeout,
                       "stdout": raw_text(exc.stdout), "stderr": raw_text(exc.stderr)})
    elif isinstance(exc, OSError):
        result.update({"errno": exc.errno, "filename": exc.filename})
    return result


def identity(pid, deadline, evidence=None):
    item = {"pid": pid, "startedAt": utc(), "phase": "ps", "status": "unavailable"}
    if evidence is not None:
        evidence.append(item)
    try:
        return _identity(pid, deadline, item)
    except Exception as exc:
        item["error"] = error_evidence(exc)
        raise
    finally:
        item["finishedAt"] = utc()


def _identity(pid, deadline, evidence):
    argv = ["/bin/ps", "-p", str(pid), "-o", "pid=,ppid=,pgid=,lstart=,args="]
    evidence["psArgv"] = argv
    read = command(argv, deadline=deadline)
    evidence["ps"] = {"exitCode": read["exitCode"], "stdout": raw_text(read["stdout"]),
                      "stderr": raw_text(read["stderr"])}
    if read["exitCode"] != 0 or not read["stdout"].strip():
        raise RuntimeError("process identity unavailable")
    fields = read["stdout"].strip().split(None, 8)
    head = fields[:3]
    if len(head) != 3 or not all(f.isdigit() for f in head) or int(head[0]) != pid:
        raise RuntimeError("malformed process identity")
    start = " ".join(fields[3:8])
    if not start.isascii():
        raise RuntimeError("process identity start time is not in C-locale lstart format "
                           "(expected e.g. 'Sat Dec 12 01:47:50 2026'; run ps with LC_ALL=C): "
                           + repr(read["stdout"].strip()[:120]))
    if len(fields) != 9 or not LSTART_C.fullmatch(start):
        raise RuntimeError("malformed process identity")
    # Kernel unique identifier protects against same-second PID reuse on macOS.
    import ctypes
    evidence["phase"] = "kernel-unique"
    buffer = ctypes.create_string_buffer(64)
    libproc = ctypes.CDLL('/usr/lib/libproc.dylib', use_errno=True)
    ctypes.set_errno(0)
    got = libproc.proc_pidinfo(pid, 17, 0, buffer, 64)
    evidence["kernelUniqueRead"] = {"flavor": 17, "bytesReturned": got,
                                    "errno": ctypes.get_errno()}
    if got < 32:
        raise RuntimeError("kernel process identity unavailable")
    result = {"pid": pid, "ppid": int(fields[1]), "pgid": int(fields[2]),
            "start": start, "argvText": fields[8],
            "kernelUnique": buffer.raw[16:24].hex()}
    evidence["identity"] = result.copy()
    evidence["status"] = "observed"
    # Executable path is supplemental diagnostic data, not an ownership grant.
    path_buffer = ctypes.create_string_buffer(4096)
    ctypes.set_errno(0)
    length = libproc.proc_pidpath(pid, path_buffer, 4096)
    evidence["executableRead"] = {"bytesReturned": length, "errno": ctypes.get_errno(),
                                  "path": os.fsdecode(path_buffer.value) if length > 0 else None}
    return result


class ListenerOwnershipError(RuntimeError):
    def __init__(self, message, evidence):
        super().__init__(message)
        self.evidence = evidence


def listener_owners(port, driver_identity, deadline, observe=None, evidence=None):
    """Require listener to be this driver or a proven descendant, never name alone."""
    record = {"startedAt": utc(), "port": port, "driverIdentity": driver_identity.copy(),
              "decision": "pending", "listenerRows": [], "identityReads": [],
              "scope": "diagnostic evidence; never grants ownership or permission to signal"}
    if evidence is not None:
        evidence.append(record)
    def read_identity(pid):
        if observe is None:
            return identity(pid, deadline, evidence=record["identityReads"])
        read = {"pid": pid, "startedAt": utc(), "status": "unavailable", "source": "injected-observer"}
        record["identityReads"].append(read)
        try:
            result = observe(pid, deadline)
            read.update({"status": "observed", "identity": result.copy()})
            return result
        except Exception as exc:
            read["error"] = error_evidence(exc)
            raise
        finally:
            read["finishedAt"] = utc()
    try:
        argv = ["/usr/sbin/lsof", "-nP", "-iTCP:"+str(port), "-sTCP:LISTEN"]
        record["lsofArgv"] = argv
        ls = command(argv, deadline=deadline)
        record["lsof"] = {"exitCode": ls["exitCode"], "stdout": raw_text(ls["stdout"]),
                          "stderr": raw_text(ls["stderr"])}
        rows = ls["stdout"].splitlines()[1:]
        if ls["exitCode"] != 0 or not rows:
            raise RuntimeError("listener unavailable")
        owners = {}
        for row in rows:
            step = {"raw": raw_text(row), "ancestry": [], "decision": "pending"}
            record["listenerRows"].append(step)
            if not re.search(r" (127\.0\.0\.1|\[::1\]):"+str(port)+r" \(LISTEN\)$", row):
                raise RuntimeError("non-loopback listener")
            pid = int(row.split()[1])
            step["pid"] = pid
            current = read_identity(pid)
            owners[pid] = current
            chain = current
            for _ in range(8):
                step["ancestry"].append(chain.copy())
                if chain["pid"] == driver_identity["pid"]:
                    if chain != driver_identity:
                        raise RuntimeError("driver identity changed")
                    break
                if chain["ppid"] <= 1:
                    raise RuntimeError("listener helper not proven descendant of owned driver")
                chain = read_identity(chain["ppid"])
            else:
                raise RuntimeError("listener ancestry limit")
            step["decision"] = "accepted-existing-guard"
        record["decision"] = "accepted-existing-guard"
        return ls, list(owners.values())
    except Exception as exc:
        record["decision"] = "rejected"
        record["error"] = error_evidence(exc)
        raise ListenerOwnershipError(str(exc), record) from exc
    finally:
        record["finishedAt"] = utc()


def port_audit(port, deadline):
    with socket.socket() as s:
        s.settimeout(budget(deadline, .3))
        connect = s.connect_ex(("127.0.0.1", port))
    try:
        with socket.socket() as s:
            s.bind(("127.0.0.1", port))
        bind = True
        error = None
    except OSError as exc:
        bind, error = False, repr(exc)
    ls = command(["/usr/sbin/lsof", "-nP", "-iTCP:"+str(port), "-sTCP:LISTEN"], deadline=deadline)
    return {"connectEx": connect, "bindable": bind, "bindError": error, "listener": ls}


def save_report(path, report):
    report["updatedAt"] = utc()
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n")
    os.chmod(tmp, 0o600)
    tmp.replace(path)


def live_probe(output):
    """Explicit opt-in only. Own safaridriver, no Safari settings/UI control."""
    if sys.platform != "darwin":
        raise RuntimeError("live Safari probe requires macOS")
    output.mkdir(mode=0o700, parents=False, exist_ok=False)
    started = time.monotonic()
    deadline = started+TOTAL_SECONDS
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    report = {"startedAt": utc(), "totalLimitSeconds": TOTAL_SECONDS, "driverPort": port,
              "phase": "driver-start", "outcome": "BLOCK", "cleanupVerified": False,
              "scope": "session-only; no game, settings, personal windows or audio controls",
              "sessionState": "not-requested", "ownedProcesses": [], "listenerEvidence": [],
              "processIdentityEvidence": []}
    target = output/"report.json"
    driver = None
    transport = HTTPTransport(port, cleanup_deadline=deadline)
    logs = []
    try:
        for name in ("driver.stdout.log", "driver.stderr.log"):
            logs.append((output/name).open("xb"))
        argv = ["/usr/bin/safaridriver", "--port", str(port)]
        driver = subprocess.Popen(argv, stdout=logs[0], stderr=logs[1], start_new_session=True)
        report["driver"] = {"pid": driver.pid, "argv": argv, "spawnedAt": utc(),
                            "ownership": "direct-unreaped-Popen-child"}
        snapshot = identity(driver.pid, deadline, evidence=report["processIdentityEvidence"])
        report["driver"]["identity"] = snapshot
        report["ownedProcesses"].append({"pid": driver.pid, "identity": snapshot})
        save_report(target, report)
        ready_deadline = min(deadline, time.monotonic()+10)
        def checked_listeners(request_deadline):
            try:
                return listener_owners(port, snapshot, request_deadline,
                                       evidence=report["listenerEvidence"])
            finally:
                # Persist the rejected listener before outer cleanup or any HTTP.
                save_report(target, report)
        while time.monotonic() < ready_deadline:
            if driver.poll() is not None:
                raise RuntimeError("driver exited before readiness")
            try:
                listeners, owners = checked_listeners(ready_deadline)
            except RuntimeError as exc:
                if str(exc) == "listener unavailable":
                    time.sleep(min(.1, budget(ready_deadline, .1)))
                    continue
                raise
            # No HTTP is sent before listener ownership is proven.
            status = transport("GET", "/status", None, min(ready_deadline, time.monotonic()+1))
            if status.get("httpStatus") == 200 and isinstance(value(status), dict) and value(status).get("ready") is True:
                break
            time.sleep(.1)
        else:
            raise RuntimeError("driver readiness deadline")
        listeners, owners = checked_listeners(deadline)
        report["preSessionListener"] = listeners
        for owner in owners:
            pid = owner["pid"]
            if pid not in [p["pid"] for p in report["ownedProcesses"]]:
                report["ownedProcesses"].append({"pid": pid, "identity": owner, "signalAllowed": False})
        report["phase"] = "session-request-and-drain"
        save_report(target, report)
        # Leave at least ten seconds inside the fixed total for process/port cleanup.
        def owned_request(method, path, payload, request_deadline, soft_at=None):
            # Check every checkpoint, including helpers created after the POST.
            _, current = checked_listeners(request_deadline)
            for owner in current:
                if owner["pid"] not in [p["pid"] for p in report["ownedProcesses"]]:
                    report["ownedProcesses"].append({"pid": owner["pid"], "identity": owner, "signalAllowed": False})
            return transport(method, path, payload, request_deadline, soft_at=soft_at)
        report["sessionState"] = "unknown"
        report.update(session_probe(owned_request, deadline-10))
        save_report(target, report)
    except Exception as exc:
        report["error"] = error_evidence(exc)
    finally:
        report["phase"] = "owned-driver-cleanup"
        errors = []
        if driver is not None and driver.poll() is None:
            try:
                expected = report.get("driver", {}).get("identity")
                if expected is not None and identity(driver.pid, deadline, evidence=report["processIdentityEvidence"]) != expected:
                    raise RuntimeError("driver PID/start/argv identity changed; no signal sent")
                # If initial identity lookup failed, the still-unreaped direct Popen
                # child cannot have had its PID recycled. Terminate only that handle;
                # lack of identity evidence still prevents cleanupVerified PASS.
                driver.terminate()
                report["driverTermSent"] = True
                driver.wait(timeout=budget(deadline, 4))
            except Exception as exc:
                errors.append(str(exc))
        if driver:
            report["driverExitCode"] = driver.poll()
        for handle in logs:
            handle.close()
        gone = []
        for owner in report["ownedProcesses"]:
            try:
                os.kill(owner["pid"], 0)
                gone.append({"pid": owner["pid"], "absent": False})
            except ProcessLookupError:
                gone.append({"pid": owner["pid"], "absent": True})
            except OSError as exc:
                gone.append({"pid": owner["pid"], "absent": False, "error": str(exc)})
        report["postCleanupOwned"] = gone
        try:
            audit = port_audit(port, deadline)
            report["postCleanupPort"] = audit
            port_clean = (audit["connectEx"] == 61 and audit["bindable"]
                          and audit["listener"]["exitCode"] == 1 and not audit["listener"]["stdout"].strip())
        except Exception as exc:
            port_clean = False
            errors.append(str(exc))
        group_gone = False
        if report.get("driver", {}).get("identity"):
            try:
                os.killpg(report["driver"]["identity"]["pgid"], 0)
            except ProcessLookupError:
                group_gone = True
            except OSError as exc:
                errors.append(str(exc))
        report["ownedGroupAbsent"] = group_gone
        report["helperEvidenceScope"] = "validated listener descendants at each request and owned process group; unassociated XPC blocks before HTTP"
        report["cleanupErrors"] = errors
        report["requests"] = transport.records
        report["cleanupVerified"] = bool(report.get("sessionCleanupVerified") and gone
                                          and group_gone and all(p["absent"] for p in gone) and port_clean and not errors
                                          and all(r.get("workerReaped", True) for r in transport.records))
        if not report["cleanupVerified"] or "error" in report:
            report["outcome"] = "BLOCK"
        report["elapsedSeconds"] = time.monotonic()-started
        if report["elapsedSeconds"] > TOTAL_SECONDS:
            report["outcome"] = "BLOCK"
            report["cleanupErrors"].append("total deadline exceeded")
        report["finishedAt"] = utc()
        report["phase"] = "finished"
        save_report(target, report)
    return 0 if report["outcome"] == "PASS" else 2


def main():
    if sys.argv[1:] == ["--http-worker"]:
        config = json.load(sys.stdin)
        print(json.dumps(http_worker(config)))
        return 0
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run-session-probe", action="store_true")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if not args.run_session_probe or args.output is None:
        parser.error("requires explicit --run-session-probe and new --output directory")
    return live_probe(args.output)


if __name__ == "__main__":
    sys.exit(main())
