# Normal APK and a real Launcher RemoteViews host. All controls are public UI taps.
widget_node() {
    local name=$1 value=$2 tag=$3 deadline=$((SECONDS + 25))
    local xml="$OUT/widget/$tag.xml" xy
    while (( SECONDS < deadline )); do
        if adb shell uiautomator dump /sdcard/widget-window.xml >/dev/null &&
            adb exec-out cat /sdcard/widget-window.xml > "$xml" &&
            xy=$(python3 -I "$HERE/lib/widget_ui.py" "$xml" "$launcher" "$name" "$value" 2>"$OUT/widget/$tag-error.txt"); then
            printf '%s\n' "$xy"
            return 0
        fi
        sleep 0.4
    done
    return 1
}

widget_tap() {
    local xy x y
    xy=$(widget_node "$1" "" "$2") || return 1
    read -r x y <<< "$xy"
    adb shell input tap "$x" "$y"
}

run_widget_checks() {
    local launcher pid after x y xy
    mkdir -p "$OUT/widget" || return 1
    launcher=$(adb shell cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.HOME |
        tr -d '\r' | tail -1 | cut -d/ -f1)
    [[ "$launcher" =~ ^[[:alnum:].]+$ ]] || return 1
    flow '桌面播放条：请求固定到桌面' widget-pin.yaml || return 1
    prepare_public_ui_observer || return 1
    widget_tap confirm pin-confirm || return 1
    adb shell input keyevent KEYCODE_HOME || return 1
    widget_node cover "" pinned || return 1
    shot widget-pinned
    pass '桌面播放条：系统固定' '已看到 Launcher 承载的播放条封面控件'
    # Enter and exit a real MV with the widget already present, then observe the restored title.
    run_post_mv_roundtrip_for_all || return 1
    adb shell input keyevent KEYCODE_HOME || return 1
    widget_node title 'E2E MV Song A' after-mv || return 1
    shot widget-after-mv
    pass '桌面播放条：MV返回' '系统桌面确认固定，显示暂停的原曲 A'
    widget_tap next next || return 1
    wait_for_state PLAYING 'E2E MV Song B' 20 || return 1
    widget_node title 'E2E MV Song B' title-b || return 1
    widget_tap toggle pause || return 1
    wait_for_state PAUSED 'E2E MV Song B' 15 || return 1
    widget_tap toggle play || return 1
    wait_for_state PLAYING 'E2E MV Song B' 15 || return 1
    widget_tap previous previous || return 1
    wait_for_state PLAYING 'E2E MV Song A' 20 || return 1
    widget_tap next quick-next || return 1
    wait_for_state PLAYING 'E2E MV Song B' 20 || return 1
    widget_tap toggle before-cold || return 1
    wait_for_state PAUSED 'E2E MV Song B' 15 || return 1
    widget_node title 'E2E MV Song B' settled-b || return 1
    widget_node cover "" cover-b || return 1
    adb exec-out screencap -p > "$OUT/widget/settled-b.png" || return 1
    python3 -I "$HERE/lib/widget_ui.py" "$OUT/widget/cover-b.xml" "$launcher" cover "" "$OUT/widget/settled-b.png" || return 1
    pass '桌面播放条：切歌与暂停' 'Launcher 控制会话，A/B往返后 B 标题与封面像素一致'
    xy=$(widget_node cover "" cold-cover) || return 1
    read -r x y <<< "$xy"
    pid=$(adb shell pidof "$PKG" | tr -d '\r')
    [[ "$pid" =~ ^[0-9]+$ ]] || return 1
    adb shell kill -9 "$pid" || return 1
    for _ in {1..30}; do
        if ! adb shell pidof "$PKG" >/dev/null; then break; fi
        sleep .1
    done
    if adb shell pidof "$PKG" >/dev/null; then return 1; fi
    adb shell input tap "$x" "$y" || return 1
    mv_snapshot '更多操作' widget-cold-detail || return 1
    mv_snapshot 'E2E MV Song B' widget-cold-title visible || return 1
    after=$(adb shell pidof "$PKG" | tr -d '\r')
    [[ "$after" =~ ^[0-9]+$ && "$after" != "$pid" ]] || return 1
    printf 'before=%s\nafter=%s\nlauncher=%s\n' "$pid" "$after" "$launcher" > "$OUT/widget/cold.txt"
    shot widget-cold-detail
    pass '桌面播放条：进程回收后打开播放页' '旧 PID 已消失，点击封面在新进程看到 B 的播放页'
}
