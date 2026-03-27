# MiMo TTS 接入

这个目录现在提供了一个零依赖的 `Node.js` CLI，用来调用小米 MiMo 的 `mimo-v2-tts` 模型生成语音。

## 文档要点

- 接口地址：`https://api.xiaomimimo.com/v1/chat/completions`
- 模型名：`mimo-v2-tts`
- 鉴权：请求头支持 `api-key: <MIMO_API_KEY>`
- TTS 文本要放在 `assistant` 消息里
- 音频参数放在 `audio` 字段里，例如：

```json
{
  "audio": {
    "format": "wav",
    "voice": "mimo_default"
  }
}
```

## 运行方式

优先推荐用环境变量：

```powershell
$env:MIMO_API_KEY="你的密钥"
node .\mimotts.js --text "你好，欢迎使用 MiMo TTS"
```

也可以在单次调用时显式传入：

```powershell
node .\mimotts.js --api-key "你的密钥" --text "你好，欢迎使用 MiMo TTS"
```

如果文本本身以 `--` 开头，建议使用 `--text=内容` 这种写法。

当前仓库里的 [mimoapi.example.txt](D:\codex\语音生成\mimoapi.example.txt) 只是安全示例，不会被脚本读取。你可以把里面的命令复制到当前终端执行。

示例文件路径是：

```text
D:\codex\语音生成\mimoapi.example.txt
```

## 常用示例

默认输出 `output.wav`：

```powershell
node .\mimotts.js --text "你好，欢迎使用 MiMo TTS"
```

默认会给 `wav` 输出自动补一小段头尾静音留白，减少开头和结尾被切掉的感觉；默认不做淡入淡出。

指定中文女声并加 style：

```powershell
node .\mimotts.js --text "今天由我为你播报天气。" --voice default_zh --style "Happy"
```

输出英文 `mp3`：

```powershell
node .\mimotts.js --text "Hello from MiMo" --voice default_en --format mp3 --out .\hello.mp3
```

给模型一个可选的上下文消息：

```powershell
node .\mimotts.js --user "请用轻松、温柔的播音语气" --text "欢迎来到今天的节目。"
```

根据人设文件自动生成更贴近角色气质的表达：

```powershell
node .\mimotts.js --text "主人，妲己来陪你了。" --persona-file ".\人设资料\001妲己.tts.md" --voice default_zh
```

使用固定预设：

```powershell
node .\mimotts.js --preset daji_v5 --text "你若再看她一眼，我可要不高兴了。"
```

查看当前所有角色预设：

```powershell
node .\mimotts.js --list-presets
```

手动控制头尾留白：

```powershell
node .\mimotts.js --text "既然来了，就别想着离开了。" --pad-start-ms 220 --pad-end-ms 320
```

如果模型原始输出本身带软起软收，可以先硬切一小段头尾，再补静音：

```powershell
node .\mimotts.js --text "别怕，过来，让我好好看看你。" --trim-start-ms 20 --trim-end-ms 30 --pad-start-ms 220 --pad-end-ms 320
```

## 可用 voice

- `mimo_default`
- `default_zh`
- `default_en`

## 可用参数

```text
--text <text>      必填，待合成文本
--out <path>       输出文件路径，默认 output.<format>
--voice <voice>    音色，默认 mimo_default
--format <format>  wav | mp3 | flac | pcm16，默认 wav
--style <style>    自动包成 <style>xxx</style> 前缀
--user <text>      可选用户上下文
--persona-file <path>  读取 Markdown 人设文件，用来塑造语气和演绎方式
--api-key <key>    显式传入 API Key，会覆盖环境变量
--timeout <ms>     请求超时，默认 30000；只接受纯数字毫秒值
--pad-start-ms <ms>  wav 输出头部静音留白，默认 180
--pad-end-ms <ms>    wav 输出尾部静音留白，默认 260
--trim-start-ms <ms>  wav 输出在加留白前先硬切开头，默认 0
--trim-end-ms <ms>    wav 输出在加留白前先硬切结尾，默认 0
--preset <name>     使用预设，当前可用：daji_v5
--list-presets      查看 `presets/` 目录里的所有角色预设
--help             查看帮助
```

## 说明

- 这个脚本走的是文档里的非流式 TTS 方案，直接从返回 JSON 中取 `choices[0].message.audio.data` 并解码保存。
- 如果你后面想接入到前端、Electron、后端接口，核心请求结构可以直接复用 `mimotts.js` 里的 `synthesizeSpeech` 逻辑。
- `--persona-file` 本质上是把角色设定转成一段额外的语气/风格指令，帮助模型按人设去演绎台词；它不是声音克隆，不能精准复制某个真人声线。
- 如果你想保留原始人物资料，推荐另存一份 `*.tts.md` 作为语音演绎专用版本。
- `wav` 输出默认会增加少量头尾静音留白，目前不会自动做淡入淡出。
- 如果你觉得模型原始输出本身带软起软收，可以用 `--trim-start-ms` 和 `--trim-end-ms` 做硬切，再保留静音留白。
- 预设现在存放在 [presets](D:\codex\语音生成\presets) 目录里，每个角色一个 `json` 文件。
- 当前已经内置了 [daji_v5.json](D:\codex\语音生成\presets\daji_v5.json)。
- 你以后新增角色时，可以直接参考 [_template.json](D:\codex\语音生成\presets\_template.json) 新建一个预设文件，不需要改 `mimotts.js` 本体。
- 预设里的 `personaFile` 推荐写相对路径，例如 `..\\人设资料\\001妲己.v5.tts.md`，这样项目迁移后也能继续用。
- 每个预设的 `name` 必须唯一；如果有重名，脚本会直接报错，避免角色被静默覆盖。
- 出于安全考虑，真实 API Key 不再从仓库内文件读取；推荐使用 `MIMO_API_KEY` 环境变量，或在单次调用时传 `--api-key`。


