from contextlib import ExitStack, redirect_stdout
import io
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import runtime_profile as profile


class ProfileTest(unittest.TestCase):
    def test_rewind_rejects_stale_wrong_or_silent_session(self):
        def sample(ms):
            return dict(found=True, state="PLAYING", title=profile.LONG, position=ms)
        before, settled, moving = sample(247000), sample(149000), sample(153000)
        profile.verify_seek(before, settled, moving, .25)
        profile.verify_seek(sample(41000), sample(477000), sample(481000), .80)
        for args in [(before, before, sample(250000)), (before, settled, settled),
                     (before, settled, dict(moving, title="Other")), (before, settled, dict(moving, state="PAUSED")),
                     (dict(before, found=False), settled, moving), (before, sample(0), sample(4000)),
                     (sample(140000), settled, moving)]:
            with self.subTest(args=args), self.assertRaises(ValueError):
                profile.verify_seek(*args, .25)

    def test_rewind_sequence_has_five_backward_and_two_forward_moves(self):
        controls = (.4,) + profile.SEEK_TARGETS
        deltas = [b-a for a,b in zip(controls,controls[1:])]
        self.assertEqual(sum(d < 0 for d in deltas), 5)
        self.assertEqual(sum(d > 0 for d in deltas), 2)
        self.assertTrue(all(abs(d)*600 >= 89 for d in deltas))

    def test_rewind_drives_public_controls_and_stops_at_first_bad_position(self):
        def play(position):
            return dict(found=True, title=profile.LONG, state="PLAYING", position=position)
        paused = dict(play(240000), state="PAUSED")
        for fail in (False, True):
            samples = [play(0)] + [play(i*30000) for i in range(9)] + [paused]*3 + [play(245000)]
            previous = 245000
            for index, fraction in enumerate(profile.SEEK_TARGETS):
                landed = previous if fail and index == 2 else int(fraction*600000)
                samples.extend([play(previous), play(landed), play(landed+4000)])
                previous = landed + 4000
            with self.subTest(fail=fail), tempfile.TemporaryDirectory() as tmp, ExitStack() as stack:
                stack.enter_context(patch.object(profile, "OUT", Path(tmp)))
                stack.enter_context(redirect_stdout(io.StringIO()))
                stack.enter_context(patch.object(profile.time, "sleep"))
                stack.enter_context(patch.object(profile, "session", side_effect=samples))
                for name, result in dict(restart="Status: ok", marker_log="home-drawn at=1",
                                         read_process_memory={"pid":"123"}, open_local=None, row=None,
                                         tap_song={}, find=None, nodes=[("播放进度", [90, 280, 890, 348])],
                                         shot=None).items():
                    stack.enter_context(patch.object(profile, name, return_value=result))
                cli = stack.enter_context(patch.object(profile, "shell", return_value="123"))
                if fail:
                    with self.assertRaisesRegex(ValueError, "slider region"):
                        profile.run_rewind()
                else:
                    profile.run_rewind()
                drags = [c.args[0] for c in cli.call_args_list if c.args[0].startswith("input swipe")]
                self.assertEqual(len(drags), 3 if fail else 7)
                self.assertEqual(drags[0], "input swipe 290 314 290 314 200")
                self.assertEqual((Path(tmp)/"rewind.json").exists(), not fail)
                self.assertEqual(len((Path(tmp)/"jumps.jsonl").read_text().splitlines()), len(drags))

    def test_frame_stats_keep_window_and_columns_separate(self):
        text = """Window: private
---PROFILEDATA---
Flags,FrameTimelineVsyncId,IntendedVsync,Vsync,DrawStart,FrameCompleted,
1,42,10,11,15,35,
0,43,20,22,25,0,
---PROFILEDATA---
---PROFILEDATA---
Flags,IntendedVsync,FrameCompleted
0,27,47
---PROFILEDATA---"""
        self.assertEqual(profile.frame_samples(text), [
            [dict(Flags=1, IntendedVsync=10, Vsync=11, DrawStart=15, FrameCompleted=35)],
            [dict(Flags=0, IntendedVsync=27, FrameCompleted=47)],
        ])

    def test_frame_stats_reject_unfinished_or_unparseable_frames(self):
        self.assertEqual(profile.frame_samples("""---PROFILEDATA---
Flags,IntendedVsync,FrameCompleted
0,1,9223372036854775807
0,100,99
0,no,123
1,1
---PROFILEDATA---"""), [])

    def test_missing_first_frame_preserves_first_failure_without_retrying(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            raw = "Status: ok\nLaunchState: COLD\nTotalTime: 250\nextras: do-not-record"
            with patch.object(profile, "OUT", root), \
                    patch.object(profile, "restart", return_value=raw) as start, \
                    patch.object(profile, "wait_for", side_effect=RuntimeError("Timeout: home-drawn")), \
                    patch.object(profile, "marker_log", return_value="MusicFreePerf: process-start at=12 data=private"), \
                    patch.object(profile, "shell", side_effect=["", "pid=12 reason=4 (CRASH) status=1"]), \
                    patch.object(profile, "adb", side_effect=[
                        "123.45 10 I am_crash: [" + profile.PKG + ",private]",
                        "Process: " + profile.PKG + ", PID: 12\njava.lang.IllegalStateException: private\n"
                        "FATAL EXCEPTION: main\nProcess: other, PID: 14\njava.io.IOException: private",
                    ]):
                with self.assertRaisesRegex(RuntimeError, "Timeout: home-drawn"):
                    profile.cold_starts()
                start.assert_called_once()
                self.assertFalse((root / "cold.jsonl").exists())
                text = (root / "cold-failure.json").read_text()
                self.assertNotIn("private", text)
                self.assertNotIn("do-not-record", text)
                data = json.loads(text)
                self.assertEqual(data["run"], 0)
                self.assertEqual(data["crash"], ["java.lang.IllegalStateException"])
                self.assertEqual(data["events"], [["123.45", "am_crash"]])
                self.assertEqual(data["markers"], [["process-start", 12]])
                self.assertIn("reason=4", data["exits"][0])

    def test_diagnostics_failure_does_not_mask_launch_failure(self):
        with patch.object(profile, "restart", return_value="LaunchState: HOT\nStatus: ok"), \
                patch.object(profile, "record_failed_start", side_effect=OSError("read only")):
            with self.assertRaisesRegex(ValueError, "Not a cold start"):
                profile.cold_starts()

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

    def test_compare_stops_before_overwriting_an_existing_app(self):
        with patch.object(profile, "shell", side_effect=["1", "34", "package:" + profile.PKG]), \
                patch.object(profile, "adb") as adb, self.assertRaises(ValueError):
            profile.compare_on_device(Path("one"), Path("two"))
        adb.assert_not_called()

    def test_compare_order_fail_closed_and_no_mixed_results(self):
        for situation in ("success", "second-fails", "same-source"):
            with self.subTest(situation), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                def make(name, letter):
                    folder = root / name
                    folder.mkdir()
                    apk = folder / "MusicFree-a-app-x86_64-release.apk"
                    apk.write_bytes(letter.encode())
                    digest = hashlib.sha256(apk.read_bytes()).hexdigest()
                    (folder / "android-build-info.txt").write_text("Commit: " + letter*40 + "\n")
                    (folder / "SHA256SUMS.txt").write_text(digest + "  " + apk.name + "\n")
                    return apk
                candidate = make("new", "a")
                baseline = make("ref", "a" if situation == "same-source" else "b")
                with patch.object(profile, "OUT", root), patch.object(profile, "shell", side_effect=[
                    "1", "34", "", "clean", "", "",
                ]), patch.object(profile, "adb", return_value="Success") as adb, \
                        patch.object(profile, "run") as run:
                    profile.save("apk.json", profile.verify_apk(candidate, "a"*40))
                    profile.save("fixture.json", {"track": "sha"})
                    if situation == "success":
                        profile.compare_on_device(candidate, baseline)
                        self.assertTrue((root / "comparison.json").exists())
                        self.assertEqual([c.args[0] for c in run.call_args_list], [baseline, candidate, baseline])
                        self.assertEqual([c.kwargs["push"] for c in run.call_args_list], [True, False, False])
                        self.assertTrue(all(c.kwargs["compare"] for c in run.call_args_list))
                        self.assertEqual(adb.call_count, 2)
                        self.assertTrue(all(c.args == ("uninstall", profile.PKG) for c in adb.call_args_list))
                    else:
                        run.side_effect = [None, ValueError("failed")]
                        with self.assertRaises(ValueError):
                            profile.compare_on_device(candidate, baseline)
                        self.assertFalse((root / "comparison.json").exists())
                        self.assertEqual(adb.call_count, 1 if situation == "second-fails" else 0)
                    self.assertEqual(profile.OUT, root)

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

    def test_recovery_measures_same_process_after_long_playback(self):
        def sample(title, state, pos):
            return dict(found=True, state=state, title=title, position=pos)
        pause = sample(profile.LONG, "PAUSED", 1800000)
        play = sample(profile.LONG, "PLAYING", 1803000)
        next_song = sample("Perf 001", "PLAYING", 3100)
        rows = [pause, pause, pause, play, play, next_song, next_song,
                dict(next_song, position=23100), dict(found=False), dict(found=False)]
        for error in ("none", "drift", "wrong-song", "still-playing"):
            samples = rows.copy()
            if error == "drift":
                samples[2] = dict(pause, position=1801400)
            elif error == "wrong-song":
                samples[7] = play
            elif error == "still-playing":
                samples[9] = next_song
            with self.subTest(error=error), patch.object(profile, "shell"), \
                    patch.object(profile.time, "sleep"), patch.object(profile, "append") as log, \
                    patch.object(profile, "session", side_effect=samples), \
                    patch.object(profile, "read_process_memory", return_value={"pid": "123"}):
                if error == "none":
                    profile.recovery("123")
                    self.assertEqual([x.args[1]["label"] for x in log.call_args_list],
                                     ["paused", "paused-30s", "playing-again", "next",
                                      "next-20s", "stop-5s", "stop-35s"])
                else:
                    with self.assertRaises(ValueError):
                        profile.recovery("123")

    def test_memory_rejects_new_pid(self):
        with patch.object(profile, "shell", return_value="456"), self.assertRaises(ValueError):
            profile.read_process_memory("123")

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
