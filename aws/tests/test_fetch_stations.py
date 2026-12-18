import importlib.util
import os
import sys
import types
import unittest

from datetime import datetime, timedelta, timezone
from unittest.mock import patch


# Mock boto3 before importing the Lambda module.
fake_boto3 = types.ModuleType("boto3")
fake_boto3.resource = lambda *args, **kwargs: types.SimpleNamespace(
    Table=lambda name: object()
)
fake_boto3.client = lambda *args, **kwargs: object()
sys.modules["boto3"] = fake_boto3

os.environ["TABLE_STATIONS"] = "test-stations"
os.environ["TABLE_META"] = "test-meta"

MODULE_PATH = os.path.join(
    os.path.dirname(__file__),
    "..",
    "lambda",
    "fetch_stations",
    "lambda_function.py",
)

spec = importlib.util.spec_from_file_location(
    "fetch_lambda",
    os.path.abspath(MODULE_PATH),
)
fetch_lambda = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fetch_lambda)


class FakeContext:
    def get_remaining_time_in_millis(self):
        return 300000


class IngestionTests(unittest.TestCase):

    def setUp(self):
        self.now = datetime.now(timezone.utc)
        self.context = FakeContext()
        self.fallback_called = False

    def location_response(self):
        return {
            "results": [{
                "id": 10,
                "name": "Test Delhi Station",
                "coordinates": {
                    "latitude": 28.61,
                    "longitude": 77.20,
                },
                "datetimeLast": {
                    "utc": (self.now - timedelta(minutes=10)).isoformat()
                },
                "isMonitor": True,
                "provider": {"name": "Test Provider"},
                "sensors": [{
                    "id": 123,
                    "parameter": {"id": 2},
                }],
            }]
        }

    def fake_api(self, path, key, context):
        if path.startswith("/v3/locations?"):
            return self.location_response()

        if path.startswith("/v3/parameters/2/latest"):
            # Bulk result is stale and must be rejected.
            return {
                "results": [{
                    "sensorsId": 123,
                    "value": 40,
                    "datetime": {
                        "utc": (
                            self.now - timedelta(days=8)
                        ).isoformat()
                    },
                }]
            }

        if path == "/v3/locations/10/latest":
            self.fallback_called = True
            return {
                "results": [{
                    "sensorsId": 123,
                    "value": 55,
                    "datetime": {
                        "utc": (
                            self.now - timedelta(minutes=5)
                        ).isoformat()
                    },
                }]
            }

        raise AssertionError("Unexpected API path: " + path)

    def test_stale_bulk_reading_uses_valid_fallback(self):
        with patch.object(fetch_lambda, "api", side_effect=self.fake_api):
            with patch.object(fetch_lambda.time, "sleep"):
                stations, expected = fetch_lambda.collect_stations(
                    "test-key",
                    self.context,
                    self.now,
                )

        self.assertTrue(self.fallback_called)
        self.assertEqual(expected, 1)
        self.assertEqual(len(stations), 1)
        self.assertEqual(stations[0]["sensor_id"], "123")
        self.assertEqual(stations[0]["pm25"], 55.0)

    def test_invalid_fallback_reading_is_rejected(self):
        def invalid_api(path, key, context):
            if path.startswith("/v3/locations?"):
                return self.location_response()

            if path.startswith("/v3/parameters/2/latest"):
                return {"results": []}

            if path == "/v3/locations/10/latest":
                return {
                    "results": [{
                        "sensorsId": 123,
                        "value": 1601,
                        "datetime": {
                            "utc": (
                                self.now - timedelta(minutes=5)
                            ).isoformat()
                        },
                    }]
                }

            raise AssertionError("Unexpected API path: " + path)

        with patch.object(fetch_lambda, "api", side_effect=invalid_api):
            with patch.object(fetch_lambda.time, "sleep"):
                stations, expected = fetch_lambda.collect_stations(
                    "test-key",
                    self.context,
                    self.now,
                )

        self.assertEqual(expected, 1)
        self.assertEqual(stations, [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
