# N1 之后

给已过 JLPT N1 的中文母语者用的日语学习应用。原生 HTML / CSS / ES 模块，没有构建步骤。

- `index.html`、`css/`、`js/`：应用本身。`js/store.js` 是学习记录与同步，`js/fsrs.js` 是复习间隔算法。
- `raw/`：内容的原始文件（词汇、语法、题目、文章、听力）。改内容只改这里。每条的 `id` 不要动，学习记录靠它对应。
- `tools/SPEC.md`：内容格式。`tools/validate.py` 检查格式与读音，`tools/build.py` 生成 `data/`，`tools/audio.py` 生成 `audio/`（内置朗读）。
- `tools/aozora.py`、`tools/kokkai.py` 建立语料库，`tools/cands.py`、`tools/batch.py` 给出带编号的真实例句候选，`tools/pick.py`、`tools/pickq.py` 把选中的编号换成原文，`tools/cite.py check` 逐字核对每句例文与出处，`tools/cite.py fill` 写出显示用的出处资料。
- 新增内容后用 `tools/build.py --stamp` 把 id 写回 `raw/`。

改内容前先装工具：`pip install -r tools/requirements.txt`（Python 3.10 以上）。第一次运行会下载声调数据到 `tools/.cache/`。

本地试用：在这个目录运行 `python3 -m http.server`，打开 http://localhost:8000 。

## AI 功能（自己的 Claude 和 OpenAI 账号）

放在 claude.ai 里时，批改和对话用你的 Claude 额度。放在普通网站上（包括 GitHub Pages）时，用你自己的 API 账号，网页直接连：

- Claude Opus 5.6（`js/claude.js`，官方 SDK 打包在 `js/vendor/anthropic.js`）：批改、追问、打字对话与复盘、弱词短文、精读自己带来的文字／网页／照片、查网上的真实用例（拿取回来的网页原文逐字比对，对不上的不列）、根据学习记录诊断弱点。
- OpenAI（`js/openai.js`）：实时语音对话、听录音讲评发音、口述、AI 朗读。Claude 听不了声音，所以这几项要有 OpenAI 钥匙。

只有一把钥匙也能用；只有 OpenAI 时，文字类由 GPT-6.3 代做。默认每件事都想到最深（`max`），设置里可以改。

设置方法：在网页的「设置 → AI 老师」里开一个账号。只做一次：贴自己的 Claude 钥匙和 OpenAI 钥匙（先在各自的后台设好花费上限），接上自己的 GitHub，定一个登录密码，建一把通行密钥。之后在任何设备上用密码和通行密钥登录，钥匙和学习进度就会自动过去。没有别的服务器。

网页和这个仓库里都没有钥匙。钥匙加密后放在自己 GitHub 的一个不公开列出的 gist 里（`account.json`，`js/key.js`），gist 的编号记在通行密钥里。知道 gist 网址的人看得到这份文件，但加密用的钥匙由通行密钥算出的结果（WebAuthn PRF）和密码（PBKDF2）合起来推出，少一样就解不开。登录后七天没用会自动上锁。不接 GitHub 时，钥匙只存在那台设备。忘了密码或丢了通行密钥就打不开，要重新开一个账号。

同一个 `github.io` 账号下的网页共用浏览器存储，别在那里放不信任的代码。Claude 和 OpenAI 不支持的地区里，AI 功能会自动停用。

## 学习记录与同步

学习记录存在浏览器里。要在几台设备之间同步，登录账号就会自动接好；不用 AI 的，可以在设置的「多设备同步」里接上自己的 GitHub 账号，记录会放进一个不公开列出的 gist（`js/sync.js`，每台设备只写自己的一份文件，读取时合并）。GitHub 的钥匙只存在使用者自己的浏览器里，不经过别的服务器。

## 例文从哪里来

日语例文都是日本人真实写过、说过的原文，一字未改，每句附出处链接：

- 名家作品：[青空文庫](https://www.aozora.gr.jp/)（作者去世已满保护期），附初出报刊与底本。
- 现代发言：[国会会議録検索システム](https://kokkai.ndl.go.jp/)，只用议员与政府官员的公开发言，引用时注明发言人、日期、会议。
- 官方文件：文化審議会「敬語の指針」「公用文作成の考え方」、文化庁「国語に関する世論調査」。
- 词典收录情况链接到 [コトバンク](https://kotobank.jp/)；词典释义有版权，不转载。

中文翻译、解说、设问与错误选项由 AI 撰写并核对。只有三处日语不是引文，是为练习编写的：敬语改写的原句与参考说法、对话练习的场景与常用句、作文的题目与提示。

读音核对用 JMdict（EDRDG，CC BY-SA 4.0）；声调来自 Uros O. 的 Kanjium（CC BY-SA 4.0）；内置朗读由 Open JTalk 与 MMDAgent 的 Mei 声库（CC BY 3.0）合成。二维码用 lean-qr（MIT）生成；Claude 的连接用 @anthropic-ai/sdk（MIT）。
