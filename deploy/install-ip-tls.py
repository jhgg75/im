"""Validate and atomically install an IM IP certificate, optionally reloading Nginx."""
import argparse
import ipaddress
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile


def install(address, lineage, tls_directory, container=None, run=subprocess.run):
    address = str(ipaddress.ip_address(address))
    if container and not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}", container):
        raise ValueError("Invalid container name")
    lineage = Path(lineage).resolve(strict=True)
    tls_directory = Path(tls_directory).resolve()
    if tls_directory == Path(tls_directory.anchor) or tls_directory == lineage:
        raise ValueError("Use a dedicated TLS directory")
    fullchain, key = lineage / "fullchain.pem", lineage / "privkey.pem"

    def command(*args):
        return run(list(args), check=True, capture_output=True).stdout

    # Both trust-chain and IP SAN verification must pass. Never install staging or self-signed certificates.
    command("openssl", "verify", "-purpose", "sslserver", "-verify_ip", address,
            "-untrusted", str(fullchain), str(fullchain))
    command("openssl", "x509", "-in", str(fullchain), "-noout", "-checkend", "86400")
    certificate_public_key = command("openssl", "x509", "-in", str(fullchain), "-pubkey", "-noout")
    private_public_key = command("openssl", "pkey", "-in", str(key), "-pubout")
    if certificate_public_key.strip() != private_public_key.strip():
        raise ValueError("Certificate and private key do not match")

    tls_directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(tls_directory, 0o700)
    generations = tls_directory / "generations"
    generations.mkdir(mode=0o700, exist_ok=True)
    current = tls_directory / "current"
    if current.exists() and not current.is_symlink():
        raise ValueError("The current certificate path must be a managed symlink")
    previous = os.readlink(current) if current.is_symlink() else None
    stage = Path(tempfile.mkdtemp(prefix="certificate-", dir=generations))
    shutil.copyfile(fullchain, stage / "cert.pem")
    shutil.copyfile(key, stage / "key.pem")
    os.chmod(stage / "cert.pem", 0o644)
    os.chmod(stage / "key.pem", 0o600)
    next_link = tls_directory / (stage.name + ".next")
    next_link.symlink_to(stage.relative_to(tls_directory), target_is_directory=True)
    os.replace(next_link, current)
    try:
        if container:
            command("docker", "exec", container, "nginx", "-t")
            command("docker", "exec", container, "nginx", "-s", "reload")
    except Exception:
        if previous is not None:
            next_link.symlink_to(previous, target_is_directory=True)
            os.replace(next_link, current)
        else:
            current.unlink()
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ip", required=True)
    parser.add_argument("--lineage", required=True, type=Path)
    parser.add_argument("--tls-dir", required=True, type=Path)
    parser.add_argument("--reload-container")
    arguments = parser.parse_args()
    try:
        install(arguments.ip, arguments.lineage, arguments.tls_dir, arguments.reload_container)
    except Exception as error:
        # Do not write certificate contents, private key data or command stdout to logs.
        raise SystemExit("IM TLS certificate installation failed: " + type(error).__name__) from None
    print("IM TLS certificate validated and installed")
