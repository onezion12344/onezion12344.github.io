# Education AI blog page — report

## Status

Page built and verified locally. Branch pushed and PR opened for the owner's approval; nothing is live until it is merged.

- Page: `blog/education-ai/index.html`
- URL after merge: <https://onezion12344.github.io/blog/education-ai/>
- Build change: `scripts/build.mjs` adds the page to the `copyLegacy` list so GitHub Pages includes it. No other site structure was changed.

## Source

Only source used: `/home/ubuntu/personal-wiki/reports/education-ai-source-2026-12-13.md`, which quotes the owner's 2026-12-13 02:03 HKT Moments post and his long voice-transcribed comment under a friend's post. No facts, quotes or opinions were added.

## Interview structure

The page is framed as an interview that did not actually happen. The questions are reconstructed from the content; the answers are first person and follow the order of the original comment.

1. **Opening** — the owner's own line: “半夜正在策划产品，看到这个朋友圈，突然想起来为什么我要做教育 AI。”
2. **Context** — the friend's critique, quoted as an excerpt: exams are structurally unsuited to assessment, so most exams are too hard and useless.
3. **Q1 公平与可解释** — exams are not absolutely fair (family money, innate ability, strengths differ), but they are relatively fair because the scoring is understandable and people know which way to work.
4. **Q2 产业链与老师** — the exam industry, students' habits, and teachers' jobs; wanting to “推墙” as a student versus seeing the transition cost after “上岸”.
5. **Q3 他自己的位置** — he does not want to live inside this system and is thinking about how his child will not need to adapt to it.
6. **Q4 自由主义与威权主义** — personal liberal practice versus understanding why authoritarian governance can be more efficient for some societies.
7. **Q5 在考试框架内做产品** — building AI products inside the exam framework, adding critical thinking and the original purpose of the exams, making the process more efficient and happier.
8. **Q6 一个产品与生态** — one AI product may not change the ecosystem; ecosystems change bit by bit.

The page states plainly: “一次不存在的访谈。问题按内容重建，回答整理自 2026 年 12 月 12 日深夜的朋友圈评论——原评论是语音转的，没有打磨。”

## Edits made to his words

Kept his colloquial voice and distinctive phrasing (“推墙”, “上岸”, “效率低得要死”, “置身事外”, “存疑”). Edits were limited to:

- Removed fillers and discourse markers: 啊、吧、嘛、就是说、然后、其实 (where redundant), 的话.
- Removed repetitions and false starts.
- Split long voice-transcript sentences into paragraphs and standardised punctuation.
- Fixed the obvious typo “不同人生来的智商” → “不同人与生俱来的智商”.
- Light compression, e.g. “不同人的家庭经济情况，不同人生来的智商，不同人的擅长点” → “不同人的家庭经济情况、与生俱来的智商、擅长点”.
- Converted the parenthetical aside “（至少以为自己）” into “大家至少以为自己知道往哪个方向努力”.
- No new claims, examples, numbers or opinions were introduced.

## Images

**Codex image generation failed.** `codex features list` shows `image_generation stable true`, but `codex exec` returned:

```
image generation failed: http 402 Payment Required:
openrouter.ai: 402 Payment Required: Insufficient credits.
```

Two attempts were made with reference images attached from `yellow-sheep/stickers/stickers/`. No generated image was produced. Per the task's fallback rule, the page uses existing 黄羊 stickers instead of blocking.

Four existing stickers were copied from `yellow-sheep/stickers/stickers/` into `assets/blog/education-ai/`:

| Page use | Asset | Original |
| --- | --- | --- |
| Opening: thinking | `assets/blog/education-ai/01-thinking.webp` | `03-sikao.webp` |
| After Q3: exam paper | `assets/blog/education-ai/02-exam-paper.webp` | `13-prompt.webp` |
| Before Q5: building | `assets/blog/education-ai/03-building.webp` | `14-weishuju.webp` |
| Closing: slow change | `assets/blog/education-ai/04-slow-change.webp` | `06-manxialai.webp` |

They are placed between sections at 300px wide, without captions or borders, so they read as quiet pauses rather than decoration. The stickers are transparent WebP on the page background, in both light and dark themes.

## Privacy

- **Child line kept:** “我也已经在思考，如何让我的孩子不需要适应这套体系。” It reads naturally in Q3. **Owner's call** whether to keep it on a public page.
- The friend is not named. No third-party names appear on the page.
- The friend's post is quoted as a short excerpt. It comes from a Moments post that may have been friends-only. **Owner's call** whether quoting it publicly is acceptable; the alternative is to paraphrase it in the page intro without quotation marks.

## Verification

- `node scripts/build.mjs`: 76 pages built, 0 broken internal links, 0 pre-existing unresolved legacy links, 0 missing noindex.
- `dist/blog/education-ai/index.html` and all four WebP files are present.
- Page and assets return HTTP 200 from a local static server.
- HTML tag-balance check with Python's `html.parser`: no unclosed or stray tags.
- Headless Chromium render checks at 1280px and 390px widths, light and dark themes. No overflow, images load, text remains readable at phone width.
- No real-device or Safari testing was done.

## Owner decisions

1. Keep or remove the line about his child.
2. Whether the friend's post may be quoted publicly, even anonymously.
3. Whether to link the page from the homepage or a blog index. There is no existing blog index, and the homepage is generated from `data/`; leaving the page unlinked avoided restructuring the site.
4. Whether to retry generated illustrations later. If OpenRouter credits are added, the four sticker slots can be replaced one by one; the page needs no structural change.
