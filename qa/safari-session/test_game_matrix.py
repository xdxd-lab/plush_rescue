"""Game integration contracts using only mocks; no HTTP/socket/browser."""
import base64
import json
import io
from pathlib import Path
import tempfile
import time
import types
import unittest
from unittest.mock import Mock, patch

import bounded_session as b
import game_matrix as g
import trusted_service as t
from test_bounded_session import normal, Scripted
import test_trusted_service as trusted_tests


class SessionCallbackContracts(unittest.TestCase):
    def test_same_returned_id_work_before_delete(self):
        request = Scripted(normal())
        calls = []
        def work(sid, result):
            self.assertEqual(sid, "owned-123")
            self.assertEqual(len(request.calls), 2)
            calls.append(sid)
            result["fullMatrix"] = True
        result = b.session_probe(request, time.monotonic()+20, on_session=work)
        self.assertEqual(result["outcome"], "PASS")
        self.assertTrue(result["sessionWorkCompleted"])
        self.assertEqual(calls, ["owned-123"])
        self.assertTrue(result["fullMatrix"])
        self.assertEqual(request.calls[2][:2], ("DELETE", "/session/owned-123"))

    def test_first_matrix_error_still_deletes_and_is_fail(self):
        request = Scripted(normal())
        def work(sid, result): raise AssertionError("first check failed")
        result = b.session_probe(request, time.monotonic()+20, on_session=work)
        self.assertEqual(result["outcome"], "FAIL")
        self.assertTrue(result["sessionCleanupVerified"])
        self.assertFalse(result["fullMatrix"])
        self.assertEqual(request.calls[2][0], "DELETE")

    def test_late_id_is_cleanup_only_no_matrix_callback(self):
        replies = normal(); replies[0]["softDeadlineExceeded"] = True
        work = Mock()
        result = b.session_probe(Scripted(replies), time.monotonic()+20, on_session=work)
        work.assert_not_called()
        self.assertTrue(result["sessionCleanupVerified"])
        self.assertEqual(result["outcome"], "BLOCK")

    def test_cleanup_uses_reserved_deadline_after_work_exhausted(self):
        request = Scripted(normal()); clock = [0]
        def work(*args): clock[0] = 601; raise TimeoutError("work deadline")
        result = b.session_probe(request, 600, clock=lambda: clock[0], on_session=work, cleanup_deadline=650)
        self.assertEqual(request.calls[2][2], 611)
        self.assertEqual(request.calls[3][2], 606)
        self.assertTrue(result["sessionCleanupVerified"])

    def test_handles_invalid_does_not_start_matrix(self):
        replies = normal(); replies[1] = {"httpStatus": 200, "json": {"value": []}}
        work = Mock()
        result = b.session_probe(Scripted(replies), time.monotonic()+20, on_session=work)
        work.assert_not_called(); self.assertEqual(result["outcome"], "BLOCK")


class RouteContracts(unittest.TestCase):
    def gate(self):
        gate, report, calls, _, _ = trusted_tests.EndpointContracts().fixture()
        gate.__class__ = g.GameEndpoint
        report["acceptedSessionId"] = "mine"
        report["sessionPostSent"] = True
        report["gameServer"] = {"origin": "http://127.0.0.1:43210"}
        return gate, report, calls

    def test_allowed_game_post_is_not_treated_as_second_session(self):
        gate, report, calls = self.gate()
        result = gate("POST", "/session/mine/actions", {"actions": []}, time.monotonic()+5)
        self.assertEqual(result["httpStatus"], 200)
        self.assertEqual(calls, [("POST", "/session/mine/actions")])
        self.assertEqual(report["acceptedSessionId"], "mine")

    def test_navigation_only_to_own_wrapper(self):
        gate, _, _ = self.gate()
        path = "/session/mine/url"
        self.assertTrue(gate.allowed_command("POST", path, {"url": "http://127.0.0.1:43210/__safari_view?size=390x844&marker=x"}))
        for url in ["https://example.com/__safari_view", "http://localhost:43210/__safari_view", "http://127.0.0.1:9999/__safari_view", "http://127.0.0.1:43210/README.md", "http://evil@127.0.0.1:43210/__safari_view"]:
            self.assertFalse(gate.allowed_command("POST", path, {"url": url}))

    def test_other_session_new_window_and_discovery_denied(self):
        gate, _, _ = self.gate()
        for method, path in [("POST", "/session/other/actions"), ("GET", "/sessions"), ("POST", "/session/mine/window/new"), ("DELETE", "/session/other")]:
            self.assertFalse(gate.allowed_command(method, path, {}))

    def test_screenshot_large_response_limit_opt_in_only(self):
        self.assertEqual(b.HTTPTransport(1234).max_response, 65536)
        self.assertEqual(g.GameTransport(1234, max_response=4_000_000).max_response, 4_000_000)
        for invalid in [0, True, 4_000_001]:
            with self.assertRaises(ValueError): b.HTTPTransport(1234, max_response=invalid)

    def test_screenshot_summary_does_not_mutate_response(self):
        result = {"httpStatus": 200, "json": {"value": "YWJj"}}
        summary = g.screenshot_summary(result)
        self.assertEqual(summary["screenshotBase64Bytes"], 4)
        self.assertEqual(b.value(result), "YWJj")
        self.assertNotIn("json", summary)

    def test_worker_reads_opted_in_response_limit_without_real_network(self):
        conn=Mock(); reply=Mock();reply.status=200;reply.read.return_value=b'{"value":"mock screenshot"}'
        conn.getresponse.return_value=reply
        with patch.object(b.http.client,"HTTPConnection",return_value=conn):
            result=b.http_worker({"port":12345,"timeout":1,"payload":None,"method":"GET","path":"/session/mine/screenshot","maxResponse":4_000_000})
        self.assertEqual(result["json"]["value"],"mock screenshot")
        reply.read.assert_called_once_with(4_000_001)
        conn.close.assert_called_once()

    def test_transport_schema_oversize_is_fail_closed(self):
        conn=Mock();reply=Mock();reply.status=200;reply.read.return_value=b"x"*101;conn.getresponse.return_value=reply
        with patch.object(b.http.client,"HTTPConnection",return_value=conn):
            result=b.http_worker({"port":12345,"timeout":1,"payload":None,"method":"GET","path":"/fixture","maxResponse":100})
        self.assertEqual(result["error"],"response-over-limit")


class WrapperAndAdapterContracts(unittest.TestCase):
    def driver(self):
        return g.SafariDriver(Mock(), "mine", "http://127.0.0.1:43210", {}, Mock(), time.monotonic()+30)

    def test_wrapper_exact_child_size_zero_origin_and_no_external_url(self):
        for size in ("1280x720", "390x844"):
            data = g.wrapper("size="+size+"&marker=fixed-marker").decode()
            self.assertIn('src="/index.html"', data)
            self.assertIn("left:0;top:0;border:0", data)
            self.assertIn('name="fixed-marker"', data)
        for query in ("size=360x640&marker=x", "size=390x844&marker=%22bad", "size=390x844"):
            with self.assertRaises(ValueError): g.wrapper(query)

    def test_refresh_is_explicit_wrapper_renavigation_not_webdriver_refresh(self):
        driver = self.driver(); driver.script = Mock(return_value="saved-marker"); driver.navigate = Mock()
        driver.refresh()
        driver.navigate.assert_called_once_with("saved-marker")
        driver.gate.assert_not_called()

    def test_adapter_rejects_foreign_session_and_external_game_nav(self):
        driver = self.driver()
        with self.assertRaises(ValueError): driver.cmd("/session/other/url", "POST", {})
        with self.assertRaises(ValueError): driver.cmd("/session/mine/url", "POST", {"url": "https://example.com"})
        driver.gate.assert_not_called()

    def test_wait_does_not_swallow_js_or_identity_error(self):
        driver = self.driver(); driver.script = Mock(side_effect=RuntimeError("identity drift"))
        with self.assertRaisesRegex(RuntimeError, "identity drift"): g.strict_wait(driver, "true", 8)
        self.assertEqual(driver.script.call_count, 1)

    def test_wait_is_clamped_to_document_and_work_deadlines(self):
        driver = self.driver(); now = time.monotonic()
        driver.deadline = now+.01; driver.document_deadline = now+.005
        driver.script = Mock(return_value=False)
        with self.assertRaises(TimeoutError): g.strict_wait(driver, "false", 8)
        self.assertLess(driver.script.call_count, 3)

    def test_undeclared_origin_or_viewport_mismatch_blocks_document(self):
        driver = self.driver(); driver.width, driver.height = 390, 844
        driver.script = Mock(return_value={"marker": "m", "timeOrigin": 2, "origin": "https://wrong", "inner": [390, 844], "dpr": 1, "canvas": [390, 844]})
        module = types.SimpleNamespace(add_capture=Mock())
        with patch.object(g, "strict_wait", return_value=True):
            with self.assertRaisesRegex(g.GameBlocked, "identity/viewport"): driver.verify_document("m", 1, module)
        module.add_capture.assert_not_called()

    def test_missing_png_is_failure(self):
        driver = self.driver(); driver.raw = Mock(return_value={"value": base64.b64encode(b"not png").decode()})
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(ValueError): driver.screenshot(Path(tmp)/"shot.png")


class MatrixOrderContracts(unittest.TestCase):
    def test_two_views_in_order_and_fullmatrix_only_at_end(self):
        driver = types.SimpleNamespace(origin="http://127.0.0.1:43210")
        calls, report = [], {}
        module = types.SimpleNamespace(run_view=lambda wd,w,h,raw,out: calls.append((w,h)))
        g.matrix(driver, report, Path("/unused"), Mock(), module)
        self.assertEqual(calls, [(1280,720),(390,844)])
        self.assertTrue(report["gameMatrix"]["fullMatrix"])
        self.assertTrue(all(c["status"] == "PASS" for c in report["gameMatrix"]["checks"]))

    def test_first_failure_leaves_next_view_notrun(self):
        driver = types.SimpleNamespace(origin="http://127.0.0.1:43210", raw=Mock(return_value={"value":{}}), screenshot=Mock())
        calls, report = [], {}
        def run_view(wd,w,h,raw,out): calls.append((w,h)); raise AssertionError("first failure")
        module = types.SimpleNamespace(run_view=run_view)
        with self.assertRaisesRegex(AssertionError, "first failure"): g.matrix(driver, report, Path("/unused"), Mock(), module)
        self.assertEqual(calls, [(1280,720)])
        self.assertFalse(report["gameMatrix"]["fullMatrix"])
        self.assertEqual(len(report["gameMatrix"]["checks"]), 1)

    def test_failure_state_error_does_not_skip_png_attempt(self):
        driver = types.SimpleNamespace(origin="fixture", raw=Mock(side_effect=RuntimeError("JS state unavailable")), screenshot=Mock())
        report={}
        def failed(*args): raise AssertionError("original product failure")
        module=types.SimpleNamespace(run_view=failed)
        with self.assertRaisesRegex(AssertionError, "original product failure"):
            g.matrix(driver, report, Path("/unused"), Mock(), module)
        driver.screenshot.assert_called_once()
        self.assertEqual(report["gameMatrix"]["failureStateError"]["message"], "JS state unavailable")

    def test_screenshot_error_is_preserved_separately(self):
        driver = types.SimpleNamespace(origin="fixture", raw=Mock(return_value={"value":{}}), screenshot=Mock(side_effect=RuntimeError("image missing")))
        report={}
        def failed(*args): raise g.GameBlocked("viewport mismatch")
        with self.assertRaises(g.GameBlocked): g.matrix(driver, report, Path("/unused"), Mock(), types.SimpleNamespace(run_view=failed))
        self.assertEqual(report["gameMatrix"]["checks"][0]["status"], "BLOCK")
        self.assertEqual(report["gameMatrix"]["failureScreenshotError"]["message"], "image missing")

    def test_capture_adapter_does_not_reset_existing_arrays(self):
        driver=types.SimpleNamespace(origin="fixture",script=Mock())
        module=types.SimpleNamespace(run_view=Mock())
        g.matrix(driver,{},Path("/unused"),Mock(),module)
        module.add_capture(driver)
        script=driver.script.call_args.args[0]
        self.assertIn("capture absent",script)
        self.assertNotIn("=[]",script)

    def test_timeout_callback_is_block_and_reserved_cleanup_still_runs(self):
        request=Scripted(normal())
        def failed(*args): raise TimeoutError("document budget")
        result=b.session_probe(request,time.monotonic()+20,on_session=failed,cleanup_deadline=time.monotonic()+50)
        self.assertEqual(result["outcome"],"BLOCK")
        self.assertTrue(result["sessionCleanupVerified"])

    def test_early_capture_is_before_runtime_in_transformed_response(self):
        source=b"<html><head><script type='module' src='/main.js'></script></head></html>"
        served=source.replace(b"<head>",b"<head>"+g.BOOT_HOOK.encode(),1)
        self.assertLess(served.index(b"window.__Q3_ERRORS"),served.index(b"src='/main.js'"))
        self.assertIn(b"unhandledrejection",served)
        self.assertNotEqual(source,served)


class RuntimeServerContracts(unittest.TestCase):
    def fixture(self):
        report={}
        payload={"/index.html":b"<html><head><script type='module' src='/main.js'></script></head></html>","/main.js":b"fixed runtime"}
        captured={}
        class Server:
            server_port=12345
            def __init__(self,address,handler): captured["handler"]=handler
            def serve_forever(self,**kwargs): pass
            def shutdown(self): pass
            def server_close(self): pass
        with patch.object(g,"ThreadingHTTPServer",Server),patch.object(g.threading,"Thread"):
            server=g.RuntimeServer(payload,report,Mock());server.start()
        return server,report,captured["handler"]

    def request(self,handler,path):
        obj=types.SimpleNamespace(path=path,send_response=Mock(),send_header=Mock(),end_headers=Mock(),send_error=Mock(),wfile=io.BytesIO())
        handler.do_GET(obj)
        return obj

    def test_only_frozen_runtime_paths_served_not_repo_qa_or_reports(self):
        server,report,handler=self.fixture()
        for path in ("/qa/q3-prep4/q3_runner.py","/reports/a.json","/README.md","/../main.js"):
            result=self.request(handler,path)
            result.send_error.assert_called_once_with(404)
            self.assertEqual(result.wfile.getvalue(),b"")
        result=self.request(handler,"/main.js")
        self.assertEqual(result.wfile.getvalue(),b"fixed runtime")
        self.assertFalse(report["gameServer"]["qaOrReportsServed"])

    def test_index_instrumentation_is_explicit_and_only_index(self):
        server,report,handler=self.fixture()
        result=self.request(handler,"/index.html")
        self.assertIn(g.BOOT_HOOK.encode(),result.wfile.getvalue())
        transform=report["gameServer"]["qaResponseTransform"]
        self.assertNotEqual(transform["sourceSHA256"],transform["servedSHA256"])
        self.assertEqual(server.payload["/index.html"],b"<html><head><script type='module' src='/main.js'></script></head></html>")

    def test_invalid_wrapper_does_not_serve_external_content(self):
        _,_,handler=self.fixture()
        result=self.request(handler,"/__safari_view?size=390x844&marker=bad%22")
        result.send_error.assert_called_once_with(400)

    def test_server_bind_cleanup_failure_is_block(self):
        server,report,_=self.fixture()
        server.thread=Mock();server.thread.is_alive.return_value=False
        stopper=Mock();stopper.is_alive.return_value=False
        with patch.object(g.threading,"Thread",return_value=stopper),patch.object(b,"port_audit",return_value={"connectEx":61,"bindable":False,"listener":{"exitCode":1}}):
            with self.assertRaises(g.GameBlocked):server.stop(time.monotonic()+2)
        self.assertFalse(report["gameServerCleanup"]["verified"])


class TrustedInputStepContracts(unittest.TestCase):
    def test_exact_projected_trusted_mouse_hover_move(self):
        expected={"kind":"actions","body":{"actions":[{"type":"pointer","actions":[{"type":"pointerMove","x":212,"y":319}]}]}}
        good=[{"type":"pointermove","trusted":True,"pointer":"mouse","x":212,"y":319,"seq":42}]
        g.verify_input_step(expected,good)
        for change in ({"trusted":False},{"x":100},{"pointer":"touch"}):
            with self.assertRaises(g.GameBlocked): g.verify_input_step(expected,[dict(good[0],**change)])

    def test_pointer_click_requires_down_up_at_same_hit(self):
        expected={"kind":"actions","body":{"actions":[{"actions":[{"type":"pointerMove","x":10,"y":20},{"type":"pointerDown"},{"type":"pointerUp"}]}]}}
        events=[{"type":kind,"trusted":True,"pointer":"mouse","x":10,"y":20} for kind in ("pointermove","pointerdown","pointerup")]
        g.verify_input_step(expected,events)
        with self.assertRaises(g.GameBlocked): g.verify_input_step(expected,events[:-1])
        with self.assertRaises(g.GameBlocked): g.verify_input_step(expected,events[:-1]+[dict(events[-1],x=70)])

    def test_matching_key_pair_required_not_total_count(self):
        expected={"kind":"actions","body":{"actions":[{"actions":[{"type":"keyDown","value":"w"},{"type":"keyUp","value":"w"}]}]}}
        events=[{"type":kind,"trusted":True,"key":"w"} for kind in ("keydown","keyup")]
        g.verify_input_step(expected,events)
        with self.assertRaises(g.GameBlocked):g.verify_input_step(expected,[{"type":"click","trusted":True}]*40)

    def test_element_click_must_include_exact_assigned_token(self):
        expected={"kind":"element-click","token":"fixed-token"}
        g.verify_input_step(expected,[{"type":"click","trusted":True,"tokens":["fixed-token"]}])
        for events in ([{"type":"click","trusted":False,"tokens":["fixed-token"]}], [{"type":"click","trusted":True,"tokens":["other"]}]):
            with self.assertRaises(g.GameBlocked):g.verify_input_step(expected,events)

    def test_calibration_not_counted_in_original_matrix_array(self):
        self.assertIn("if(!v.calibration)",g.BOOT_HOOK)
        self.assertIn("seq:++__SAFARI_EVENT_SEQ",g.BOOT_HOOK)
        self.assertIn("__SAFARI_INPUT_EVENTS.push(v)",g.BOOT_HOOK)

    def test_raw_action_failure_stops_before_next_command(self):
        driver=g.SafariDriver(Mock(),"mine","fixture",{},Mock(),time.monotonic()+10)
        driver.errors_armed=True
        driver._command=Mock(side_effect=[{"value":500},{"value":None},{"value":[{"seq":501,"type":"pointermove","trusted":False,"pointer":"mouse","x":212,"y":319}]}])
        with self.assertRaises(g.GameBlocked):driver.pointer(212,319)
        self.assertEqual(driver._command.call_count,3)
        evidence=driver.report["trustedInputSteps"][0]
        self.assertEqual(evidence["cursor"],500)
        self.assertNotIn("verified",evidence)

    def test_original_run_view_assertions_are_not_copied_or_modified(self):
        import importlib.util
        spec=importlib.util.spec_from_file_location("source_contract", g.ROOT/"qa/q3-prep4/q3_runner.py")
        module=importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
        original=module.run_view
        driver=types.SimpleNamespace(origin="fixture")
        module.run_view=Mock()
        g.matrix(driver, {}, Path("/unused"), Mock(), module)
        self.assertTrue(callable(original))
        # Module is dynamically adapted only; its on-disk function source is reused.
        import inspect
        source=inspect.getsource(original)
        self.assertIn("time.sleep(.8)", source)
        self.assertIn("for i in range(3)", source)
        self.assertIn("len(trusted)>=12", source)


if __name__ == "__main__": unittest.main()
