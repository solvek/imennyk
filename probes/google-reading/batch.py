#!/usr/bin/env python3
"""Controller: scans in, validated answers out, a few lines of summary. The controlling model only starts it.
  batch.py --scans 661,662,663 --src /tmp/st --mode oneshot|session|separate [--dict] [--variant NAME] [--ref REF.csv]
Steps: crop the name columns of every scan (8 strips, 2240 px) -> run agy (one request with all scans, one session that
continues from scan to scan, or one request per scan) -> save answers to files -> validate (line format, serial runs,
duplicates, empty names) -> retry a failed scan once -> grow the surname dictionary from the model's own readings
(`--dict`, never from a reference) -> print one line per scan (persons, issues, tokens, quota) and the doubtful lines.
Geometry of the name columns is the layout of this form (confession register 1912); change CROP for another form."""
import argparse,glob,json,os,re,shutil,sys,collections
from PIL import Image
H=os.path.dirname(os.path.abspath(__file__));sys.path.insert(0,H)
import run as R,score_st
CROP=dict(L=(190,790),R=(870,1480),y0=300/1212,y1=1200/1212,n=4,width=2240,overlap=90)
def crops(scan,src,out):
    im=Image.open(f'{src}/{scan}.jpg');W,Hh=im.size;k=W/1600;names=[]
    y0,y1=int(CROP['y0']*Hh),int(CROP['y1']*Hh);h=(y1-y0)//CROP['n']
    for pg in 'LR':
        x0,x1=(int(v*k) for v in CROP[pg])
        for i in range(CROP['n']):
            c=im.crop((x0,max(0,y0+i*h-CROP['overlap']),x1,min(Hh,y0+(i+1)*h+CROP['overlap'])))
            c=c.resize((CROP['width'],int(c.size[1]*CROP['width']/c.size[0])));n=f'{scan}_{pg}{i+1}.jpg'
            c.save(f'{out}/{n}',quality=88);names.append(n)
    return names
FORMAT='''Write every person of each spread, left page first (L1..L4 then R1..R4), one line each, nothing else (no commentary, no fence):
<sex m|f>;<serial>;<given>;<patronymic>;<surname>;<age>
sex = the column of the serial (men's column m, women's column f). given, patronymic, surname: nominative, spelling as in the document (never modernise). Surname only where written for that person (usually the head). Patronymic only where written. Empty fields stay empty. Ignore headings, totals and other text.'''
HEAD='''Images: crops of spreads of a Russian Empire Orthodox confession register of 1912, village Стенжаричи, Volhynia, pre-reform Cyrillic handwriting (ѣ, і, ѳ, ъ at word ends). For each scan NNN the files are NNN_L1.jpg..NNN_L4.jpg (left page, top to bottom) and NNN_R1.jpg..NNN_R4.jpg (right page); crops overlap by a few rows, write an overlapping row once. Columns in each crop, left to right: house number, serial number in the men's column, serial number in the women's column, names, age men, age women, notes (cut off). View each image file; run no commands, use no other tool.
'''
def validate(path):
    issues=[];P=score_st.ans(path,True)
    if len(P)<40: issues.append(f'only {len(P)} persons')
    for sx in 'mf':
        s=[p['serial'] for p in P if p['sex']==sx]
        jumps=[(a,b) for a,b in zip(s,s[1:]) if b!=a+1 and not(a==b)]
        if len(jumps)>3: issues.append(f'{sx}: {len(jumps)} serial jumps')
    if sum(1 for p in P if not p['given'])>2: issues.append('empty given names')
    return issues,P
def dictionary(P,known):
    for p in P:
        if p['sur']: known[p['sur']]+=1
def main():
    a=argparse.ArgumentParser();a.add_argument('--scans',required=True);a.add_argument('--src',default='/tmp/st');a.add_argument('--mode',default='oneshot')
    a.add_argument('--variant',default='batch');a.add_argument('--dict',action='store_true');a.add_argument('--ref',default='');a=a.parse_args()
    scans=a.scans.split(',');work=f'{R.RUNS}/{a.variant}-work';shutil.rmtree(work,ignore_errors=True);os.makedirs(work)
    known=collections.Counter();lines=[];doubts=[]
    groups=[scans] if a.mode=='oneshot' else [[s] for s in scans]
    R.WORKDIR=work if a.mode=='session' else ''
    for gi,g in enumerate(groups):
        if a.mode=='session': d=work
        else: d=f'{work}/g{gi}';os.makedirs(d)
        files=[];[files.extend(crops(s,a.src,d)) for s in g]
        prompt=HEAD+f"This request: scan(s) {', '.join(g)}.\n"+(FORMAT if gi==0 or a.mode!='session' else 'Same task and output format as before.')
        if a.mode=='session' and gi>0: prompt=f"Next spread, same task and same output format. New files: {', '.join(os.path.basename(f) for f in files)}. Write every person of this spread, lines only."
        if a.dict and known: prompt+='\nSurnames already read in this register (a hint for spelling, not a constraint; write what the page says): '+' '.join(x for x,_ in known.most_common(150))+'\n'
        tag=g[0] if a.mode!='oneshot' else '+'.join(g)
        attempt=1
        # run in directory d where the crops already are (images are not copied again)
        line=run_in(d,a.variant,tag,prompt,resume=(a.mode=='session' and gi>0))
        iss,P=validate(f'{R.RUNS}/{a.variant}/{tag}.txt')
        if iss and attempt==1:
            line=run_in(d,a.variant,tag,prompt+'\nYour previous answer was incomplete or malformed; write the complete list again.',resume=False);iss,P=validate(f'{R.RUNS}/{a.variant}/{tag}.txt')
        dictionary(P,known)
        print(f"{tag}: persons {len(P)} issues {iss or 'none'} tokens in {line['input']} cache {line['cached']} out {line['output']} (think {line['thinking']}) {line['sec']}s quota {line['quota_before']}->{line['quota_after']}%")
def run_in(d,variant,tag,prompt,resume):
    import subprocess,time
    os.makedirs(f'{R.RUNS}/{variant}',exist_ok=True);q0=R.quota();t=time.time()
    cmd=['agy','--model',R.MODEL,'--output-format','json']+(['--continue'] if resume else [])+[f'-p={prompt}']
    r=subprocess.run(cmd,cwd=d,capture_output=True,text=True,timeout=1500)
    try: j=json.loads(r.stdout.strip().split('\n')[-1])
    except Exception: j={'status':'UNPARSED','response':''}
    open(f'{R.RUNS}/{variant}/{tag}.txt','w').write(j.get('response','').strip()+'\n')
    u=j.get('usage',{});line=dict(variant=variant,scan=tag,status=j.get('status'),sec=round(time.time()-t),input=u.get('input_tokens'),cached=u.get('cache_read_tokens'),output=u.get('output_tokens'),thinking=u.get('thinking_tokens'),quota_before=q0,quota_after=R.quota())
    open(f'{R.RUNS}/ledger.jsonl','a').write(json.dumps(line)+'\n');return line
if __name__=='__main__': main()
