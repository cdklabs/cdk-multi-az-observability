"""cdk_version.py: the newest 2.x release past the age gate, never a prerelease or a 3.x, never
backwards (python3 -m unittest)."""
import datetime
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cdk_version as cv  # noqa: E402

NOW = datetime.datetime(2026, 12, 2, tzinfo=datetime.timezone.utc)
TIMES = {"created": "2020-01-01T00:00:00Z", "2.250.0": "2026-10-01T00:00:00Z", "2.277.0": "2026-11-13T00:00:00Z",
         "2.278.0": "2026-11-20T00:00:00Z", "2.279.0-rc.0": "2026-11-25T00:00:00Z", "2.279.0": "2026-12-01T00:00:00Z",
         "3.0.0": "2026-11-21T00:00:00Z"}


class CdkVersion(unittest.TestCase):
    def file(self, v):
        d = tempfile.mkdtemp()
        p = os.path.join(d, "cdk-version.json")
        json.dump({"aws-cdk-lib": v}, open(p, "w"))
        return p

    def test_the_newest_release_past_the_three_day_gate(self):
        p = self.file("2.250.0")
        os.environ.pop("YARN_NPM_MINIMAL_AGE_GATE", None)
        self.assertTrue(cv.update(p, NOW, TIMES))
        # 2.279.0 is a day old (inside the gate); no prerelease, no 3.x.
        self.assertEqual(json.load(open(p)), {"aws-cdk-lib": "2.278.0"})

    def test_current_or_newer_is_left(self):
        for v in ("2.278.0", "2.280.0"):
            p = self.file(v)
            self.assertFalse(cv.update(p, NOW, TIMES))
            self.assertEqual(json.load(open(p))["aws-cdk-lib"], v)

    def test_the_gate_comes_from_yarn_s_setting(self):
        os.environ["YARN_NPM_MINIMAL_AGE_GATE"] = "60"
        try:
            p = self.file("2.250.0")
            cv.update(p, NOW, TIMES)
            self.assertEqual(json.load(open(p))["aws-cdk-lib"], "2.279.0")
        finally:
            os.environ.pop("YARN_NPM_MINIMAL_AGE_GATE", None)


if __name__ == "__main__":
    unittest.main()
