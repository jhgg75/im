"""Bounded authenticated SignalR text-chat benchmark for the isolated test instance."""
import argparse
import asyncio
import base64
from collections import Counter
from contextlib import closing
import json
import math
import os
from pathlib import Path
import sqlite3
import time
import uuid

import aiohttp

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from websockets.asyncio.client import connect

RS = "\x1e"
WORK = Path(os.environ.get('IM_LOAD_WORK', '/work'))


def active_indices(target, ratio):
    count = min(target, math.ceil(target * ratio))
    return [index * target // count for index in range(count)] if count else []


def percentile(values, quantile):
    if not values:
        return None
    ordered = sorted(values)
    return round(ordered[max(0, math.ceil(len(ordered) * quantile) - 1)], 2)


class Metrics:
    def __init__(self, label):
        self.label = label
        self.counts = Counter()
        self.pending = {}
        self.seen = set()
        self.ack_ms, self.delivery_ms, self.loop_ms = [], [], []
        self.requests = {}

    def receive(self, receiver, message):
        try:
            content = json.loads(message["content"])
            nonce = content["loadMessage"]
        except (KeyError, TypeError, ValueError):
            return
        record = self.pending.get(nonce)
        if not nonce.startswith(self.label + ":"):
            return
        identity = (nonce, receiver)
        if identity in self.seen:
            self.counts["duplicates"] += 1
            return
        self.seen.add(identity)
        if record is None:
            return
        if receiver not in record["expected"]:
            self.counts["unexpectedRecipients"] += 1
            return
        record["seen"].add(receiver)
        self.delivery_ms.append((time.monotonic() - record["started"]) * 1000)
        if record["accepted"]:
            self.counts["deliveryReceived"] += 1
        if record["accepted"] and record["seen"] == record["expected"]:
            self.pending.pop(nonce, None)

    def summary(self):
        offered = self.counts["offered"]
        expected = self.counts["deliveryExpected"]
        return {**{name: self.counts[name] for name in ["offered", "attempted", "accepted", "failed", "pacingMisses", "deliveryExpected", "deliveryReceived", "duplicates", "unexpectedRecipients", "disconnects", "decodeErrors"]},
                "sendSuccessRatio": self.counts["accepted"] / offered if offered else None,
                "deliveryRatio": self.counts["deliveryReceived"] / expected if expected else None,
                "ackP50Ms": percentile(self.ack_ms, .5), "ackP95Ms": percentile(self.ack_ms, .95), "ackP99Ms": percentile(self.ack_ms, .99),
                "deliveryP95Ms": percentile(self.delivery_ms, .95), "clientLoopP95Ms": percentile(self.loop_ms, .95),
                "errors": {key.removeprefix('error_'): value for key, value in self.counts.items() if key.startswith('error_')}}


class Hub:
    def __init__(self, owner, index, player):
        self.owner, self.index, self.player = owner, index, player
        self.sender = AESGCM(base64.b64decode(player["sendKey"]))
        self.receiver = AESGCM(base64.b64decode(player["receiveKey"]))
        self.pending = {}
        self.sequence = 0
        self.socket = None
        self.open = False
        self.intentional = False
        self.last_send = 0

    async def start(self):
        self.socket = await connect(self.owner.base.replace("http", "ws", 1) + "/hubs/chat",
            additional_headers={"Authorization": "Bearer " + self.player["token"]}, open_timeout=12, close_timeout=1,
            ping_interval=None, max_size=131072, max_queue=1, compression=None, proxy=None)
        await self.send({"protocol": "json", "version": 1})
        first = await asyncio.wait_for(self.socket.recv(), 12)
        packets = first.decode() if isinstance(first, bytes) else first
        messages = [json.loads(part) for part in packets.split(RS) if part]
        if not messages or messages[0].get("error"):
            raise RuntimeError("SignalR handshake rejected")
        self.open = True
        for packet in messages[1:]:
            self.packet(packet)
        self.read_task = asyncio.create_task(self.read())

    async def send(self, packet):
        await self.socket.send(json.dumps(packet, separators=(",", ":")) + RS)
        self.last_send = time.monotonic()

    def packet(self, packet):
        if packet.get("type") == 3:
            future = self.pending.pop(packet.get("invocationId"), None)
            if future and not future.done():
                if "error" in packet:
                    future.set_exception(RuntimeError("Hub invocation rejected"))
                else:
                    future.set_result(packet.get("result"))
        elif packet.get("type") == 1 and packet.get("target") == "ReceiveMessage":
            if self.owner.current:
                try:
                    message = self.unseal("realtime", packet["arguments"][0])
                    self.owner.current.receive(self.player["id"], message)
                except Exception:
                    self.owner.current.counts["decodeErrors"] += 1
        elif packet.get("type") == 7:
            self.open = False

    async def read(self):
        try:
            async for raw in self.socket:
                for part in (raw.decode() if isinstance(raw, bytes) else raw).split(RS):
                    if part:
                        self.packet(json.loads(part))
        except Exception:
            pass
        finally:
            self.open = False
            if not self.owner.closing and not self.intentional:
                self.owner.disconnects += 1
                if self.owner.current:
                    self.owner.current.counts["disconnects"] += 1
            for future in self.pending.values():
                if not future.done():
                    future.set_exception(ConnectionError("WebSocket closed"))
            self.pending.clear()

    def seal(self, purpose, value):
        nonce = os.urandom(12)
        blob = nonce + self.sender.encrypt(nonce, json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode(), purpose.encode())
        return {"session": self.player["session"], "payload": base64.b64encode(blob).decode()}

    def unseal(self, purpose, envelope):
        blob = base64.b64decode(envelope["payload"])
        return json.loads(self.receiver.decrypt(blob[:12], blob[12:], purpose.encode()))

    async def invoke(self, method, envelope):
        self.sequence += 1
        identity = str(self.sequence)
        future = asyncio.get_running_loop().create_future()
        self.pending[identity] = future
        try:
            await self.send({"type": 1, "invocationId": identity, "target": method, "arguments": [envelope]})
            return await asyncio.wait_for(future, 10)
        finally:
            self.pending.pop(identity, None)


class Benchmark:
    def __init__(self, args, fixture):
        self.args, self.users = args, fixture["users"]
        self.base = os.environ["IM_LOAD_BASE_URL"]
        if self.base != "http://api:8080" and not self.base.startswith("http://127.0.0.1:"):
            raise ValueError("Benchmark is restricted to the isolated test API")
        self.run = fixture["run"] + ':' + uuid.uuid4().hex[:8]
        self.hubs = {}
        self.recipients = {}
        for player in self.users:
            for kind in ["private", "group"]:
                self.recipients.setdefault(player[kind], set()).add(player["id"])
        self.current = None
        self.closing = False
        self.disconnects = 0
        self.connection_errors = Counter()
        self.results = []
        self.http = None

    async def ramp(self, target):
        semaphore = asyncio.Semaphore(40)
        async def one(index):
            async with semaphore:
                hub = Hub(self, index, self.users[index])
                try:
                    await hub.start()
                    self.hubs[index] = hub
                except Exception as error:
                    self.connection_errors[type(error).__name__] += 1
                    if hub.socket:
                        await hub.socket.close()
        missing = [index for index in range(target) if index not in self.hubs or not self.hubs[index].open]
        for offset in range(0, len(missing), 100):
            started = time.monotonic()
            await asyncio.gather(*(one(index) for index in missing[offset:offset + 100]))
            if sum(self.connection_errors.values()) > max(5, target * .01):
                break
            await asyncio.sleep(max(0, 1 - (time.monotonic() - started)))
            (WORK / 'progress.json').write_text(json.dumps({'event':'ramp','target':target,'connected':sum(hub.open for hub in self.hubs.values()),'errors':dict(self.connection_errors)}), encoding='utf-8')
        print(json.dumps({"event": "ramp", "target": target, "connected": sum(hub.open for hub in self.hubs.values()), "errors": dict(self.connection_errors)}), flush=True)

    async def resize(self, target):
        removed = [index for index in self.hubs if index >= target or not self.hubs[index].open]
        for offset in range(0, len(removed), 100):
            batch = [self.hubs.pop(index) for index in removed[offset:offset + 100]]
            for hub in batch:
                hub.intentional = True
            await asyncio.gather(*(hub.socket.close() for hub in batch), return_exceptions=True)
        await self.ramp(target)

    def persisted(self, metrics):
        ids = list(metrics.requests)
        if not ids:
            return {"attemptedPersisted": 0, "acknowledgedMissingAtCheck": 0, "unconfirmedPersisted": 0}
        file = Path(os.environ.get("IM_LOAD_DATA", "/data")) / "IMDatabase.db"
        with closing(sqlite3.connect(file.resolve().as_uri() + '?mode=ro', uri=True, timeout=3)) as database:
            found = set()
            for offset in range(0, len(ids), 400):
                batch = ids[offset:offset + 400]
                rows = database.execute('SELECT Id FROM Messages WHERE Id IN (' + ','.join('?' for _ in batch) + ')', [identity.upper() for identity in batch])
                found.update(row[0].lower() for row in rows)
        return {"attemptedPersisted": len(found),
                "acknowledgedMissingAtCheck": sum(accepted and identity not in found for identity, accepted in metrics.requests.items()),
                "unconfirmedPersisted": sum(not metrics.requests[identity] for identity in found)}

    async def heartbeats(self):
        while not self.closing:
            now = time.monotonic()
            for hub in list(self.hubs.values()):
                if hub.open and now - hub.last_send > 15:
                    try:
                        await hub.send({"type": 6})
                    except Exception:
                        pass
            await asyncio.sleep(.25)

    async def measure(self, target, seconds, group_share):
        metrics = Metrics(self.run + ":" + str(len(self.results)))
        self.current = metrics
        indices = active_indices(target, 0 if self.args.idle else self.args.active_ratio)
        active = [(index, self.hubs.get(index)) for index in indices]
        online_ids = {hub.player['id'] for index, hub in self.hubs.items() if index < target and hub.open}
        expected_rate = len(indices) / self.args.send_interval
        start = time.monotonic() + .25
        end = start + seconds
        due = {identity: start + index * self.args.send_interval / max(1, len(active)) for index, (identity, _) in enumerate(active)}
        busy, tasks = set(), set()
        offered_sequence = 0
        early = False
        async def send(hub, nonce, group):
            cid = hub.player["group" if group else "private"]
            expected = self.recipients[cid] & online_ids
            record = {"expected": expected, "seen": set(), "started": time.monotonic(), "accepted": False}
            metrics.pending[nonce] = record
            content = json.dumps({"loadMessage": nonce, "text": "独立容量测试消息" * 10}, ensure_ascii=False, separators=(",", ":"))
            metrics.counts["attempted"] += 1
            identity = str(uuid.uuid4())
            metrics.requests[identity] = False
            try:
                envelope = hub.seal("send", {"clientMessageId": identity, "conversationId": cid, "messageType": 1, "content": content})
                if self.args.transport == 'http':
                    async with self.http.post(self.base + '/api/messages', json=envelope, headers={'Authorization': 'Bearer ' + hub.player['token']}) as response:
                        if response.status != 200:
                            metrics.counts['error_HTTP_' + str(response.status)] += 1
                            raise RuntimeError('HTTP send rejected')
                        payload = await response.json()
                        if not payload.get('success'):
                            raise RuntimeError('Send rejected')
                        result = payload['data']
                else:
                    result = await hub.invoke("SendMessage", envelope)
                response = hub.unseal("send", result)
                if response.get("content") != content or response.get('id') != identity:
                    raise RuntimeError("Unexpected acknowledgement content")
                metrics.ack_ms.append((time.monotonic() - record["started"]) * 1000)
                record["accepted"] = True
                metrics.counts["accepted"] += 1
                metrics.requests[identity] = True
                metrics.counts["deliveryExpected"] += len(expected)
                metrics.counts["deliveryReceived"] += len(record["seen"])
                if record["seen"] == expected:
                    metrics.pending.pop(nonce, None)
            except Exception as error:
                metrics.counts["failed"] += 1
                metrics.counts["error_" + type(error).__name__] += 1
                metrics.pending.pop(nonce, None)
            finally:
                busy.discard(hub.index)
        previous = time.monotonic()
        next_progress = start
        while time.monotonic() < end:
            now = time.monotonic()
            metrics.loop_ms.append(max(0, now - previous - .02) * 1000)
            previous = now
            for identity, hub in active:
                if now >= due[identity]:
                    missed = int((now - due[identity]) // self.args.send_interval)
                    due[identity] += (missed + 1) * self.args.send_interval
                    metrics.counts["offered"] += missed + 1
                    metrics.counts["pacingMisses"] += missed
                    if identity in busy or hub is None or not hub.open:
                        metrics.counts["pacingMisses"] += 1
                        continue
                    offered_sequence += 1
                    nonce = metrics.label + ":" + str(offered_sequence)
                    busy.add(hub.index)
                    group = group_share > 0 and math.floor(offered_sequence * group_share) > math.floor((offered_sequence - 1) * group_share)
                    task = asyncio.create_task(send(hub, nonce, group))
                    tasks.add(task)
                    task.add_done_callback(tasks.discard)
            if now >= next_progress:
                progress = {"event": "progress", "target": target, "connectedOnline":sum(hub.open for index,hub in self.hubs.items() if index < target), "elapsed": round(max(0, now - start)), **metrics.summary()}
                (WORK / 'progress.json').write_text(json.dumps(progress), encoding="utf-8")
                print(json.dumps(progress), flush=True)
                next_progress = now + 15
            if metrics.counts["failed"] > 30 and metrics.counts["failed"] / max(1, metrics.counts["offered"]) > .1:
                early = True
                break
            await asyncio.sleep(.02)
        if tasks:
            await asyncio.gather(*list(tasks), return_exceptions=True)
        deadline = time.monotonic() + 10
        while any(record["accepted"] for record in metrics.pending.values()) and time.monotonic() < deadline:
            await asyncio.sleep(.1)
        result = {"targetOnline": target, "connectedOnline": sum(hub.open for index, hub in self.hubs.items() if index < target),
                  "scenario": "online-idle" if self.args.idle else "private" if group_share == 0 else "20-member-groups" if group_share == 1 else "mixed-20-member-groups", "groupShare": group_share,
                  "requestedSeconds": seconds, "measurementSeconds": round(max(0, min(seconds, time.monotonic() - start)), 2),
                  "expectedMessagesPerSecond": expected_rate, "stoppedEarly": early, **metrics.summary(), **self.persisted(metrics)}
        result["clientBottleneck"] = (result["clientLoopP95Ms"] or 0) > 200
        transport_ok = self.args.idle or ((result["sendSuccessRatio"] or 0) >= .999 and (result["deliveryRatio"] or 0) >= .999 and (result["ackP95Ms"] or float('inf')) <= 1000 and (result["deliveryP95Ms"] or float('inf')) <= 2000 and result['acknowledgedMissingAtCheck'] == 0 and result["offered"] >= expected_rate * seconds * .995)
        result["stable"] = not early and not result["clientBottleneck"] and result["connectedOnline"] >= target * .999 and result["duplicates"] == 0 and result["unexpectedRecipients"] == 0 and metrics.counts["decodeErrors"] == 0 and result["disconnects"] == 0 and transport_ok
        self.results.append(result)
        self.save()
        print(json.dumps({"event": "stage", **result}), flush=True)
        self.current = None
        return result["stable"]

    def save(self):
        report = {"run": self.run, "activeRatio": 0 if self.args.idle else self.args.active_ratio, "sendIntervalSeconds": self.args.send_interval, "sendTransport": self.args.transport, "transport": "authenticated HTTP or SignalR sends; SignalR WebSocket delivery; AES-256-GCM envelopes",
                  "excludes": ["login/password hashing throughput", "TLS or public WAN bandwidth", "image/video uploads", "long-term multi-hour soak"],
                  "stages": self.results, "connectionErrors": dict(self.connection_errors), "unexpectedDisconnects": self.disconnects,
                  "largestVerifiedPrivateCohort": max([row["targetOnline"] for row in self.results if row["stable"] and row["groupShare"] == 0 and not self.args.idle] or [0]),
                  "largestConfirmedCohort": max([row['targetOnline'] for row in self.results if row['stable'] and row['requestedSeconds'] >= self.args.confirm_seconds] or [0])}
        (WORK / 'report.json').write_text(json.dumps(report, indent=2), encoding="utf-8")

    async def run_all(self):
        pinger = asyncio.create_task(self.heartbeats())
        maximum = 0
        failed = None
        self.http = aiohttp.ClientSession(connector=aiohttp.TCPConnector(limit=512), timeout=aiohttp.ClientTimeout(total=10), cookie_jar=aiohttp.DummyCookieJar(), trust_env=False)
        try:
            for target in self.args.stages:
                await self.ramp(target)
                duration = self.args.final_seconds if target == self.args.stages[-1] else self.args.seconds
                if not await self.measure(target, duration, self.args.workload_share):
                    failed = target
                    break
                maximum = target
            if failed and self.args.refine:
                high = failed
                for _ in range(self.args.refine_steps):
                    target = ((maximum + high) // 2) // self.args.resolution * self.args.resolution
                    if target <= maximum or target >= high or target < 2:
                        break
                    await self.resize(target)
                    if await self.measure(target, self.args.seconds, self.args.workload_share):
                        maximum = target
                    else:
                        high = target
            if maximum:
                while maximum:
                    await self.resize(maximum)
                    confirmed = any(row['stable'] and row['targetOnline'] == maximum and row['requestedSeconds'] >= self.args.confirm_seconds for row in self.results)
                    if confirmed or await self.measure(maximum, self.args.confirm_seconds, self.args.workload_share):
                        break
                    maximum = max([row['targetOnline'] for row in self.results if row['stable'] and row['targetOnline'] < maximum] or [0])
                if maximum and not self.args.idle and self.args.workload_share == 0 and not self.args.skip_mixed:
                    await self.measure(maximum, self.args.confirm_seconds, self.args.group_share)
        finally:
            self.closing = True
            pinger.cancel()
            for offset in range(0, len(self.hubs), 200):
                batch = list(self.hubs.values())[offset:offset + 200]
                await asyncio.gather(*(hub.socket.close() for hub in batch), return_exceptions=True)
            await self.http.close()
            self.save()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stages", default="100,500,1000,2500,5000,7500,10000")
    parser.add_argument("--seconds", type=int, default=90)
    parser.add_argument("--final-seconds", type=int, default=600)
    parser.add_argument("--confirm-seconds", type=int, default=300)
    parser.add_argument("--group-share", type=float, default=.2)
    parser.add_argument('--workload-share', type=float, default=0)
    parser.add_argument('--active-ratio', type=float, default=.1)
    parser.add_argument('--send-interval', type=float, default=5)
    parser.add_argument('--transport', choices=['http', 'hub'], default='http')
    parser.add_argument('--idle', action='store_true')
    parser.add_argument('--skip-mixed', action='store_true')
    parser.add_argument('--refine', action='store_true')
    parser.add_argument('--resolution', type=int, default=20)
    parser.add_argument('--refine-steps', type=int, default=3)
    args = parser.parse_args()
    args.stages = [int(value) for value in args.stages.split(',')]
    if args.stages != sorted(set(args.stages)) or not all(2 <= value <= 10000 and value % 2 == 0 for value in args.stages):
        raise ValueError("Invalid bounded cohort stages")
    if not all(10 <= value <= 600 for value in [args.seconds, args.final_seconds, args.confirm_seconds]) or not 0 <= args.group_share <= 1:
        raise ValueError("Invalid bounded durations or workload mix")
    if not 0 <= args.workload_share <= 1 or not 0 < args.active_ratio <= 1 or not .1 <= args.send_interval <= 30 or args.resolution < 2 or args.resolution % 2 or not 0 <= args.refine_steps <= 6:
        raise ValueError('Invalid bounded activity or refinement settings')
    marker = json.loads((WORK / 'marker.json').read_text())
    if marker.get("kind") != "imapp-disposable-load-test":
        raise ValueError("Disposable environment marker required")
    fixture = json.loads((WORK / 'players.json').read_text())
    if fixture["run"] != marker["run"] or args.stages[-1] > len(fixture["users"]):
        raise ValueError("Cohort does not match the marked test environment")
    asyncio.run(Benchmark(args, fixture).run_all())
