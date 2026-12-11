"""Offline only: scripted protocol responses and loopback fake HTTP servers."""
import http.server
import json
from pathlib import Path
import socket
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

import bounded_session as b


def reply(status, value, **extra):
    return dict(httpStatus=status, json={"value": value}, **extra)


def normal():
    return [reply(200, {"sessionId": "owned-123", "capabilities": {}}),
            reply(200, ["owned-window"]), reply(200, None),
            reply(404, {"error": "invalid session id"})]


class Scripted:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def __call__(self, method, path, payload, deadline, soft_at=None):
        self.calls.append((method, path, deadline, soft_at))
        response = self.responses.pop(0)
        if isinstance(response, Exception):
            raise response
        return response


class ProbeContracts(unittest.TestCase):
    def probe(self, responses):
        scripted = Scripted(responses)
        result = b.session_probe(scripted, 100, clock=lambda: 0)
        self.assertEqual(sum(x[0] == "POST" for x in scripted.calls), 1)
        self.assertTrue(all(x[2] <= 100 for x in scripted.calls))
        return result, scripted.calls

    def test_timely_create_exact_delete_invalid_session(self):
        result, calls = self.probe(normal())
        self.assertEqual(result["outcome"], "PASS")
        self.assertTrue(result["sessionCleanupVerified"])
        self.assertEqual(result["ownedWindowHandles"], ["owned-window"])
        self.assertEqual([x[:2] for x in calls], [
            ("POST", "/session"), ("GET", "/session/owned-123/window/handles"),
            ("DELETE", "/session/owned-123"), ("GET", "/session/owned-123/window/handles")])
        self.assertEqual(calls[0][2:], (40, 20))
        self.assertFalse(result["fullMatrix"])

    def test_late_id_still_deleted_and_stays_block(self):
        responses = normal()
        responses[0]["softDeadlineExceeded"] = True
        result, calls = self.probe(responses)
        self.assertEqual(result["outcome"], "BLOCK")
        self.assertTrue(result["sessionCleanupVerified"])
        self.assertEqual(calls[2][:2], ("DELETE", "/session/owned-123"))

    def test_no_id_cannot_claim_session_cleanup(self):
        for response in [{"error": "absolute-deadline"}, reply(500, {"error": "session not created"}),
                         reply(200, {}), reply(200, {"sessionId": "../../foreign"}),
                         reply(200, {"sessionId": 7}), reply(302, {})]:
            with self.subTest(response=response):
                result, calls = self.probe([response])
                self.assertEqual(result["outcome"], "BLOCK")
                self.assertEqual(result["sessionState"], "unknown")
                self.assertFalse(result["sessionCleanupVerified"])
                self.assertEqual(len(calls), 1)

    def test_handles_failure_does_not_skip_delete(self):
        for bad in [reply(200, []), reply(200, [None]), reply(500, {}), RuntimeError("lookup")]:
            responses = normal()
            responses[1] = bad
            result, calls = self.probe(responses)
            self.assertEqual(result["outcome"], "BLOCK")
            self.assertEqual(calls[2][0], "DELETE")
            self.assertTrue(result["sessionCleanupVerified"])

    def test_delete_http_error_or_protocol_error_is_block(self):
        for bad in [reply(500, {"error": "unknown error"}), reply(200, {"error": "unknown error"}),
                    {"error": "absolute-deadline"}, RuntimeError("delete")]:
            responses = normal()
            responses[2] = bad
            result, _ = self.probe(responses)
            self.assertEqual(result["outcome"], "BLOCK")
            self.assertFalse(result["sessionCleanupVerified"])

    def test_delete_ack_alone_does_not_prove_session_gone(self):
        for after in [reply(200, ["still-open"]), reply(404, {"error": "no such window"}),
                      {"error": "ConnectionRefusedError"}, RuntimeError("after")]:
            responses = normal()
            responses[3] = after
            result, _ = self.probe(responses)
            self.assertFalse(result["sessionCleanupVerified"])
            self.assertEqual(result["outcome"], "BLOCK")


class FakeServer:
    def __init__(self, behavior):
        self.requests = []
        self.deleted = False
        fixture = self
        class Handler(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                fixture.requests.append(("POST", self.path))
                self.rfile.read(int(self.headers.get("Content-Length", "0")))
                try:
                    behavior(self)
                except (BrokenPipeError, ConnectionResetError):
                    pass
            def do_GET(self):
                fixture.requests.append(("GET", self.path))
                self.send_response(404 if fixture.deleted else 200)
                self.end_headers()
                self.wfile.write(json.dumps({"value": {"error": "invalid session id"} if fixture.deleted else ["owned-window"]}).encode())
            def do_DELETE(self):
                fixture.requests.append(("DELETE", self.path))
                fixture.deleted = True
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b'{"value":null}')
            def log_message(self, *args):
                pass
        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
    def __enter__(self):
        self.thread.start()
        self.transport = b.HTTPTransport(self.server.server_port)
        return self
    def __exit__(self, *args):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=1)


class HTTPContracts(unittest.TestCase):
    def send(self, fixture, soft=.1, hard=.45):
        start = time.monotonic()
        result = fixture.transport("POST", "/session", {}, start+hard, soft_at=start+soft)
        self.assertEqual(fixture.requests, [("POST", "/session")])
        self.assertTrue(result["workerReaped"])
        self.assertLess(time.monotonic()-start, hard+1.5)
        return result

    def test_one_request_drains_late_session(self):
        def behavior(h):
            time.sleep(.2)
            data = json.dumps({"value": {"sessionId": "late"}}).encode()
            h.send_response(200)
            h.send_header("Content-Length", str(len(data)))
            h.end_headers()
            h.wfile.write(data)
        with FakeServer(behavior) as f:
            result = self.send(f, hard=1.2)
            self.assertTrue(result["softDeadlineExceeded"])
            self.assertEqual(b.value(result)["sessionId"], "late")

    def test_never_responds_is_bounded(self):
        with FakeServer(lambda h: time.sleep(1)) as f:
            result = self.send(f)
            self.assertIn("error", result)

    def test_drip_headers_cannot_extend_absolute_deadline(self):
        def behavior(h):
            for byte in b"HTTP/1.1 200 OK\r\nContent-Length: 3\r\n\r\n{}\n":
                h.wfile.write(bytes([byte]))
                h.wfile.flush()
                time.sleep(.04)
        with FakeServer(behavior) as f:
            result = self.send(f)
            self.assertEqual(result["error"], "absolute-deadline")

    def test_oversize_response_rejected(self):
        def behavior(h):
            h.send_response(200)
            h.end_headers()
            h.wfile.write(b"x"*(b.MAX_RESPONSE+1))
        with FakeServer(behavior) as f:
            result = self.send(f, soft=.5, hard=1.5)
            self.assertEqual(result["error"], "response-over-limit")

    def test_redirect_not_followed(self):
        def behavior(h):
            h.send_response(302)
            h.send_header("Location", "http://example.invalid/session")
            h.end_headers()
            h.wfile.write(b'{"value":null}')
        with FakeServer(behavior) as f:
            result = self.send(f, soft=.5, hard=1.5)
            self.assertEqual(result["httpStatus"], 302)

    def test_invalid_json_rejected(self):
        def behavior(h):
            h.send_response(200)
            h.end_headers()
            h.wfile.write(b"not json")
        with FakeServer(behavior) as f:
            self.assertEqual(self.send(f, soft=.5, hard=1.5)["error"], "invalid-json")

    def test_expired_deadline_sends_nothing(self):
        transport = b.HTTPTransport(12345)
        result = transport("POST", "/session", {}, time.monotonic()-1)
        self.assertEqual(result["error"], "deadline-before-request")
        self.assertNotIn("workerPID", result)

    def test_final_drain_window_id_is_received_and_exactly_deleted(self):
        def behavior(h):
            time.sleep(.7)
            h.send_response(200)
            h.end_headers()
            h.wfile.write(b'{"value":{"sessionId":"final-window-id"}}')
        with FakeServer(behavior) as f, patch.object(b, "CREATE_SOFT", .15), patch.object(b, "CREATE_HARD", 1.0):
            result = b.session_probe(f.transport, time.monotonic()+4)
            self.assertEqual(result["outcome"], "BLOCK")
            self.assertTrue(result["sessionCleanupVerified"])
            self.assertEqual(result["sessionId"], "final-window-id")
            self.assertEqual(f.requests.count(("POST", "/session")), 1)
            self.assertIn(("DELETE", "/session/final-window-id"), f.requests)

    def test_beyond_hard_deadline_no_id_is_not_discovered_or_deleted(self):
        def behavior(h):
            time.sleep(1)
            h.send_response(200)
            h.end_headers()
            h.wfile.write(b'{"value":{"sessionId":"too-late"}}')
        with FakeServer(behavior) as f, patch.object(b, "CREATE_SOFT", .1), patch.object(b, "CREATE_HARD", .45):
            result = b.session_probe(f.transport, time.monotonic()+3)
            self.assertEqual(result["sessionState"], "unknown")
            self.assertEqual(result["outcome"], "BLOCK")
            self.assertFalse(result["sessionCleanupVerified"])
            self.assertEqual(f.requests, [("POST", "/session")])


class CleanupContracts(unittest.TestCase):
    def exercise(self, session_ok=True, identity_changed=False, helper_gone=True, bindable=True,
                 initial_identity_error=False, listener_error=False, group_gone=True,
                 actual_listener=False):
        class Driver:
            pid = 123456
            returncode = None
            signals = []
            def poll(self): return self.returncode
            def terminate(self): self.signals.append("TERM")
            def wait(self, timeout): self.returncode = 0
        driver = Driver()
        snapshots = []
        original_save = b.save_report
        original_listeners = b.listener_owners
        def save(path, report):
            snapshots.append(json.loads(json.dumps(report)))
            return original_save(path, report)
        def fake_identity(pid, deadline, evidence=None):
            if initial_identity_error:
                raise RuntimeError("identity unavailable at spawn")
            if pid == driver.pid and identity_changed and getattr(fake_identity, "called", False):
                return {"kernelUnique": "DIFFERENT"}
            if pid == driver.pid:
                fake_identity.called = True
            return {"pid": pid, "ppid": 1, "pgid": driver.pid, "start": "fixed", "argvText": "driver", "kernelUnique": "fixed"}
        def cmd(argv, timeout=2, deadline=None):
            return {"exitCode": 0, "stdout": "COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME\ncom.apple 123457 u 1u IPv4 0 TCP 127.0.0.1:45678 (LISTEN)\n", "stderr": ""}
        def kill(pid, sig):
            self.assertEqual(sig, 0)
            if pid == 123457 and not helper_gone:
                return
            raise ProcessLookupError()
        def killpg(pgid, sig):
            self.assertEqual((pgid, sig), (driver.pid, 0))
            if group_gone:
                raise ProcessLookupError()
        def listeners(port, snapshot, deadline, evidence=None):
            if listener_error:
                if evidence is not None:
                    evidence.append({"port": port, "decision": "rejected", "pid": 123457,
                                     "error": {"message": "listener helper not proven descendant of owned driver"}})
                raise RuntimeError("listener helper not proven descendant of owned driver")
            return cmd([]), [{"pid": 123457, "identity": "helper"}]
        class Transport:
            records = []
            def __init__(self, port, cleanup_deadline=None, max_response=None): pass
            def __call__(self, *args, **kwargs): return reply(200, {"ready": True})
        probe_result = {"outcome": "PASS", "sessionCleanupVerified": session_ok,
                        "sessionState": "deleted-and-invalid" if session_ok else "unknown"}
        # Fixed fake free port; all network/Safari/process side effects are replaced.
        class Sock:
            def __enter__(self): return self
            def __exit__(self, *args): pass
            def bind(self, address): pass
            def getsockname(self): return ("127.0.0.1", 45678)
        with tempfile.TemporaryDirectory() as tmp, patch.object(b.sys, "platform", "darwin"), \
             patch.object(b.subprocess, "Popen", return_value=driver), \
             patch.object(b, "identity", side_effect=fake_identity), \
             patch.object(b, "command", side_effect=cmd), \
             patch.object(b, "listener_owners", side_effect=original_listeners if actual_listener else listeners), \
             patch.object(b, "save_report", side_effect=save), \
             patch.object(b.os, "kill", side_effect=kill), \
             patch.object(b.os, "killpg", side_effect=killpg), \
             patch.object(b.socket, "socket", return_value=Sock()), \
             patch.object(b, "HTTPTransport", Transport), \
             patch.object(b, "session_probe", return_value=probe_result), \
             patch.object(b, "port_audit", return_value={"connectEx": 61, "bindable": bindable,
                          "listener": {"exitCode": 1, "stdout": ""}}):
            out = Path(tmp)/"new-run"
            code = b.live_probe(out)
            report = json.loads((out/"report.json").read_text())
            report["testSnapshots"] = snapshots
        return code, report, driver.signals

    def test_owned_cleanup_positive(self):
        code, report, signals = self.exercise()
        self.assertEqual(code, 0)
        self.assertTrue(report["cleanupVerified"])
        self.assertEqual(signals, ["TERM"])

    def test_driver_gone_without_session_id_not_cleanup_pass(self):
        code, report, _ = self.exercise(session_ok=False)
        self.assertEqual(code, 2)
        self.assertFalse(report["cleanupVerified"])

    def test_changed_identity_does_not_signal(self):
        code, report, signals = self.exercise(identity_changed=True)
        self.assertEqual(code, 2)
        self.assertFalse(report["cleanupVerified"])
        self.assertEqual(signals, [])

    def test_helper_still_present_blocks(self):
        code, report, _ = self.exercise(helper_gone=False)
        self.assertEqual(code, 2)
        self.assertFalse(report["cleanupVerified"])

    def test_port_bind_failure_preserved(self):
        code, report, _ = self.exercise(bindable=False)
        self.assertEqual(code, 2)
        self.assertFalse(report["cleanupVerified"])

    def test_first_identity_failure_terminates_direct_child_but_blocks(self):
        code, report, signals = self.exercise(initial_identity_error=True)
        self.assertEqual(code, 2)
        self.assertEqual(signals, ["TERM"])
        self.assertFalse(report["cleanupVerified"])
        self.assertEqual(report["driverExitCode"], 0)
        self.assertEqual(report["sessionState"], "not-requested")

    def test_unrelated_listener_sends_no_http(self):
        code, report, _ = self.exercise(listener_error=True)
        self.assertEqual(code, 2)
        self.assertEqual(report["sessionState"], "not-requested")
        self.assertEqual(report["requests"], [])
        self.assertEqual(report["listenerEvidence"][0]["decision"], "rejected")
        self.assertEqual(report["listenerEvidence"][0]["pid"], 123457)

    def test_remaining_group_blocks_cleanup(self):
        code, report, _ = self.exercise(group_gone=False)
        self.assertEqual(code, 2)
        self.assertFalse(report["cleanupVerified"])

    def test_real_guard_rejection_persists_listener_before_cleanup(self):
        code, report, signals = self.exercise(actual_listener=True)
        self.assertEqual(code, 2)
        self.assertEqual(report["requests"], [])
        self.assertEqual(signals, ["TERM"])
        self.assertEqual([p["pid"] for p in report["ownedProcesses"]], [123456])
        record = report["listenerEvidence"][0]
        self.assertEqual(record["listenerRows"][0]["pid"], 123457)
        self.assertIn("123457", record["lsof"]["stdout"]["text"])
        self.assertEqual(record["decision"], "rejected")
        prior = [s for s in report["testSnapshots"] if s["listenerEvidence"] and s["phase"] != "finished"]
        self.assertTrue(prior)
        self.assertNotIn("driverTermSent", prior[0])


class ListenerOwnershipContracts(unittest.TestCase):
    def listeners(self, observed, row="com.apple 30 u 1u IPv4 0 TCP 127.0.0.1:45678 (LISTEN)"):
        root = {"pid": 20, "ppid": 1, "kernelUnique": "root"}
        def observe(pid, deadline):
            return observed[pid]
        with patch.object(b, "command", return_value={"exitCode": 0, "stdout": "header\n"+row+"\n", "stderr": ""}):
            return b.listener_owners(45678, root, time.monotonic()+2, observe=observe)

    def test_valid_child_ancestry(self):
        _, owners = self.listeners({30: {"pid": 30, "ppid": 20}, 20: {"pid": 20, "ppid": 1, "kernelUnique": "root"}})
        self.assertEqual(owners[0]["pid"], 30)

    def test_unrelated_xpc_fails_closed(self):
        with self.assertRaisesRegex(RuntimeError, "not proven descendant"):
            self.listeners({30: {"pid": 30, "ppid": 1}})

    def test_same_pid_changed_kernel_unique_blocks(self):
        with self.assertRaisesRegex(RuntimeError, "identity changed"):
            self.listeners({30: {"pid": 30, "ppid": 20}, 20: {"pid": 20, "ppid": 1, "kernelUnique": "replacement"}})

    def test_non_loopback_fails_closed(self):
        with self.assertRaisesRegex(RuntimeError, "non-loopback"):
            self.listeners({}, "com.apple 30 u 1u IPv4 0 TCP *:45678 (LISTEN)")

    def test_command_cannot_reset_exhausted_budget(self):
        with patch.object(b.subprocess, "run") as run:
            with self.assertRaises(TimeoutError):
                b.command(["not-run"], deadline=time.monotonic()-1)
            run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
