"""Reuse the production TLS server alongside the HTTP trial's shared upgrade map."""
import argparse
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


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=Path(__file__).resolve().parents[1] / "frontend/nginx.conf")
    parser.add_argument("--output", type=Path, required=True)
    arguments = parser.parse_args()
    text = render(arguments.source.read_text(encoding="utf-8"))
    arguments.output.parent.mkdir(parents=True, exist_ok=True)
    arguments.output.write_text(text, encoding="utf-8")
