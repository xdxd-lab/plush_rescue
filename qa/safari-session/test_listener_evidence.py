"""Pure mocks: no sockets, HTTP, Safari, real processes or macOS queries."""
import ctypes
import json
import subprocess
import time
import unittest
from unittest.mock import patch

import bounded_session as b


ROOT = {"pid": 20, "ppid": 1, "pgid": 20, "start": "fixed start",
        "argvText": "/usr/bin/safaridriver --port 45678", "kernelUnique": "01"}
XPC = {"pid": 30, "ppid": 1, "pgid": 30, "start": "fixed XPC start",
       "argvText": "HTTPService", "kernelUnique": "02"}
ROW = "com.apple 30 u 1u IPv4 0 TCP 127.0.0.1:45678 (LISTEN)"


class ListenerEvidenceContracts(unittest.TestCase):
    def run_listener(self, observations, raw=None, exit_code=0):
        evidence = []
        def observe(pid, deadline):
            result = observations[pid]
            if isinstance(result, Exception):
                raise result
            return result.copy()
        fake = {"exitCode": exit_code, "stdout": "HEADER\n"+(ROW if raw is None else raw)+"\n", "stderr": "fixture stderr"}
        with patch.object(b, "command", return_value=fake):
            try:
                result = b.listener_owners(45678, ROOT, time.monotonic()+3, observe, evidence)
                error = None
            except b.ListenerOwnershipError as exc:
                result, error = None, exc
        return evidence, result, error

    def test_rejected_xpc_identity_raw_and_error_are_retained(self):
        evidence, result, error = self.run_listener({30: XPC})
        self.assertIsNone(result)
        self.assertIs(error.evidence, evidence[0])
        record = evidence[0]
        self.assertEqual(record["port"], 45678)
        self.assertEqual(record["driverIdentity"], ROOT)
        self.assertEqual(record["decision"], "rejected")
        self.assertIn(ROW, record["lsof"]["stdout"]["text"])
        self.assertEqual(record["lsof"]["stderr"]["text"], "fixture stderr")
        self.assertEqual(record["listenerRows"][0]["ancestry"], [XPC])
        self.assertEqual(record["identityReads"][0]["identity"], XPC)
        self.assertIn("not proven descendant", record["error"]["message"])
        self.assertIn("finishedAt", record)
        # JSON evidence survives the exception; no fake ownership is inferred.
        self.assertEqual(json.loads(json.dumps(record))["decision"], "rejected")

    def test_each_parent_step_is_saved_before_rejection(self):
        child = dict(XPC, ppid=40)
        parent = dict(XPC, pid=40, ppid=1, kernelUnique="03")
        evidence, _, _ = self.run_listener({30: child, 40: parent})
        self.assertEqual(evidence[0]["listenerRows"][0]["ancestry"], [child, parent])
        self.assertEqual([x["pid"] for x in evidence[0]["identityReads"]], [30, 40])

    def test_parent_lookup_failure_keeps_partial_chain(self):
        child = dict(XPC, ppid=40)
        evidence, _, error = self.run_listener({30: child, 40: PermissionError(1, "read denied")})
        self.assertIsNotNone(error)
        self.assertEqual(evidence[0]["listenerRows"][0]["ancestry"], [child])
        failure = evidence[0]["identityReads"][-1]
        self.assertEqual(failure["pid"], 40)
        self.assertEqual(failure["status"], "unavailable")
        self.assertEqual(failure["error"]["errno"], 1)

    def test_malformed_listener_raw_is_saved_and_rejected(self):
        evidence, _, error = self.run_listener({}, raw="bad listener row")
        self.assertIsNotNone(error)
        self.assertEqual(evidence[0]["listenerRows"][0]["raw"]["text"], "bad listener row")
        self.assertEqual(evidence[0]["identityReads"], [])

    def test_missing_listener_is_not_accepted_and_still_retains_lsof(self):
        evidence, _, error = self.run_listener({}, raw="", exit_code=1)
        self.assertEqual(str(error), "listener unavailable")
        self.assertEqual(evidence[0]["lsof"]["exitCode"], 1)
        self.assertEqual(evidence[0]["decision"], "rejected")

    def test_lsof_timeout_retains_original_partial_output(self):
        evidence = []
        exception = subprocess.TimeoutExpired(["lsof", "fixture"], .4, output=b"partial-out", stderr=b"partial-err")
        with patch.object(b, "command", side_effect=exception):
            with self.assertRaises(b.ListenerOwnershipError) as caught:
                b.listener_owners(45678, ROOT, time.monotonic()+1, evidence=evidence)
        record = caught.exception.evidence
        self.assertEqual(record["error"]["type"], "TimeoutExpired")
        self.assertEqual(record["error"]["stdout"]["text"], "partial-out")
        self.assertEqual(record["error"]["stderr"]["text"], "partial-err")
        self.assertEqual(record["error"]["timeoutSeconds"], .4)
        self.assertEqual(record["decision"], "rejected")

    def test_same_pid_different_unique_still_rejected(self):
        child = dict(XPC, ppid=20)
        replaced = dict(ROOT, kernelUnique="replacement")
        evidence, _, error = self.run_listener({30: child, 20: replaced})
        self.assertEqual(str(error), "driver identity changed")
        self.assertEqual(evidence[0]["listenerRows"][0]["ancestry"][-1], replaced)

    def test_valid_ancestry_guard_result_unchanged(self):
        child = dict(XPC, ppid=20)
        evidence, result, error = self.run_listener({30: child, 20: ROOT})
        self.assertIsNone(error)
        self.assertEqual(result[1], [child])
        self.assertEqual(evidence[0]["decision"], "accepted-existing-guard")

    def test_nonloopback_still_rejected_without_identity_lookup(self):
        evidence, _, error = self.run_listener({}, raw=ROW.replace("127.0.0.1", "*"))
        self.assertEqual(str(error), "non-loopback listener")
        self.assertEqual(evidence[0]["identityReads"], [])


class ProcessIdentityEvidenceContracts(unittest.TestCase):
    def test_ps_error_has_raw_unavailable_identity(self):
        evidence = []
        with patch.object(b, "command", return_value={"exitCode": 1, "stdout": "", "stderr": "denied"}):
            with self.assertRaisesRegex(RuntimeError, "identity unavailable"):
                b.identity(30, time.monotonic()+1, evidence)
        self.assertEqual(evidence[0]["status"], "unavailable")
        self.assertEqual(evidence[0]["ps"]["stderr"]["text"], "denied")
        self.assertEqual(evidence[0]["error"]["type"], "RuntimeError")

    def test_ps_timeout_keeps_partial_stdout(self):
        evidence = []
        failure = subprocess.TimeoutExpired(["ps"], .3, output=b"partial", stderr=b"timeout")
        with patch.object(b, "command", side_effect=failure):
            with self.assertRaises(subprocess.TimeoutExpired):
                b.identity(30, time.monotonic()+1, evidence)
        self.assertEqual(evidence[0]["error"]["stdout"]["text"], "partial")

    def test_kernel_and_executable_metadata_are_saved(self):
        class Libproc:
            def proc_pidinfo(self, pid, flavor, arg, buffer, size):
                ctypes.memmove(buffer, b"a"*16+b"UNIQUE01"+b"b"*40, 64)
                return 64
            def proc_pidpath(self, pid, buffer, size):
                ctypes.memmove(buffer, b"/fake/HTTPService\0", 18)
                return 18
        evidence = []
        with patch.object(b, "command", return_value={"exitCode": 0, "stdout": "30 1 30 Tue Nov 17 23:38:35 2026 HTTPService\n", "stderr": ""}), \
             patch.object(ctypes, "CDLL", return_value=Libproc()):
            result = b.identity(30, time.monotonic()+1, evidence)
        self.assertEqual(result["kernelUnique"], b"UNIQUE01".hex())
        self.assertEqual(result["ppid"], 1)
        self.assertEqual(evidence[0]["executableRead"]["path"], "/fake/HTTPService")
        self.assertEqual(evidence[0]["kernelUniqueRead"]["bytesReturned"], 64)

    def ps_identity(self, stdout):
        class Libproc:
            def proc_pidinfo(self, pid, flavor, arg, buffer, size):
                ctypes.memmove(buffer, b"a"*16+b"UNIQUE01"+b"b"*40, 64)
                return 64
            def proc_pidpath(self, pid, buffer, size):
                return 0
        evidence = []
        with patch.object(b, "command", return_value={"exitCode": 0, "stdout": stdout, "stderr": ""}), \
             patch.object(ctypes, "CDLL", return_value=Libproc()):
            return b.identity(30, time.monotonic()+1, evidence), evidence

    def test_c_locale_lstart_parses_including_padded_day(self):
        result, _ = self.ps_identity("   30     1    30 Sat Dec 12 01:47:50 2026     /usr/bin/safaridriver --port 45678\n")
        self.assertEqual(result["start"], "Sat Dec 12 01:47:50 2026")
        self.assertEqual(result["argvText"], "/usr/bin/safaridriver --port 45678")
        result, _ = self.ps_identity("30 1 30 Wed Dec  2 09:05:01 2026 HTTPService\n")
        self.assertEqual(result["start"], "Wed Dec 2 09:05:01 2026")

    def test_zh_tw_locale_lstart_gets_explicit_locale_error(self):
        # Real Q3 retry output on a Traditional Chinese macOS (2026-12-12), with and without extra args.
        for stdout in ("30 1 30 六 12月/12 01:47:50 2026 /usr/bin/safaridriver --port 45678\n",
                       "30 1 30 六 12月/12 01:47:50 2026 HTTPService\n"):
            with self.assertRaisesRegex(RuntimeError, "C-locale lstart.*LC_ALL=C") as ctx:
                self.ps_identity(stdout)
            self.assertIn("12月/12", str(ctx.exception))

    def test_unexpected_ascii_identity_is_still_malformed(self):
        for stdout in ("30 1 30 Sat Dec 12 01:47:50\n", "31 1 30 Sat Dec 12 01:47:50 2026 X\n",
                       "30 x 30 Sat Dec 12 01:47:50 2026 X\n", "30 1 30 12 Dec Sat 01:47:50 2026 X\n"):
            with self.assertRaisesRegex(RuntimeError, "^malformed process identity$"):
                self.ps_identity(stdout)

    def test_tool_subprocesses_run_in_c_locale(self):
        seen = {}
        def run(argv, **kwargs):
            seen.update(kwargs)
            return subprocess.CompletedProcess(argv, 0, "out", "")
        with patch.dict(b.os.environ, {"LANG": "zh_TW.UTF-8", "LC_ALL": "zh_TW.UTF-8", "KEEP": "1"}), \
             patch.object(b.subprocess, "run", side_effect=run):
            self.assertEqual(b.command(["/bin/ps"])["stdout"], "out")
        self.assertEqual((seen["env"]["LC_ALL"], seen["env"]["LANG"], seen["env"]["KEEP"]), ("C", "C", "1"))

    def test_kernel_unavailable_preserves_ps_and_denies_identity(self):
        class Libproc:
            def proc_pidinfo(self, *args): return 0
        evidence = []
        with patch.object(b, "command", return_value={"exitCode": 0, "stdout": "30 1 30 Tue Nov 17 23:38:35 2026 HTTPService\n", "stderr": ""}), \
             patch.object(ctypes, "CDLL", return_value=Libproc()):
            with self.assertRaisesRegex(RuntimeError, "kernel process identity unavailable"):
                b.identity(30, time.monotonic()+1, evidence)
        self.assertEqual(evidence[0]["status"], "unavailable")
        self.assertEqual(evidence[0]["kernelUniqueRead"]["bytesReturned"], 0)
        self.assertIn("HTTPService", evidence[0]["ps"]["stdout"]["text"])

    def test_raw_limit_is_explicit_not_silent(self):
        result = b.raw_text(b"x"*70000)
        self.assertEqual(result["bytes"], 70000)
        self.assertTrue(result["truncated"])
        self.assertEqual(len(result["text"]), 65536)


if __name__ == "__main__":
    unittest.main()
