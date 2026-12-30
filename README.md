<div align="center">

<img src="docs/images/logo.png" width="88" height="88" alt="CardMap Logo" />

# CardMap

> 一张卡片，既能排进待办清单与看板，也能放进无限画布自由连线。<br/>本地优先的 Markdown 待办与思维画布桌面工具，数据完全属于你。

[![Version](https://img.shields.io/badge/version-0.1.0-6C5CE7)](https://github.com/GitHubTzw/CardMap/releases)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-blue)](https://github.com/GitHubTzw/CardMap/releases)
[![Tauri](https://img.shields.io/badge/Tauri-2.x-24C8DB)](https://v2.tauri.app/)
[![React](https://img.shields.io/badge/React-19-61DAFB)](https://react.dev/)
[![License](https://img.shields.io/badge/license-MIT-green)](LICENSE)

**[下载安装包](https://github.com/GitHubTzw/CardMap/releases/latest)** · **[使用说明](release/%E4%BD%BF%E7%94%A8%E8%AF%B4%E6%98%8E.md)** · **[问题反馈](https://github.com/GitHubTzw/CardMap/issues)**

</div>

---

<p align="center">
  <img src="docs/images/screenshot-dashboard.png" alt="CardMap 工作总览：毛玻璃个人效能仪表盘" width="100%" />
</p>

## CardMap 是什么

CardMap 是一款 Windows 本地优先的桌面效率工具：它以纯文本 **Markdown 任务行** 为唯一数据源，提供 **工作总览 / 清单 / 看板 / 无限画布** 四种视图和独立的 **桌面置顶便签**。所有改动原位写回 `.md` 与标准 JSON Canvas `.canvas` 文件，不依赖账号、不上传云端，可直接用 Obsidian 或其他编辑器打开和同步。

<table>
  <tr>
    <td width="50%"><img src="docs/images/screenshot-board.png" alt="四列状态看板" /></td>
    <td width="50%"><img src="docs/images/screenshot-canvas.png" alt="JSON Canvas 无限画布与分组连线" /></td>
  </tr>
  <tr>
    <td><img src="docs/images/screenshot-modal.png" alt="分区卡片式任务编辑表单" /></td>
    <td><img src="docs/images/screenshot-pin.png" alt="桌面置顶便签卡片流" /></td>
  </tr>
</table>

## 核心特性

- **工作总览与四视图实时联动**：默认打开「工作总览」仪表盘（今日待办、整体完成率圆环、重点推进、今日日程时间轴、可联动日期的月历、项目进度小卡与收件箱灵感速览，点击即可打开详情或跳转对应视图）；清单、看板、画布共享同一批任务，改动即时落盘并支持 `Ctrl+Z` 撤销。
- **数据就是纯文本，兼容 Obsidian**：任务与元信息（日期、优先级、项目、标签、代码状态、星标、提醒）全部存在标准 Markdown 复选框行中；画布使用标准 JSON Canvas 格式，节点通过块引用 ID 关联任务。
- **Markdown 描述与查看详情**：每条待办可选填 Markdown 描述，卡片自动展示两行截断摘要；编辑器采用所见即所得视图，图片与排版在编辑时直接显示（另可切到「源码」编辑纯 Markdown）。描述支持本地图片（选图、`Ctrl+V` 粘贴截图或拖入），图片保存在工作区 `assets/` 目录、以相对路径引用，纯本地离线不上传。
- **项目分组与代码状态**：用 `+项目名` 把任务归入不同项目分组；面向研发场景内置「本地开发 / 联调自测 / 测试中 / 打回修复 / 预发验证 / 待发布 / 已上线」7 档代码目前状态，与普通任务状态相互独立。
- **星标、提醒与受阻原因**：支持 `⭐` 星标优先关注与独立星标视图；支持 `⏰` 到点弹窗与系统通知（可稍后 10 分钟 / 1 小时 / 明早提醒）；任务进入「受阻」时可记录受阻原因，移出受阻自动清除且不污染普通描述。
- **独立桌面置顶便签（扁平便利贴）**：经典扁平纸面设计（奶油黄 / 蜜桃粉 / 薄荷绿 / 天空蓝 / 薰衣紫 5 色一键切换），任务以发丝分隔线平铺，底部内嵌快速添加栏；便签窗口与主窗口互不影响，支持原地打开详情编辑、移出鼠标自动收缩为「标题速览」。
- **批量管理与数据安全**：支持多选后批量完成、修改项目、修改代码状态或批量删除（均可撤销）；所有写入采用原子替换并自动轮换同目录 `.bak1`～`.bak5` 备份，删除文件移入 `.cardmap/trash/` 回收目录。
- **随处快速捕获**：全局 `Alt+Space` 在任何界面唤起悬浮捕获框，支持自然语言日期与 `#标签`、`+项目`、`代码:状态` 直接写入收件箱；`Ctrl+K` 全工作区即时搜索。
- **桌面常驻与开机自动恢复**：便签的位置、大小、纸色、置顶状态与清单选择都会自动记忆；配合「开机自动启动」可开机静默驻留托盘并自动还原上次未关闭的桌面便签（均可在设置中开关），托盘菜单「显示全部桌面便签」可随时一键找回。
- **小圆角扁平视觉**：全站小弧度卡片、浅边框与扁平 Tab 小标签，界面简洁紧凑。

## 下载与安装

前往 [**Releases**](https://github.com/GitHubTzw/CardMap/releases/latest) 下载 Windows x64 版本：

| 文件 | 适用场景 |
|---|---|
| `CardMap_0.1.0_x64-setup.exe` | **推荐**：NSIS 安装包（简体中文，当前用户安装，无需管理员权限，自动创建开始菜单入口） |
| `CardMap.exe` | 便携单文件绿色版，双击直接运行，方便放在 U 盘或任意目录 |

> 提示：Windows 10 / Windows 11 通常已内置 WebView2 运行时；若精简系统提示缺少 WebView2，安装微软官方 [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) 即可。

## 快速上手

1. **选择工作区**：首次启动后选择一个本地文件夹作为工作区（默认位于 `文档\CardMap`）。所有任务保存在 `inbox.md` 与 `lists/*.md` 中，画布保存在 `boards/*.canvas` 中。
2. **一句话记任务**：在顶部快速输入框中直接写日期、优先级和属性，例如：
   ```text
   明天下午交周报 #工作 ⏫ +运营 代码:本地开发
   ```
   或直接回车先收进收件箱，之后再点卡片补详情。
3. **给卡片加 Markdown 描述**：打开卡片详情，在底部描述卡片中填写任意 Markdown（支持标题、加粗、列表、代码块、引用与预览），留空不会占用卡片空间。
4. **组织方式随心换**：左侧「+ 项目」或任务里的 `+项目名` 自动形成项目分组；按 `0` / `1` / `2` / `3` 在工作总览、清单、看板、画布之间切换；点「钉到桌面」把关注的任务放到桌面便签上。

### 常用快捷键

| 快捷键 | 功能 |
|---|---|
| `Alt+Space` | 全局唤起快速捕获悬浮窗（应用最小化或隐藏时也可用） |
| `Ctrl+Shift+Space` | 应用内快速捕获（若 `Alt+Space` 被占用可自动降级使用） |
| `Ctrl+K` | 全局搜索卡片，`Enter` 定位，`Ctrl+Enter` 打开详情 |
| `Ctrl+N` | 新建任务卡片 |
| `0` / `1` / `2` / `3` | 切换 工作总览 / 清单 / 看板 / 画布 |
| `Ctrl+Z` | 撤销上一步任务或画布操作（含批量删除） |
| `Ctrl+Enter` | 在编辑弹窗或 Markdown 描述框中保存 |

更多画布手势（框选、分组 `Ctrl+G`、抓手平移、缩放等）可点击主界面左下角「快捷键」查看。

## Markdown 数据格式

所有属性都写在标准任务行里，手写或用 Obsidian 编辑后也能被 CardMap 正确识别：

```markdown
- [ ] 任务标题 📅2026-12-26 ⏰2026-12-26T20:30 ⏫ ⭐ 代码:测试中 +CardMap #交互 #前端 ^t-a1b2
  > 这里是 **Markdown 描述** 第一行，支持任意 Markdown 语法。
  > ![本地截图](assets/20261229-example.png)
  > - 列表项一
  > - 列表项二

- [-] 受阻任务示例 📅2026-12-28 代码:打回修复 +CardMap ^t-c3d4
  > 🚫 受阻原因：等待外部接口字段确认
```

- **任务状态**：`- [ ]` 待办、`- [/]` 进行中、`- [-]` 受阻、`- [x]` 完成。
- **描述中的本地图片**：通过详情编辑器工具栏的图片按钮、`Ctrl+V` 粘贴或拖入添加的图片，统一存放在当前工作区的 `assets/` 目录中，描述里仅引用相对路径，与标准 Markdown 及 Obsidian 图片语法完全兼容，不经过任何网络上传。
- **常用标记**：`📅` 截止日、`⏰` 提醒时间、`⏫/🔼/🔽` 优先级、`⭐` 星标、`+名称` 项目、`#名称` 标签、`代码:状态名` 代码目前状态、`✅` 完成日期、`^t-xxx` 画布定位用的块 ID（自动维护，无需手填）。
- **安全落盘**：修改某一行时只重写对应行及其描述引用块，保留文件其余正文、空行与未知格式；写入前自动生成同目录 `.bak1`～`.bak5` 轮换备份。外部程序同时修改同一文件时会提示冲突而非静默覆盖。

## 从源码构建

### 环境要求

- [Node.js](https://nodejs.org/) 20+（含 npm）
- [Rust](https://www.rust-lang.org/tools/install) stable（最低 1.77.2）
- [Visual Studio 2022 Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/)（勾选「使用 C++ 的桌面开发」）
- Windows 10 / 11 与 WebView2 Runtime

### 运行与打包

```bash
# 安装前端依赖
npm install

# 启动开发模式（Vite 热更新 + Tauri 桌面窗口）
npm run tauri dev

# 运行前端单元测试与生产构建（含 TypeScript 类型检查）
npm test
npm run build

# 构建 Windows NSIS 安装包
npm run tauri build
```

打包产物位于：

- 主程序：`src-tauri/target/release/cardmap.exe`
- NSIS 安装包：`src-tauri/target/release/bundle/nsis/CardMap_0.1.0_x64-setup.exe`

仓库 `scripts/` 目录还提供了基于 WebView2 CDP 与 Win32 真实鼠标输入的端到端验收脚本（需先构建 release 可执行文件后运行）。

## 技术栈与目录结构

- **桌面与后端**：Tauri 2、Rust（文件原子写入、目录监听、托盘菜单、全局快捷键、多窗口生命周期管理、系统通知）
- **前端**：React 19、TypeScript、Vite、Zustand、[@xyflow/react](https://reactflow.dev/)（无限画布）、Fuse.js（模糊搜索）、Lucide 图标

```text
CardMap/
├── src/                    # React 前端界面、状态管理与 Markdown / Canvas 解析
│   ├── components/         # 清单、看板、画布、详情表单、桌面便签与各类弹窗组件
│   ├── lib/                # Markdown 任务解析与序列化、JSON Canvas 转换、后端桥接
│   ├── store/              # Zustand 全局状态、撤销栈与磁盘同步
│   └── styles/             # 全局样式与主题变量
├── src-tauri/              # Rust 后端：vault 文件层、窗口与托盘管理、全局热键
├── docs/images/            # README 展示截图
├── release/                # 打包输出目录与简明用户手册（exe 不入库）
├── scripts/                # 端到端验收与交互测试脚本
└── README.md / LICENSE     # 项目说明与许可证
```

## 文档与贡献

- 详细操作手册与常见问题：见 [**使用说明（release/使用说明.md）**](release/%E4%BD%BF%E7%94%A8%E8%AF%B4%E6%98%8E.md)。
- 欢迎通过 [Issues](https://github.com/GitHubTzw/CardMap/issues) 提交 Bug 反馈与功能建议；如需提交 Pull Request，请先在 Issue 中简要说明改动方案，并确保 `npm test` 与 `npm run build` 通过。

## License

本项目基于 [MIT License](LICENSE) 开源。
