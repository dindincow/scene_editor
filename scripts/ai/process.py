#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""整理 inbox/ 的圖片，變成可登記的預設素材檔。

用法：
  npm run ai:process -- inbox/potted_plant__grok_20261221.png --folder furniture --name coffee_potted_plant
  npm run ai:process -- inbox/xxx.png --folder backgrounds --name lobby_1080      （場景圖：放大成 1920×1080，不裁邊）

做的事：
  1. 不透明圖（Grok 白底、或任何不透明圖片）：從四邊往內把連通的近白色背景去掉
  2. 清掉 alpha < 16 的半透明雜點，裁到物件邊界（留 2px）
  3. 輸出到 public/default-assets/<folder>/<name>.png；原圖搬到 assets/<對應資料夾>/<name>_original.png
登記到 src/demo/defaultAssets.js（中文名稱、分類、比例）仍需手動或請 Claude 完成。
"""
import argparse
import os
import shutil
import sys

from PIL import Image, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
FOLDERS = {'backgrounds': 'backgrounds', 'furniture': 'furniture', 'characters': 'sprites'}  # public 子資料夾 → assets 備份資料夾
SCENE_SIZE = (1920, 1080)


def remove_white_background(im, tolerance=24):
    """從四邊 flood fill，只去掉與邊緣相連的近白色，物件內部的白色（杯子、奶油）保留。"""
    rgb = im.convert('RGB')
    w, h = rgb.size
    # 近白色 = 255，其餘 = 0；外圍補一圈白，讓 (0,0) 一次就能連到整個邊框
    lo = 255 - tolerance
    mask = Image.new('L', (w + 2, h + 2), 255)
    mask.paste(Image.merge('RGB', [c.point(lambda v: 255 if v >= lo else 0) for c in rgb.split()]).convert('L').point(lambda v: 255 if v == 255 else 0), (1, 1))
    ImageDraw.floodfill(mask, (0, 0), 128)
    bg = mask.crop((1, 1, w + 1, h + 1)).point(lambda v: 255 if v == 128 else 0)
    out = im.convert('RGBA')
    alpha = out.getchannel('A')
    alpha.paste(0, mask=bg)
    out.putalpha(alpha)
    return out


def clean_and_crop(im, pad=2):
    r, g, b, a = im.convert('RGBA').split()
    a = a.point(lambda v: 0 if v < 16 else v)
    im = Image.merge('RGBA', (r, g, b, a))
    box = a.getbbox()
    if not box:
        sys.exit('圖片去背後是空的，可能背景不是白色或容許值太大')
    x0, y0, x1, y1 = box
    return im.crop((max(0, x0 - pad), max(0, y0 - pad), min(im.width, x1 + pad), min(im.height, y1 + pad)))


OUTLINE_COLOR = (60, 35, 25)


def add_outline(im, width, color=OUTLINE_COLOR):
    """外圍加一圈深咖啡色外框。width 以「高 256px 的角色圖」為準，依圖高等比換算。"""
    from PIL import ImageFilter
    w = max(1, round(width * im.height / 256))
    pad = w + 1
    big = Image.new('RGBA', (im.width + 2 * pad, im.height + 2 * pad))
    big.paste(im, (pad, pad))
    a = big.getchannel('A').point(lambda v: 255 if v > 100 else 0).filter(ImageFilter.MaxFilter(2 * w + 1))
    out = Image.new('RGBA', big.size, color + (0,))
    out.putalpha(a)
    out.alpha_composite(big)
    return out


def pixelize(im, height=64, colors=48, outline=True, color=OUTLINE_COLOR):
    """角色像素風：縮到 height 像素高、減色、加 1 格深咖啡色外框，再用最近鄰放大回 256px 高。"""
    from PIL import ImageFilter
    w = max(1, round(im.width * height / im.height))
    sm = im.convert('RGBA').resize((w, height), Image.BOX)
    a = sm.getchannel('A').point(lambda v: 255 if v > 110 else 0)
    sm = sm.convert('RGB').quantize(colors, method=Image.MEDIANCUT, dither=Image.NONE).convert('RGBA')
    sm.putalpha(a)
    if outline:
        big = Image.new('RGBA', (w + 2, height + 2))
        big.paste(sm, (1, 1))
        ring = Image.new('RGBA', big.size, color + (0,))
        ring.putalpha(big.getchannel('A').filter(ImageFilter.MaxFilter(3)))
        ring.alpha_composite(big)
        sm = ring
    k = 256 / height
    return sm.resize((round(sm.width * k), round(sm.height * k)), Image.NEAREST)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('--folder', required=True, choices=sorted(FOLDERS))
    ap.add_argument('--name', required=True, help='英文檔名（不含 .png），不可用 cafe_ 開頭')
    ap.add_argument('--tolerance', type=int, default=24, help='去白底的容許值（0–80）')
    ap.add_argument('--pixel', type=int, default=0, help='角色像素風：像素格高度（建議 64，含 1 格外框）；0 = 不轉')
    ap.add_argument('--outline', type=int, default=0, help='角色外框粗細（以 256px 高為準，建議 5；0 = 不加）')
    args = ap.parse_args()

    if args.name.startswith('cafe_') or args.name.startswith('cafe/'):
        sys.exit('檔名不可用 cafe_ 開頭：舊咖啡廳素材的清除程序會刪掉這類素材，請改用 coffee_ 等')
    src = os.path.abspath(args.src)
    out_dir = os.path.join(ROOT, 'public', 'default-assets', args.folder)
    out = os.path.join(out_dir, args.name + '.png')
    if os.path.exists(out):
        sys.exit(f'已存在：{os.path.relpath(out, ROOT)}，請換名稱')

    im = Image.open(src)
    if args.folder == 'backgrounds':
        result = im.convert('RGB').resize(SCENE_SIZE, Image.LANCZOS)
    else:
        opaque = im.mode in ('RGB', 'L', 'P') or im.convert('RGBA').getchannel('A').getextrema()[0] == 255
        if opaque:
            im = remove_white_background(im, args.tolerance)
        result = clean_and_crop(im)
        if args.pixel:
            result = pixelize(result, args.pixel)
        elif args.outline:
            result = add_outline(result, args.outline)

    os.makedirs(out_dir, exist_ok=True)
    result.save(out, optimize=True)
    backup_dir = os.path.join(ROOT, 'assets', FOLDERS[args.folder])
    os.makedirs(backup_dir, exist_ok=True)
    backup = os.path.join(backup_dir, args.name + '_original' + os.path.splitext(src)[1].lower())
    shutil.move(src, backup)
    print(f'輸出：{os.path.relpath(out, ROOT)} {result.size[0]}×{result.size[1]}')
    print(f'原圖：{os.path.relpath(backup, ROOT)}')
    print('下一步：在 src/demo/defaultAssets.js 登記（中文名稱、分類、baseScale）')


if __name__ == '__main__':
    main()
