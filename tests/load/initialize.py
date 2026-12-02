"""Create independent load-test settings; never read production secrets."""
import argparse
import base64
import json
import os
from pathlib import Path
import re
import secrets


def initialize(root, image):
    root = root.resolve()
    if not re.fullmatch(r"[A-Za-z0-9_./:@-]+", image):
        raise ValueError("Invalid image reference")
    root.mkdir(parents=True, exist_ok=True)
    marker = root / "state" / "marker.json"
    if (root / ".env").exists() or (root / "data" / "IMDatabase.db").exists():
        if not marker.exists() or json.loads(marker.read_text())["kind"] != "imapp-disposable-load-test":
            raise ValueError("Refusing an unmarked existing environment")
        print("Existing marked test environment retained")
        return
    for directory in ["state", "data", "logs", "uploads"]:
        (root / directory).mkdir(mode=0o700, exist_ok=True)
    config = {"jwtKey": base64.b64encode(secrets.token_bytes(48)).decode(),
              "encryptionKey": base64.b64encode(secrets.token_bytes(32)).decode(), "run": secrets.token_hex(8)}
    (root / "state" / "secrets.json").write_text(json.dumps(config), encoding="utf-8")
    os.chmod(root / "state" / "secrets.json", 0o600)
    marker.write_text(json.dumps({"kind": "imapp-disposable-load-test", "run": config["run"]}), encoding="utf-8")
    (root / ".env").write_text("\n".join(["IM_LOAD_API_IMAGE=" + image,
        "IM_LOAD_JWT_KEY=" + config["jwtKey"], "IM_LOAD_ENCRYPTION_KEY=" + config["encryptionKey"],
        "IM_LOAD_API_CPUS=1.5", "IM_LOAD_API_MEMORY=768m", "IM_LOAD_CLIENT_CPUS=0.75", "IM_LOAD_CLIENT_MEMORY=768m", ""]), encoding="utf-8")
    os.chmod(root / ".env", 0o600)
    print("Independent marked test environment initialized; keys not printed")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument("--image", required=True)
    arguments = parser.parse_args()
    initialize(arguments.root, arguments.image)
