# 青禾验证记录

## 0.6.0 · 斜窗远桥与桌面偏好

- [白天静置](images/idle.webp)、[操作界面](images/study.webp)、[夜间](images/night-06.webp)为 1440 × 810 的实际构建页面截图，测试用本机时间模拟。核对近岸、邻居晾衣石阶、鸭子和右远处的桥。1200 × 675 下点 (511, 298) 触发逗鸭反馈。
- Node.js 24 本地 85 项测试通过。包括模拟 Explorer 身份变化、外观冲突、恢复记录损坏、注册登录项被系统拒绝、高对比度、桌面与窗口切换和存档升级。测试不触碰用户真实图标、任务栏或登录项。
- Chromium 验证了桌面入口、切景配色消息、侧边任务栏和底边预留区域、计时与种植回归。独立[设置窗口示例](images/options.webp)使用模拟系统状态。验证滑块快速调节合并写入、失败提示、Mac 隐藏专属项以及关闭时等待最后一次保存。
- [Windows 构建任务](https://github.com/XXarty/qinghe-wallpaper/actions/runs/49777085666/job/153350399240)的隔离窗口在 100%、125%、150%、200% 下均覆盖 1024 × 768 物理区域。构建后用 Electron 从 `app.asar` 打开真实设置窗口，使用内存状态验证读取、推送、调节和关闭。生成未签名的 `Qinghe-0.6.0-win-x64.exe` 安装程序和卸载器。
- 本地以 1366 × 768、1920 × 1080、2560 × 1440、3440 × 1440、3840 × 2160 五种屏幕组合检查了任务栏位置、设置入口、鸭子与水光移动方向。GitHub 上的 Wallpaper Engine 包已下载，ZIP 校验值与构建记录一致，17 份文件与本地产物逐一比对相同。用本地项目对照系统时钟，在约 8 秒内采样 40 次均相符，允许整秒交界 100 毫秒的刷新时间。
- 仍需在带真实 Explorer 的 Windows 10、11 和 macOS 实机检查登录启动、卸载、图标点击、透明任务栏、正常退出及强制结束后重开。新版 Windows 11 的任务栏可能只透出壁纸底色。另需按下文流程测量各平台功耗。

### 0.6.0 下载与校验

[代码 191810a](https://github.com/XXarty/qinghe-wallpaper/commit/191810afc78f49942556622061f8409237da290d) 的[四项构建](https://github.com/XXarty/qinghe-wallpaper/actions/runs/49777085666)全部成功。下表为 GitHub Actions 记录的外层 ZIP 信息。下载需要登录 GitHub，产物过期后可重新运行工作流。

| 下载 | 大小 | SHA-256 |
| --- | ---: | --- |
| [Qinghe-Wallpaper-Engine](https://github.com/XXarty/qinghe-wallpaper/actions/runs/49777085666/artifacts/16988761456) | 4.60 MB | `c7908a3af018d80702716c3e40f71b03de279856da518d0e414635a6712e0226` |
| [Qinghe-macos-latest](https://github.com/XXarty/qinghe-wallpaper/actions/runs/49777085666/artifacts/16988176456) | 128.81 MB | `f80713c48d6a4f003a58446a6d30229447ea11b1fa7f5ee0459ca01dec272c47` |
| [Qinghe-macos-15-intel](https://github.com/XXarty/qinghe-wallpaper/actions/runs/49777085666/artifacts/16987243297) | 132.89 MB | `fc48bc86465826812a530a8c4fb5987546a525c855ac57b126a5953acb8dc50c` |
| [Qinghe-windows-latest](https://github.com/XXarty/qinghe-wallpaper/actions/runs/49777085666/artifacts/16986588891) | 121.03 MB | `bc7faa09a622fba496dc41a9c6a1c7641d680294d226e1d7c5f33485793223a6` |

### 0.6.0 性能抽样

在 Linux 的 1280 × 720 Chromium 中用 Web 壁纸项目抽样，禁用 WebGL，显示实时时钟，静置 6 秒后采样 10 秒。CPU 以一个逻辑核心为 100%，内存取整个测试浏览器进程树的 PSS。书房普通模式为 5.09% 和 273 MiB，节能模式为 3.99% 和 261 MiB。菜圃节能模式为 2.09% 和 279 MiB，连续切换 20 次后为 2.79% 和 350 MiB。

另一次调试中，快速切换 80 次时内存从 324 MiB 增至 444 MiB，主动触发测试浏览器垃圾回收后为 320 MiB。频繁切景会暂时增加内存占用。应用本身没有强制回收操作。以上短测不能代表设备长期占用，也未测量独立版、硬件 GPU 或实际耗电。

## 0.5.1 · 屏幕边缘

[当前构建与下载](https://github.com/XXarty/qinghe-wallpaper/actions/workflows/desktop.yml) · [Windows 桌面使用说明](../desktop/README.md)

- 本地 Node.js 24 的 52 项测试通过。新增主屏切换、物理边框补偿、任务栏工作区、分数缩放、窗口圆角和普通窗口回退检查。
- Windows 构建机上，`tests/windows-layout.cjs` 在独立隐藏的 Electron 父子窗口里运行实际 Win32 与渲染代码。启动进程时分别指定 1、1.25、1.5、2 倍显示缩放，核对客户区物理原点、四边尺寸和内容视图。未更改系统缩放或接管构建机的 Explorer 桌面。
- `tests/embedded.cjs` 在 1366×768、1280×800、1093×615、1024×768、720×1280、1680×720、1920×540 和 1200×675 视口之间切换，检查画面没有露底、居中、拉伸设置重启保持以及 12 块地中心的实际命中。在桌面模拟中再检查左右任务栏和顶部保留区。
- 仍需在用户的 Windows 桌面确认 Explorer 合成后的屏幕边缘、任务栏自动隐藏及混合缩放多屏效果。下方下载校验值和性能抽样仅对应历史 0.5.0 版本。

## 0.5.0 · 历史验证

[运行代码 39e1dc1](https://github.com/XXarty/qinghe-wallpaper/commit/39e1dc12d30949cc163f057032018233b2f87927) · [GitHub Actions 和下载包](https://github.com/XXarty/qinghe-wallpaper/actions/runs/49771468354)

- Linux，Node.js 24，清理旧依赖以后运行 `npm test`，45 项通过。覆盖时间、农事、安装配置、桌面层级、命中检测、坐标转换和 Web 项目资源检查。
- `npm run wallpaper` 完成类型检查、生产构建和离线打包。应用只有一份约 270 KB 的脚本，gzip 后约 89 KB。依赖锁和交付内容中已移除 Three.js。页面无需 WebGL。
- GitHub Actions 的 Ubuntu 任务使用 Chrome 从磁盘直接打开 `index.html`，执行两组交互测试。下载生成的壁纸 ZIP 并校验通过。共 17 个文件，与本地构建逐一比对，路径和内容相同。压缩包 4,528,884 字节，散列值与 GitHub 记录一致。
- Windows 和 macOS 测试会加载相应原生库并检查接口。桌面命中测试用模拟系统对象，未在用户的真实桌面读取鼠标、安装或卸载软件。独立包未签名，未经 Apple 公证。

### 历史构建产物（0.5.0）

四个任务均已通过并完成上传。下表为 GitHub Actions 记录的外层 ZIP 的 SHA-256。下载需要登录 GitHub，构建产物保留至 2027 年 3 月 16 日。之后可在 Actions 重新运行工作流。

| 0.5.0 下载 | 大小 | SHA-256 |
| --- | ---: | --- |
| [Qinghe-Wallpaper-Engine](https://github.com/XXarty/qinghe-wallpaper/actions/runs/49771468354/artifacts/16985995839) | 4.53 MB | `c4df6467dc2f1e5ea8ed20ac5658daefd8a715fc3b5176ba858059e6c58f8990` |
| [Qinghe-windows-latest](https://github.com/XXarty/qinghe-wallpaper/actions/runs/49771468354/artifacts/16984698968) | 120.94 MB | `885b160e0bed8441505141706982b638b49f2352cda6832b0b394c244709bb7d` |
| [Qinghe-macos-latest](https://github.com/XXarty/qinghe-wallpaper/actions/runs/49771468354/artifacts/16985612165) | 128.73 MB | `2fbdce9bd7940748d528c3d44916ecc3f89639a9179dd267554975864c8a55a2` |
| [Qinghe-macos-15-intel](https://github.com/XXarty/qinghe-wallpaper/actions/runs/49771468354/artifacts/16986710115) | 132.80 MB | `cc12e889986b3e242a96fa3af5370da986375df1d3a3d422d57044821a98f69a` |

## 0.5.0 浏览器回归

另外把从 GitHub 下载的 ZIP 解压，在本地临时服务器上使用真实时钟测试，不注入模拟时间。约 8 秒内每 200 毫秒比对一次，40 次读数都与本机相符（允许整秒交界的 100 毫秒刷新时间）。观察到时间从 18:11:47 逐秒走到 18:11:55。再开始专注，等待工具栏收起，右上角显示 18:12:01，底部小钟显示「专注 24:55」。

| 项目 | 检查结果 |
| --- | --- |
| 实时时钟 | 上海时区从 12 月 31 日周四 23:59:59 跨到 1 月 1 日周五 00:00:01，日期与星期正确。纽约时区显示相同时间戳对应的当地时间。关闭显示、刷新再恢复均有效 |
| 壁纸静置与暂停 | 工具栏收起后时间仍更新，移到底边唤回工具栏。模拟宿主暂停后从夜间跳到白天，恢复时照明和时间一起更新。灯笼关、开改变室内光晕，夜色限制在窗框后 |
| 桌面交互 | 模拟桌面指针消息，在藤椅处打开钟，将时长加至 26 分钟并启动。进入田园收获、选种、播种、浇水。模拟唤醒跨过专注截止时间，只结算一轮 |
| 旧存档和书房 | 旧的模式和多窗景字段被移除，设置无立体切换项，页面无 3D 画布。唯一窗景保留邻居、晾衣、台阶、小桥和鸭子。点小鸭出现反馈 |
| 菜圃与河街 | 关闭 WebGL 仍可直接点田地，摊棚进入河街，蒸笼有反馈，茶桌触发音乐，静音后可返回。换景与刷新保持计时 |
| 农事 | 采左上角的玉米获得粉玉番茄种子。按画面位置播种、浇水，刷新后保留。测试时钟前进 24 小时，点击第 12 块整组收取第 7、8、11、12 块的硕大番茄 |

### 重跑

Playwright 仅供测试，安装在独立目录中或按以下命令临时安装。浏览器使用隔离配置。用模拟时间验证边界，不更改系统时间。

```sh
npm ci
npm test
npm run wallpaper
npm install --no-save --package-lock=false --ignore-scripts playwright@1.62.1
npx playwright install chromium
node tests/embedded.cjs
node tests/watercolour.cjs
node tests/options.cjs
```

如已有 Chromium，可将环境变量 `CHROMIUM_PATH` 指向程序文件。受管理浏览器禁止打开本地文件时，设置 `TEST_LOCAL_HTTP=1` 可通过临时本地服务器验证同一套资源。本地云端采用该方式，GitHub Actions 另行验证了直接打开本地文件。

## 0.5.0 性能抽样

Linux Chromium，1280 × 720，禁用 WebGL，使用 Web 壁纸项目。时区为伦敦，白天，时钟按秒更新，未启动番茄钟或音频。每个状态静置约 6 秒让工具栏收起，再采样 10 秒。CPU 按专用浏览器进程树的用户态和内核态时间增量折算，100% 代表一个逻辑核心。内存为末次采样的合计 PSS，包含浏览器和分摊的共享页。

| 场景 | CPU 占单核 | PSS |
| --- | ---: | ---: |
| 书房，环境动画开启 | 6.28% | 276 MiB |
| 书房，节能 | 3.99% | 259 MiB |
| 菜圃，节能 | 1.49% | 292 MiB |
| 连续切换 20 次后停在菜圃，节能 | 2.39% | 288 MiB |

本轮节能书房的 CPU 时间降低。短测无法确认长期内存趋势。此处未计入 Windows 或 Mac 桌面点击检测和宿主开销，未测硬件 GPU 使用率或整机功耗。普通窗口环境动画每秒采样 8 次，壁纸每秒 5 次。节能、页面不可见或收到壁纸暂停事件时停掉环境动画采样。

## 实机验收清单

1. Windows 10/11 选择非默认目录，确认开始菜单能启动和卸载。在系统设置复查卸载入口。验证从 0.4 升级、卸载后重装保留农田，其他目录不受影响。
2. 分别在 Apple 芯片与 Intel Mac 验证自选目录、系统启动策略、菜单栏定位和访达移除。在允许与未允许辅助功能时检查桌面响应和普通窗口回退。
3. 在主屏实际种田、调整番茄钟、拖动系统图标、右键打开桌面菜单。检验缩放、外接显示器、桌面切换、锁屏、唤醒、托盘快捷键及退出后原壁纸恢复。桌面外壳不匹配时应安全退回窗口或关闭直接点击。
4. 在真实 Wallpaper Engine 中导入、暂停、继续、切换壁纸，核对交互、音频和存档。已完成的 Chrome 测试仅覆盖 Web 代码和模拟宿主事件。
5. 在相同分辨率下分别用普通、节能、最小化状态采样五分钟，记录整组进程 CPU、GPU、驻留内存和功耗。连续切换 20 次后复测。
