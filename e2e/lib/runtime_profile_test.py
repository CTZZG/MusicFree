import hashlib
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import runtime_profile as profile


class ProfileTest(unittest.TestCase):
    def test_commit_and_bytes(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            apk = root / "MusicFree-0.16.0-abc1234-app-x86_64-release.apk"
            apk.write_bytes(b"synthetic")
            digest = hashlib.sha256(apk.read_bytes()).hexdigest()
            (root / "android-build-info.txt").write_text("Commit: " + "a"*40 + "\n")
            (root / "SHA256SUMS.txt").write_text(digest + "  " + apk.name + "\n")
            self.assertEqual(profile.verify_apk(apk, "a"*40)["sha256"], digest)
            with self.assertRaises(ValueError):
                profile.verify_apk(apk, "b"*40)
            apk.write_bytes(b"changed")
            with self.assertRaises(ValueError):
                profile.verify_apk(apk, "a"*40)

    def test_refuses_device_and_existing_install(self):
        for answers in (["0"], ["1", "34", "package:" + profile.PKG], ["1", "34", "", ""]):
            with patch.object(profile, "shell", side_effect=answers), self.assertRaises(ValueError):
                profile.require_fresh_emulator()

    def test_app_bounds(self):
        xml = ('<hierarchy><node package="other" text="资料库" bounds="[1,1][10,30]"/>'
               '<node package="fun.upup.musicfree" content-desc="Perf 001, Perf Artist" '
               'bounds="[0,10][800,100]"/></hierarchy>')
        self.assertEqual(profile.labels(xml), [("Perf 001, Perf Artist", [0, 10, 800, 100])])

    def test_both_targets_located_before_playback(self):
        first, second = (120, 345), (120, 545)
        with patch.object(profile, "row", side_effect=[first, second]):
            self.assertEqual(profile.playback_targets(), (first, second))
        with patch.object(profile, "row", side_effect=[second, first]), self.assertRaises(ValueError):
            profile.playback_targets()

    def test_memory_and_frames(self):
        self.assertEqual(profile.memory("TOTAL PSS:  321 TOTAL RSS:  456"),
                         {"pssKiB": 321, "rssKiB": 456})
        self.assertEqual(profile.frame_counts(
            "Total frames rendered: 15\nJanky frames: 3 (20.0%)")["jankPct"], 20)
        with self.assertRaises(ValueError):
            profile.memory("TOTAL PSS: 123")
        with self.assertRaises(ValueError):
            profile.frame_counts("Total frames rendered: 0\nJanky frames: 0")

    def test_app_summary_preserves_only_named_numeric_columns(self):
        dump = """Native Heap: 888
        App Summary
               Pss(KB)         Rss(KB)
        Java Heap:  15         55
        Native Heap: 30        75
        Private Other: 5
        System: 10
        TOTAL PSS: 60    TOTAL RSS: 145
        Objects
        Views: 4      ViewRootImpl: 1
        Activities: 2  AppContexts: 3
        Other: 5
        """
        self.assertEqual(profile.memory(dump), {
            "pssKiB": 60, "rssKiB": 145,
            "categoryPssKiB": {"Java Heap": 15, "Native Heap": 30, "Private Other": 5, "System": 10},
            "objects": {"Views": 4, "ViewRootImpl": 1, "Activities": 2, "AppContexts": 3},
        })

    def test_unfinished_switch_does_not_inherit_next_progress(self):
        marks = "\n".join(f"{i}.000 I RuntimeProbe: next-{i}\n"
                          f"I MusicFreePerf: engine-load at={i*1000+30} gen={i}\n"
                          f"I MusicFreePerf: engine-progress at={i*1000+80} gen={i if i else 42}"
                          for i in range(6))
        groups = profile.rapid_switch(marks)
        self.assertNotIn("progressMs", groups[0])
        self.assertEqual([r["progressMs"] for r in groups[1:]], [80]*5)
        with self.assertRaises(ValueError):
            profile.rapid_switch(marks.replace("next-3", "invalid"))


if __name__ == "__main__":
    unittest.main()
