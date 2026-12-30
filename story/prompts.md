# 《五米之外听见你》Gemini 网页版抽卡 Prompt 清单

> **使用方式**：直接复制下面的英文 Prompt 到 Gemini 网页版（Nano Banana 生图 / 音乐生成），把满意的图按指定文件名放入 `assets/` 对应目录即可。  
> **立绘特别说明**：先把抽出来的立绘原图（纯色背景）放进 `assets/raw/sprites/`，之后运行 `npm run process:sprites` 即可自动批量抠图去背 + 统一高度对齐到 `assets/sprites/`！

---

## 一、女主立绘 & 表情差分（重点：同会话垫图法）

> **铁律**：先用 **1.1 基准图 Prompt** 抽到一张你最满意的图（确认头发、五官、水手服、纯色背景干净无杂物、头部和肩部以上有留白、膝盖/大腿以上完整）。  
> 然后 **不要新开对话**，直接在该对话里上传这张基准图，依次发送 **1.2 ~ 1.7 的微调指令**，即可获得 100% 脸型/服装/构图一致的表情差分！

### 1.1 基准立绘：`assets/raw/sprites/zhiyi_neutral.png`（清冷平静）
```text
Anime visual novel character sprite, galgame tachie, knee-up portrait of a petite cute silver-white haired anime loli girl (around 148cm petite build), long silky silver-white hair with a delicate side braid and a small dark navy star-and-moon hairclip, clear pale violet-pink eyes, cool calm aloof expression, slight composure. Wearing a crisp Japanese summer sailor school uniform (white short-sleeve blouse, dark navy sailor collar with thin white stripes, dark navy ribbon tie, pleated navy skirt). Facing slightly three-quarter toward viewer, hands lightly clasped in front, clean modern cel-shaded Japanese visual novel art style (like Key / Yuzusoft / high-end indie galgame), crisp lineart, soft even studio lighting, completely flat solid pure lime-green chromakey background (#00FF00), no shadows on background, no text, no watermark, vertical aspect ratio 2:3.
```
*(小贴士：如果纯绿背景在白发边缘泛绿，也可以把 `pure lime-green chromakey background (#00FF00)` 改成 `pure solid light-gray background (#E5E5E5)` 或 `pure solid white background (#FFFFFF)`，我们的抠图脚本两种都支持！)*

### 1.2 ~ 1.7 同会话垫图差分指令（上传基准图后依次发送）

- **`assets/raw/sprites/zhiyi_smug.png`（得意轻哼 / 小傲娇）**
```text
Keep the exact same character, hairstyle, hairclip, sailor uniform, pose, framing, lighting, and solid background color from the reference image without any changes. ONLY change her facial expression to a smug, slightly teasing tsundere expression: one eyebrow slightly raised, half-lidded confident eyes looking at the viewer, and a tiny proud smirk.
```

- **`assets/raw/sprites/zhiyi_blush.png`（满脸通红 / 害羞闪躲）**
```text
Keep the exact same character, hairstyle, hairclip, sailor uniform, pose, framing, lighting, and solid background color from the reference image without any changes. ONLY change her facial expression to intensely blushing and shy: bright pink blush across both cheeks and nose, eyes darting slightly to the side avoiding eye contact, small flustered mouth.
```

- **`assets/raw/sprites/zhiyi_panic.png`（炸毛惊慌 / 社死现场）**
```text
Keep the exact same character, hairstyle, hairclip, sailor uniform, pose, framing, lighting, and solid background color from the reference image without any changes. ONLY change her facial expression to comedic panic and shock: wide open startled eyes with shrunk pupils, heavy blush, small open mouth in flustered surprise, slight anime sweatdrop on cheek.
```

- **`assets/raw/sprites/zhiyi_angry.png`（鼓腮傲娇生气）**
```text
Keep the exact same character, hairstyle, hairclip, sailor uniform, pose, framing, lighting, and solid background color from the reference image without any changes. ONLY change her facial expression to cute tsundere pouting anger: furrowed brows, puffed cheeks, slight blush, glaring slightly sideways in annoyance.
```

- **`assets/raw/sprites/zhiyi_sad.png`（低垂眼眸 / 委屈孤单）**
```text
Keep the exact same character, hairstyle, hairclip, sailor uniform, pose, framing, lighting, and solid background color from the reference image without any changes. ONLY change her facial expression to quiet vulnerable sadness: eyes lowered and slightly glistening with unshed tears, eyebrows softly knitted, lonely melancholic expression.
```

- **`assets/raw/sprites/zhiyi_smile.png`（毫无防备的温柔灿笑）**
```text
Keep the exact same character, hairstyle, hairclip, sailor uniform, pose, framing, lighting, and solid background color from the reference image without any changes. ONLY change her facial expression to a genuine, radiant, unguarded happy smile: sparkling warm eyes slightly curved in joy, soft rosy cheeks, bright gentle smile.
```

---

## 二、场景背景图（全部 16:9 横屏，无人物，放到 `assets/backgrounds/`）

> **统一画风后缀**：每张图都保持 Makoto Shinkai / 高质量日式 Galgame 背景画风，无人物、无文字。

1. **`assets/backgrounds/bg_classroom_day.png`（夏日晴朗教室）**
```text
Japanese anime visual novel background art, empty bright summer high school classroom in the morning, rows of wooden desks near tall sunlit windows, sheer white curtains gently blowing in summer breeze, clear blue sky and green trees outside, dappled warm sunlight on floor, detailed Makoto Shinkai inspired anime background painting, no people, no characters, no text, 16:9 widescreen.
```

2. **`assets/backgrounds/bg_rooftop_day.png`（夏日晴空天台）**
```text
Japanese anime visual novel background art, Japanese high school rooftop on a clear summer afternoon, chain-link safety fence, concrete floor, vast vivid blue sky with towering fluffy white cumulonimbus clouds, distant town rooftops, crisp summer sunlight, Makoto Shinkai inspired detailed anime background, no people, no characters, no text, 16:9 widescreen.
```

3. **`assets/backgrounds/bg_rooftop_sunset.png`（黄昏天台 —— 建议用上一张垫图改时段！）**
```text
Keep the exact same Japanese high school rooftop layout and camera angle from the reference image, ONLY change the time of day to golden-hour sunset: glowing warm orange and magenta evening sky, long dramatic sunset shadows across the concrete rooftop, warm amber rim lighting on the chain-link fence, nostalgic anime visual novel background, no people, no text, 16:9 widescreen.
```

4. **`assets/backgrounds/bg_street_sunset.png`（放学老街与便利店门口）**
```text
Japanese anime visual novel background art, quiet suburban Japanese shopping street and small glowing convenience store entrance at late summer sunset, warm orange twilight sky, power lines, vending machine glowing softly, nostalgic summer evening atmosphere, Makoto Shinkai inspired anime background art, no people, no characters, no text, 16:9 widescreen.
```

5. **`assets/backgrounds/bg_riverside_night.png`（夏夜河堤）**
```text
Japanese anime visual novel background art, peaceful Japanese riverside embankment promenade at summer night, grassy slope and paved walkway, distant city bridge lights reflecting softly on dark rippling river water, starry deep indigo summer night sky, gentle warm streetlamps, romantic nostalgic anime background, no people, no characters, no text, 16:9 widescreen.
```

6. **`assets/backgrounds/bg_balcony_night.png`（相邻的夏夜阳台）**
```text
Japanese anime visual novel background art, view from a cozy Japanese residential second-floor apartment balcony at summer night, looking across a narrow gap toward a neighboring balcony about five meters away, warm yellow indoor lamp light glowing softly behind glass sliding doors, deep blue starry night sky, cicada summer night mood, detailed anime background, no people, no characters, no text, 16:9 widescreen.
```

---

## 三、关键事件 CG（3 张，16:9 横屏，放到 `assets/cg/`）

> **强烈建议**：抽这 3 张 CG 时，把你抽好的 **`zhiyi_neutral.png` 基准立绘作为参考图上传**，这样 CG 里的沈知意脸型、白发和发夹会和立绘完全一致！

1. **`assets/cg/cg_01_strawberry.png`（第 2 幕：天台草莓大福反差名场面）**
```text
Anime visual novel event CG illustration, 16:9 widescreen, using the exact silver-white haired petite girl in summer sailor uniform from the reference image. On a sunlit high school rooftop at golden hour, she is holding a small wrapped strawberry daifuku mochi in both hands with an intensely blushing, shy yet delighted tsundere expression, glancing up slightly at the viewer from a first-person perspective. Warm golden sunset breeze blowing strands of her silver-white hair, blue-orange sky and rooftop fence behind her, exquisite high-budget galgame CG lighting, no text, no UI.
```

2. **`assets/cg/cg_02_balcony_rain.png`（第 4 幕：雨夜阳台五米之外的脆弱独白）**
```text
Anime visual novel event CG illustration, 16:9 widescreen, using the exact silver-white haired petite girl in summer sailor uniform from the reference image. First-person view looking across a narrow five-meter gap toward a neighboring Japanese apartment balcony on a gentle rainy summer night. She stands under the narrow balcony eaves just out of the rain, holding her arms tightly, head slightly bowed, glistening tears at the corners of her pale violet-pink eyes, vulnerable lonely expression. Soft warm yellow indoor lamp light spilling from the glass sliding door behind her, fine silver rain streaks catching the light in the deep indigo night air, deeply emotional anime CG art, no text, no UI.
```

3. **`assets/cg/cg_03_fireworks_te.png`（第 5 幕 TE：夏夜烟花下的零米距离）**
```text
Anime visual novel event CG illustration, 16:9 widescreen, using the exact silver-white haired petite girl in summer sailor uniform from the reference image. Close-up romantic first-person perspective on a summer night riverside as vibrant golden and pastel fireworks burst across the starry night sky behind her. Her eyes are slightly teary yet shining with the brightest, most genuine happy smile, warm firework light illuminating her silver-white hair and flushed cheeks, reaching her hand warmly toward the viewer, breathtaking climax galgame CG masterpiece, no text, no UI.
```

---

## 四、BGM 抽卡提示词（4 首，放进 `assets/bgm/`）

1. **`assets/bgm/bgm_daily.mp3`（校园日常轻喜剧）**
```text
Cheerful, light-hearted Japanese anime visual novel daily life BGM, bright acoustic piano, pizzicato strings, light acoustic guitar, playful and slightly mischievous upbeat tempo around 115 BPM, clean loopable instrumental, no vocals.
```

2. **`assets/bgm/bgm_sunset.mp3`（黄昏同行 / 阳台夜话）**
```text
Warm, nostalgic Japanese anime visual novel sunset BGM, gentle electric piano, soft acoustic guitar arpeggios, warm mellow strings, bittersweet cozy summer evening mood around 82 BPM, clean loopable instrumental, no vocals.
```

3. **`assets/bgm/bgm_melancholy.mp3`（误会与五米独白）**
```text
Emotional, tender melancholic Japanese anime visual novel piano solo with subtle distant cello and soft ambient pad, slow 68 BPM, delicate bittersweet summer night mood, clean loopable instrumental, no vocals.
```

4. **`assets/bgm/bgm_finale.mp3`（夏夜烟花真结局高潮）**
```text
Uplifting, deeply moving Japanese anime visual novel climax and true ending BGM, sparkling piano melody building into lush soaring orchestral strings and gentle bells, hopeful romantic fireworks atmosphere around 92 BPM, clean instrumental, no vocals.
```
