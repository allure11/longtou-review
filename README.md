# 龙头战法复盘

这是装在 Mac 上的桌面应用，技术栈是 Rust + Tauri。打开后按交易日阅读五张表：

1. 市场情绪温度计（从 2026-10-28 起保留连续历史）
2. 连板梯队与主线拆解
3. 早盘竞价弱转强筛选器
4. 当日复盘总览
5. 龙虎榜成色拆解

Excel 只用于导出。导出文件沿用 `炒股复盘12.25.xlsx` 的工作表、合并单元格、列宽、行高和公式。炸板家数 = 触及 − 涨停，封板率 = 涨停 / 触及，仓位上限跟情绪周期阶段联动，竞价量比和初筛也保持公式。

应用预置了已完成的 2026-12-23、2026-12-24、2026-12-25 复盘。更早的交易日留在温度计历史中。取不到的数据保持「不可还原」或「待补录」，不会补造。

打开某一天后，先看到阶段、仓位上限、空仓或上限、一句话结论和下一交易日观察点。涨停、跌停、封板率等数字做成色块，并和上一日对照。上涨或正数用红色，下跌或负数用绿色。市场情绪温度计先看涨停与跌停的历史走势，再看原来的数字表。原来的长文还在，点「查看原文」才展开，原文不改写。Excel 导出仍是原来的复盘工作簿，不跟着屏幕排版改。

## 在 Mac 上安装

当前这份工程需要在 Mac 上生成安装包。`.app` 和 `.dmg` 只能在 macOS 上打包。这次开发环境是 Linux，没有 `hdiutil` 和 `xcodebuild`，所以这里不能直接产出 Mac 安装包。请在你的 Mac 上按下面步骤构建。

1. 安装 Xcode Command Line Tools：

```bash
xcode-select --install
```

2. 安装 Rust 和 Node.js。
3. 在本项目根目录执行：

```bash
npm install
npm run tauri build
```

生成的安装包在：

```text
src-tauri/target/release/bundle/dmg/
src-tauri/target/release/bundle/macos/龙头战法复盘.app
```

打开 `.dmg`，把「龙头战法复盘」拖到「应用程序」。若 macOS 提示无法验证开发者，在「系统设置 → 隐私与安全性」里选择仍要打开。这是未做 Apple 公证的本地构建。

本机数据在：

```text
~/Library/Application Support/com.longtou.review/review-book.json
```

开发时也可以直接运行：

```bash
npm install
npm run tauri dev
```

## 让 AI 通过 MCP 填写

先打开「龙头战法复盘」。应用启动后会在本机 `127.0.0.1:17825` 提供写入接口。

MCP 服务器就是这个应用自己的程序，加上参数 `--mcp`。它使用标准输入输出，不要往标准输出打印日志。

安装后的命令：

```bash
"/Applications/龙头战法复盘.app/Contents/MacOS/longtou-review" --mcp
```

开发目录里的命令：

```bash
src-tauri/target/debug/longtou-review --mcp
```

在 AI 客户端里把 MCP 服务器配成上面的命令。应用要保持打开，写入才会进入本机数据，并出现在窗口里。

建议调用顺序：

1. `get_sheet_schema`
2. `create_review`，例如 `trade_date=2026-12-28`
3. `write_thermometer`
4. `write_ladder`
5. `write_auction`
6. `write_overview`
7. `write_dragon_tiger`
8. `read_review`
9. `validate_review`

公式列不要手写。新建交易日会保留已有温度计历史，并在末尾追加新日期。

## 导出 Excel

在应用左侧点「导出 Excel」，选择保存位置。文件名与原来的复盘文件一致，例如 `炒股复盘12.25.xlsx`。

导出内容包括截至该交易日的温度计历史，以及该日的其余四张表。总览工作表名称是「日期 复盘总览」。

命令行也可以导出，读取的是同一份本机数据：

```bash
"/Applications/龙头战法复盘.app/Contents/MacOS/longtou-review" --export 2026-12-25 ~/Desktop/炒股复盘12.25.xlsx
```

MCP 的 `export_review` 会给出同一份文件的本机下载地址：

```text
http://127.0.0.1:17825/api/export?date=2026-12-25
```

## 测试

```bash
cargo test --manifest-path src-tauri/Cargo.toml
python3 -m pytest -q
```

测试会核对温度计历史从 2026-10-28 连续到 2026-12-25，以及 12.24 竞价公式结果。导出的 12.25 工作簿应与原来的 `炒股复盘12.25.xlsx` 在工作表、合并单元格、公式、公式结果和历史行上保持一致。
