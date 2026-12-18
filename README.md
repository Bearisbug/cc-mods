# cc-mods

七个 Claude Code mod：截图面板 **shot-view**、长任务进度 **task-eta**、按目录精简 MCP 说明 **ctx-slim**、自定义命令速查 **cmds**、等你拍板的待定面板 **decide**、按目录开关 MCP **mcps**、发送前把消息改写成英文 **prompt-en**。前三个各在输入框上方画一行，颜色分别是蓝、紫、绿，不再用 Claude Code 自带的橙色 ⚠ 状态行；cmds 用 `/cmds` 打开速查面板，空闲时在提示行末尾介绍一条命令；decide 在 Claude 登记了要你定的事时在右上角弹出提醒，`/decide` 打开面板作答；mcps 用 `/mcps` 打开开关面板；prompt-en 在你的消息发出前把它扩写、澄清并译成英文。

![三个 mod 同时出现在输入框上方](docs/band.png)

77 秒介绍视频（点图下载 mp4，13.5 MB）：

[![cc-mods 介绍视频](docs/video-poster.jpg)](brand/promo/intro/renders/cc-mods-intro.mp4)

## mod 是什么

mod 是 Claude Code v2.1.287 引入的一种插件：插件里放一个 JavaScript / TypeScript 模块，注册一组事件处理函数，在 Claude Code 进程里运行。它能在输入框上方的条带和侧边面板里画界面、注册斜杠命令、在工具调用前后插一手；其中画界面只有 mod 能做，settings 里的 hook、skill 和 MCP 都不行。v2.1.287 起默认开启。官方文档：<https://code.claude.com/docs/en/plugins/mods/overview>

## 安装

需要 Claude Code 2.1.287 或更新版本。

```bash
claude plugin marketplace add Bearisbug/cc-mods
claude plugin install shot-view@cc-mods
claude plugin install task-eta@cc-mods
claude plugin install ctx-slim@cc-mods
claude plugin install cmds@cc-mods
claude plugin install decide@cc-mods
claude plugin install mcps@cc-mods
claude plugin install prompt-en@cc-mods
```

已经开着的会话要运行 `/reload-plugins` 或新开会话才会加载。

两个面板也可以用快捷键打开。在 `~/.claude/keybindings.json` 里加上（`command:<名字>` 等于输入对应的斜杠命令，只能放在 `Chat` 上下文）：

```json
{
  "bindings": [
    {
      "context": "Chat",
      "bindings": { "ctrl+x s": "command:shots", "ctrl+x p": "command:steps" }
    }
  ]
}
```

不配快捷键时，输入 `/shots`、`/steps` 效果相同。

## shot-view · 截图面板

![shot-view 面板](docs/shot-view.png)

- Claude 用 Read 看了一张 PNG，或者它执行的命令、命令输出里出现了 10 分钟内写出的 PNG（比如 `xcrun simctl io booted screenshot`、Playwright 截图），这张图就进入列表，最多保留最近 60 张。
- 有新截图时，输入框上方出现蓝色的「▍截图 新增 xxx.png 未读 N 张 · ctrl+x s 查看」；截图都标为已读后这一行不再出现。窗口窄或右侧停着面板时，这一行仍只占一行：先省掉快捷键提示，再省掉张数，文件名从中间截短，保留结尾的时间戳和 `.png`。
- `/shots`（ctrl+x s）打开右侧面板，Claude 正在工作时也能立刻打开。面板只显示未读的截图，打开时停在最新一张，顶行写着当前是第几张未读、已读几张。`n` 下一张（更早的），`p` 上一张（更新的），`r` 标为已读（看过、不用再看时按，只是翻过不算），`u` 撤销最近一次已读并跳回那一张，按住 `o` 在面板里放大当前这张、松开收起，轻按 `o` 用 macOS 快速查看打开，`f` 在 Finder 里显示，`y` 复制路径；Esc 或再按一次 ctrl+x s 关闭，面板开着时 Esc 只关面板，不会中断 Claude。
- 标为已读的截图不再出现，全部读完时面板显示「✓ 截图都看完了」。Claude 再读一遍没改过的同一个文件，它仍算已读；同一路径被新截图覆盖（修改时间变了），就重新算未读。
- 截图文件被删除或移走后，约 2 秒内会自动从提示行和面板里去掉，面板注明另有几张已不在；文件被原地覆盖后，面板显示的是新内容。
- 按住 `o` 是靠终端在按住时连续补发的重复按键来识别的，mod 收不到「松开」事件。有的终端按住字母时会弹出 macOS 的重音字符菜单，不补发重复按键，这时按住会被当成轻按，打开快速查看；对这个终端运行 `defaults write <终端的 bundle id> ApplePressAndHoldEnabled -bool false` 再重开，就会改回按住连发。面板内放大受面板宽度限制：横屏截图放大后几乎一样大，竖长的手机截图会明显变大；想看大图就轻按 `o`。
- 面板里直接显示图片，要求终端支持 kitty 图形协议。kitty 和 Ghostty 默认开启；其他支持该协议的终端，在 `~/.claude/settings.json` 的 `env` 里加 `"CLAUDE_CODE_FORCE_TERMINAL_IMAGES": "1"`。终端不支持时面板只显示文件名，轻按 `o` 用快速查看看。
- 只能在 macOS 上用：读图片尺寸靠 `sips`，快速查看靠 `qlmanage`，在 Finder 里显示靠 `open`。

## task-eta · 长任务进度

![task-eta 步骤面板](docs/task-eta.png)

- 一轮任务跑满 3 分钟，task-eta 向当前会话的模型发一个旁路问题，估出剩余步骤；不满 3 分钟时按一下 ctrl+x p 会当场估算。
- 输入框上方出现紫色进度行，例如「▍进度 2/5 跑单元测试 ▰▰▱▱ 已 4 分 · 约剩 6 分 · 下一步 修复失败用例 · ctrl+x p 看步骤」。剩余时间按已完成步骤的实际快慢校准。窗口窄或右侧停着面板时，进度行仍只占一行：放不下的部分按「下一步 → 已用时 → 快捷键提示 → 进度条」的顺序省掉，步骤标题最后才截短。
- `/steps`（ctrl+x p）展开「任务步骤」面板：每一步用 ✓ / ▶ / ○ 标状态，「–」表示 Claude 核对后认为这一步后来不需要了；每一步写着实际用时、预计用时和调用次数，当前步骤下面显示 Claude 正在执行的命令。面板里按 `c` 让 Claude 重新核对；一轮已经结束、清单还没完成时，按 `d` 把整份清单标为完成。
- 只有下一步真正开始、或 Claude 核对确认后，才给一步打勾。一轮结束时 Claude 核对一次，进度行显示结果：任务完成、等你回复、未完成、已中断、出错停下；核对试了 3 次都没成功时显示「未能核对」。被中断或没做完时，发下一条消息会接着原来那份清单，不重新估算；`/clear` 会清掉清单。
- 估算和过程中的核对通过 `$.model.fork` 发请求，每轮最多 6 次；一轮结束时的核对不受这个次数限制，失败后隔 5 秒、10 秒各重试一次。请求复用会话的 prompt cache，但仍然计入你的用量。

## ctx-slim · 按目录精简 MCP 说明

![ctx-slim 提示行](docs/ctx-slim.png)

- 每接一个 MCP 服务器，它的使用说明都会跟着每一轮请求发给模型。ctx-slim 在 `prompt.attachment` 上拦下 MCP 说明，按你配的规则去掉当前目录用不上的服务器那一节；工具本身照常可用。
- 每个会话第一次精简时，输入框上方出现一次绿色提示「▍精简 本目录省略了 … 的 MCP 说明 −N 字符」，30 秒后消失。
- **默认什么都不做**，要先配规则。

### 配置 ctx-slim

规则可以在 `/config` 里的「MCP 说明保留规则」填一行，或者运行 `/plugin configure ctx-slim@cc-mods`，也可以直接写进 `~/.claude/settings.json`：

```json
{
  "pluginConfigs": {
    "ctx-slim@cc-mods": {
      "options": {
        "rules": "kando: path~kando; synco: text=<!-- synco:project-context:start | path~synco; shadcn-io: file=package.json"
      }
    }
  }
}
```

规则格式是 `服务器: 条件 | 条件; 服务器: 条件`，多条规则用分号或换行隔开：

| 写法 | 含义 |
|---|---|
| 服务器名 | MCP 说明里 `## ` 后面的名字，不区分大小写 |
| `path~子串` | 当前目录路径里包含这个子串，不区分大小写 |
| `file=文件名` | 从当前目录往上能找到这个文件；当前目录在 HOME 下时只找到 HOME 为止 |
| `text=文字` | 当前目录及上级目录的 CLAUDE.md 或 AGENTS.md 里含有这段文字 |

列出的服务器只要有一个条件成立就保留它的说明，否则省略；没列出的服务器一律保留。条件里不能出现 `;` 和 `|`，写错的部分会被跳过，不会因此误删说明。

上面那段示例是作者自己的规则：kando 的说明只在路径含 kando 时保留，synco 的说明在 CLAUDE.md 里有 Synco 的 project-context 标记、或路径含 synco 时保留，shadcn-io 的说明只在能找到 `package.json` 的前端项目里保留。

## cmds · 自定义命令速查

- `/cmds` 打开速查面板，再输一次关掉；Claude 回答到一半时输入也立刻生效，不用等这一轮结束。面板里列出 `~/.claude/commands/`（设了 `CLAUDE_CONFIG_DIR` 时是它下面的 `commands/`）和当前项目 `.claude/commands/` 里的命令：第一行是命令名和 frontmatter 里的 `argument-hint`，第二行是用途，取 `description` 在括号外第一个冒号或分号之前的那段。同名命令以项目里的为准。
- 面板打开就拿着键盘：↑↓ 滚动，Esc 关掉，这时的 Esc 只关面板，不会中断 Claude。和 shot-view 的截图面板一样，全屏模式下窗口有 110 列以上时停靠在右侧、占满整个高度，其余时候在输入框上方，最高 16 行。
- 输入框空着、Claude 没在工作时，提示行末尾轮换介绍一条命令，例如「/trim 精简代码 · /cmds 看全部」，每过一轮换下一条。
- 新加的命令文件在下次打开面板或新开会话时出现。只读两个目录顶层的 `.md` 文件，子目录里的命令不列。
- 没配分组时按名字排成一组。

### 配置 cmds

分组可以在 `/config` 里的「短命令分组」填一行，或者运行 `/plugin configure cmds@cc-mods`，也可以直接写进 `~/.claude/settings.json`：

```json
{
  "pluginConfigs": {
    "cmds@cc-mods": {
      "options": {
        "groups": "开工前: catchup flow raise dev; 交给它做: autopilot wf; 改代码与提交: trim scalpel ship; 线上: triage prod-tune; 后台与其他窗口: progress relay; 本机与账号: key disk weekly"
      }
    }
  }
}
```

格式是 `组名: 命令 命令; 组名: 命令`，组之间用分号或换行隔开，命令之间用空格、逗号或顿号，命令名前的 `/` 可写可不写。分组按写的顺序显示，没写进任何组的命令排在最后的「其他」，写了但本机没有的命令跳过。上面那段是作者自己的分组。

## decide · 等你拍板

- Claude 遇到只有你能定、不能按推荐直接做的事，除了照常写在回复里，还会调用 decide 提供的工具 `pending` 登记：一句问题、可选答案（推荐项排第一）、推荐哪个及理由、做决定需要的背景。
- 登记后右上角弹出提醒，例如「2 项等你拍板 · /decide 回答：D1 要不要改名 /prod-tune？；D2 …」，最多三行，20 秒后消失，点一下提前关掉。每轮结束时还有没答的会再弹一次，上一条还没消失时不重复弹。输入框上方一直显示黄色的「▍待定 N 项等你拍板 /decide 打开」，你可以先去做别的，想好了再回来答。
- `/decide` 打开面板列出全部待定项，再输一次关掉，面板开着时输入框上方那一行不显示。和 `/cmds` 一样，Claude 回答到一半时也立刻生效，面板打开就拿着键盘，焦点落在第一个选项上，Esc 关掉，放的位置也一样。每项列出问题、背景和推荐；有选项的每个选项是一个按钮，下面的「补充」栏可以写说明；开放问题在「答复」栏写；不用再定的按问题右边的「移除」。答复写得长时，光标在栏里会自动折行；移开后栏里只剩一行，完整内容折行显示在栏下面。
- 选项按顺序配了数字 1–9，直接按数字就选上，再按一次取消；底部「0: 提交已答的 N 项」按 0 提交。↑↓ 或 Tab 在选项、答复栏和按钮之间移动，Enter 选定或记下答复。
- 焦点停在按钮上时打的字会进 Claude Code 的输入框，这时按 Enter 会把它当成一条消息发出去。要写答复，先用 ↓ 移到答复栏再打字。
- 提交时答过的项合成一条你的消息发给 Claude，例如「我在待定面板里对下面几项的答复（这几项已从面板移除，不用再 resolve）：1. D1 要不要改名 /prod-tune？ → 保持原名」。Claude 正在工作时这条消息排队，它空闲后才收到；没答的项留在列表里；全部答完后面板自己关掉。
- 你在对话里直接答了某项，或某项已经不用定了，Claude 按系统提示里的说明用同一个工具把它撤掉；它不确定还有哪些待定时，可以不带参数调用这个工具查看。
- 待定项按会话存在 mod 的存储里，插件重载后还在；新会话从空开始。
- 系统提示末尾多一段固定说明（222 字），整个会话不变，不破坏 prompt cache。`pending` 工具不经权限确认直接运行，它只改面板里的列表。
- 列表只在终端和桌面端显示；mobile 端在对话里直接回答。

## mcps · 按目录开关 MCP

- 把常用 MCP 服务器连同密钥预存在插件里，`/mcps` 打开面板按窗口或目录开关单个服务；关掉再打开不用重新填密钥，也不用重新登录。目前预存两个：affectUI（`https://registry.collectui.pro/api/affectui-mcp`）和 Shadcn UI Kit（`https://registry.collectui.pro/api/uikit-mcp`），都用 `Authorization: Bearer <密钥>` 请求头。
- 再输一次 `/mcps` 或按 Esc 关闭面板；Tab 或 ↑↓ 在按钮间移动，Enter 切换。每个服务占一行，依次显示：名字、本目录开或关、结果来源（「本目录设置」「沿用 <上级目录>」「跟随默认」）和本窗口状态。下方三个按钮：「本窗口开/关」只管当前窗口、不保存，「本目录开/关」只改当前目录，「默认开/关」改所有没有目录设置的地方。

| 本窗口状态 | 说明 |
|---|---|
| 本窗口已连接 | 当前窗口已连上，工具可用 |
| 本窗口已隐藏 | 按了「本窗口关」，连接还在，工具不给模型 |
| 本窗口没加载 | 启动时被拦下，未连接 |
| 本窗口仍连着，新窗口起不加载 | 刚在面板里关掉本目录，当前窗口保持连接 |
| 连接失败，用 /mcp 看原因 | 连接出错，运行 `/mcp` 查看原因 |

- 「本目录」是会话的项目根目录（启动 Claude Code 的目录，`/cd` 会改变它）。最近的上级目录（含本目录）的设置优先；都没有时看默认；默认缺省为开。设置与继承下来的结果相同时不留记录，记录里只有真正改过的地方。
- 「本窗口开」「本目录开」都当场连接，马上能用。「本目录关」不动当前窗口，从下一个窗口起不加载；要当场停用，再按「本窗口关」。插件接口不能中途断开已连接的 MCP，所以这个按钮是把它的工具从模型的工具表里拿掉，模型照旧调用也会被拒绝，下一次请求生效，代价是那次请求要重写整段提示缓存（prompt cache）。「本窗口」的开关不保存，退出这个窗口就失效。
- 会话启动时，Claude Code 为每个 MCP 服务器发出 `mcp.connect` 事件；mcps 只看自己清单里的服务器，本目录设为关的直接拦下不连接，`/mcp` 里显示为被 mcps 拦下。面板里打开时调用 `$.mcp.connect` 接入，开关记录存在插件的 `$.store`。
- 用 `CLAUDE_CONFIG_DIR` 切换多套配置时，各配置目录的 `plugins/` 若指向同一个目录，开关记录就共用；要让密钥也共用，启动 Claude Code 前把环境变量 `CLAUDE_SECURESTORAGE_CONFIG_DIR` 设成同一个目录（例如 `~/.claude`），各配置就读写同一个钥匙串条目，MCP 的 OAuth 登录也一起共用。
- **注意**：插件里的服务器工具名前缀是 `mcp__plugin_mcps_<服务器名>__`。如果 `~/.claude.json` 里还手写着同一地址的 MCP，Claude Code 会把插件里那份压掉（同地址的手写配置优先），要删掉手写的那份。

### 配置密钥

插件有两个敏感配置项：`affectui_key`、`shadcnuikit_key`（填裸密钥，不带 `Bearer`）。Claude Code 把敏感项存进安全存储（macOS 上是钥匙串），不写进 `settings.json` 或 `~/.claude.json`。没填的服务在面板里那一行显示红字「没填密钥」。

在会话里运行 `/plugin configure mcps@cc-mods` 填写；或命令行运行 `claude plugin configure mcps@cc-mods --values-stdin`，从标准输入给一个 JSON 对象，值不出现在命令参数里：

```json
{"affectui_key":"…","shadcnuikit_key":"…"}
```

### 加新的 MCP

在 `mcps/.claude-plugin/plugin.json` 的 `mcpServers` 里加一项；需要密钥时在 `userConfig` 里加 `<服务器名>_key`（`"sensitive": true`），请求头写 `Bearer ${user_config.<服务器名>_key}`。面板按清单自动列出，不用改代码。

## prompt-en · 发送前改写成英文

- 你在终端或 Remote Control 里打的消息，发出前先交给一个文本模型扩写、澄清并译成英文；Claude 和对话记录里只有英文版，屏幕上那条消息也换成英文。改写只把话说完整、把要求说明白，不替你加要求；代码、命令、路径、标识符、URL 和报错原样保留。
- 不改写、原样发送的：斜杠命令；4 个字以内的短回复（「好」「继续」「好，继续」「1」）；超过 3000 字的消息，这类消息多半带着粘贴的日志或代码，右上角提示「按原文发送」；`claude -p` 和 Agent SDK 的请求、定时任务、后台通知、别的会话发来的消息。
- 默认用 OpenAI `gpt-6-luna`，报错、超时或回复为空时改用 DeepSeek `deepseek-flash`，右上角提示哪个模型失败、改用了哪个；两个都失败就按原文发送。2026-12-18 用 10 条日常消息各跑 2 遍、Claude 盲评打分（满分 50）：gpt-6-luna 44 分、中位延迟 2.09 秒、每千条约 0.04 美元，最便宜，选作默认；gpt-5.6-luna 46 分、1.74 秒、0.09 美元；gpt-5.4-mini 44 分、1.61 秒、0.32 美元；gpt-6.1-terra 45 分、2.23 秒、0.40 美元；deepseek-flash 45 分、0.93 秒、0.24 美元（高峰价）。更贵的型号在这件事上没有更好。
- 型号名以 `gpt-5.` 或 `gpt-6` 开头的请求带 `reasoning_effort: none`，不让模型先推理。
- `/en` 看当前状态；`/en off`、`/en on` 只开关当前窗口；`/en model <模型>`、`/en fallback <模型>` 换主用和兜底模型，写进 `~/.claude/prompt-en.json`，所有窗口从下一条消息起生效。模型名以 `deepseek-` 开头的走 DeepSeek，其余走 OpenAI。
- 密钥从 Bitwarden 取，按条目名 `OPENAI_API_KEY`、`DEEPSEEK_API_KEY` 精确匹配；不用 `bw get`，因为它按子串匹配，会撞上 `OPENAI_API_KEY_VIN` 这类名字。会话钥匙优先读环境变量 `BW_SESSION`，没有就读 `~/.bw_session`。每次加载每个密钥只取一次，取失败的下一条消息再试；Bitwarden 锁着时按原文发送并提示。
- 消息全文会发给 OpenAI，失败时发给 DeepSeek；消息里粘贴的密钥也会一起发出去。

## 安全

mod 以你的用户权限在 Claude Code 进程里运行，不在沙箱里。装之前可以对插件目录运行 `claude plugin validate <目录>`，它不执行代码，只列出 mod 处理哪些事件、调用哪些接口：

| mod | 处理的事件 | 调用的接口 |
|---|---|---|
| shot-view | `tool.call`、`command.run`、`ui.render` | `$.process.run`（只运行 `sips`、`qlmanage`、`open`）、`$.fs.stat`、`$.clock.*`、`$.ui.*`、`$.state.*` |
| task-eta | `turn.start`、`tool.call`、`turn.complete`、`command.run`、`session.end`、`ui.render` | `$.model.fork`、`$.clock.*`、`$.ui.*` |
| ctx-slim | `prompt.attachment`、`ui.render`（没配规则时不注册任何钩子） | `$.fs.exists`、`$.fs.ancestors`、`$.env.get`、`$.ui.*`、`$.state.*` |
| cmds | `session.start`、`command.run`、`turn.complete`、`ui.render` | `$.command.register`、`$.session.cwd`、`$.env.get`（只读 `HOME`、`CLAUDE_CONFIG_DIR`）、`$.fs.list`、`$.fs.read`（只读两个命令目录）、`$.ui.*`、`$.state.*` |
| decide | `session.start`、`prompt.compose`、`tool.check`（只放行自己的 `pending`）、`tool.call`、`command.run`、`ui.close`、`turn.complete`、`ui.render` | `$.tool.register`、`$.command.register`、`$.prompt.submit`（只在你按提交时）、`$.session.id`、`$.clock.now`、`$.store.*`、`$.ui.*`、`$.state.*` |
| prompt-en | `session.start`、`command.run`、`prompt.submit` | `$.command.register`、`$.env.get`（只读 `HOME`、`BW_SESSION`）、`$.fs.read`（只读 `~/.bw_session`、`~/.claude/prompt-en.json`）、`$.fs.write`（只写 `~/.claude/prompt-en.json`）、`$.process.run`（只运行 `bw list items`）、`$.http.fetch`（只请求 OpenAI 和 DeepSeek 的 chat/completions）、`$.ui.*` |

## 开发

```bash
claude plugin validate shot-view      # 静态检查
claude plugin test shot-view          # 跑 tests/ 里的测试
claude --plugin-dir ./shot-view       # 只在这一个会话里加载，存盘自动重载
```

`brand/promo/intro/` 是介绍视频的源码（HyperFrames 0.8.96 + GSAP），分镜在 `storyboard.md`，录屏数据在 `assets/term.js`。配乐文件不在仓库里，先用 `bash tools/cut_music.sh <原曲>` 从原曲剪出 `assets/audio.wav`，再在该目录运行 `npm ci`、`npx hyperframes render . -o renders/cc-mods-intro.mp4 --strict` 重新出片。

README 和视频里的终端画面来自真实会话的录屏数据；shot-view 面板里的图片区域是后期合成的，因为录屏用的终端模拟器不支持 kitty 图形协议。视频里的计数器 mod 是[官方文档](https://code.claude.com/docs/en/plugins/mods/overview)的示例，拦截 `rm -rf` 的是官方示例 [blast-radius](https://github.com/anthropics/claude-code-playground/tree/main/claude-code/mods/blast-radius)。配乐：《栖谷来信》（Letter from an old friend），制造木屋/陈越龙，版权归原作者，不在本仓库的 MIT 许可之内。

## 许可

[MIT](LICENSE)
