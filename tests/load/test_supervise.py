import importlib.util
import io
from pathlib import Path
import unittest
from unittest.mock import patch
import urllib.error

spec = importlib.util.spec_from_file_location("supervise", Path(__file__).with_name("supervise.py"))
supervise = importlib.util.module_from_spec(spec)
spec.loader.exec_module(supervise)


class HealthTests(unittest.TestCase):
    class Response(io.BytesIO):
        status = 200

    def test_health_stays_on_loopback_and_preserves_approved_host(self):
        def opened(request, timeout):
            self.assertEqual(request.full_url, "http://127.0.0.1:8080/api/desktop-updates/windows-x64/latest")
            self.assertEqual(request.get_header("Host"), "im.example:8080")
            self.assertEqual(timeout, 2)
            return self.Response(b'{"success":true,"data":null}')
        with patch.object(supervise.urllib.request, "urlopen", side_effect=opened):
            self.assertGreaterEqual(supervise.health("http://im.example:8080"), 0)

    def test_failed_envelope_is_not_healthy(self):
        with patch.object(supervise.urllib.request, "urlopen", return_value=self.Response(b'{"success":false}')):
            with self.assertRaisesRegex(RuntimeError, "Production read health failed"):
                supervise.health("http://im.example:8080")

    def test_transport_or_authority_rejection_is_not_swallowed(self):
        with patch.object(supervise.urllib.request, "urlopen", side_effect=urllib.error.HTTPError("loopback", 403, "Forbidden", {}, None)):
            with self.assertRaises(urllib.error.HTTPError):
                supervise.health("http://im.example:8080")


if __name__ == "__main__":
    unittest.main()
