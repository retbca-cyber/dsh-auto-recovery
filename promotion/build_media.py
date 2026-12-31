#!/usr/bin/env python3
"""Build the dsh-auto-recovery promotional video, GIF, posters and social card.

Requires Pillow and imageio-ffmpeg:
    python -m pip install pillow imageio-ffmpeg

Examples:
    python promotion/build_media.py --lang all
    python promotion/build_media.py --lang zh --stills
"""
from __future__ import annotations

import argparse
import math
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "promotion"
ASSETS = ROOT / "assets"
DOCS = ROOT / "docs"
SHOT = DOCS / "settings-page.png"
ICON = ASSETS / "icon.png"

W, H, FPS = 1280, 720, 24
DURATION = 36.0
SCENES = (0.0, 5.0, 11.0, 19.0, 27.0, 32.0, 36.0)

BG_TOP = (8, 13, 32)
BG_BOTTOM = (21, 13, 54)
TEXT = (246, 248, 255)
MUTED = (174, 186, 216)
DIM = (116, 130, 170)
BLUE = (98, 164, 255)
CYAN = (114, 214, 255)
PURPLE = (157, 139, 255)
GREEN = (80, 220, 164)
RED = (255, 108, 128)
AMBER = (255, 207, 128)

FONT_REGULAR = Path(r"C:\Windows\Fonts\msyh.ttc")
FONT_BOLD = Path(r"C:\Windows\Fonts\msyhbd.ttc")
FONT_LIGHT = Path(r"C:\Windows\Fonts\msyhl.ttc")
FONT_SYMBOL = Path(r"C:\Windows\Fonts\seguisym.ttf")


def font(size: int, bold: bool = False, light: bool = False, symbol: bool = False) -> ImageFont.FreeTypeFont:
    if symbol and FONT_SYMBOL.exists():
        path = FONT_SYMBOL
    elif light and FONT_LIGHT.exists():
        path = FONT_LIGHT
    else:
        path = FONT_BOLD if bold and FONT_BOLD.exists() else FONT_REGULAR
    return ImageFont.truetype(str(path), size)


TEXT_COPY = {
    "zh": {
        "hero1": "别让一句报错，",
        "hero2": "清空一场好对话。",
        "hero_sub": "报错、断线、意外退出——让没说完的话，接着说。",
        "hero_pill": "ERROR  ·  任务跑到一半，突然中断",
        "problem_eyebrow": "THE REAL PROBLEM",
        "problem_title": "长任务最怕的，不是慢。",
        "term_title": "正在执行长任务…",
        "term1": "已分析项目结构",
        "term2": "已修改 12 个文件",
        "term3": "正在运行验证",
        "term4": "ERROR · 请求中断",
        "progress": "任务进度",
        "problem_caption": "上下文还在，进度却要重来？",
        "reveal_eyebrow": "DSH PLUGIN  ·  AUTO RECOVERY",
        "reveal1": "自动接上，",
        "reveal2": "不必从头。",
        "reveal_sub1": "先核对已有结果，",
        "reveal_sub2": "再继续未完成的部分。",
        "chips": ("指数退避", "次数上限", "可视化面板"),
        "success": "●  自动恢复已开启  ·  恢复成功 +1",
        "pillars_eyebrow": "BUILT FOR LONG-RUNNING WORK",
        "pillars_title": "继续，但有分寸。",
        "pillar1_title": "自动续跑",
        "pillar1_desc": "报错或中断后，按退避节奏重试，默认最多 2 次。",
        "pillar2_title": "先核对，再继续",
        "pillar2_desc": "已完成的不重做；结果不确定的，先核实。",
        "pillar3_title": "始终由你掌控",
        "pillar3_desc": "手动停止不乱恢复，子代理默认忽略，数据留在本机。",
        "pillars_note": "默认最多 2 次自动恢复   ·   手动停止不乱恢复   ·   无遥测",
        "install_eyebrow": "GET STARTED",
        "install_title": "装上它，只要三步。",
        "install1": "下载 Windows 一键安装包",
        "install2": "完全退出 DeepSeek Harness",
        "install3": "双击「一键安装.cmd」",
        "install_note": "或在 DSH 插件市场搜索  dsh-auto-recovery",
        "final1": "让没说完的话，",
        "final2": "接着说。",
        "final_sub": "dsh-auto-recovery  ·  开源免费  ·  MIT",
        "star_note": "如果它帮你省下了一次重来，欢迎点个 Star。",
    },
    "en": {
        "hero1": "One error shouldn't",
        "hero2": "wipe out a great conversation.",
        "hero_sub": "Errors, dropped connections, crashes — pick up where the work left off.",
        "hero_pill": "ERROR  ·  your long task stops halfway",
        "problem_eyebrow": "THE REAL PROBLEM",
        "problem_title": "The worst part isn't the wait.",
        "term_title": "Long-running task in progress…",
        "term1": "Project structure analyzed",
        "term2": "12 files updated",
        "term3": "Running verification",
        "term4": "ERROR · request interrupted",
        "progress": "Progress",
        "problem_caption": "The context is still here. Must the progress start over?",
        "reveal_eyebrow": "DSH PLUGIN  ·  AUTO RECOVERY",
        "reveal1": "Pick up where",
        "reveal2": "you left off.",
        "reveal_sub1": "Check what already exists.",
        "reveal_sub2": "Continue only what's left.",
        "chips": ("Capped backoff", "Bounded retries", "Visual panel"),
        "success": "●  Auto recovery on  ·  Recovery +1",
        "pillars_eyebrow": "BUILT FOR LONG-RUNNING WORK",
        "pillars_title": "Recovery with boundaries.",
        "pillar1_title": "Bounded auto-resume",
        "pillar1_desc": "Retry after an error or interruption with backoff — 2 attempts by default.",
        "pillar2_title": "Verify first, then continue",
        "pillar2_desc": "Don't repeat finished work. Verify uncertain tool calls first.",
        "pillar3_title": "You stay in control",
        "pillar3_desc": "Manual stops stay stopped; sub-agents are ignored by default; data stays local.",
        "pillars_note": "2 attempts by default   ·   Manual stops stay stopped   ·   No telemetry",
        "install_eyebrow": "GET STARTED",
        "install_title": "Three steps to install.",
        "install1": "Download the Windows installer",
        "install2": "Quit DeepSeek Harness completely",
        "install3": "Run the one-click installer",
        "install_note": "Or search dsh-auto-recovery in the DSH plugin marketplace",
        "final1": "Let the conversation",
        "final2": "carry on.",
        "final_sub": "dsh-auto-recovery  ·  Open source  ·  MIT",
        "star_note": "If it saves you a restart, a Star means a lot.",
    },
}


def clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


def ease_out(value: float) -> float:
    value = clamp(value)
    return 1 - (1 - value) ** 3


def ease_in_out(value: float) -> float:
    value = clamp(value)
    return value * value * (3 - 2 * value)


def appear(t: float, start: float, duration: float = 0.6) -> float:
    return ease_out((t - start) / duration)


def mix(a: tuple[int, int, int], b: tuple[int, int, int], amount: float) -> tuple[int, int, int]:
    return tuple(int(a[i] + (b[i] - a[i]) * amount) for i in range(3))


def make_background(w: int, h: int) -> Image.Image:
    image = Image.new("RGB", (w, h), BG_TOP)
    draw = ImageDraw.Draw(image)
    for y in range(h):
        draw.line((0, y, w, y), fill=mix(BG_TOP, BG_BOTTOM, y / max(1, h - 1)))
    overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    for x in range(-40, w + 60, 54):
        d.line((x, 0, x, h), fill=(140, 170, 255, 10), width=1)
    for y in range(-20, h + 60, 54):
        d.line((0, y, w, y), fill=(140, 170, 255, 10), width=1)
    for cx, cy, rx, color, alpha in (
        (w - 180, 60, 430, (56, 112, 255), 95),
        (w - 80, h - 50, 320, (126, 82, 255), 80),
        (90, h - 40, 300, (35, 95, 210), 55),
    ):
        glow = Image.new("L", (w, h), 0)
        gd = ImageDraw.Draw(glow)
        gd.ellipse((cx - rx, cy - rx, cx + rx, cy + rx), fill=alpha)
        glow = glow.filter(ImageFilter.GaussianBlur(rx * 0.42))
        colored = Image.new("RGBA", (w, h), color + (0,))
        colored.putalpha(glow)
        overlay = Image.alpha_composite(overlay, colored)
    image = Image.alpha_composite(image.convert("RGBA"), overlay)
    return image


BG_CACHE: dict[tuple[int, int], Image.Image] = {}
BG = make_background(W, H)
ICON_IMAGE = Image.open(ICON).convert("RGBA")
SHOT_IMAGE = Image.open(SHOT).convert("RGB")


def background(w: int = W, h: int = H) -> Image.Image:
    key = (w, h)
    if key not in BG_CACHE:
        BG_CACHE[key] = BG.copy() if key == (W, H) else make_background(w, h)
    return BG_CACHE[key].copy()


def rounded_paste(base: Image.Image, image: Image.Image, pos: tuple[int, int], radius: int, shadow: bool = True) -> None:
    x, y = pos
    mask = Image.new("L", image.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, image.width - 1, image.height - 1), radius=radius, fill=255)
    if shadow:
        shadow_layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
        shadow_shape = Image.new("RGBA", image.size, (0, 0, 0, 180))
        shadow_layer.paste(shadow_shape, (x, y + 18), mask)
        shadow_layer = shadow_layer.filter(ImageFilter.GaussianBlur(22))
        base.alpha_composite(shadow_layer)
    base.paste(image, (x, y), mask)


def paste_icon(base: Image.Image, x: int, y: int, size: int) -> None:
    base.alpha_composite(ICON_IMAGE.resize((size, size), Image.Resampling.LANCZOS), (x, y))


def draw_brand(base: Image.Image) -> None:
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    paste_icon(layer, 62, 34, 32)
    d = ImageDraw.Draw(layer)
    d.text((105, 51), "dsh-auto-recovery", font=font(21, bold=True), fill=TEXT + (235,), anchor="lm")
    d.text((W - 62, 51), "DSH PLUGIN  /  OPEN SOURCE", font=font(15, bold=True), fill=(160, 180, 225, 190), anchor="rm")
    base.alpha_composite(layer)


def draw_footer(base: Image.Image, progress: float | None = None) -> None:
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.text((W // 2, 689), "github.com/retbca-cyber/dsh-auto-recovery", font=font(16), fill=(155, 168, 205, 175), anchor="mm")
    if progress is not None:
        d.rectangle((0, H - 4, W, H), fill=(255, 255, 255, 18))
        d.rectangle((0, H - 4, int(W * clamp(progress)), H), fill=CYAN + (220,))
    base.alpha_composite(layer)


def draw_wrapped(draw: ImageDraw.ImageDraw, text: str, xy: tuple[int, int], max_width: int, line_height: int,
                 text_font: ImageFont.FreeTypeFont, fill: tuple[int, int, int, int]) -> int:
    x, y = xy
    lines: list[str] = []
    current = ""
    # Keep Latin words intact while still allowing Chinese text to wrap per glyph.
    tokens = re.findall(r"[\u4e00-\u9fff]|[A-Za-z0-9][A-Za-z0-9._/-]*|\s+|.", text)
    for token in tokens:
        candidate = current + token
        if draw.textlength(candidate, font=text_font) <= max_width or not current:
            current = candidate
        elif token in "，。！？；：、,.!?;:)]}”’」』】":
            # Keep closing punctuation attached to the preceding line.
            current = candidate
        else:
            lines.append(current.rstrip())
            current = token.lstrip()
    if current:
        lines.append(current)
    for line in lines:
        draw.text((x, y), line, font=text_font, fill=fill, anchor="la")
        y += line_height
    return y


def pill(draw: ImageDraw.ImageDraw, text: str, center: tuple[int, int], text_font: ImageFont.FreeTypeFont,
         fill: tuple[int, int, int, int], outline: tuple[int, int, int, int], color: tuple[int, int, int, int],
         padding_x: int = 22, height: int = 48) -> int:
    width = int(draw.textlength(text, font=text_font)) + padding_x * 2
    x, y = center
    draw.rounded_rectangle((x - width // 2, y - height // 2, x + width // 2, y + height // 2),
                           radius=height // 2, fill=fill, outline=outline, width=1)
    draw.text((x, y - 1), text, font=text_font, fill=color, anchor="mm")
    return width


def draw_hook(base: Image.Image, t: float, lang: str) -> None:
    copy = TEXT_COPY[lang]
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    a1 = appear(t, 0.05, 0.75)
    a2 = appear(t, 0.55, 0.8)
    a3 = appear(t, 1.15, 0.8)
    y1 = 190 + (1 - a1) * 30
    y2 = 290 + (1 - a2) * 30
    d.text((W // 2, y1), copy["hero1"], font=font(76, bold=True), fill=TEXT + (int(255 * a1),), anchor="mm")
    d.text((W // 2, y2), copy["hero2"], font=font(76, bold=True), fill=CYAN + (int(255 * a2),), anchor="mm")
    d.text((W // 2, 418), copy["hero_sub"], font=font(27), fill=MUTED + (int(255 * a3),), anchor="mm")
    a4 = appear(t, 2.15, 0.55)
    if a4 > 0:
        pill(d, copy["hero_pill"], (W // 2, 500 + (1 - a4) * 12), font(22, bold=True),
             (255, 76, 104, int(28 * a4)), (255, 108, 128, int(150 * a4)), (255, 170, 182, int(245 * a4)),
             padding_x=28, height=54)
    base.alpha_composite(layer)


def draw_problem(base: Image.Image, t: float, lang: str) -> None:
    copy = TEXT_COPY[lang]
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    a = appear(t, 0.0, 0.6)
    d.text((W // 2, 138), copy["problem_eyebrow"], font=font(16, bold=True), fill=BLUE + (int(220 * a),), anchor="mm")
    d.text((W // 2, 180), copy["problem_title"], font=font(44, bold=True), fill=TEXT + (int(250 * a),), anchor="mm")

    cx, cy, cw, ch = 210, 234, 860, 328
    card = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    cd = ImageDraw.Draw(card)
    cd.rounded_rectangle((0, 0, cw - 1, ch - 1), radius=24, fill=(8, 13, 31, 238), outline=(255, 255, 255, 34), width=1)
    for i, color in enumerate(((255, 102, 122), (255, 202, 112), (85, 214, 154))):
        cd.ellipse((26 + i * 24, 23, 38 + i * 24, 35), fill=color + (220,))
    cd.text((112, 29), copy["term_title"], font=font(18), fill=MUTED + (225,), anchor="lm")
    cd.line((0, 58, cw, 58), fill=(255, 255, 255, 24), width=1)
    lines = ((0.65, "term1", GREEN), (1.15, "term2", GREEN), (1.65, "term3", BLUE), (2.2, "term4", RED))
    for index, (start, key, color) in enumerate(lines):
        alpha = appear(t, start, 0.35)
        if alpha <= 0:
            continue
        y = 98 + index * 43
        if key == "term4":
            pulse = 0.86 + 0.14 * math.sin(t * 7.0)
            cd.rounded_rectangle((22, y - 12, cw - 22, y + 30), radius=10, fill=(255, 76, 104, int(18 * alpha * pulse)))
            # Draw a crisp cross rather than relying on a font glyph.
            cx0, cy0 = 56, y + 12
            cd.line((cx0 - 6, cy0 - 6, cx0 + 6, cy0 + 6), fill=color + (int(250 * alpha * pulse),), width=3)
            cd.line((cx0 - 6, cy0 + 6, cx0 + 6, cy0 - 6), fill=color + (int(250 * alpha * pulse),), width=3)
            cd.text((80, y + 8), copy[key], font=font(23, bold=True), fill=color + (int(250 * alpha * pulse),), anchor="lm")
        else:
            if key in ("term1", "term2"):
                cd.line((49, y + 8, 55, y + 14, 67, y), fill=GREEN + (int(230 * alpha),), width=3)
            else:
                for dx in (52, 62, 72):
                    dot_y = y + 10 + int(2 * math.sin(t * 6 + dx))
                    cd.ellipse((dx - 2, dot_y - 2, dx + 2, dot_y + 2), fill=BLUE + (int(220 * alpha),))
            cd.text((80, y + 8), copy[key], font=font(23), fill=(205, 217, 240, int(220 * alpha)), anchor="lm")

    progress = 0.68
    if t > 4.0:
        progress = 0.68 * (1 - ease_in_out((t - 4.0) / 1.1))
    bar_color = RED if t > 2.2 else BLUE
    cd.text((44, 274), copy["progress"], font=font(16), fill=(150, 164, 198, 200), anchor="lm")
    bar_x, bar_y, bar_w, bar_h = 44, 291, cw - 160, 7
    cd.rounded_rectangle((bar_x, bar_y, bar_x + bar_w, bar_y + bar_h), radius=4, fill=(255, 255, 255, 22))
    if progress > 0:
        cd.rounded_rectangle((bar_x, bar_y, bar_x + int(bar_w * progress), bar_y + bar_h), radius=4, fill=bar_color + (230,))
    cd.text((cw - 42, 294), f"{int(round(progress * 100))}%", font=font(17, bold=True),
            fill=(RED if progress == 0 else MUTED) + (235,), anchor="rm")
    layer.alpha_composite(card.resize((cw, ch)), (cx, cy))
    cap = appear(t, 3.35, 0.65)
    d.text((W // 2, 606 + (1 - cap) * 12), copy["problem_caption"], font=font(33, bold=True),
           fill=TEXT + (int(250 * cap),), anchor="mm")
    base.alpha_composite(layer)


def screenshot_card(scale: float = 1.0) -> Image.Image:
    width = int(680 * scale)
    height = int(round(width * SHOT_IMAGE.height / SHOT_IMAGE.width))
    image = SHOT_IMAGE.resize((width, height), Image.Resampling.LANCZOS)
    # Add a subtle one-pixel edge so the light app window reads on a dark slide.
    border_layer = Image.new("RGBA", image.size, (0, 0, 0, 0))
    ImageDraw.Draw(border_layer).rounded_rectangle((0, 0, width - 1, height - 1), radius=int(20 * scale),
                                                  outline=(160, 196, 255, 150), width=max(1, int(2 * scale)))
    image = Image.alpha_composite(image.convert("RGBA"), border_layer)
    return image


def draw_reveal(base: Image.Image, t: float, lang: str) -> None:
    copy = TEXT_COPY[lang]
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    ia = appear(t, 0.05, 0.65)
    if ia > 0:
        paste_icon(layer, 84, 175 - int((1 - ia) * 18), 92)
    ea = appear(t, 0.25, 0.55)
    d.text((84, 300), copy["reveal_eyebrow"], font=font(16, bold=True), fill=BLUE + (int(230 * ea),), anchor="lm")
    a1 = appear(t, 0.4, 0.6)
    a2 = appear(t, 0.65, 0.65)
    d.text((82, 342 + (1 - a1) * 18), copy["reveal1"], font=font(58, bold=True), fill=TEXT + (int(250 * a1),), anchor="lm")
    d.text((82, 410 + (1 - a2) * 18), copy["reveal2"], font=font(64, bold=True), fill=CYAN + (int(255 * a2),), anchor="lm")
    sa = appear(t, 1.05, 0.6)
    d.text((84, 500), copy["reveal_sub1"], font=font(24), fill=MUTED + (int(230 * sa),), anchor="lm")
    d.text((84, 535), copy["reveal_sub2"], font=font(24), fill=MUTED + (int(230 * sa),), anchor="lm")
    ca = appear(t, 1.45, 0.6)
    x = 84
    for index, chip in enumerate(copy["chips"]):
        chip_a = int(ca * 255)
        text_w = int(d.textlength(chip, font=font(17, bold=True)))
        d.rounded_rectangle((x, 592, x + text_w + 30, 630), radius=19,
                            fill=(255, 255, 255, int(13 * ca)), outline=(130, 178, 255, int(90 * ca)), width=1)
        d.text((x + 15, 611), chip, font=font(17, bold=True), fill=(203, 222, 255, chip_a), anchor="lm")
        x += text_w + 42

    pa = appear(t, 0.45, 0.8)
    if pa > 0:
        shot = screenshot_card()
        sx = 540 + int((1 - pa) * 80)
        rounded_paste(layer, shot, (sx, 126), 20)
    success_a = appear(t, 2.05, 0.55)
    if success_a > 0:
        pill(d, copy["success"], (540 + 340, 606 + int((1 - success_a) * 10)), font(18, bold=True),
             (64, 200, 151, int(22 * success_a)), (87, 222, 170, int(115 * success_a)),
             (151, 243, 207, int(245 * success_a)), padding_x=22, height=42)
    base.alpha_composite(layer)


def draw_pillars(base: Image.Image, t: float, lang: str) -> None:
    copy = TEXT_COPY[lang]
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    a = appear(t, 0.0, 0.55)
    d.text((W // 2, 136), copy["pillars_eyebrow"], font=font(16, bold=True), fill=BLUE + (int(220 * a),), anchor="mm")
    d.text((W // 2, 178), copy["pillars_title"], font=font(43, bold=True), fill=TEXT + (int(250 * a),), anchor="mm")
    cards = [
        ("pillar1_title", "pillar1_desc", "↻", BLUE),
        ("pillar2_title", "pillar2_desc", "✓", GREEN),
        ("pillar3_title", "pillar3_desc", "◉", PURPLE),
    ]
    card_y, card_w, card_h = 246, 360, 350
    for index, (title_key, desc_key, glyph, accent) in enumerate(cards):
        start = 0.45 + index * 0.52
        alpha = appear(t, start, 0.6)
        if alpha <= 0:
            continue
        x = 76 + index * 384
        y = card_y + int((1 - alpha) * 26)
        d.rounded_rectangle((x, y, x + card_w, y + card_h), radius=22,
                            fill=(17, 25, 55, int(226 * alpha)),
                            outline=(130, 160, 230, int(45 * alpha)), width=1)
        d.rounded_rectangle((x + 30, y + 30, x + 86, y + 86), radius=18,
                            fill=accent + (int(32 * alpha),), outline=accent + (int(75 * alpha),), width=1)
        d.text((x + 58, y + 56), glyph, font=font(31, bold=True, symbol=True), fill=accent + (int(245 * alpha),), anchor="mm")
        title_end = draw_wrapped(d, copy[title_key], (x + 30, y + 110), card_w - 64, 34,
                                 font(26, bold=True), TEXT + (int(248 * alpha),))
        draw_wrapped(d, copy[desc_key], (x + 30, max(y + 162, title_end + 10)), card_w - 60, 31,
                     font(21), (178, 191, 222, int(232 * alpha)))
    note = appear(t, 2.1, 0.65)
    d.text((W // 2, 628), copy["pillars_note"], font=font(19), fill=(168, 182, 216, int(220 * note)), anchor="mm")
    base.alpha_composite(layer)


def draw_install(base: Image.Image, t: float, lang: str) -> None:
    copy = TEXT_COPY[lang]
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    a = appear(t, 0.0, 0.45)
    d.text((W // 2, 134), copy["install_eyebrow"], font=font(16, bold=True), fill=BLUE + (int(220 * a),), anchor="mm")
    d.text((W // 2, 177), copy["install_title"], font=font(44, bold=True), fill=TEXT + (int(250 * a),), anchor="mm")
    steps = (copy["install1"], copy["install2"], copy["install3"])
    accents = (BLUE, CYAN, GREEN)
    for index, text in enumerate(steps):
        alpha = appear(t, 0.45 + index * 0.38, 0.55)
        if alpha <= 0:
            continue
        x = 86 + index * 376
        y = 260 + int((1 - alpha) * 22)
        accent = accents[index]
        d.rounded_rectangle((x, y, x + 356, y + 250), radius=22,
                            fill=(17, 25, 55, int(225 * alpha)),
                            outline=(135, 163, 230, int(45 * alpha)), width=1)
        d.text((x + 30, y + 28), f"0{index + 1}", font=font(23, bold=True), fill=accent + (int(240 * alpha),), anchor="la")
        title_end = draw_wrapped(d, text, (x + 30, y + 90), 296, 32,
                                 font(24, bold=True), TEXT + (int(246 * alpha),))
        sub_y = max(y + 152, title_end + 12)
        if index == 0:
            d.text((x + 30, sub_y), "dsh-auto-recovery-0.1.x", font=font(18), fill=(159, 178, 215, int(205 * alpha)), anchor="la")
        elif index == 1:
            d.text((x + 30, sub_y), "Save your work first" if lang == "en" else "先保存正在进行的工作",
                   font=font(18), fill=(159, 178, 215, int(205 * alpha)), anchor="la")
        else:
            d.text((x + 30, sub_y), "Settings → Auto Recovery" if lang == "en" else "设置 → 自动恢复",
                   font=font(18), fill=(159, 178, 215, int(205 * alpha)), anchor="la")
    note = appear(t, 2.0, 0.55)
    d.text((W // 2, 590), copy["install_note"], font=font(23), fill=(183, 199, 232, int(232 * note)), anchor="mm")
    base.alpha_composite(layer)


def draw_finale(base: Image.Image, t: float, lang: str) -> None:
    copy = TEXT_COPY[lang]
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    ia = appear(t, 0.0, 0.55)
    if ia > 0:
        size = 76
        paste_icon(layer, (W - size) // 2, 78 - int((1 - ia) * 12), size)
    a1 = appear(t, 0.15, 0.55)
    a2 = appear(t, 0.35, 0.6)
    d.text((W // 2, 220 + (1 - a1) * 18), copy["final1"], font=font(68, bold=True), fill=TEXT + (int(250 * a1),), anchor="mm")
    d.text((W // 2, 302 + (1 - a2) * 18), copy["final2"], font=font(78, bold=True), fill=CYAN + (int(255 * a2),), anchor="mm")
    sa = appear(t, 0.65, 0.55)
    d.text((W // 2, 420), copy["final_sub"], font=font(26), fill=MUTED + (int(235 * sa),), anchor="mm")
    pa = appear(t, 0.9, 0.55)
    if pa > 0:
        url = "github.com/retbca-cyber/dsh-auto-recovery"
        url_font = font(25, bold=True)
        text_w = int(d.textlength(url, font=url_font))
        d.rounded_rectangle((W // 2 - text_w // 2 - 30, 478, W // 2 + text_w // 2 + 30, 538), radius=30,
                            fill=(255, 255, 255, int(10 * pa)), outline=(122, 182, 255, int(135 * pa)), width=1)
        d.text((W // 2, 507), url, font=url_font, fill=TEXT + (int(248 * pa),), anchor="mm")
    na = appear(t, 1.2, 0.6)
    d.text((W // 2, 598), copy["star_note"], font=font(23), fill=(186, 201, 232, int(225 * na)), anchor="mm")
    base.alpha_composite(layer)


SCENE_DRAWERS = (draw_hook, draw_problem, draw_reveal, draw_pillars, draw_install, draw_finale)


def render_video_frame(t: float, lang: str, progress: bool = True, brand: bool = True) -> Image.Image:
    base = background()
    index = 0
    for i in range(len(SCENES) - 1):
        if SCENES[i] <= t < SCENES[i + 1]:
            index = i
            break
    else:
        index = len(SCENES) - 2
    local = t - SCENES[index]
    if brand and index != len(SCENES) - 2:
        draw_brand(base)
    SCENE_DRAWERS[index](base, local, lang)
    if index != len(SCENES) - 2:
        draw_footer(base, t / DURATION if progress else None)
    elif progress:
        d = ImageDraw.Draw(base)
        d.rectangle((0, H - 4, W, H), fill=(255, 255, 255, 18))
        d.rectangle((0, H - 4, int(W * clamp(t / DURATION)), H), fill=CYAN + (220,))
    return base.convert("RGB")


def gif_frame(t: float, lang: str) -> Image.Image:
    """A 10-second condensed loop for README."""
    if t < 2.4:
        base = background()
        draw_brand(base)
        draw_hook(base, t * 5.0 / 2.4 + 2.75, lang)
        draw_footer(base)
        return base
    if t < 5.8:
        base = background()
        draw_brand(base)
        draw_reveal(base, (t - 2.4) * 8.0 / 3.4 + 0.8, lang)
        draw_footer(base)
        return base
    if t < 8.1:
        base = background()
        draw_brand(base)
        draw_pillars(base, (t - 5.8) * 8.0 / 2.3 + 1.5, lang)
        draw_footer(base)
        return base
    base = background()
    draw_finale(base, (t - 8.1) * 4.0 / 1.9 + 1.0, lang)
    return base


def find_ffmpeg() -> str:
    requested = shutil.which("ffmpeg")
    if requested:
        return requested
    try:
        import imageio_ffmpeg  # type: ignore
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception as exc:  # pragma: no cover - developer guidance
        raise SystemExit("ffmpeg is required: python -m pip install imageio-ffmpeg") from exc


def encode_video(path: Path, lang: str, fps: int, duration: float, frame_fn, width: int, height: int) -> None:
    ffmpeg = find_ffmpeg()
    path.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        ffmpeg, "-y", "-loglevel", "error",
        "-f", "rawvideo", "-vcodec", "rawvideo", "-pix_fmt", "rgb24",
        "-s", f"{width}x{height}", "-r", str(fps), "-i", "-",
        "-an", "-c:v", "libx264", "-preset", "medium", "-crf", "20",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(path),
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    assert proc.stdin is not None
    total = int(round(fps * duration))
    try:
        for index in range(total):
            frame = frame_fn(index / fps)
            if frame.size != (width, height):
                frame = frame.resize((width, height), Image.Resampling.LANCZOS)
            proc.stdin.write(frame.convert("RGB").tobytes())
        proc.stdin.close()
        code = proc.wait()
    except Exception:
        proc.kill()
        raise
    if code != 0:
        raise RuntimeError(f"ffmpeg failed with exit code {code} for {path}")


def encode_gif(path: Path, lang: str) -> None:
    ffmpeg = find_ffmpeg()
    with tempfile.TemporaryDirectory(prefix="dsh-promo-gif-") as tmp:
        source = Path(tmp) / "source.mp4"
        encode_video(source, lang, 12, 10.0,
                     lambda t: gif_frame(t, lang).resize((960, 540), Image.Resampling.LANCZOS),
                     960, 540)
        path.parent.mkdir(parents=True, exist_ok=True)
        palette = Path(tmp) / "palette.png"
        vf = "fps=12,scale=960:-1:flags=lanczos"
        subprocess.run([
            ffmpeg, "-y", "-loglevel", "error", "-i", str(source),
            "-vf", f"{vf},palettegen=stats_mode=diff", str(palette),
        ], check=True)
        subprocess.run([
            ffmpeg, "-y", "-loglevel", "error", "-i", str(source), "-i", str(palette),
            "-lavfi", f"{vf}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle",
            "-loop", "0", str(path),
        ], check=True)


def build_social_preview() -> None:
    banner = Image.open(ASSETS / "banner-zh.png").convert("RGB")
    card = Image.new("RGB", (1280, 640), (9, 12, 34))
    # Scale the 1280x560 banner to fill the upper 560 px, then add a brand footer.
    card.paste(banner.resize((1280, 560), Image.Resampling.LANCZOS), (0, 0))
    draw = ImageDraw.Draw(card)
    for y in range(560, 640):
        color = mix((14, 17, 48), (16, 13, 46), (y - 560) / 79)
        draw.line((0, y, 1280, y), fill=color)
    draw.line((64, 560, 1216, 560), fill=(130, 160, 255), width=1)
    draw.text((64, 600), "github.com/retbca-cyber/dsh-auto-recovery", font=font(22, bold=True), fill=(225, 234, 255), anchor="lm")
    draw.text((1216, 600), "MIT  ·  OPEN SOURCE  ·  DSH PLUGIN", font=font(16, bold=True), fill=(157, 185, 244), anchor="rm")
    ASSETS.mkdir(parents=True, exist_ok=True)
    card.save(ASSETS / "social-preview.png", optimize=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--lang", choices=("zh", "en", "all"), default="all")
    parser.add_argument("--stills", action="store_true", help="Only build the pinned posters and social card")
    parser.add_argument("--gif", action="store_true", help="Also build the short README GIF")
    parser.add_argument("--video", action="store_true", help="Build the 36-second MP4")
    args = parser.parse_args()
    languages = ("zh", "en") if args.lang == "all" else (args.lang,)
    OUT.mkdir(parents=True, exist_ok=True)
    DOCS.mkdir(parents=True, exist_ok=True)

    build_social_preview()
    print("Built assets/social-preview.png")
    for lang in languages:
        # Poster uses the fully revealed product scene in the 36-second timeline.
        poster = render_video_frame(16.0, lang, progress=False, brand=True)
        poster.save(OUT / f"poster-{lang}.png", optimize=True)
        print(f"Built promotion/poster-{lang}.png")
    if not args.stills:
        for lang in languages:
            if args.video or not args.gif:
                target = OUT / f"demo-{lang}.mp4"
                encode_video(target, lang, FPS, DURATION,
                             lambda t, code=lang: render_video_frame(t, code), W, H)
                print(f"Built {target.relative_to(ROOT)}")
            if args.gif or not args.video:
                target = DOCS / ("demo.gif" if lang == "zh" else "demo-en.gif")
                encode_gif(target, lang)
                print(f"Built {target.relative_to(ROOT)} ({target.stat().st_size / 1024:.0f} KiB)")


if __name__ == "__main__":
    main()
