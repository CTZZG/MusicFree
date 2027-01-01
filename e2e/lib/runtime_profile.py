"""Android 14 Release measurements. Only runs on a fresh emulator with generated files."""
import hashlib
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from xml.etree import ElementTree as ET

sys.path.insert(0, str(Path(__file__).resolve().parent))
import media_session
import perf_stats

OUT = Path("runtime-results")
TRACKS = Path("PerfBench")
PKG = "fun.upup.musicfree"
COUNT = 160
LONG = "Perf 000"
REWIND = os.environ.get("RUNTIME_REWIND") == "1"


def save(name, data):
    (OUT / name).write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")


def append(name, row):
    with (OUT / name).open("a") as stream:
        print(json.dumps(row, ensure_ascii=False), file=stream, flush=True)
    print(name, row, flush=True)


def check(ok, message):
    if not ok:
        raise ValueError(message)


def verify_apk(apk, commit):
    check(re.fullmatch("[0-9a-f]{40}", commit), "Expected complete commit")
    check(not apk.is_symlink() and re.fullmatch(
        r"MusicFree-[-.\w]+-app-x86_64-release\.apk", apk.name), "Unexpected apk filename")
    info = (apk.parent / "android-build-info.txt").read_text()
    check(re.findall(r"^Commit: (\w+)$", info, re.M) == [commit], "Wrong build commit")
    sums = (apk.parent / "SHA256SUMS.txt").read_text().splitlines()
    digest = hashlib.sha256(apk.read_bytes()).hexdigest()
    check(sums.count(digest + "  " + apk.name) == 1, "APK checksum mismatch")
    return dict(apk=apk.name, commit=commit, sha256=digest)


def make_tracks():
    TRACKS.mkdir()
    for long in (True, False):
        name = "Perf 000" if long else "Perf 001"
        # Identical lengths and artwork for each paired run. The list uses fixed-width titles.
        track = TRACKS / (name + ".mp3")
        high = long and REWIND
        duration_target = (600 if high else 2100) if long else 95
        rate = 48000 if high else 16000
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                        f"sine=frequency=330:sample_rate={rate}:duration={duration_target}",
                        "-f", "lavfi", "-i", "color=c=teal:size=512x512:d=0.04",
                        "-map", "0:a", "-map", "1:v", "-c:v", "mjpeg",
                        "-disposition:v", "attached_pic", "-c:a", "libmp3lame", "-b:a", "320k" if high else "16k",
                        "-id3v2_version", "3", "-metadata", "title=" + name, "-metadata",
                        "artist=Perf Artist", "-metadata", "album=Perf Album", str(track)], check=True)
        duration = float(subprocess.check_output([
            "ffprobe", "-v", "error", "-show_entries", "format=duration",
            "-of", "csv=p=0", str(track)], text=True))
        check(abs(duration - duration_target) < 1, "Truncated audio fixture")
        if high:
            check(track.stat().st_size >= 24_000_000, "Incorrect long track size")
            info = json.loads(subprocess.check_output([
                "ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries",
                "stream=codec_name,bit_rate,duration,sample_rate", "-of", "json", str(track)]))["streams"][0]
            check(info["codec_name"] == "mp3" and int(info["bit_rate"]) == 320000, "Invalid long track")
            save("long-audio.json", dict(stream=info, bytes=track.stat().st_size,
                                         sha256=hashlib.sha256(track.read_bytes()).hexdigest()))
    template = track.read_bytes()
    check(template.count(b"Perf 001") == 1, "Missing ID3 title")
    for i in range(2, COUNT):
        title = f"Perf {i:03d}"
        (TRACKS / (title + ".mp3")).write_bytes(template.replace(b"Perf 001", title.encode()))
    return {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(TRACKS.iterdir())}


def adb(*cmd, timeout=35):
    return subprocess.check_output(["adb", *cmd], timeout=timeout).decode(errors="replace").strip()


def shell(cmd):
    return adb("shell", cmd)


def shot(name):
    (OUT / (name + ".png")).write_bytes(subprocess.check_output(
        ["adb", "exec-out", "screencap", "-p"], timeout=25))


def wait_for(get, label, seconds=60):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        value = get()
        if value:
            return value
        time.sleep(0.6)
    raise RuntimeError("Timeout: " + label)


def labels(xml):
    items = []
    for node in ET.fromstring(xml).iter("node"):
        if node.get("package") != PKG:
            continue
        rect = [int(x) for x in re.findall(r"-?\d+", node.get("bounds", ""))]
        if len(rect) != 4 or rect[0] >= rect[2] or rect[1] >= rect[3]:
            continue
        for field in ("text", "content-desc"):
            text = node.get(field)
            if text:
                items.append((text, rect))
    return items


def nodes():
    try:
        xml = adb("exec-out", "uiautomator", "dump", "/dev/tty")
        return labels(xml[xml.index("<hierarchy"):xml.index("</hierarchy>") + 12])
    except (ET.ParseError, subprocess.SubprocessError, ValueError):
        return []


def find(pattern, tap=False, seconds=60):
    def match():
        for text, (l, t, r, b) in nodes():
            if re.fullmatch(pattern, text):
                return ((l+r)//2, (t+b)//2)
    point = wait_for(match, pattern, seconds)
    if tap:
        shell("input tap %d %d" % point)
    return point


def marker_log():
    return adb("logcat", "-d", "-v", "epoch", "-s", "ActivityTaskManager:I",
               "MusicFreePerf:I", "SplashScreenView:V", "RuntimeProbe:I")


def start():
    return shell(f"am start -W -n {PKG}/.MainActivity")


def restart():
    shell(f"am force-stop {PKG}")
    time.sleep(3)
    adb("logcat", "-c")
    return start()


def open_local():
    find("资料库", True)
    find("本地音乐", True)
    find("bars-3")


def row(i):
    return find(f"Perf {i:03d}, Perf Artist.*")


def playback_targets():
    # A continuously repainting progress bar can prevent UiAutomator's
    # wait-for-idle from ever returning a hierarchy during playback.
    # Locate both rows while idle. No swipes or navigation between taps.
    first, second = row(0), row(1)
    check(first[1] < second[1], "Unexpected track order")
    return first, second


def record_failed_start(index, raw):
    """Record a failed iteration in its own pass without retaining raw logcat or intents."""
    evidence = {"run": index, "launch": re.findall(
        r"^(?:Status|LaunchState|TotalTime|WaitTime): [A-Za-z0-9_-]+$", raw, re.M)}
    # The last exit can be our own force-stop. Preserve ordering and timestamps.
    def attempt(key, collect):
        try:
            evidence[key] = collect()
        except (OSError, subprocess.SubprocessError, ValueError) as exc:
            evidence[key + "Error"] = type(exc).__name__

    attempt("pid", lambda: re.findall(r"\b\d+\b", shell("pidof -s " + PKG + " || true")))
    attempt("markers", lambda: [
        [e["name"], e["at"]] for e in perf_stats.parse(marker_log())
        if e["name"] in {"process-start", "bootstrap-ready", "splash-hidden",
                         "first-screen", "first-draw", "home-drawn"}])
    attempt("exits", lambda: [
        re.findall(r"\b(?:timestamp=[0-9 .:-]+|(?:pid|reason|status|importance)=-?\d+)", line)
        for line in shell("dumpsys activity exit-info " + PKG).splitlines()
        if "reason=" in line][:6])
    attempt("events", lambda: [
        [stamp, tag] for line in adb("logcat", "-d", "-b", "events", "-v", "epoch").splitlines()
        if PKG in line for stamp, tag in re.findall(
            r"^\s*(\d+\.\d+)\s+.*?\b(am_proc_start|am_kill|am_proc_died|am_crash|am_anr|"
            r"wm_finish_activity|wm_on_resume_called|wm_resume_activity)\s*:", line)])
    # Only exception classes and frames from this app's own crash blocks.
    def crash_frames():
        lines = adb("logcat", "-d", "-b", "crash", "-v", "raw").splitlines()
        own = False
        result = []
        for line in lines:
            if "FATAL EXCEPTION:" in line or "*** *** ***" in line:
                own = False
            if "Process: " in line or ">>> " in line:
                own = ("Process: " + PKG + ",") in line or (">>> " + PKG + " <<<") in line
            if own:
                found = re.match(
                    r"\s*(?:Caused by: |at )?([\w.$]+(?:Error|Exception)|"
                    r"fun\.upup\.musicfree\.[\w.$]+\([\w.:-]+\)|signal \d+)", line)
                if found:
                    result.append(found[1])
        return result[:32]
    attempt("crash", crash_frames)
    save("cold-failure.json", evidence)


def frame_samples(text):
    # Capture each window independently. Only retain numeric timestamps, not
    # raw surface names, window dumps or app payloads. gfxinfo is a ring buffer.
    fields = ("Flags", "IntendedVsync", "Vsync", "HandleInputStart", "PerformTraversalsStart",
              "DrawStart", "SyncQueued", "SyncStart", "IssueDrawCommandsStart",
              "SwapBuffers", "FrameCompleted", "GpuCompleted", "DisplayPresentTime")
    windows = []
    for section in text.split("---PROFILEDATA---")[1::2]:
        lines = section.strip().splitlines()
        if not lines:
            continue
        header = [s.strip() for s in lines[0].rstrip(",").split(",")]
        if not {"Flags", "IntendedVsync", "FrameCompleted"} <= set(header):
            continue
        samples = []
        for raw in lines[1:]:
            columns = raw.rstrip(",").split(",")
            if len(columns) != len(header):
                continue
            row = dict(zip(header, columns))
            try:
                data = {key: int(row[key]) for key in fields if key in row}
            except ValueError:
                continue
            if 0 < data["IntendedVsync"] < data["FrameCompleted"] < 2**63-1:
                samples.append(data)
        if samples:
            windows.append(samples)
    return windows


def collect_frames(name):
    # Outside the timing window. Counters still come from the original gfxinfo call.
    windows = frame_samples(shell("dumpsys gfxinfo " + PKG + " framestats"))
    save(name + "-frames.json", windows)


def cold_starts():
    values = []
    for i in range(11):
        raw = ""
        try:
            raw = restart()
            check("Status: ok" in raw and "Error:" not in raw, "Activity start failed")
            check(not re.search(r"LaunchState: (HOT|WARM)", raw), "Not a cold start")
            wait_for(lambda: "home-drawn at=" in marker_log(), "home-drawn")
        except Exception:
            try:
                record_failed_start(i, raw)
            except Exception as err:
                print("Could not save startup diagnostics:", type(err).__name__)
            raise
        log = marker_log()
        # Only retain timing markers and the launch of this app.
        log = "\n".join(line for line in log.splitlines() if
                        "MusicFreePerf" in line or PKG in line or "SplashScreenView" in line)
        (OUT / f"cold-{i}.txt").write_text(raw + "\n" + log + "\n")
        begin = perf_stats.launch_start(log, PKG)
        item = perf_stats.cold(perf_stats.parse(log), begin, perf_stats.system_times(log, PKG, begin))
        append("cold.jsonl", dict(run=i, warmup=i == 0, **item))
        if i:
            values.append(item["cold_home_drawn_ms"])
            collect_frames(f"cold-{i}")
    return stats(values)


def stats(values):
    return dict(n=len(values), median=perf_stats.median(values), p95=sorted(values)[math.ceil(len(values)*.95)-1])


def frame_counts(text):
    total = int(re.search(r"Total frames rendered:\s*(\d+)", text)[1])
    jank = int(re.search(r"Janky frames:\s*(\d+)", text)[1])
    check(0 <= jank <= total and total > 0, "Invalid gfxinfo interval")
    return dict(frames=total, jank=jank, jankPct=round(100*jank/total, 2))


def memory(text):
    pss = re.search(r"TOTAL PSS:\s*(\d+)", text)
    rss = re.search(r"TOTAL RSS:\s*(\d+)", text)
    check(pss and rss, "Missing total PSS/RSS")
    result = dict(pssKiB=int(pss[1]), rssKiB=int(rss[1]))
    # Extra columns from the same meminfo call. Only preserve allowlisted
    # numeric fields, never raw process dumps. Other Android versions may
    # omit the App Summary or its optional object counters.
    summary = text.partition("App Summary")[2]
    categories = {}
    for line in summary.splitlines():
        match = re.fullmatch(
            r"\s*(Java Heap|Native Heap|Code|Stack|Graphics|Private Other|System):"
            r"\s*(\d+)(?:\s+\d+)?\s*", line)
        if match:
            categories[match[1]] = int(match[2])
    if categories:
        result["categoryPssKiB"] = categories
    objects = dict((k, int(v)) for k, v in re.findall(
        r"(?:^|\s)(Views|ViewRootImpl|AppContexts|Activities|Local Binders|Proxy Binders|WebViews):\s*(\d+)",
        summary.partition("Objects")[2]))
    if objects:
        result["objects"] = objects
    return result


def read_process_memory(pid):
    check(shell("pidof -s " + PKG) == pid, "App process changed")
    data = shell("dumpsys meminfo " + pid)
    result = memory(data)
    high = shell(f"grep VmHWM /proc/{pid}/status 2>/dev/null || true")
    if match := re.search(r"VmHWM:\s*(\d+)", high):
        result["highRssKiB"] = int(match[1])
    return dict(pid=pid, **result)


def mem(label, pid):
    append("memory.jsonl", dict(label=label, **read_process_memory(pid)))


def scroll(pid):
    size = shell("wm size")
    w, h = map(int, re.findall(r"(\d+)x(\d+)", size)[-1])
    def visible():
        return [text for text, _ in nodes() if re.fullmatch(r"Perf \d+, Perf Artist.*", text)]
    rows = wait_for(visible, "initial tracks")
    intervals = []
    for i, direction in enumerate([1, -1, 1, -1]):
        top, bottom, x = int(h*.39), int(h*.75), int(w*.46)
        y1, y2 = (bottom, top) if direction == 1 else (top, bottom)
        shell("dumpsys gfxinfo " + PKG + " reset")
        shell("; ".join([f"input swipe {x} {y1} {x} {y2} 320; sleep 0.12"] * 7))
        time.sleep(1.5)
        raw = shell("dumpsys gfxinfo " + PKG)
        (OUT / f"gfx-{i}.txt").write_text(raw)
        collect_frames(f"scroll-{i}")
        after = wait_for(visible, "rows after scroll")
        shot(f"scroll-{i}")
        check(rows != after, "Scroll did not change visible rows")
        intervals.append(dict(direction=direction, before=rows, after=after, **frame_counts(raw)))
        save("scroll.json", intervals)
        mem("scroll-" + str(i), pid)
        rows = after
    return intervals


def session():
    return media_session.parse(shell("dumpsys media_session"))


def tap_song(index, point):
    adb("logcat", "-c")
    shell("input tap %d %d" % point)
    title = f"Perf {index:03d}"
    wait_for(lambda: session().get("title") == title and
             "engine-progress at=" in marker_log(), title, 30)
    wait_for(lambda: session().get("state") == "PLAYING", "Playing " + title, 15)
    events = perf_stats.parse(marker_log())
    save(f"tap-{index}.json", events)
    return perf_stats.play(events, "local")


def rapid_switch(text):
    groups = []
    for line in text.splitlines():
        m = re.search(r"RuntimeProbe\s*:\s*next-(\d+)", line)
        if m:
            groups.append(dict(index=int(m[1]), at=int(float(line.split()[0])*1000), events=[]))
        elif groups:
            groups[-1]["events"].extend(perf_stats.parse(line))
    check([g["index"] for g in groups] == list(range(6)), "Incomplete key sequence")
    for group in groups:
        for event in group["events"]:
            if event["name"] != "engine-progress":
                continue
            gen = event["detail"].get("gen")
            if gen and perf_stats.first(group["events"], "engine-load", gen=gen):
                group["progressMs"] = event["at"] - group["at"]
                group["generation"] = gen
                break
    return groups


def background(pid):
    first = session()
    check(first.get("title") == LONG and first.get("state") == "PLAYING", "Wrong long track")
    shell("input keyevent KEYCODE_HOME")
    time.sleep(3)
    shot("background")
    begin = time.monotonic()
    previous = first
    for i in range(31):
        time.sleep(max(0, begin + i*60 - time.monotonic()))
        focus = shell("dumpsys window | grep mCurrentFocus")
        check("mCurrentFocus=" in focus and PKG not in focus and "null" not in focus, "Home lost focus")
        current = session()
        append("background.jsonl", dict(minute=i, elapsed=time.monotonic()-begin, **current))
        mem("background-" + str(i), pid)
        check(current.get("title") == LONG and current.get("state") == "PLAYING", "Background stopped")
        if i:
            problem = media_session.check_playing(LONG, previous, current, 1000)
            check(not problem, problem)
        previous = current
    start()
    wait_for(lambda: PKG in shell("dumpsys window | grep mCurrentFocus"), "foreground")
    time.sleep(2)
    shot("resume")
    mem("resume", pid)
    resumed = session()
    save("resume.json", resumed)
    problem = media_session.check_playing(LONG, previous, resumed, 1)
    check(not problem, problem)


def recovery(pid):
    # Keep this separate from the original 31 background samples. Never
    # force a GC, kill the app or interpret a different PID as reclamation.
    def sample(label):
        current = session()
        append("recovery.jsonl", dict(label=label, elapsed=time.monotonic()-begin,
                                      session=current, **read_process_memory(pid)))
        return current

    def expect(title, state):
        def matching():
            s = session()
            return s if s.get("found") and (s.get("title"), s.get("state")) == (title, state) else None
        return wait_for(matching, title + " " + state, 20)

    begin = time.monotonic()
    shell("input keyevent KEYCODE_MEDIA_PAUSE")
    expect(LONG, "PAUSED")
    time.sleep(2)
    paused = sample("paused")
    time.sleep(30)
    stable = sample("paused-30s")
    check(paused.get("state") == "PAUSED" and paused.get("title") == LONG, "Pause not held")
    problem = media_session.check_still_paused(LONG, paused, stable)
    check(not problem, problem)
    shell("input keyevent KEYCODE_MEDIA_PLAY")
    expect(LONG, "PLAYING")
    time.sleep(3)
    resumed = sample("playing-again")
    problem = media_session.check_resumed(LONG, stable, resumed)
    check(not problem, problem)
    shell("input keyevent KEYCODE_MEDIA_NEXT")
    expect("Perf 001", "PLAYING")
    time.sleep(3)
    switched = sample("next")
    time.sleep(20)
    problem = media_session.check_playing("Perf 001", switched, sample("next-20s"))
    check(not problem, problem)
    shell("input keyevent KEYCODE_MEDIA_STOP")
    time.sleep(5)
    for label in ("stop-5s", "stop-35s"):
        if label == "stop-35s":
            time.sleep(30)
        state = sample(label)
        # A stopped Android session may have been removed by the service.
        check(state.get("found") is False or state.get("state") in ("STOPPED", "NONE"),
              "Session did not stop")


def switch_burst(pid, number):
    suffix = "" if number == 0 else f"-{number + 1}"
    adb("logcat", "-c")
    shell("; ".join(f"log -t RuntimeProbe next-{i}; input keyevent KEYCODE_MEDIA_NEXT; sleep 0.75"
                    for i in range(6)))
    time.sleep(6)
    log = marker_log()
    (OUT / f"skip-markers{suffix}.txt").write_text("\n".join(
        line for line in log.splitlines() if "MusicFreePerf" in line or "RuntimeProbe" in line))
    results = dict(skip=rapid_switch(log), afterSkip=session())
    save(f"burst{suffix}.json", results)
    shot("after-skip" + suffix)
    mem("after-skip" + suffix, pid)
    expected = f"Perf {1 + (number + 1)*6:03d}"
    check(results["afterSkip"].get("state") == "PLAYING" and
          results["afterSkip"].get("title") == expected, "Unexpected track after six skips")
    return results


# Fractions of the accessible slider, including Android thumb padding.
# Each target is separated from the previous one by at least 90 s.
SEEK_TARGETS = (.25, .10, .80, .32, .15, .70, .21)


def verify_seek(before, settled, moving, fraction):
    check(before.get("found") and before.get("title") == LONG and before.get("state") == "PLAYING",
          "Missing playing track before seek")
    problem = media_session.check_playing(LONG, settled, moving)
    check(not problem, problem)
    # Test large jumps, not sample-accurate seek. Keep actual published values.
    target = round(600000 * fraction)
    delta = target - before["position"]
    check(abs(delta) > 60000, "Not a distinct target")
    check(abs(settled["position"] - target) <= 30000, "Did not reach requested slider region")
    check((settled["position"] - before["position"]) * delta > 0, "Wrong seek direction")


def run_rewind():
    check("Status: ok" in restart(), "Could not restart after scan")
    wait_for(lambda: "home-drawn at=" in marker_log(), "home-drawn")
    open_local()
    pid = shell("pidof -s " + PKG)
    check(pid.isdigit(), "Missing player process")
    load = tap_song(0, row(0))
    begin = time.monotonic()
    previous = session()
    for seconds in range(0, 241, 30):
        time.sleep(max(0, begin + seconds - time.monotonic()))
        current = session()
        append("continuous.jsonl", dict(at=time.monotonic() - begin, session=current,
                                        **read_process_memory(pid)))
        if seconds:
            problem = media_session.check_playing(LONG, previous, current, 25000)
            check(not problem, problem)
        previous = current

    # Locate real controls while paused; no fixed coordinates, app hooks or private player API.
    shell("input keyevent KEYCODE_MEDIA_PAUSE")
    wait_for(lambda: session().get("state") == "PAUSED", "pause before locating seek bar", 15)
    time.sleep(2)
    paused = session()
    find(r"歌曲[:：]\s*Perf 000\s*歌手[:：]\s*Perf Artist", True)
    def slider():
        matches = [rect for text, rect in nodes() if text.startswith("播放进度") and rect[2]-rect[0] > 300]
        return matches[0] if len(matches) == 1 else None
    rect = wait_for(slider, "visible progress bar")
    shot("paused")
    stable = session()
    check(paused.get("state") == "PAUSED" and paused.get("title") == LONG, "Wrong paused track")
    problem = media_session.check_still_paused(LONG, paused, stable)
    check(not problem, problem)
    shell("input keyevent KEYCODE_MEDIA_PLAY")
    time.sleep(5)
    resumed = session()
    problem = media_session.check_resumed(LONG, stable, resumed)
    check(not problem, problem)
    save("playback.json", dict(pid=pid, load=load, slider=rect,
                               paused=paused, stable=stable, resumed=resumed))
    left, top, right, bottom = rect
    for index, fraction in enumerate(SEEK_TARGETS):
        x, y = round(left + (right-left)*fraction), (top+bottom)//2
        before = session()
        start_at = time.monotonic()
        shell(f"input swipe {x} {y} {x} {y} 200")
        time.sleep(2)
        settled = session()
        sample_ms = round((time.monotonic()-start_at)*1000)
        time.sleep(4)
        moving = session()
        append("jumps.jsonl", dict(index=index, fraction=fraction, before=before, settled=settled,
                                    sampleMs=sample_ms, moving=moving, **read_process_memory(pid)))
        verify_seek(before, settled, moving, fraction)
        shot(f"seek-{index}")
    save("rewind.json", dict(complete=True, jumps=len(SEEK_TARGETS)))


def require_fresh_emulator():
    check(shell("getprop ro.kernel.qemu") == "1" and shell("getprop ro.build.version.sdk") == "34",
          "Requires disposable API 34 emulator")
    check(not shell("pm list packages " + PKG), "Refusing to overwrite existing app")
    check(shell("test ! -e /sdcard/Music/PerfBench && echo clean") == "clean", "Existing music fixtures")


def run(apk, *, compare=False, push=True):
    adb("root")
    adb("wait-for-device")
    shell("settings put global hide_error_dialogs 1; svc power stayon true; wm dismiss-keyguard")
    check("Success" in adb("install", "-g", str(apk), timeout=100), "APK installation failed")
    if push:
        adb("push", str(TRACKS), "/sdcard/Music/PerfBench", timeout=120)
    query = ("content query --uri content://media/external/audio/media --projection _id:_data "
             "--where \"_data LIKE '/storage/emulated/0/Music/PerfBench/%'\"")
    def ready():
        return shell(query).count("PerfBench/Perf ") == COUNT
    try:
        wait_for(ready, "MediaStore import", 20)
    except RuntimeError:
        adb("shell", "for f in /sdcard/Music/PerfBench/*.mp3; do am broadcast "
            "-a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d 'file://'\"$f\" >/dev/null; done",
            timeout=120)
        wait_for(ready, "MediaStore import", 60)
    start()
    open_local()
    find("bars-3", True)
    find("扫描系统音乐库", True)
    find("扫描结果", seconds=120)
    find("发现 .*")
    shot("scanned")
    if REWIND:
        check(compare, "Rewind mode requires a reference APK")
        run_rewind()
        return
    summary = {"cold": cold_starts()}
    save("summary.json", summary)
    shot("home")
    pid = shell("pidof -s " + PKG)
    check(pid.isdigit(), "Missing app PID")
    mem("home", pid)
    open_local()
    row(0)
    time.sleep(3)
    shot("list")
    mem("list", pid)
    summary["scroll"] = scroll(pid)
    save("summary.json", summary)
    # Return to the start even if fling distances differed.
    for _ in range(15):
        if any(x.startswith("Perf 000,") for x, _ in nodes()):
            break
        shell("input swipe 450 900 450 1850 250")
    shell("input swipe 450 900 450 1850 250")
    long_point, second = playback_targets()
    save("targets.json", dict(long=long_point, short=second))
    summary["local"] = tap_song(1, second)
    mem("playing", pid)
    shot("playing")
    summary.update(switch_burst(pid, 0))
    save("summary.json", summary)
    if compare:
        summary["moreBursts"] = [switch_burst(pid, i) for i in (1, 2)]
        summary["comparisonComplete"] = True
        save("summary.json", summary)
        return
    summary["long"] = tap_song(0, long_point)
    save("summary.json", summary)
    background(pid)
    recovery(pid)
    summary["complete"] = True
    save("summary.json", summary)


def compare_on_device(candidate, baseline):
    global OUT
    require_fresh_emulator()
    # Only remove the two installs made here. Reuse the exact same MediaStore
    # entries across all three passes. A partial comparison stays incomplete.
    metadata = (baseline.parent / "android-build-info.txt").read_text()
    commits = re.findall(r"^Commit: ([a-f0-9]{40})$", metadata, re.M)
    check(len(commits) == 1, "Missing baseline commit")
    original = verify_apk(baseline, commits[0])
    build = json.loads((OUT / "apk.json").read_text())
    check(verify_apk(candidate, build["commit"]) == build, "Candidate APK changed")
    check(build["commit"] != original["commit"] and build["sha256"] != original["sha256"],
          "Identical comparison inputs")
    root = OUT
    fixtures = json.loads((root / "fixture.json").read_text())
    try:
        for i, (label, path, info) in enumerate([
            ("before", baseline, original), ("candidate", candidate, build),
            ("after", baseline, original),
        ]):
            OUT = root / label
            OUT.mkdir()
            save("apk.json", info)
            save("fixture.json", fixtures)
            run(path, compare=True, push=i == 0)
            if i < 2:
                check("Success" in adb("uninstall", PKG, timeout=60), "Cannot remove test install")
                check(not shell("pm list packages " + PKG), "Test install still present")
    finally:
        OUT = root
    save("comparison.json", dict(complete=True, baseline=original, candidate=build))


if __name__ == "__main__":
    if sys.argv[1] == "prepare":
        save("apk.json", verify_apk(Path(sys.argv[2]), sys.argv[3]))
        save("fixture.json", make_tracks())
    elif sys.argv[1] == "run":
        check((OUT / "long-audio.json").is_file() == REWIND, "Profile mode changed after preparation")
        require_fresh_emulator()
        try:
            if len(sys.argv) > 3 and sys.argv[3]:
                compare_on_device(Path(sys.argv[2]), Path(sys.argv[3]))
            else:
                check(not REWIND, "Rewind mode requires a reference APK")
                run(Path(sys.argv[2]))
        except Exception:
            shot("failure")
            save("last-screen.json", nodes())
            raise
