# N1 之后

给已过 JLPT N1 的中文母语者用的日语学习应用。原生 HTML / CSS / ES 模块，没有构建步骤。

- `index.html`、`css/`、`js/`：应用本身。`js/store.js` 是学习记录与同步，`js/fsrs.js` 是复习间隔算法。
- `raw/`：内容的原始文件（词汇、语法、题目、文章、听力）。改内容只改这里。每条的 `id` 不要动，学习记录靠它对应。
- `tools/SPEC.md`：内容格式。`tools/validate.py` 检查格式与读音，`tools/build.py` 生成 `data/`，`tools/audio.py` 生成 `audio/`（内置朗读）。
- `tools/aozora.py`、`tools/kokkai.py` 建立语料库，`tools/cands.py`、`tools/batch.py` 给出带编号的真实例句候选，`tools/pick.py`、`tools/pickq.py` 把选中的编号换成原文，`tools/cite.py check` 逐字核对每句例文与出处，`tools/cite.py fill` 写出显示用的出处资料。
- 新增内容后用 `tools/build.py --stamp` 把 id 写回 `raw/`。

改内容前先装工具：`pip install -r tools/requirements.txt`（Python 3.10 以上）。第一次运行会下载声调数据到 `tools/.cache/`。

本地试用：在这个目录运行 `python3 -m http.server`，打开 http://localhost:8000 。

## AI 功能（自己的 OpenAI 账号）

放在 claude.ai 里时，批改和对话用 Claude。放在普通网站上（包括 GitHub Pages）时，用你自己的 OpenAI 账号：批改、追问、实时语音对话、听录音讲评发音、口述、查网上的真实用例（逐字核对原网页）、精读自己带来的文字／网页／照片、根据学习记录诊断弱点。

OpenAI 钥匙不能放进网页，所以要先开一台只有自己能登录的小服务器（`server/`，Cloudflare Worker，免费额度就够）：

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/heymian-dotcom/n1-sono-saki/tree/main/server)

1. 在 OpenAI 后台新建一把专用的钥匙，并给它设每月花费上限。
2. 点上面的按钮，照画面登录 Cloudflare，填 `OPENAI_API_KEY`（刚才的钥匙）和 `APP_PASSWORD`（自己定的登录密码，至少 10 个字符）。
3. 部署好后打开它给的网址，点「连到 N1 之后」，输入密码，建立通行密钥。

登录要通行密钥和密码两样都对：先验通行密钥的签名，对了才比对密码，所以光知道密码的人进不来。签名和密码证明都绑着服务器的网址，密码原文不会发出去，连错到假服务器也不会让它登录真的那台。第一把通行密钥要在部署后马上建。忘了密码或丢了设备，在 Cloudflare 后台改 `APP_PASSWORD`，旧的登录全部作废，学习记录不受影响。服务器只放行这个应用用到的模型和功能，每天有次数上限，并且只在 OpenAI 支持的国家和地区工作。同一个 `github.io` 账号下的网页共用浏览器存储，别在那里放不信任的代码。自己另放一份网页时，把 `server/wrangler.jsonc` 里的 `APP_ORIGIN`、`APP_PATH` 改成自己的网址。

## 学习记录与同步

学习记录存在浏览器里。登录了自己的 AI 服务器，几台设备就会经它自动同步；不用服务器的，可以在设置里改接自己的 GitHub 账号，记录放进一个不公开列出的 gist。两条路都在 `js/sync.js`：每台设备只写自己的一份文件，读取时合并。钥匙和登录状态只存在使用者自己的浏览器里。

## 例文从哪里来

日语例文都是日本人真实写过、说过的原文，一字未改，每句附出处链接：

- 名家作品：[青空文庫](https://www.aozora.gr.jp/)（作者去世已满保护期），附初出报刊与底本。
- 现代发言：[国会会議録検索システム](https://kokkai.ndl.go.jp/)，只用议员与政府官员的公开发言，引用时注明发言人、日期、会议。
- 官方文件：文化審議会「敬語の指針」「公用文作成の考え方」、文化庁「国語に関する世論調査」。
- 词典收录情况链接到 [コトバンク](https://kotobank.jp/)；词典释义有版权，不转载。

中文翻译、解说、设问与错误选项由 AI 撰写并核对。只有三处日语不是引文，是为练习编写的：敬语改写的原句与参考说法、对话练习的场景与常用句、作文的题目与提示。

读音核对用 JMdict（EDRDG，CC BY-SA 4.0）；声调来自 Uros O. 的 Kanjium（CC BY-SA 4.0）；内置朗读由 Open JTalk 与 MMDAgent 的 Mei 声库（CC BY 3.0）合成。二维码用 lean-qr（MIT）生成。
