"""Sheets of full-resolution crops of the doubtful name rows: crops.py SCAN OUTDIR [threshold]
A row is doubtful when the two readers disagree (similarity < threshold) or the first reader is weak or the second is missing.
Each crop is labelled with the @y of the DeepHoard row (the y of the panel, as in the text prompt)."""
import json,sys,difflib
from PIL import Image,ImageDraw,ImageFont
def norm(s): return ''.join(c for c in (s or '').lower() if c.isalnum())
scan,out=sys.argv[1],sys.argv[2];th=float(sys.argv[3]) if len(sys.argv)>3 else 0.9
im=Image.open(f'/tmp/st/{scan}.jpg').convert('RGB');W,H=im.size;ov=int(W*.045)
F=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',34)
items=[]
for l in open('/home/user/dhrun/lines.jsonl'):
    d=json.loads(l);n,s=d['image'][:-4].split('_')
    if n!=scan: continue
    x0=0 if s=='L' else W//2-ov;k=(W//2+ov)/1600
    for x in d['lines']:
        b=x['bbox'];e=x['e10']
        if b[2]-b[0]>200 and (b[1]+b[3])/2>330 and 5<=b[0]/16<=72 and (not e or difflib.SequenceMatcher(None,norm(x['ctc']),norm(e)).ratio()<th or x['ctc_p']<th):
            y=(b[1]+b[3])/2
            c=im.crop((int(x0+b[0]*k)-20,int(b[1]*k)-25,int(x0+b[2]*k)+20,int(b[3]*k)+25))
            items.append((s,round(y),c))
items.sort(key=lambda t:(t[0],t[1]))
import os;os.makedirs(out,exist_ok=True);names=[]
for sheet in range(0,len(items),10):
    part=items[sheet:sheet+10];w=max(c.size[0] for _,_,c in part)+260;h=sum(c.size[1]+8 for _,_,c in part)
    S=Image.new('RGB',(w,h),'white');d=ImageDraw.Draw(S);y=0
    for s,yy,c in part:
        d.text((4,y+c.size[1]//2-17),f'{s}@{yy}',fill=(200,0,0),font=F);S.paste(c,(250,y));y+=c.size[1]+8
    n=f'{out}/{scan}_doubt{sheet//10+1}.jpg';S.save(n,quality=88);names.append(n)
json.dump([(s,y) for s,y,_ in items],open(f'{out}/{scan}_rows.json','w'));print(len(items),names)
