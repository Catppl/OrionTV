# OrionTV DLNA 投屏功能实施计划

状态：第一阶段实现完成，待 Android 真机与 DLNA 电视验证
范围：优先实现 Android 手机向局域网电视投放视频；不修改 MoonTV/LunaTV 服务端。

## 1. 背景与目标

国内电视通常没有 Google Cast 框架，但较多支持 DLNA/UPnP 媒体投放。OrionTV 当前已经有完整的本地播放器和剧集切换逻辑，目标是在播放器控制栏增加 DLNA 投屏能力：

- 搜索局域网内的 DLNA MediaRenderer 电视。
- 选择电视并投放当前剧集。
- 支持播放、暂停、停止、进度跳转和播放状态同步。
- 支持切换剧集，并在断开投屏后恢复手机本地播放。
- 本地播放和投屏播放互不破坏，投屏失败时保留本地播放能力。

第一阶段只做 Android DMC（Digital Media Controller），即手机控制电视播放。Miracast 整屏镜像、Chromecast、电视端安装 OrionTV 和服务端转码不在本计划范围内。

## 2. GitHub 参考项目结论

### 2.1 主要参考：DLNA-Cast

项目地址：[devin1014/DLNA-Cast](https://github.com/devin1014/DLNA-Cast)

该项目是 Android/Kotlin 实现，基于 Cling，包含 DMC、DMR、DMS 三部分。对 OrionTV 最有价值的是 DMC 模块，已经覆盖：

- SSDP 搜索 MediaRenderer。
- 连接设备并监听设备变化。
- `setAVTransportURI` 设置视频地址。
- `play`、`pause`、`stop`。
- `seek`、获取播放位置和传输状态。
- 音量和静音控制。
- 设置下一条播放地址。

它的 README 还明确提到：国内电视对 M3U8、多码率流的兼容性不一致，部分设备需要单码率地址或额外 URL 参数。这与聚合源视频的实际情况高度相关。

注意：该仓库没有发现明确的 LICENSE 文件，因此只作为协议流程和接口设计参考，不直接复制其源代码或打包其模块。实施时需要确认 Cling 依赖的许可证，或自行实现必要的 SSDP/SOAP 控制层。

### 2.2 React Native 参考：react-native-dlna-player

项目地址：[472647301/react-native-dlna-player](https://github.com/472647301/react-native-dlna-player)

该项目有 React Native Android/iOS 原生代码，使用 Neptune/Platinum 和 Cling，但 README 的 JS 用法仍然是 TODO。现有代码主要用于让手机暴露本地 DLNA Renderer/Media Server，并不提供完整的“搜索电视并控制电视”的 RN API，因此不作为直接依赖。

它可以参考 Native Module 的目录结构、事件回调方式和 iOS/Android 桥接方式。

### 2.3 iOS 参考：DLNA_UPnP

项目地址：[ClaudeLi/DLNA_UPnP](https://github.com/ClaudeLi/DLNA_UPnP)

该项目是 Objective-C 实现，使用 SSDP 发现设备、SOAP 控制 AVTransport，提供设置 URL、播放、暂停、停止、进度跳转和获取播放状态的接口，MIT 许可证明确。它适合后续补充 iOS DLNA 原生模块时参考，但不纳入 Android 第一阶段的实现范围。

## 3. 结合 OrionTV 当前架构的实现方案

当前播放链路是：

```text
detailStore.searchResults[].episodes[]
        ↓
playerStore.episodes[].url
        ↓
hooks/useVideoHandlers.ts
        ↓
expo-av Video source.uri
```

投屏应直接复用 `playerStore` 中的 `currentEpisode.url`，不重新请求 MoonTV，也不改变现有播放源选择逻辑。

### 3.1 原生模块与 Expo 集成

由于项目使用 `expo prebuild --clean`，不应直接修改生成后的 `android/` 文件，否则下次 prebuild 会被覆盖。建议：

- 新增本地包，例如 `modules/oriontv-dlna/`。
- 在本地包中实现 React Native Native Module 和 Android Kotlin 代码。
- 通过 Expo Config Plugin 写入 Android 权限、服务声明和 ProGuard 配置。
- 使用 React Native autolinking 接入模块。
- 继续使用现有自定义 APK 构建流程；Expo Go 不支持该原生模块。

如果 Cling 依赖过大或与当前 RN/Gradle 版本冲突，则只实现 Android 必需的 DLNA DMC 子集：SSDP 发现、设备描述解析、AVTransport SOAP 控制，不引入 DMS/DMR。

### 3.2 Native Module 对外 API

JS 层只暴露与业务相关的最小接口：

```ts
interface DlnaDevice {
  id: string;
  name: string;
  model?: string;
  location: string;
}

startDiscovery(): Promise<void>;
stopDiscovery(): Promise<void>;
connect(deviceId: string): Promise<void>;
disconnect(): Promise<void>;
setMedia(options: {
  uri: string;
  title: string;
  mimeType?: string;
  poster?: string;
}): Promise<void>;
play(): Promise<void>;
pause(): Promise<void>;
stop(): Promise<void>;
seek(positionMs: number): Promise<void>;
getPositionInfo(): Promise<{ positionMs: number; durationMs: number }>;
```

Native 层通过事件通知：

- 发现/移除设备。
- 设备连接或断开。
- 投放成功或失败。
- 播放状态变化。
- 设备不可达。

### 3.3 Cast Store

新增 `stores/castStore.ts`，维护：

- 设备列表。
- 搜索状态。
- 当前设备。
- 投屏状态：idle、connecting、playing、paused、error。
- 当前投放剧集和进度。
- 最近一次错误原因。

Store 不直接依赖 UI，播放器页和设置页都可以复用。

### 3.4 播放器界面

修改 `components/PlayerControls.tsx`：

- 增加投屏按钮。
- 未连接时打开设备选择弹窗。
- 已连接时显示电视名称和投屏状态。
- 提供暂停、播放、停止投屏和断开投屏操作。

新增 `components/DlnaDeviceModal.tsx`：

- 显示搜索中的加载状态。
- 展示发现的电视名称、型号和地址。
- 支持重新搜索。
- 设备连接失败时显示可理解的错误提示。

修改 `app/play.tsx`：

- 播放页退出时停止或断开投屏连接。
- 手机进入后台时，已投屏播放不应被误认为本地播放暂停。
- 从电视断开后，可选择恢复手机本地播放。

## 4. 投屏流程

### 4.1 连接与投放

1. 用户点击投屏按钮。
2. 客户端启动 SSDP 搜索，目标优先为 `MediaRenderer`。
3. 用户选择电视并建立控制对象。
4. 读取 `currentEpisode.url`，判断 URL 基本格式和 MIME 类型。
5. 生成 DLNA `DIDL-Lite` 元数据，至少包含标题、URL 和媒体类型。
6. 调用 `SetAVTransportURI`。
7. 设置成功后调用 `Play`。
8. 暂停或隐藏手机本地 `expo-av` 播放，避免手机和电视同时播放。

### 4.2 播放状态同步

第一版采用轮询方式，每 2 至 5 秒调用一次 `GetPositionInfo` 和 `GetTransportInfo`：

- 同步电视当前时间和总时长。
- 更新 OrionTV 播放进度记录。
- 当电视播放结束时切换到下一集。
- 电视不可达或网络断开时结束轮询并提示用户。

如果目标电视稳定支持 GENA 事件订阅，再考虑用事件替代轮询；第一版不依赖事件订阅，降低电视兼容性风险。

### 4.3 切换剧集

切换下一集时优先使用 `SetNextAVTransportURI`，如果电视不支持或调用失败，则在当前集结束后重新调用 `SetAVTransportURI` + `Play`。

切换播放源时，应先停止旧投放，再使用新的 `currentEpisode.url`，避免手机端和电视端仍然使用旧源。

### 4.4 断开投屏

断开投屏时：

- 停止进度轮询。
- 停止或释放 Native 控制对象。
- 记录电视端最后播放位置。
- 默认回到手机本地播放，并从最后位置继续；如果恢复失败，只提示用户，不清除播放记录。

## 5. 视频地址与电视兼容性

### 5.1 DLNA 的核心限制

DLNA 投屏不是把手机画面复制到电视，而是把视频 URL 发给电视，让电视自己访问并播放。因此要求：

- 电视可以访问该 URL。
- URL 不依赖手机端 Cookie、Referer 或自定义请求头。
- 签名 URL 在电视开始播放前没有过期。
- 视频服务器允许电视的网络出口访问。
- 电视支持对应的协议、封装和编码。

当前 OrionTV 播放器使用的是 `currentEpisode.url`，而不是播放网页地址。投屏必须使用这个真实播放地址。

### 5.2 MIME 类型处理

客户端尝试根据 URL 和响应头识别媒体类型：

- MP4：`video/mp4`，电视兼容性通常最好。
- M3U8：`application/vnd.apple.mpegurl` 或 `application/x-mpegURL`。
- TS：`video/mp2t`。

如果无法识别，默认按 HLS/视频地址尝试，并在电视返回失败时给出“电视可能不支持此播放源”的提示。

### 5.3 M3U8 风险

聚合源常返回 M3U8。国内电视对 M3U8 的支持差异较大：

- 单码率 HLS 可能可以播放。
- 多码率 master playlist 可能无法播放。
- 需要 Referer/Cookie 的 M3U8 通常无法直接播放。
- M3U8 主文件能访问，但分片域名无法访问时也会失败。

第一阶段不做手机端视频代理和转码。若实测大量源无法投屏，再单独评估“手机局域网代理 + M3U8 重写”方案；该方案会增加流量、耗电、后台运行和安全风险。

## 6. Android 权限与网络要求

计划在 Config Plugin/Native Module 中声明并验证：

- `android.permission.INTERNET`
- `android.permission.ACCESS_NETWORK_STATE`
- `android.permission.ACCESS_WIFI_STATE`
- `android.permission.CHANGE_WIFI_MULTICAST_STATE`
- `android.permission.WAKE_LOCK`

手机和电视必须在同一局域网，路由器不能开启 AP 隔离或访客网络隔离。发现设备依赖 UDP 多播，部分路由器、热点和企业 Wi-Fi 会屏蔽 SSDP。

## 7. 计划修改文件

预计新增或修改：

- `modules/oriontv-dlna/`：Android Native Module、SSDP/SOAP 控制层和 JS 类型定义。
- `plugins/withDlna.ts`：Expo Config Plugin，写入权限和必要的原生配置。
- `package.json` / `yarn.lock`：添加本地模块和协议依赖。
- `app.json`：注册 DLNA Config Plugin。
- `stores/castStore.ts`：投屏状态和设备状态管理。
- `components/DlnaDeviceModal.tsx`：设备选择弹窗。
- `components/PlayerControls.tsx`：投屏入口和控制按钮。
- `app/play.tsx`：播放器生命周期、切集和断开恢复逻辑。
- `services/mediaType.ts`：播放地址/MIME 类型识别；如已有合适位置可合并到现有服务层。
- `services/__tests__/`：SSDP/SOAP 解析、MIME 类型和投屏状态测试。

不会修改：

- MoonTV/LunaTV 服务端。
- 聚合源接口和播放源配置。
- 现有本地播放的 `expo-av` 主流程。

## 8. 实施阶段

### 阶段一：原生协议最小闭环

- 接入 Android Native Module。
- 完成 SSDP 设备发现。
- 完成设备选择、连接和 `SetAVTransportURI`。
- 直接使用 OrionTV 实际的 `currentEpisode.url` 验证电视投放；固定 MP4 只作为排查电视协议问题时的可选辅助地址，不作为实施前置条件。

### 阶段二：接入 OrionTV 播放器

- 增加 `castStore`。
- 接入 `currentEpisode.url`。
- 增加投屏设备弹窗和播放器按钮。
- 实现播放、暂停、停止和断开。

### 阶段三：播放控制与剧集联动

- 进度查询与进度条同步。
- 进度跳转。
- 下一集投放和播放结束处理。
- 断开后恢复手机播放。

### 阶段四：真实聚合源兼容性

- 测试 MP4、单码率 M3U8、多码率 M3U8。
- 测试带签名参数的 URL。
- 记录不同电视的失败原因和能力差异。
- 不针对某个电视品牌写专用逻辑，先按标准 DLNA MediaRenderer 流程适配。
- 播放地址预检可以作为错误提示辅助，但首版不增加手机代理或转码方案。

### 阶段五：构建与回归

- 运行 `expo prebuild --clean`，确认原生模块不会丢失。
- 构建 Android debug APK 并用实际电视测试。
- 运行 lint、相关 Jest 测试和 TypeScript 检查。
- 构建 Android release APK。
- 确认本地播放、登录、搜索、收藏和播放记录不受影响。

## 9. 测试与验收标准

### 设备发现

- 同一 Wi-Fi 下能发现支持 DLNA MediaRenderer 的电视。
- 电视重启、手机切换 Wi-Fi、设备离线后列表能正确更新。
- 访客网络/AP 隔离时给出“请连接同一局域网”的提示。

### 播放控制

- MP4 地址可以投放并播放。
- 可以暂停、继续、停止和跳转进度。
- 播放中切换下一集后电视继续播放。
- 断开投屏后手机可以从最后位置恢复播放。

### 播放源兼容性

- MP4 播放成功或给出明确失败原因。
- 单码率 M3U8 记录兼容结果。
- 多码率 M3U8 失败时不影响手机本地播放。
- 需要特殊请求头的 URL 被识别为可能无法直接投屏。

### 回归

- 不登录时应用正常运行。
- 播放源切换、播放记录、收藏、搜索不受影响。
- 投屏模块不可用时，播放器仍可正常本地播放。
- `expo prebuild --clean` 后 Native Module、权限和配置仍然存在。
- Android release 构建通过。

## 10. 已知风险与取舍

1. **电视实现差异**：DLNA 标准相同，但不同品牌对 DIDL-Lite、M3U8 和 SOAP 参数的容忍度不同。
2. **聚合源 URL 限制**：电视不会自动携带手机的 Cookie 或 Referer，部分播放源只能在手机上播放。
3. **M3U8 兼容性**：第一版不承诺所有 M3U8 都能在电视端播放，手机本地播放作为 fallback。
4. **原生依赖体积**：Cling 或同类 UPnP 库可能增加 APK 体积，并需要 ProGuard 规则。
5. **许可证**：`DLNA-Cast` 没有明确许可证，不能直接复制其代码；需要确认依赖许可证或实现自己的协议层。
6. **Expo 构建**：该功能必须使用自定义原生构建，不能在 Expo Go 中验证。

## 11. 已确认的 review 决策

1. **先只实现 Android**：先验证国内电视的 DLNA 兼容性，再评估 iOS。
2. **首版只投放电视可直接访问的地址**：接受 MP4/M3U8 可能因 Cookie、Referer、签名或编码而失败，暂不做手机端代理和转码。
3. **不要求固定 MP4 前置验证**：直接用 OrionTV 实际聚合源的 `currentEpisode.url` 做端到端测试；固定 MP4 只在定位电视协议问题时使用。
4. **暂不指定电视品牌**：首版按标准 DLNA MediaRenderer 实现，不加入某个品牌的专用分支。

## 12. 第一阶段实现结果

- 已加入 Android 原生 DLNA DMC 模块：SSDP 发现、设备描述解析、AVTransport SOAP 控制。
- 已接入播放器控制栏和播放页投屏入口，支持选择设备、投放、播放/暂停/停止、进度跳转和断开。
- 已按实际 `currentEpisode.url` 投放，自动识别 `.mp4`、`.m3u8` 和 `.ts` 的 MIME 类型；不增加手机代理或转码服务。
- 已加入 Wi-Fi 状态和组播锁权限配置，保证局域网 SSDP 搜索可用。
- Android Release 构建已通过；剩余工作是使用真实电视验证不同厂商对 MP4/M3U8 和请求头限制的兼容性。
