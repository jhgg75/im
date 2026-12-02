#!/usr/bin/env python3
"""Repair the existing IM-only GitHub route without restarting the API."""
import argparse
import fcntl
import http.client
import ipaddress
import json
import os
from pathlib import Path
import re
import socket
import ssl
import subprocess
import tempfile
import urllib.request


def public_address(value, networks):
    try:
        address = ipaddress.ip_address(value)
        return address.version == 4 and address.is_global and any(address in network for network in networks)
    except ValueError:
        return False


def json_response(url):
    request = urllib.request.Request(url, headers={"User-Agent": "IMApp-Route-Health/1.0", "Accept": "application/json"})
    with urllib.request.urlopen(request, timeout=6) as response:
        content = response.read(512 * 1024 + 1)
        if len(content) > 512 * 1024:
            raise ValueError("Oversized public DNS or GitHub metadata")
        return json.loads(content)


def reachable(address):
    # The original hostname is still used for SNI and normal certificate verification.
    # No OAuth credentials are ever sent by this probe.
    try:
        with socket.create_connection((address, 443), timeout=3) as connection:
            with ssl.create_default_context().wrap_socket(connection, server_hostname="github.com") as secure:
                secure.settimeout(3)
                secure.sendall(b"GET /login/oauth/access_token HTTP/1.1\r\nHost: github.com\r\nUser-Agent: IMApp-Route-Health/1.0\r\nConnection: close\r\n\r\n")
                response = http.client.HTTPResponse(secure)
                response.begin()
                return 200 <= response.status < 500
    except (OSError, ssl.SSLError, http.client.HTTPException):
        return False


def replace_config(content, address):
    updated, count = re.subn(r"^IM_GITHUB_IPV4=[^\r\n]*", "IM_GITHUB_IPV4=" + address, content, flags=re.M)
    if count != 1:
        raise ValueError("Expected one existing private GitHub route setting")
    return updated


def replace_hosts(content, address):
    lines, count = [], 0
    for line in content.splitlines(keepends=True):
        fields = line.split("#", 1)[0].split()
        if "github.com" in fields[1:]:
            if fields[1:] != ["github.com"]:
                raise ValueError("Refusing to change a shared hosts entry")
            line, count = address + " github.com\n", count + 1
        lines.append(line)
    if count != 1:
        raise ValueError("Expected one existing API-only GitHub hosts entry")
    return "".join(lines)


def choose_address(current, networks, candidates, probe=reachable):
    for candidate in dict.fromkeys([current, *candidates]):
        if public_address(candidate, networks) and probe(candidate):
            return candidate
    raise RuntimeError("No verified reachable GitHub route; existing configuration retained")


def save_private(file, content):
    metadata = file.stat()
    descriptor, temporary = tempfile.mkstemp(prefix=".oauth-route-", dir=file.parent)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8", newline="") as stream:
            os.fchmod(stream.fileno(), 0o600)
            os.fchown(stream.fileno(), metadata.st_uid, metadata.st_gid)
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, file)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def refresh(project, container):
    file = project / ".oauth.env"
    content = file.read_text(encoding="utf-8")
    match = re.search(r"^IM_GITHUB_IPV4=([^\r\n]+)", content, flags=re.M)
    if match is None:
        raise ValueError("Private GitHub route is not configured; no changes made")
    current = match.group(1)
    networks = [ipaddress.ip_network(value) for value in json_response("https://api.github.com/meta")["web"]]
    if public_address(current, networks) and reachable(current):
        print("GitHub route healthy; no changes")
        return
    candidates = []
    try:
        candidates.extend(result[4][0] for result in socket.getaddrinfo("github.com", 443, socket.AF_INET, socket.SOCK_STREAM))
    except OSError:
        pass
    for resolver in ("https://dns.alidns.com/resolve?name=github.com&type=A", "https://dns.google/resolve?name=github.com&type=A"):
        try:
            candidates.extend(answer["data"] for answer in json_response(resolver).get("Answer", []) if answer.get("type") == 1)
        except (OSError, ValueError, KeyError):
            continue
    selected = choose_address(current, networks, candidates)
    command = ["docker", "exec", container]
    hosts = subprocess.check_output([*command, "cat", "/etc/hosts"], text=True, timeout=10)
    updated_hosts = replace_hosts(hosts, selected)
    updated_config = replace_config(content, selected)
    subprocess.run(["docker", "exec", "-i", "-u", "0", container, "sh", "-c", "cat > /etc/hosts"],
                   input=updated_hosts, text=True, check=True, timeout=10)
    save_private(file, updated_config)
    print("GitHub route recovered after official range and TLS checks; API not restarted")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project-dir", required=True, type=Path)
    parser.add_argument("--container", default="imapp-api")
    arguments = parser.parse_args()
    try:
        with open("/run/lock/imapp-github-route.lock", "w") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            refresh(arguments.project_dir.resolve(strict=True), arguments.container)
    except BlockingIOError:
        pass
    except Exception as exception:
        # Never print configuration or external response bodies.
        print("GitHub route check failed: " + type(exception).__name__)
        raise SystemExit(1)
