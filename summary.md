## 模拟器自动测试

- 测试脚本、测试音源的提交：`caa62829d60eb7686a74e03823cd6ab6b9195f4d`
- 测的 APK：MusicFree-0.15.1-caa6282-app-x86_64-release.apk，打包的源码提交：`caa62829d60eb7686a74e03823cd6ab6b9195f4d`（按提交 caa62829d60eb7686a74e03823cd6ab6b9195f4d 打包的 APK）
- 只跑了：widget
- 设备：sdk_gphone64_x86_64，Android 14
- 结果：7 项通过，1 项失败

| 结果 | 检查 | 说明 |
| --- | --- | --- |
| ✅ | 安装 APK | MusicFree-0.15.1-caa6282-app-x86_64-release.apk |
| ✅ | 启动后进入首页 |  |
| ✅ | 确认外部插件安装请求 e2e-source-a.js |  |
| ✅ | 验证插件安装 e2e-source-a.js | E2E 测试源 A：已注册、启用，支持单曲搜索，SHA256符合固定源码 |
| ✅ | 确认外部插件安装请求 e2e-source-b.js |  |
| ✅ | 验证插件安装 e2e-source-b.js | E2E 测试源 B：已注册、启用，支持单曲搜索，SHA256符合固定源码 |
| ✅ | 桌面播放条：请求固定到桌面 |  |
| ❌ | 桌面播放条 | 操作或状态核对失败，见 widget 原始记录 |
