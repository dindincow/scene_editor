# 動作表 → NPC 素材：切圖、去白底、等比縮成站立 256px、翻轉出 SW/NW、走路 2 補影格、登記 defaultAssets.js、更新 e2e 數量
# 用法：npm run ai:sheet -- <英文名> <中文名> <SE動作表> <SE動作,用 - 略過> <NE動作表> <NE動作> <tags> <插在哪個 file 之前>
# 例：npm run ai:sheet -- receptionist 櫃檯小姐 inbox/a.png stand,walk1,-,sit,type,phone inbox/b.png stand,walk1,-,sit 人物,NPC,櫃檯 ad_boss_NE.png
import sys, shutil, glob, os; sys.path.insert(0,'scripts/ai')
from process import remove_white_background
from PIL import Image, ImageOps
NAME,ZH,se_src,se_names,ne_src,ne_names,tags,before=sys.argv[1:9]
out='public/default-assets/characters'
def spans(n,has,gap):
    res=[];st=None;emp=0;end=0
    for i in range(n):
        if has(i):
            if st is None: st=i
            emp=0;end=i
        elif st is not None:
            emp+=1
            if emp>gap: res.append((st,end+1));st=None
    if st is not None: res.append((st,end+1))
    return res
def figures(path):
    im=remove_white_background(Image.open(path).convert('RGB'),24)
    a=im.getchannel('A').point(lambda v:255 if v>16 else 0)
    W,H=im.size
    figs=[]
    for y0,y1 in spans(H,lambda y:a.crop((0,y,W,y+1)).getbbox() is not None,8):
        band=a.crop((0,y0,W,y1))
        for x0,x1 in spans(W,lambda x:band.crop((x,0,x+1,y1-y0)).getbbox() is not None,30):
            c=im.crop((x0,y0,x1,y1)); c=c.crop(c.getchannel('A').point(lambda v:255 if v>16 else 0).getbbox())
            c.putalpha(c.getchannel('A').point(lambda v:0 if v<16 else v)); figs.append(c)
    return figs
def save(figs,names,d,md):
    assert len(figs)==len(names),(len(figs),names)
    k=256/figs[0].height
    for n,f in zip(names,figs):
        if n=='-': continue
        t=f.resize((round(f.width*k),round(f.height*k)),Image.LANCZOS)
        stem=NAME if n=='stand' else f'{NAME}_{n}'
        t.save(f'{out}/{stem}_{d}.png',optimize=True); ImageOps.mirror(t).save(f'{out}/{stem}_{md}.png',optimize=True)
    if 'walk2' not in names:
        t=Image.open(f'{out}/{NAME}_{d}.png'); w2=t.resize((t.width,t.height-6),Image.LANCZOS)
        w2.save(f'{out}/{NAME}_walk2_{d}.png',optimize=True); ImageOps.mirror(w2).save(f'{out}/{NAME}_walk2_{md}.png',optimize=True)
save(figures(se_src),se_names.split(','),'SE','SW')
save(figures(ne_src),ne_names.split(','),'NE','NW')
shutil.copy(se_src,f'assets/sprites/{NAME}_sheet_se.png'); shutil.copy(ne_src,f'assets/sprites/{NAME}_sheet_ne.png')
fs=sorted(os.path.basename(f) for f in glob.glob(f'{out}/{NAME}_*.png')+glob.glob(f'{out}/{NAME}.png'))
tg=', '.join(f"'{t}'" for t in tags.split(','))
rows=''.join(f"  {{ file: '{f}', name: '{ZH}', category: '角色/NPC', style: '現代', baseScale: 0.5, autoTrim: true, tags: [{tg}] }},\n" for f in fs)
p='src/demo/defaultAssets.js';s=open(p,encoding='utf-8').read()
a=f"  {{ file: '{before}',"; assert a in s; s=s.replace(a,rows+a,1); open(p,'w',encoding='utf-8').write(s)
p='tests/e2e/v1.spec.js';s=open(p,encoding='utf-8').read()
import re
m=re.search(r'13 \+ (\d+)',s); n=int(m.group(1)); s=s.replace(f'13 + {n}',f'13 + {n+1}'); open(p,'w',encoding='utf-8').write(s)
print(NAME,len(fs),'files; assets 13 +',n+1)
