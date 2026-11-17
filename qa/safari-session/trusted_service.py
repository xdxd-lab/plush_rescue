#!/usr/bin/env python3
"""Opt-in session-only mode trusting Apple WebDriver, not helper ownership."""
import argparse
import ctypes
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
import time

import bounded_session as b

ROLES = {
    "driver": ("com.apple.safaridriver", "/usr/bin/safaridriver"),
    "httpservice": ("com.apple.WebDriver.HTTPService",
                    "/System/Library/PrivateFrameworks/WebDriver.framework/XPCServices/"
                    "com.apple.WebDriver.HTTPService.xpc/Contents/MacOS/com.apple.WebDriver.HTTPService"),
}
HTTP_SERVICE_OS = ("/System/Volumes/Preboot/Cryptexes/OS/System/Library/PrivateFrameworks/"
                   "WebDriver.framework/Versions/A/XPCServices/com.apple.WebDriver.HTTPService.xpc/"
                   "Contents/MacOS/com.apple.WebDriver.HTTPService")
HTTP_SERVICE_INCOMING = ("/System/Volumes/Preboot/Cryptexes/Incoming/OS/System/Library/PrivateFrameworks/"
                         "WebDriver.framework/Versions/A/XPCServices/com.apple.WebDriver.HTTPService.xpc/"
                         "Contents/MacOS/com.apple.WebDriver.HTTPService")


def allowed_executables(role):
    if role == "httpservice":
        # Distinct files are allowed only with the SAME dynamic Apple requirement.
        # Never strip Incoming, accept a prefix, or equate their inode/content.
        return {HTTP_SERVICE_OS, HTTP_SERVICE_INCOMING}
    return {os.path.realpath(ROLES[role][1])}


class SecurityAPI:
    """Documented dynamic SecCode API, never codesign of an arbitrary argv path.

    A PID-selected SecCode is checked while kernel-unique/start identity is sampled
    before/after by the caller. This does not make endpoint selection atomic.
    """
    def __init__(self):
        self.cf = ctypes.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
        self.sec = ctypes.CDLL("/System/Library/Frameworks/Security.framework/Security")
        p, i, u = ctypes.c_void_p, ctypes.c_int32, ctypes.c_uint32
        declarations = [
            (self.cf, "CFNumberCreate", [p, ctypes.c_long, p], p),
            (self.cf, "CFDictionaryCreate", [p, ctypes.POINTER(p), ctypes.POINTER(p), ctypes.c_long, p, p], p),
            (self.cf, "CFStringCreateWithCString", [p, ctypes.c_char_p, u], p),
            (self.cf, "CFRelease", [p], None),
            (self.sec, "SecCodeCopyGuestWithAttributes", [p, p, u, ctypes.POINTER(p)], i),
            (self.sec, "SecRequirementCreateWithString", [p, u, ctypes.POINTER(p)], i),
            (self.sec, "SecCodeCheckValidity", [p, u, p], i),
        ]
        for library, name, args, result in declarations:
            fn = getattr(library, name)
            fn.argtypes, fn.restype = args, result
        self.pid_key = p.in_dll(self.sec, "kSecGuestAttributePid")

    def check(self, pid, requirement):
        refs = []
        code, required = ctypes.c_void_p(), ctypes.c_void_p()
        statuses = {}
        try:
            number_value = ctypes.c_int(pid)
            number = self.cf.CFNumberCreate(None, 9, ctypes.byref(number_value))
            if not number:
                raise RuntimeError("CFNumberCreate failed")
            refs.append(number)
            keys, values = (ctypes.c_void_p*1)(self.pid_key.value), (ctypes.c_void_p*1)(number)
            # NULL callbacks: keep the key/value CF objects alive until dictionary release.
            attrs = self.cf.CFDictionaryCreate(None, keys, values, 1, None, None)
            if not attrs:
                raise RuntimeError("CFDictionaryCreate failed")
            refs.append(attrs)
            statuses["guest"] = self.sec.SecCodeCopyGuestWithAttributes(None, attrs, 0, ctypes.byref(code))
            if statuses["guest"] != 0 or not code.value:
                return statuses
            refs.append(code.value)
            text = self.cf.CFStringCreateWithCString(None, requirement.encode(), 0x08000100)
            if not text:
                raise RuntimeError("CFStringCreateWithCString failed")
            refs.append(text)
            statuses["requirement"] = self.sec.SecRequirementCreateWithString(text, 0, ctypes.byref(required))
            if statuses["requirement"] != 0 or not required.value:
                return statuses
            refs.append(required.value)
            statuses["validity"] = self.sec.SecCodeCheckValidity(code, 0, required)
            return statuses
        finally:
            for ref in reversed(refs):
                self.cf.CFRelease(ref)


def dynamic_signature(pid, role, api=None):
    if type(pid) is not int or pid <= 1 or role not in ROLES:
        raise ValueError("invalid signature target")
    identifier, _ = ROLES[role]
    requirement = 'anchor apple and identifier "'+identifier+'"'
    statuses = (api or SecurityAPI()).check(pid, requirement)
    return {"pid": pid, "role": role, "requirement": requirement, "statuses": statuses,
            "valid": all(statuses.get(k) == 0 for k in ("guest", "requirement", "validity")),
            "method": "dynamic SecCodeCopyGuestWithAttributes(pid)+SecCodeCheckValidity"}


def signature_worker(pid, role, deadline):
    argv = [sys.executable, str(Path(__file__).resolve()), "--signature-worker", role, str(pid)]
    timeout = b.budget(deadline, 3)
    record = {"argv": argv, "pid": pid, "role": role, "startedAt": b.utc(), "valid": False}
    worker = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    record["workerPID"] = worker.pid
    try:
        stdout, stderr = worker.communicate(timeout=timeout)
        record.update({"exitCode": worker.returncode, "stdout": b.raw_text(stdout), "stderr": b.raw_text(stderr)})
        if worker.returncode != 0:
            return record
        value = json.loads(stdout)
        if value.get("pid") != pid or value.get("role") != role:
            raise RuntimeError("signature worker identity mismatch")
        record.update(value)
    except Exception as exc:
        record["error"] = b.error_evidence(exc)
        record["valid"] = False
    finally:
        if worker.poll() is None:
            worker.kill()  # exact still-held child, never HTTPService/Safari
            try:
                worker.communicate(timeout=b.budget(deadline, .5))
            except Exception as exc:
                record["reapError"] = b.error_evidence(exc)
                record["valid"] = False
        record["workerReaped"] = worker.poll() is not None
        record["finishedAt"] = b.utc()
    return record


def observe(pid, deadline):
    reads = []
    identity = b.identity(pid, deadline, evidence=reads)
    path = reads[-1].get("executableRead", {}).get("path")
    if not path:
        raise RuntimeError("kernel executable path unavailable")
    return {"identity": identity, "executable": path, "identityEvidence": reads}


class TrustedEndpoint:
    """Trusted Apple service, deliberately not proof that helper belongs to driver."""
    def __init__(self, port, driver_identity, report, persist, transport,
                 observer=observe, verify=signature_worker, command=b.command):
        self.port, self.driver_identity = port, driver_identity
        self.report, self.persist, self.transport = report, persist, transport
        self.observe, self.verify, self.command = observer, verify, command
        self.pinned = None
        self.failed = False

    def validate_process(self, pid, role, deadline, evidence):
        before = self.observe(pid, deadline)
        evidence["before"] = before
        if before["identity"].get("pid") != pid:
            raise RuntimeError("observed PID mismatch")
        if role == "driver" and before["identity"] != self.driver_identity:
            raise RuntimeError("owned driver identity changed")
        paths = allowed_executables(role)
        evidence["allowedExecutables"] = sorted(paths)
        if before["executable"] not in paths:
            raise RuntimeError("unexpected kernel executable for "+role)
        signature = self.verify(pid, role, deadline)
        evidence["signature"] = signature
        # Do not accept a generic valid flag: bind the exact requirement and PID/role.
        expected_requirement = 'anchor apple and identifier "'+ROLES[role][0]+'"'
        if (signature.get("pid") != pid or signature.get("role") != role
                or signature.get("requirement") != expected_requirement
                or signature.get("valid") is not True
                or signature.get("workerReaped") is not True
                or not all(signature.get("statuses", {}).get(k) == 0 for k in ("guest", "requirement", "validity"))):
            raise RuntimeError("Apple dynamic signature validation failed")
        after = self.observe(pid, deadline)
        evidence["after"] = after
        if (after["identity"] != before["identity"] or after["executable"] != before["executable"]):
            raise RuntimeError("process changed during signature validation")
        return {"identity": before["identity"], "executable": before["executable"]}

    def snapshot(self, deadline, phase):
        record = {"phase": phase, "startedAt": b.utc(), "port": self.port, "processes": [],
                  "ownershipClaim": False, "decision": "pending"}
        self.report.setdefault("trustedEndpointEvidence", []).append(record)
        try:
            driver_read = {"pid": self.driver_identity["pid"], "role": "driver"}
            record["processes"].append(driver_read)
            validated_driver = self.validate_process(self.driver_identity["pid"], "driver", deadline, driver_read)
            argv = ["/usr/sbin/lsof", "-nP", "-iTCP:"+str(self.port), "-sTCP:LISTEN"]
            read = self.command(argv, deadline=deadline)
            record["listener"] = {"argv": argv, "exitCode": read["exitCode"],
                                  "stdout": b.raw_text(read["stdout"]), "stderr": b.raw_text(read["stderr"])}
            rows = read["stdout"].splitlines()[1:]
            if read["exitCode"] != 0 or not rows:
                raise RuntimeError("trusted listener unavailable")
            listeners = {}
            endpoints = []
            for row in rows:
                match = re.search(r" (127\.0\.0\.1|\[::1\]):"+str(self.port)+r" \(LISTEN\)$", row)
                if not match:
                    raise RuntimeError("non-loopback or malformed listener")
                pid = int(row.split()[1])
                endpoints.append(match.group(1))
                if pid in listeners:
                    continue
                role = "driver" if pid == self.driver_identity["pid"] else "httpservice"
                evidence = {"pid": pid, "role": role, "ownershipClaim": pid == self.driver_identity["pid"]}
                record["processes"].append(evidence)
                listeners[pid] = self.validate_process(pid, role, deadline, evidence)
            fingerprint = {"driver": validated_driver, "listeners": listeners, "endpoints": sorted(set(endpoints))}
            if self.pinned is not None and fingerprint != self.pinned:
                raise RuntimeError("trusted endpoint drift from pinned instance")
            record["fingerprint"] = fingerprint
            record["decision"] = "trusted-official-service-not-owned-helper"
            return fingerprint
        except Exception as exc:
            record["decision"] = "rejected"
            record["error"] = b.error_evidence(exc)
            self.failed = True
            raise
        finally:
            record["finishedAt"] = b.utc()
            self.persist()

    def allowed_command(self, method, path, payload):
        sid = self.report.get("acceptedSessionId")
        return ((method, path) in (("GET", "/status"), ("POST", "/session"))
                or bool(sid and (method, path) in (("GET", "/session/"+sid+"/window/handles"),
                                                  ("DELETE", "/session/"+sid))))

    def __call__(self, method, path, payload, deadline, soft_at=None):
        record = {"method": method, "path": path, "startedAt": b.utc()}
        self.report.setdefault("trustedRequests", []).append(record)
        if self.failed:
            return {"error": "trusted-endpoint-already-failed"}
        # Limit command scope independently of the shared session helper.
        creating = method == "POST" and path == "/session"
        if not self.allowed_command(method, path, payload) or (creating and self.report.get("sessionPostSent")):
            self.failed = True
            return {"error": "out-of-scope-or-duplicate-session-command"}
        try:
            before = self.snapshot(deadline, "before-"+method)
            if self.pinned is None:
                self.pinned = before
            if creating:
                self.report["sessionPostSent"] = True
            response = self.transport(method, path, payload, deadline, soft_at=soft_at)
            record["response"] = response
            # Response is not trusted for session adoption until endpoint rechecked.
            post_limit = (self.report.get("workDeadline", self.report["cleanupDeadline"]) if creating else deadline)
            self.snapshot(min(post_limit, time.monotonic()+3), "after-"+method)
            if time.monotonic() > post_limit:
                raise TimeoutError("HTTP request/identity postcheck deadline exceeded")
            if creating:
                data = b.value(response)
                candidate_id = data.get("sessionId") if isinstance(data, dict) else None
                if (response.get("httpStatus") == 200 and isinstance(candidate_id, str)
                        and re.fullmatch(r"[A-Za-z0-9_-]{1,128}", candidate_id)):
                    self.report["acceptedSessionId"] = candidate_id
            record["finishedAt"] = b.utc()
            return response
        except Exception as exc:
            self.failed = True
            record["error"] = b.error_evidence(exc)
            # Keep any returned ID as raw diagnostic only; never send to a drifted service.
            return {"error": "trusted-endpoint-validation-failed", "detail": str(exc)}
        finally:
            self.persist()


def run(output, session_callback=None, total_seconds=b.TOTAL_SECONDS, work_seconds=None,
        endpoint_class=None, max_response=b.MAX_RESPONSE, transport_class=None):
    if sys.platform != "darwin":
        raise RuntimeError("trusted live mode requires macOS")
    output.mkdir(mode=0o700, parents=False, exist_ok=False)
    started = time.monotonic()
    deadline = started+total_seconds
    work_deadline = started+work_seconds if work_seconds is not None else deadline-10
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    report = {"startedAt": b.utc(), "mode": "trusted-apple-service-session-only",
              "trust": "trusted local OS/Apple services; no adversarial local process resistance",
              "outcome": "BLOCK", "sessionState": "not-requested", "cleanupVerified": False,
              "cleanupDeadline": deadline, "totalLimitSeconds": total_seconds,
              "workDeadline": work_deadline,
              "port": port, "unknownHelperSignalAllowed": False, "fullMatrix": False}
    target = output/"report.json"
    def persist(): b.save_report(target, report)
    driver, gate, initial = None, None, None
    logs = []
    transport = (transport_class or b.HTTPTransport)(port, cleanup_deadline=deadline, max_response=max_response)
    try:
        for name in ("driver.stdout.log", "driver.stderr.log"):
            logs.append((output/name).open("xb"))
        driver = subprocess.Popen(["/usr/bin/safaridriver", "--port", str(port)],
                                  stdout=logs[0], stderr=logs[1], start_new_session=True)
        report["ownedDriver"] = {"pid": driver.pid, "argv": driver.args, "spawnedAt": b.utc()}
        initial = observe(driver.pid, deadline)["identity"]
        report["ownedDriver"]["identity"] = initial
        persist()
        gate = (endpoint_class or TrustedEndpoint)(port, initial, report, persist, transport)
        ready_deadline = min(deadline-10, time.monotonic()+10)
        while time.monotonic() < ready_deadline:
            if driver.poll() is not None:
                raise RuntimeError("owned driver exited before listener")
            argv = ["/usr/sbin/lsof", "-nP", "-iTCP:"+str(port), "-sTCP:LISTEN"]
            listener = b.command(argv, deadline=ready_deadline)
            report.setdefault("listenerWait", []).append({"at": b.utc(), "argv": argv,
                "exitCode": listener["exitCode"], "stdout": b.raw_text(listener["stdout"]),
                "stderr": b.raw_text(listener["stderr"])})
            persist()
            if listener["exitCode"] == 0 and len(listener["stdout"].splitlines()) > 1:
                break
            if listener["exitCode"] not in (0, 1) or listener["stderr"].strip():
                raise RuntimeError("listener observation failed")
            time.sleep(min(.1, b.budget(ready_deadline, .1)))
        else:
            raise RuntimeError("listener readiness deadline")
        # Single bounded readiness attempt, no repeated HTTP on failure.
        status = gate("GET", "/status", None, ready_deadline)
        report["status"] = status
        if status.get("httpStatus") != 200 or not isinstance(b.value(status), dict) or b.value(status).get("ready") is not True:
            raise RuntimeError("trusted driver not ready")
        report["sessionState"] = "unknown"
        def work(sid, result):
            return session_callback(sid, result, report, persist, gate, work_deadline, deadline)
        report.update(b.session_probe(gate, work_deadline,
                                     on_session=work if session_callback else None,
                                     cleanup_deadline=deadline-10))
    except Exception as exc:
        report["error"] = b.error_evidence(exc)
    finally:
        report["phase"] = "owned-driver-cleanup"
        errors = []
        if driver is not None and driver.poll() is None:
            try:
                if initial is not None and observe(driver.pid, deadline)["identity"] != initial:
                    raise RuntimeError("owned driver identity drift; no signal")
                driver.terminate()  # direct unreaped Popen child only; no helper signal
                report["ownedDriverTermSent"] = True
                driver.wait(timeout=b.budget(deadline, 4))
            except Exception as exc:
                errors.append(b.error_evidence(exc))
        for stream in logs:
            stream.close()
        driver_gone, group_gone = False, False
        if driver is not None:
            report["ownedDriverExitCode"] = driver.poll()
            try: os.kill(driver.pid, 0)
            except ProcessLookupError: driver_gone = True
            except OSError as exc: errors.append(b.error_evidence(exc))
        if initial is not None:
            try: os.killpg(initial["pgid"], 0)
            except ProcessLookupError: group_gone = True
            except OSError as exc: errors.append(b.error_evidence(exc))
        report["ownedDriverAbsent"], report["ownedGroupAbsent"] = driver_gone, group_gone
        try:
            audit = b.port_audit(port, deadline)
            report["portAudit"] = audit
            port_gone = (audit["connectEx"] == 61 and audit["bindable"] and
                         audit["listener"]["exitCode"] == 1 and not audit["listener"]["stdout"].strip())
        except Exception as exc:
            port_gone = False
            errors.append(b.error_evidence(exc))
        report["cleanupErrors"] = errors
        report["httpWorkers"] = transport.records
        signature_reads = [p.get("signature", {}) for e in report.get("trustedEndpointEvidence", [])
                           for p in e.get("processes", []) if "signature" in p]
        report["signatureWorkersReaped"] = all(s.get("workerReaped") is True for s in signature_reads)
        report["cleanupVerified"] = bool(report.get("sessionCleanupVerified") and driver_gone
                                          and group_gone and port_gone and not errors
                                          and report["signatureWorkersReaped"]
                                          and report.get("additionalCleanupVerified", True)
                                          and all(r.get("workerReaped", True) for r in transport.records))
        report["cleanupScope"] = "exact session protocol invalidation + own driver/group/port/workers; no helper ownership or all-XPC claim"
        report["elapsedSeconds"] = time.monotonic()-started
        if (not report["cleanupVerified"] or "error" in report or gate is None or gate.failed
                or report["elapsedSeconds"] > total_seconds):
            report["outcome"] = "BLOCK"
        report["finishedAt"], report["phase"] = b.utc(), "finished"
        persist()
    return 0 if report["outcome"] == "PASS" else 2


def main():
    if len(sys.argv) == 4 and sys.argv[1] == "--signature-worker":
        result = dynamic_signature(int(sys.argv[3]), sys.argv[2])
        print(json.dumps(result))
        return 0
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run-trusted-session-probe", action="store_true")
    parser.add_argument("--accept-trusted-local-service", action="store_true")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if not args.run_trusted_session_probe or not args.accept_trusted_local_service or args.output is None:
        parser.error("explicit trusted-local-service opt-in and new output required")
    return run(args.output)


if __name__ == "__main__":
    sys.exit(main())
