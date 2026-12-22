# N1 之后

给已过 JLPT N1 的中文母语者用的日语学习应用。原生 HTML / CSS / ES 模块，没有构建步骤。

- `index.html`、`css/`、`js/`：应用本身。`js/store.js` 是学习记录与同步，`js/fsrs.js` 是复习间隔算法。
- `raw/`：内容的原始文件（词汇、语法、题目、文章、听力）。改内容只改这里。每条的 `id` 不要动，学习记录靠它对应。
- `tools/SPEC.md`：内容格式。`tools/validate.py` 检查格式与读音，`tools/build.py` 生成 `data/`，`tools/audio.py` 生成 `audio/`（内置朗读）。
- 新增内容后用 `tools/build.py --stamp` 把 id 写回 `raw/`。

改内容前先装工具：`pip install -r tools/requirements.txt`（Python 3.10 以上）。第一次运行会下载声调数据到 `tools/.cache/`。

本地试用：在这个目录运行 `python3 -m http.server`，打开 http://localhost:8000 。

放在普通网站上（包括 GitHub Pages）时，云端同步和 Claude 批改用不了，这两项只在 claude.ai 里有；其余功能照常，学习记录存在浏览器里，可以在设置里导出备份。

读音核对用 JMdict（EDRDG，CC BY-SA 4.0）；声调来自 Uros O. 的 Kanjium（CC BY-SA 4.0）；内置朗读由 Open JTalk 与 MMDAgent 的 Mei 声库（CC BY 3.0）合成。
