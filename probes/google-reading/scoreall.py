"""scoreall.py VARIANT: score a batch.py variant (one file per scan or one file for all scans) with aligned scoring."""
import sys,glob,os
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import score_st as s
REF='/home/user/imennyk/benchmarks/stenzharychi/reference-661-663.csv'
R=[];[R.extend(s.reflist(REF,x)) for x in ('661','662','663')]
A=[]
for f in sorted(glob.glob(f'/home/user/st-runs/{sys.argv[1]}/*.txt')): A.extend(s.ans(f,True))
pr=s.align(R,A);n=w=0
for i,r in enumerate(R):
    if i in pr:
        a=A[pr[i]]
        for f,fn in (('given',s.norm),('sur',s.norm),('patr',s.stem)):
            if r[f]: n+=1;w+=fn(r[f])!=fn(a[f])
print(sys.argv[1],'persons',len(R),'answered',len(A),'paired',len(pr),'fields',n,'wrong',w,f'{100*w/max(n,1):.1f}%')
