"""Pure mocks: never launch Safari, HTTP, sockets or real signature queries."""
import ctypes
import json
from pathlib import Path
import subprocess
import tempfile
import time
import unittest
from unittest.mock import Mock, patch

import bounded_session as b
import trusted_service as t


DRIVER = {"pid": 20, "ppid": 10, "pgid": 20, "start": "driver-start", "kernelUnique": "driver-u", "argvText": "safaridriver"}
HELPER = {"pid": 30, "ppid": 1, "pgid": 30, "start": "helper-start", "kernelUnique": "helper-u", "argvText": "HTTPService"}


def response(status, value, **extra):
    return dict(httpStatus=status, json={"value": value}, **extra)


class SignatureContracts(unittest.TestCase):
    def test_dynamic_requirement_is_exact_apple_and_role(self):
        api = Mock()
        api.check.return_value = {"guest": 0, "requirement": 0, "validity": 0}
        result = t.dynamic_signature(30, "httpservice", api)
        self.assertTrue(result["valid"])
        api.check.assert_called_once_with(30, 'anchor apple and identifier "com.apple.WebDriver.HTTPService"')

    def test_missing_or_nonzero_status_fails_closed(self):
        for statuses in [{}, {"guest": 0}, {"guest": 0, "requirement": 0},
                         {"guest": 0, "requirement": 0, "validity": -67050}]:
            api = Mock()
            api.check.return_value = statuses
            self.assertFalse(t.dynamic_signature(30, "httpservice", api)["valid"])

    def test_invalid_role_or_pid_not_queried(self):
        api = Mock()
        for pid, role in [(0, "driver"), (True, "driver"), (30, "Safari"), ("30", "httpservice")]:
            with self.assertRaises(ValueError): t.dynamic_signature(pid, role, api)
        api.check.assert_not_called()

    def test_native_adapter_binds_pid_and_releases_retained_objects(self):
        api = t.SecurityAPI.__new__(t.SecurityAPI)
        api.cf, api.sec = Mock(), Mock()
        api.pid_key = ctypes.c_void_p(9)
        api.cf.CFNumberCreate.return_value = 11
        api.cf.CFDictionaryCreate.return_value = 12
        api.cf.CFStringCreateWithCString.return_value = 14
        def guest(host, attrs, flags, result):
            self.assertIsNone(host)
            self.assertEqual(attrs, 12)
            self.assertEqual(flags, 0)
            ctypes.cast(result, ctypes.POINTER(ctypes.c_void_p))[0] = 13
            return 0
        def requirement(text, flags, result):
            ctypes.cast(result, ctypes.POINTER(ctypes.c_void_p))[0] = 15
            return 0
        api.sec.SecCodeCopyGuestWithAttributes.side_effect = guest
        api.sec.SecRequirementCreateWithString.side_effect = requirement
        api.sec.SecCodeCheckValidity.return_value = 0
        result = api.check(30, 'anchor apple and identifier "fixture"')
        self.assertEqual(result, {"guest": 0, "requirement": 0, "validity": 0})
        self.assertEqual(api.cf.CFNumberCreate.call_args.args[1], 9)
        api.sec.SecCodeCheckValidity.assert_called_once()
        self.assertEqual([c.args[0] for c in api.cf.CFRelease.call_args_list], [15, 14, 13, 12, 11])

    def test_guest_lookup_failure_does_not_check_invalid_code(self):
        api = t.SecurityAPI.__new__(t.SecurityAPI)
        api.cf, api.sec, api.pid_key = Mock(), Mock(), ctypes.c_void_p(9)
        api.cf.CFNumberCreate.return_value = 11
        api.cf.CFDictionaryCreate.return_value = 12
        api.sec.SecCodeCopyGuestWithAttributes.return_value = -1
        self.assertEqual(api.check(30, "anchor apple"), {"guest": -1})
        api.sec.SecCodeCheckValidity.assert_not_called()
        self.assertEqual(api.cf.CFRelease.call_count, 2)

    def test_signature_worker_timeout_kills_only_exact_child_and_reaps(self):
        worker = Mock()
        worker.pid, worker.returncode = 77, None
        def poll(): return worker.returncode
        def communicate(timeout):
            if worker.kill.call_count:
                worker.returncode = -9
                return b"", b""
            raise subprocess.TimeoutExpired(["signature-worker"], timeout)
        worker.poll.side_effect = poll
        worker.communicate.side_effect = communicate
        with patch.object(t.subprocess, "Popen", return_value=worker):
            result = t.signature_worker(30, "httpservice", time.monotonic()+4)
        self.assertFalse(result["valid"])
        self.assertTrue(result["workerReaped"])
        self.assertEqual(result["workerPID"], 77)
        worker.kill.assert_called_once_with()

    def test_unreaped_signature_worker_cannot_grant_trust(self):
        gate, _, calls, _, _ = EndpointContracts().fixture()
        original = gate.verify
        def verify(pid, role, deadline):
            result = original(pid, role, deadline)
            result["workerReaped"] = False
            return result
        gate.verify = verify
        self.assertIn("error", gate("POST", "/session", {}, time.monotonic()+5))
        self.assertEqual(calls, [])


class EndpointContracts(unittest.TestCase):
    def fixture(self, response_list=None, path_change=False, signature_bad=False, foreign=False):
        report = {"cleanupDeadline": time.monotonic()+20}
        calls, saves = [], []
        observed = {20: dict(DRIVER), 30: dict(HELPER)}
        def observe(pid, deadline):
            role = "driver" if pid == 20 else "httpservice"
            return {"identity": observed[pid].copy(), "executable": "/tmp/fake" if path_change else next(iter(t.allowed_executables(role))), "identityEvidence": []}
        def verify(pid, role, deadline):
            api = Mock()
            api.check.return_value = {"guest": 0, "requirement": 0, "validity": -1 if signature_bad else 0}
            return dict(t.dynamic_signature(pid, role, api), workerReaped=True)
        def command(argv, deadline=None):
            host = "*" if foreign else "127.0.0.1"
            return {"exitCode": 0, "stdout": "HEADER\ncom.apple 30 u 1u IPv4 0 TCP "+host+":45678 (LISTEN)\n", "stderr": ""}
        responses = list(response_list or [response(200, {"ready": True})])
        def transport(method, path, payload, deadline, soft_at=None):
            calls.append((method, path))
            return responses.pop(0)
        gate = t.TrustedEndpoint(45678, DRIVER, report,
            lambda: saves.append(json.loads(json.dumps(report))), transport, observe, verify, command)
        return gate, report, calls, saves, observed

    def test_launchd_helper_can_be_trusted_but_never_owned(self):
        gate, report, calls, saves, _ = self.fixture()
        result = gate("GET", "/status", None, time.monotonic()+5)
        self.assertEqual(result["httpStatus"], 200)
        self.assertFalse(gate.failed)
        self.assertNotIn("ownedProcesses", report)
        self.assertEqual(calls, [("GET", "/status")])
        helper_record = report["trustedEndpointEvidence"][0]["processes"][-1]
        self.assertFalse(helper_record["ownershipClaim"])
        self.assertEqual(helper_record["before"]["identity"]["ppid"], 1)
        self.assertTrue(saves)

    def test_wrong_path_signature_or_nonloopback_sends_nothing(self):
        for kw in [{"path_change": True}, {"signature_bad": True}, {"foreign": True}]:
            gate, report, calls, _, _ = self.fixture(**kw)
            result = gate("POST", "/session", {}, time.monotonic()+5)
            self.assertIn("error", result)
            self.assertEqual(calls, [])
            self.assertNotIn("acceptedSessionId", report)

    def test_full_owned_session_protocol_works_without_helper_signals(self):
        replies = [response(200, {"sessionId": "mine"}), response(200, ["my-window"]),
                   response(200, None), response(404, {"error": "invalid session id"})]
        gate, report, calls, _, _ = self.fixture(replies)
        with patch.object(t.os, "kill") as kill, patch.object(t.os, "killpg") as killpg:
            result = b.session_probe(gate, time.monotonic()+10)
            self.assertEqual(result["outcome"], "PASS")
            self.assertTrue(result["sessionCleanupVerified"])
            kill.assert_not_called(); killpg.assert_not_called()
        self.assertEqual(calls, [("POST", "/session"), ("GET", "/session/mine/window/handles"),
                                  ("DELETE", "/session/mine"), ("GET", "/session/mine/window/handles")])

    def test_late_id_deleted_but_budget_is_block(self):
        replies = [response(200, {"sessionId": "mine"}, softDeadlineExceeded=True), response(200, ["my-window"]),
                   response(200, None), response(404, {"error": "invalid session id"})]
        gate, _, calls, _, _ = self.fixture(replies)
        result = b.session_probe(gate, time.monotonic()+10)
        self.assertEqual(result["outcome"], "BLOCK")
        self.assertTrue(result["sessionCleanupVerified"])
        self.assertIn(("DELETE", "/session/mine"), calls)

    def test_no_id_remains_unknown_no_delete(self):
        gate, report, calls, _, _ = self.fixture([{"error": "absolute-deadline"}])
        result = b.session_probe(gate, time.monotonic()+10)
        self.assertEqual(result["sessionState"], "unknown")
        self.assertFalse(result["sessionCleanupVerified"])
        self.assertEqual(calls, [("POST", "/session")])
        self.assertNotIn("acceptedSessionId", report)

    def test_drift_after_post_keeps_raw_id_untrusted_and_does_not_delete(self):
        gate, report, calls, _, observed = self.fixture()
        def transport(*args, **kwargs):
            calls.append((args[0], args[1]))
            observed[30]["kernelUnique"] = "replacement"
            return response(200, {"sessionId": "untrusted-id"})
        gate.transport = transport
        result = b.session_probe(gate, time.monotonic()+10)
        self.assertEqual(result["sessionState"], "unknown")
        self.assertEqual(calls, [("POST", "/session")])
        self.assertNotIn("acceptedSessionId", report)
        self.assertEqual(b.value(report["trustedRequests"][0]["response"])["sessionId"], "untrusted-id")
        self.assertTrue(gate.failed)

    def test_drift_before_delete_does_not_contact_replacement(self):
        gate, report, calls, _, observed = self.fixture([response(200, {"sessionId": "mine"})])
        gate("POST", "/session", {}, time.monotonic()+5)
        observed[30]["kernelUnique"] = "replacement"
        result = gate("DELETE", "/session/mine", None, time.monotonic()+5)
        self.assertIn("error", result)
        self.assertEqual(calls, [("POST", "/session")])

    def test_driver_identity_drift_blocks_even_same_apple_binary(self):
        gate, _, calls, _, observed = self.fixture()
        observed[20]["kernelUnique"] = "replacement-driver"
        self.assertIn("error", gate("POST", "/session", {}, time.monotonic()+5))
        self.assertEqual(calls, [])

    def test_other_session_navigation_or_second_post_forbidden(self):
        gate, _, calls, _, _ = self.fixture([response(200, {"sessionId": "mine"})])
        gate("POST", "/session", {}, time.monotonic()+5)
        self.assertIn("error", gate("DELETE", "/session/other", None, time.monotonic()+5))
        self.assertEqual(calls, [("POST", "/session")])
        gate, _, calls, _, _ = self.fixture([response(200, {"sessionId": "mine"})])
        gate("POST", "/session", {}, time.monotonic()+5)
        self.assertIn("error", gate("POST", "/session", {}, time.monotonic()+5))
        self.assertEqual(len(calls), 1)
        for method, path in [("GET", "/sessions"), ("GET", "/session/mine/url"), ("POST", "/session/mine/window/new")]:
            gate, _, calls, _, _ = self.fixture()
            self.assertIn("error", gate(method, path, {}, time.monotonic()+5))
            self.assertEqual(calls, [])

    def test_wrong_signature_role_pid_or_requirement_rejected(self):
        for changes in [{"pid": 999}, {"role": "other"}, {"requirement": "anchor trusted"}]:
            gate, _, calls, _, _ = self.fixture()
            old_verify = gate.verify
            def verify(pid, role, deadline):
                result = old_verify(pid, role, deadline)
                result.update(changes)
                return result
            gate.verify = verify
            self.assertIn("error", gate("GET", "/status", None, time.monotonic()+5))
            self.assertEqual(calls, [])

    def test_deadline_or_permission_error_is_not_trust(self):
        for error in [TimeoutError("deadline"), PermissionError("denied")]:
            gate, report, calls, _, _ = self.fixture()
            gate.verify = Mock(side_effect=error)
            self.assertIn("error", gate("POST", "/session", {}, time.monotonic()+5))
            self.assertEqual(calls, [])
            self.assertEqual(report["trustedEndpointEvidence"][0]["decision"], "rejected")

    def test_both_exact_cryptex_paths_require_dynamic_apple_signature(self):
        for path in (t.HTTP_SERVICE_OS, t.HTTP_SERVICE_INCOMING):
            gate, report, calls, _, _ = self.fixture()
            original_observe = gate.observe
            def observe(pid, deadline):
                result = original_observe(pid, deadline)
                if pid == 30: result["executable"] = path
                return result
            gate.observe = observe
            self.assertEqual(gate("GET", "/status", None, time.monotonic()+5)["httpStatus"], 200)
            helper = report["trustedEndpointEvidence"][0]["processes"][-1]
            self.assertEqual(helper["signature"]["requirement"], 'anchor apple and identifier "com.apple.WebDriver.HTTPService"')
            self.assertEqual(helper["before"]["executable"], path)
            self.assertFalse(helper["ownershipClaim"])

    def test_incoming_wrong_signature_stays_block(self):
        gate, _, calls, _, _ = self.fixture(signature_bad=True)
        old = gate.observe
        def observe(pid, deadline):
            result = old(pid, deadline)
            if pid == 30: result["executable"] = t.HTTP_SERVICE_INCOMING
            return result
        gate.observe = observe
        self.assertIn("error", gate("POST", "/session", {}, time.monotonic()+5))
        self.assertEqual(calls, [])

    def test_nearby_prefix_suffix_or_other_bundle_paths_rejected(self):
        for path in (t.HTTP_SERVICE_INCOMING+".evil", t.HTTP_SERVICE_INCOMING.replace("Incoming/OS", "Incoming/OTHER"),
                     t.HTTP_SERVICE_OS.replace("Versions/A", "Versions/B"), "/tmp"+t.HTTP_SERVICE_OS,
                     t.HTTP_SERVICE_OS.replace("HTTPService.xpc", "MCPService.xpc")):
            gate, _, calls, _, _ = self.fixture()
            old = gate.observe
            def observe(pid, deadline):
                result = old(pid, deadline)
                if pid == 30: result["executable"] = path
                return result
            gate.observe = observe
            self.assertIn("error", gate("POST", "/session", {}, time.monotonic()+5))
            self.assertEqual(calls, [])

    def test_switching_between_allowed_paths_during_validation_is_drift(self):
        gate, _, calls, _, _ = self.fixture()
        old = gate.observe
        seen = []
        def observe(pid, deadline):
            result = old(pid, deadline)
            if pid == 30:
                result["executable"] = t.HTTP_SERVICE_OS if not seen else t.HTTP_SERVICE_INCOMING
                seen.append(pid)
            return result
        gate.observe = observe
        self.assertIn("error", gate("POST", "/session", {}, time.monotonic()+5))
        self.assertEqual(calls, [])

    def test_allowed_path_switch_after_post_is_cross_snapshot_drift(self):
        gate, report, calls, _, _ = self.fixture()
        old = gate.observe
        current = [t.HTTP_SERVICE_OS]
        def observe(pid, deadline):
            result = old(pid, deadline)
            if pid == 30: result["executable"] = current[0]
            return result
        def transport(method, path, payload, deadline, soft_at=None):
            calls.append((method, path))
            current[0] = t.HTTP_SERVICE_INCOMING
            return response(200, {"sessionId": "untrusted-after-path-drift"})
        gate.observe, gate.transport = observe, transport
        result = gate("POST", "/session", {}, time.monotonic()+5)
        self.assertIn("error", result)
        self.assertNotIn("acceptedSessionId", report)
        self.assertIn("executable", gate.pinned["listeners"][30])
        self.assertIn("executable", gate.pinned["driver"])
        self.assertIn("error", gate("DELETE", "/session/untrusted-after-path-drift", None, time.monotonic()+5))
        self.assertEqual(calls, [("POST", "/session")])

    def test_allowed_path_switch_before_post_is_not_contacted(self):
        gate, _, calls, _, _ = self.fixture([response(200, {"ready": True})])
        old = gate.observe
        current = [t.HTTP_SERVICE_OS]
        def observe(pid, deadline):
            result = old(pid, deadline)
            if pid == 30: result["executable"] = current[0]
            return result
        gate.observe = observe
        self.assertEqual(gate("GET", "/status", None, time.monotonic()+5)["httpStatus"], 200)
        current[0] = t.HTTP_SERVICE_INCOMING
        self.assertIn("error", gate("POST", "/session", {}, time.monotonic()+5))
        self.assertEqual(calls, [("GET", "/status")])


class RunnerCleanupContracts(unittest.TestCase):
    def exercise(self, session_clean=True, driver_drift=False, bindable=True,
                 identity_failure=False, signature_reaped=True, additional_cleanup=True):
        class Driver:
            pid, args, returncode = 20, ["/usr/bin/safaridriver", "--port", "45678"], None
            def poll(self): return self.returncode
            def terminate(self): signals.append((self.pid, "TERM"))
            def wait(self, timeout): self.returncode = 0
        class Socket:
            def __enter__(self): return self
            def __exit__(self, *args): pass
            def bind(self, addr): pass
            def getsockname(self): return ("127.0.0.1", 45678)
        class Transport:
            def __init__(self, *args, **kwargs): self.records = []
        class Gate:
            failed = False
            def __init__(self, port, initial, report, persist, transport):
                report["trustedEndpointEvidence"] = [{"processes": [{"signature": {"workerReaped": signature_reaped}}]}]
                report["additionalCleanupVerified"] = additional_cleanup
            def __call__(self, *args, **kwargs): return response(200, {"ready": True})
        signals, observations = [], []
        driver = Driver()
        def observe(pid, deadline):
            if identity_failure: raise PermissionError("kernel identity unavailable")
            observations.append(pid)
            identity = dict(DRIVER)
            if driver_drift and len(observations) > 1: identity["kernelUnique"] = "replacement"
            return {"identity": identity}
        def kill(pid, sig):
            self.assertEqual((pid, sig), (20, 0))
            raise ProcessLookupError()
        def killpg(pgid, sig):
            self.assertEqual((pgid, sig), (20, 0))
            raise ProcessLookupError()
        with tempfile.TemporaryDirectory() as tmp, patch.object(t.sys, "platform", "darwin"), \
             patch.object(t.socket, "socket", return_value=Socket()), \
             patch.object(t.subprocess, "Popen", return_value=driver), \
             patch.object(t, "observe", side_effect=observe), \
             patch.object(t, "TrustedEndpoint", Gate), \
             patch.object(b, "HTTPTransport", Transport), \
             patch.object(b, "command", return_value={"exitCode": 0, "stdout": "HEADER\nhelper 30 fixture\n", "stderr": ""}), \
             patch.object(b, "session_probe", return_value={"sessionCleanupVerified": session_clean, "outcome": "PASS" if session_clean else "BLOCK", "sessionState": "deleted-and-invalid" if session_clean else "unknown"}), \
             patch.object(b, "port_audit", return_value={"connectEx": 61, "bindable": bindable, "listener": {"exitCode": 1, "stdout": ""}}), \
             patch.object(t.os, "kill", side_effect=kill), patch.object(t.os, "killpg", side_effect=killpg):
            out = Path(tmp)/"run"
            code = t.run(out)
            report = json.loads((out/"report.json").read_text())
        return code, report, signals

    def test_exact_driver_only_cleanup_pass(self):
        code, report, signals = self.exercise()
        self.assertEqual(code, 0)
        self.assertEqual(signals, [(20, "TERM")])
        self.assertTrue(report["cleanupVerified"])
        self.assertFalse(report["unknownHelperSignalAllowed"])

    def test_unknown_session_is_block_despite_driver_and_port_gone(self):
        code, report, signals = self.exercise(session_clean=False)
        self.assertEqual(code, 2)
        self.assertFalse(report["cleanupVerified"])
        self.assertEqual(signals, [(20, "TERM")])

    def test_changed_driver_not_signaled(self):
        code, report, signals = self.exercise(driver_drift=True)
        self.assertEqual(code, 2)
        self.assertEqual(signals, [])
        self.assertFalse(report["cleanupVerified"])

    def test_initial_identity_failure_reaps_direct_child_still_block(self):
        code, report, signals = self.exercise(identity_failure=True)
        self.assertEqual(code, 2)
        self.assertEqual(signals, [(20, "TERM")])
        self.assertFalse(report["cleanupVerified"])
        self.assertEqual(report["sessionState"], "not-requested")

    def test_port_bind_failure_blocks(self):
        code, report, _ = self.exercise(bindable=False)
        self.assertEqual(code, 2)
        self.assertFalse(report["cleanupVerified"])

    def test_unreaped_signature_worker_blocks_final_cleanup(self):
        code, report, _ = self.exercise(signature_reaped=False)
        self.assertEqual(code, 2)
        self.assertFalse(report["cleanupVerified"])

    def test_additional_game_server_cleanup_failure_blocks_final_cleanup(self):
        code, report, _ = self.exercise(additional_cleanup=False)
        self.assertEqual(code, 2)
        self.assertFalse(report["cleanupVerified"])


if __name__ == "__main__":
    unittest.main()
