"""Serve the IP HTTPS site and upgrade old browser bookmarks before OAuth starts."""
import argparse
import ipaddress
from pathlib import Path


def render(source):
    marker = "server {"
    if source.count(marker) != 1 or "listen 443 ssl;" not in source:
        raise ValueError("Expected the existing production HTTPS server")
    server = source[source.index(marker):]
    if server.count("/etc/nginx/tls/cert.pem") != 1 or server.count("/etc/nginx/tls/key.pem") != 1:
        raise ValueError("Unexpected TLS paths")
    return server.replace("/etc/nginx/tls/cert.pem", "/etc/nginx/tls/current/cert.pem").replace(
        "/etc/nginx/tls/key.pem", "/etc/nginx/tls/current/key.pem")


def render_http_entry(source, address, https_port=443):
    # Leave the trial server in place. Only the registered IP gets this virtual host.
    ip = str(ipaddress.IPv4Address(address))
    if not 1 <= https_port <= 65535:
        raise ValueError("Invalid HTTPS port")
    authority = ip if https_port == 443 else f"{ip}:{https_port}"
    if source.count("server {") != 1 or "listen 80;" not in source or source.count("server_name _;") != 1:
        raise ValueError("Expected the existing HTTP trial server")
    server = source[source.index("server {"):].replace("server_name _;", f"server_name {ip};")
    # Legacy Electron blocks cross-origin navigation and must load IM to discover updates.
    # The user agent selects navigation only. API authorization stays unchanged.
    rules = r"""
map "$request_method:$http_user_agent" $im_upgrade_entry {
    default 0;
    ~*^(GET|HEAD):.*\bElectron/ 0;
    ~^(GET|HEAD): 1;
}
"""
    for entry in ("location = / {", "location = /index.html {"):
        if server.count(entry) != 1:
            raise ValueError("Missing or ambiguous chat entry")
        server = server.replace(entry, entry + f"\n        if ($im_upgrade_entry) {{ return 302 https://{authority}/; }}")
    return rules + server


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=Path(__file__).resolve().parents[1] / "frontend/nginx.conf")
    parser.add_argument("--http-source", type=Path, default=Path(__file__).resolve().parents[1] / "frontend/nginx.http.conf")
    parser.add_argument("--ip", required=True, help="Public IPv4 address on the certificate")
    parser.add_argument("--https-port", type=int, default=443)
    parser.add_argument("--output", type=Path, required=True)
    arguments = parser.parse_args()
    text = render(arguments.source.read_text(encoding="utf-8"))
    text += render_http_entry(arguments.http_source.read_text(encoding="utf-8"), arguments.ip, arguments.https_port)
    arguments.output.parent.mkdir(parents=True, exist_ok=True)
    arguments.output.write_text(text, encoding="utf-8")
