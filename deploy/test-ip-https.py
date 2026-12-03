import importlib.util
from pathlib import Path
from types import SimpleNamespace
import os
import subprocess
import tempfile
import unittest


def module(name):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(name + ".py"))
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


tls = module("install-ip-tls")
renderer = module("render-ip-https")


class HttpsTests(unittest.TestCase):
    def test_reuses_all_production_routes_and_one_shared_upgrade_map(self):
        original = (Path(__file__).resolve().parents[1] / "frontend/nginx.conf").read_text(encoding="utf-8")
        rendered = renderer.render(original)
        self.assertNotIn("map $http_upgrade", rendered)
        self.assertIn("X-Forwarded-Proto https;", rendered)
        self.assertEqual(original.count("location "), rendered.count("location "))
        self.assertIn("/etc/nginx/tls/current/key.pem", rendered)

    def test_rejects_unexpected_source(self):
        with self.assertRaises(ValueError):
            renderer.render("server { listen 80; }")

    def test_rejects_invalid_ip_and_container_before_executing(self):
        with self.assertRaises(ValueError):
            tls.install("not-an-ip", ".", ".")
        with self.assertRaises(ValueError):
            tls.install("192.0.2.1", ".", ".", "$(echo invalid)")

    def test_failed_trust_verification_does_not_create_live_certificate(self):
        with tempfile.TemporaryDirectory() as root:
            target = Path(root) / "tls"
            def fail(args, **kwargs):
                self.assertIn("-verify_ip", args)
                raise subprocess.CalledProcessError(2, args)
            with self.assertRaises(subprocess.CalledProcessError):
                tls.install("192.0.2.1", root, target, run=fail)
            self.assertFalse(target.exists())

    def test_mismatched_private_key_is_rejected_before_install(self):
        with tempfile.TemporaryDirectory() as root:
            def result(args, **kwargs):
                return SimpleNamespace(stdout=b"key-a" if args[1] == "x509" else b"key-b")
            with self.assertRaisesRegex(ValueError, "do not match"):
                tls.install("192.0.2.1", root, Path(root) / "tls", run=result)

    @unittest.skipIf(os.name == "nt", "Deployment symlinks are verified on the Linux server")
    def test_reload_failure_restores_previous_certificate(self):
        with tempfile.TemporaryDirectory() as root:
            lineage, target = Path(root) / "lineage", Path(root) / "tls"
            lineage.mkdir()
            (lineage / "fullchain.pem").write_text("chain")
            (lineage / "privkey.pem").write_text("key")
            def ok(args, **kwargs):
                return SimpleNamespace(stdout=b"same-public-key")
            tls.install("192.0.2.1", lineage, target, run=ok)
            previous = os.readlink(target / "current")
            def fail_reload(args, **kwargs):
                if args[-1] == "reload":
                    raise subprocess.CalledProcessError(1, args)
                return ok(args, **kwargs)
            with self.assertRaises(subprocess.CalledProcessError):
                tls.install("192.0.2.1", lineage, target, "imapp-web", run=fail_reload)
            self.assertEqual(os.readlink(target / "current"), previous)
            self.assertEqual((target / "current/key.pem").read_text(), "key")


if __name__ == "__main__":
    unittest.main()
