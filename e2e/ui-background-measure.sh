#!/usr/bin/env bash
set -euo pipefail
out="$PWD/proxy-subscription-results"
mkdir -p "$out"
adb install -r -t android/app/build/outputs/apk/debug/app-x86_64-debug.apk
adb install -r -t android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb reverse tcp:8081 tcp:8081
npx expo start --dev-client --port 8081 > "$out/metro.log" 2>&1 &
metro=$!
collect() {
    adb exec-out run-as fun.upup.musicfree cat files/ui-baseline.jsonl > "$out/ui-baseline.jsonl" || true
    adb logcat -d -s ReactNativeJS E2EJSFlow TestRunner > "$out/probe.log" || true
    adb exec-out screencap -p > "$out/final-window.png" || true
    kill "$metro" || true
}
trap collect EXIT
for _ in {1..60}; do
    if curl -fsS http://127.0.0.1:8081/status >/dev/null; then break; fi
    sleep 1
done
curl -fsS http://127.0.0.1:8081/status
adb shell settings put global stay_on_while_plugged_in 7
adb logcat -c
failed=0
for method in overlayFaultKeepsThePageAndSongActive measureBackgroundUi; do
    adb shell pm clear fun.upup.musicfree >/dev/null
    adb shell am instrument -w -r -e jsFlowRef "$E2E_TEST_SOURCE_SHA" -e class "fun.upup.musicfree.mpvplayer.RealJsEngineProgressTest#$method" fun.upup.musicfree.test/androidx.test.runner.AndroidJUnitRunner > "$out/$method.txt" || failed=1
    adb logcat -d -s ReactNativeJS E2EJSFlow TestRunner > "$out/$method-log.txt"
    if ! grep -Fqx 'INSTRUMENTATION_STATUS_CODE: 0' <(tr -d '\r' < "$out/$method.txt") || ! grep -Fq 'OK (1 test)' "$out/$method.txt"; then failed=1; fi
done
exit "$failed"
