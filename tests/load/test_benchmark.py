import importlib.util
from pathlib import Path
import time
import os
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("benchmark", Path(__file__).with_name("benchmark.py"))
benchmark = importlib.util.module_from_spec(spec)
spec.loader.exec_module(benchmark)


class MetricsTests(unittest.TestCase):
    def record(self):
        metrics = benchmark.Metrics("run:1")
        metrics.pending["run:1:1"] = {"expected": {"sender", "peer"}, "seen": set(), "started": time.monotonic(), "accepted": False}
        return metrics

    def test_receipt_before_ack_is_not_double_counted(self):
        metrics = self.record()
        metrics.receive("peer", {"content": '{"loadMessage":"run:1:1"}'})
        self.assertEqual(metrics.counts["deliveryReceived"], 0)
        record = metrics.pending["run:1:1"]
        record["accepted"] = True
        metrics.counts["deliveryReceived"] += len(record["seen"])
        metrics.receive("sender", {"content": '{"loadMessage":"run:1:1"}'})
        self.assertEqual(metrics.counts["deliveryReceived"], 2)
        self.assertNotIn("run:1:1", metrics.pending)

    def test_duplicates_are_detected_after_delivery_finishes(self):
        metrics = self.record()
        metrics.pending["run:1:1"]["accepted"] = True
        for recipient in ["sender", "peer", "peer"]:
            metrics.receive(recipient, {"content": '{"loadMessage":"run:1:1"}'})
        self.assertEqual(metrics.counts["duplicates"], 1)
        self.assertEqual(metrics.counts["deliveryReceived"], 2)

    def test_foreign_recipient_is_not_counted_as_success(self):
        metrics = self.record()
        metrics.pending["run:1:1"]["accepted"] = True
        metrics.receive("stranger", {"content": '{"loadMessage":"run:1:1"}'})
        self.assertEqual(metrics.counts["unexpectedRecipients"], 1)
        self.assertEqual(metrics.counts["deliveryReceived"], 0)

    def test_pacing_misses_reduce_the_success_ratio(self):
        metrics = benchmark.Metrics("run:1")
        metrics.counts.update({"offered": 100, "accepted": 90, "pacingMisses": 10})
        self.assertEqual(metrics.summary()["sendSuccessRatio"], .9)

    def test_empty_samples_are_not_invented_as_zero_latency(self):
        self.assertIsNone(benchmark.percentile([], .95))
        self.assertEqual(benchmark.percentile(list(range(1, 101)), .95), 95)

    def test_idle_is_not_reported_as_zero_percent_successful_chat(self):
        summary = benchmark.Metrics('idle').summary()
        self.assertIsNone(summary['sendSuccessRatio'])
        self.assertIsNone(summary['deliveryRatio'])

    def test_activity_selection_preserves_the_requested_open_rate(self):
        self.assertEqual(benchmark.active_indices(20, .1), [0, 10])
        self.assertEqual(benchmark.active_indices(10, 1), list(range(10)))
        self.assertEqual(benchmark.active_indices(10000, 0), [])

    def test_reconciliation_distinguishes_lost_acknowledgements_from_missing_persistence(self):
        with tempfile.TemporaryDirectory() as root:
            database = sqlite3.connect(Path(root) / 'IMDatabase.db')
            database.execute('CREATE TABLE Messages (Id TEXT PRIMARY KEY)')
            database.executemany('INSERT INTO Messages VALUES (?)', [('ONE',), ('TWO',)])
            database.commit(); database.close()
            metrics = benchmark.Metrics('run')
            metrics.requests.update({'one': True, 'two': False, 'three': True})
            with patch.dict(os.environ, {'IM_LOAD_DATA': root}):
                result = benchmark.Benchmark.persisted(None, metrics)
            self.assertEqual(result, {'attemptedPersisted': 2, 'acknowledgedMissingAtCheck': 1, 'unconfirmedPersisted': 1})


if __name__ == "__main__":
    unittest.main()
