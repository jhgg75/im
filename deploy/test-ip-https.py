import importlib.util
from http.client import HTTPConnection
from pathlib import Path
from types import SimpleNamespace
import os
import shutil
import socket
import subprocess
import tempfile
import time
import unittest


def module(name):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(name + ".py"))
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


tls = module("install-ip-tls")
renderer = module("render-ip-https")
http_config = (Path(__file__).resolve().parents[1] / "frontend/nginx.http.conf").read_text(encoding="utf-8")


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

    def test_http_entry_requires_fixed_destination_and_both_chat_routes(self):
        for ip, port in [("$host", 443), ("192.0.2.1/path", 443), ("192.0.2.1", 0), ("192.0.2.1", 65536)]:
            with self.assertRaises(ValueError):
                renderer.render_http_entry(http_config, ip, port)
        with self.assertRaises(ValueError):
            renderer.render_http_entry(http_config.replace("location = / {", "location = /other {"), "192.0.2.1")
        rendered = renderer.render_http_entry(http_config, "192.0.2.1")
        self.assertIn("return 302 https://192.0.2.1/;", rendered)
        self.assertNotIn("map $http_upgrade", rendered)

    @unittest.skipUnless(shutil.which("nginx"), "Requires nginx on PATH")
    def test_browser_upgrade_and_legacy_client_against_nginx(self):
        with tempfile.TemporaryDirectory() as directory, socket.socket() as reservation:
            root = Path(directory).resolve()
            (root / "logs").mkdir()
            (root / "temp").mkdir()
            (root / "index.html").write_text("IM", encoding="utf-8")
            reservation.bind(("127.0.0.1", 0))
            port = reservation.getsockname()[1]
            sites = http_config + renderer.render_http_entry(http_config, "192.0.2.1", 8443)
            sites = sites.replace("listen 80;", f"listen 127.0.0.1:{port};")
            sites = sites.replace("/usr/share/nginx/html", f'"{root.as_posix()}"')
            sites = sites.replace("proxy_pass http://api:8080;", "return 204;")
            config = """daemon off;
master_process off;
pid logs/nginx.pid;
error_log stderr;
events {}
http {
    access_log off;
    client_body_temp_path temp/body;
    proxy_temp_path temp/proxy;
    fastcgi_temp_path temp/fastcgi;
    uwsgi_temp_path temp/uwsgi;
    scgi_temp_path temp/scgi;
""" + sites + "\n}\n"
            (root / "test.conf").write_text(config, encoding="utf-8")
            reservation.close()
            process = subprocess.Popen(["nginx", "-p", root.as_posix() + "/", "-c", "test.conf"], cwd=root)

            def request(path, agent="Mozilla/5.0", host="192.0.2.1:8080", method="GET"):
                connection = HTTPConnection("127.0.0.1", port, timeout=3)
                try:
                    connection.request(method, path, headers={"Host": host, "User-Agent": agent})
                    response = connection.getresponse()
                    return response.status, response.getheader("Location"), response.read()
                finally:
                    connection.close()

            try:
                for _ in range(100):
                    if process.poll() is not None:
                        self.fail("nginx exited before accepting requests")
                    try:
                        with socket.create_connection(("127.0.0.1", port), timeout=0.1):
                            break
                    except OSError:
                        time.sleep(0.02)
                for entry in ("/", "/index.html?next=https://other.example"):
                    for method in ("GET", "HEAD"):
                        self.assertEqual(request(entry, method=method)[:2], (302, "https://192.0.2.1:8443/"))
                self.assertEqual(request("/?desktop=1.0.31", "IM Electron/35.0.0"), (200, None, b"IM"))
                self.assertEqual(request("/", host="other.example"), (200, None, b"IM"))
                self.assertEqual(request("/api/desktop-updates/windows-x64/latest")[0], 204)
                self.assertEqual(request("/api/auth/github/start", method="POST")[0], 204)
            finally:
                process.terminate()
                process.wait(timeout=5)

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
