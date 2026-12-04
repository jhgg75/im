"""Seed only the marked disposable database, with API-issued template records."""
import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import sqlite3
import sys
import time
import urllib.request
import uuid

WORK = Path(os.environ.get("IM_LOAD_WORK", "/work"))
DATA = Path(os.environ.get("IM_LOAD_DATA", "/data"))


def write_private(file, value):
    file.write_text(json.dumps(value, separators=(",", ":")), encoding="utf-8")
    file.chmod(0o600)


def marked():
    marker = json.loads((WORK / "marker.json").read_text())
    if marker.get("kind") != "imapp-disposable-load-test":
        raise ValueError("Missing disposable environment marker")
    return json.loads((WORK / "secrets.json").read_text())


def bootstrap():
    marked()
    base = os.environ["IM_LOAD_BASE_URL"]
    if base not in ["http://api:8080"] and not base.startswith("http://127.0.0.1:"):
        raise ValueError("Only the internal test API is permitted")
    if (WORK / "template.json").exists():
        print("Existing test template retained")
        return
    def api(route, body, token=None):
        request = urllib.request.Request(base + route, data=json.dumps(body).encode(), headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {})})
        with urllib.request.urlopen(request, timeout=30) as response:
            result = json.load(response)
        if not result.get("success"):
            raise RuntimeError("Fixture API rejected " + route)
        return result["data"]
    password = secrets.token_urlsafe(24)
    a = api("/api/auth/register", {"username": "load_template_a", "password": password, "clientType": "pc"})
    b = api("/api/auth/register", {"username": "load_template_b", "password": password, "clientType": "pc"})
    invitation = api("/api/friend-requests", {"receiverId": b["userId"]}, a["token"])
    api("/api/friend-requests/accept", {"requestId": invitation["id"]}, b["token"])
    private = api("/api/conversations/private", {"targetUserId": b["userId"]}, a["token"])
    group = api("/api/conversations/group", {"title": "load_template_group", "initialMembers": [b["userId"]], "maxMembers": 20}, a["token"])
    write_private(WORK / "template.json", {"a": a, "b": b, "private": private["id"], "group": group["id"]})
    print("API-issued templates created in disposable environment")


def b64url(value):
    return base64.urlsafe_b64encode(value).decode().rstrip("=")


def seed(count):
    config = marked()
    if not 20 <= count <= 10000 or count % 20:
        raise ValueError("Seed size must be a multiple of twenty, at most 10000")
    if (WORK / "players.json").exists():
        if len(json.loads((WORK / "players.json").read_text())["users"]) != count:
            raise ValueError("Existing cohort has a different size")
        print("Existing isolated cohort retained")
        return
    template = json.loads((WORK / "template.json").read_text())
    file = DATA / "IMDatabase.db"
    if not file.is_file():
        raise ValueError("Disposable database missing")
    db = sqlite3.connect(file)
    db.row_factory = sqlite3.Row
    existing = db.execute("SELECT Username FROM Users").fetchall()
    if sorted(row[0] for row in existing) != ["load_template_a", "load_template_b"]:
        raise ValueError("Refusing to seed a database containing any non-template accounts")
    def row(table, query, parameters):
        result = db.execute("SELECT * FROM " + table + " WHERE " + query, parameters).fetchone()
        if result is None:
            raise ValueError("Template row missing: " + table)
        return dict(result)
    def insert(table, value):
        fields = list(value)
        db.execute('INSERT INTO ' + table + ' (' + ','.join('"' + name + '"' for name in fields) + ') VALUES (' + ','.join('?' for _ in fields) + ')', [value[name] for name in fields])
    a_id = template["a"]["userId"].upper()
    user_template = row("Users", "Id = ?", (a_id,))
    private_template = row("Conversations", "Id = ?", (template["private"].upper(),))
    group_template = row("Conversations", "Id = ?", (template["group"].upper(),))
    member_template = row("ConversationMembers", "ConversationId = ?", (template["private"].upper(),))
    summary_template = row("UserConversationSummaries", "ConversationId = ?", (template["private"].upper(),))
    claims = json.loads(base64.urlsafe_b64decode(template["a"]["token"].split('.')[1] + "=="))
    root = hmac.new(base64.b64decode(config["encryptionKey"]), b"IMApp wire protection v1", hashlib.sha256).digest()
    users = []
    with db:
        for index in range(count):
            uid, session = uuid.uuid4(), uuid.uuid4()
            username = "load_user_" + str(index).zfill(5)
            record = {**user_template, "Id": str(uid).upper(), "Username": username, "Nickname": username,
                      "PcSessionId": str(session).upper(), "MobileSessionId": None, "GitHubUserId": None, "GiteeUserId": None,
                      "Email": None, "PhoneNumber": None}
            insert("Users", record)
            payload = {key: str(uid) if str(value).lower() == template["a"]["userId"].lower() else username if value in [template["a"]["username"], template["a"].get("nickname")] else value for key, value in claims.items()}
            payload.update({"im_client_type": "pc", "im_client_session": session.hex, "exp": int(time.time()) + 14400})
            header, body = b64url(b'{"alg":"HS256","typ":"JWT"}'), b64url(json.dumps(payload, separators=(",", ":")).encode())
            signed = header + '.' + body
            token = signed + '.' + b64url(hmac.new(config["jwtKey"].encode(), signed.encode(), hashlib.sha256).digest())
            wire_session = b64url(secrets.token_bytes(16))
            key = lambda label: base64.b64encode(hmac.new(root, label.encode(), hashlib.sha256).digest()).decode()
            users.append({"id": str(uid), "token": token, "session": wire_session, "sendKey": key("send:" + uid.hex + ':' + wire_session), "receiveKey": key("receive:" + uid.hex)})
        def conversation(template_row, participants, group):
            cid = str(uuid.uuid4())
            record = {**template_row, "Id": cid.upper(), "CreatorId": participants[0]["id"].upper(), "ActiveMemberCount": len(participants),
                      "MessageCount": 0, "LastMessageId": None, "LastMessageSequence": 0, "LastMessageAt": None}
            if group:
                record["Title"] = "load_group_" + cid[:8]
            insert("Conversations", record)
            for index, player in enumerate(participants):
                member = {**member_template, "Id": str(uuid.uuid4()).upper(), "ConversationId": cid.upper(), "UserId": player["id"].upper(), "Role": 2 if group and index == 0 else 0,
                          "InviterId": None, "LastReadSequence": 0, "JoinedBySequence": 0, "LastReadMessageId": None, "LastReadTime": None}
                insert("ConversationMembers", member)
                summary = {**summary_template, "Id": str(uuid.uuid4()).upper(), "UserId": player["id"].upper(), "ConversationId": cid.upper(), "ConversationType": 2 if group else 1,
                           "ConversationTitle": record["Title"] if group else "load_peer", "LastMessageId": None, "LastMessageSequence": 0, "LastMessageContent": None,
                           "LastMessageType": None, "LastMessageSenderId": None, "LastMessageTime": None, "UnreadCount": 0, "LastReadSequence": 0, "LastReadMessageId": None, "LastReadTime": None}
                insert("UserConversationSummaries", summary)
                player["group" if group else "private"] = cid
        for offset in range(0, count, 2):
            conversation(private_template, users[offset:offset + 2], False)
        for offset in range(0, count, 20):
            conversation(group_template, users[offset:offset + 20], True)
    assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    db.close()
    write_private(WORK / "players.json", {"run": config["run"], "users": users})
    print("Prepared", count, "isolated users, private pairs and twenty-member groups; no tokens printed")


if __name__ == "__main__":
    if sys.argv[1] == "bootstrap":
        bootstrap()
    elif sys.argv[1] == "seed":
        seed(int(sys.argv[2]))
    else:
        raise ValueError("Unknown preparation operation")
