"""Score a reading of Stenzharychi scans 661-663 against benchmarks/stenzharychi/reference-661-663.csv (imennyk).
Answer lines: sex(m|f);serial;given;patronymic;surname;age   (page markers `page L|R` and other lines are ignored)
usage: score_st.py REFERENCE.csv ANSWER.txt SCAN [-v]
Persons are paired by (sex, serial). Fields: given and surname compared after normalisation, patronymic by its first 4 letters."""
import csv,re,sys
def norm(s):
    s=s.lower()
    for a,b in (('ѣ','е'),('і','и'),('ї','и'),('ѳ','ф'),('ѵ','и'),('ы','и'),('й','и'),('ъ',''),('ь',''),('э','е'),('є','е'),("'",''),('-',''),(' ','')): s=s.replace(a,b)
    s=s.replace('я','а') if False else s
    return s
def stem(s):
    return norm(s)[:4]
def ref(path,scan):
    out={}
    for r in csv.reader(open(path,encoding='utf-8')):
        if r[0]!=scan or not r[4]: continue
        m=re.search(r'serial: (\d+)',r[15]);
        if not m: continue
        out[('m' if r[10]=='Ч' else 'f',int(m.group(1)))]=dict(given=r[4],patr=r[5],sur=r[3])
    return out
def ans(path,as_list=False):
    out={} if not as_list else []
    for ln in open(path,encoding='utf-8'):
        p=[x.strip() for x in ln.strip().split(';')]
        if len(p)>=5 and p[0] in 'mf' and p[1].isdigit():
            d=dict(given=p[2],patr=p[3],sur=p[4],serial=int(p[1]),sex=p[0])
            if as_list: out.append(d)
            else: out[(p[0],int(p[1]))]=d
    return out
import difflib
def align(Rlist,Alist):
    """Pair persons by order (Needleman-Wunsch on given-name similarity, same sex only): robust to wrong serial numbers."""
    n,m=len(Rlist),len(Alist);S=[[0]*(m+1) for _ in range(n+1)];B=[[0]*(m+1) for _ in range(n+1)]
    def sim(r,a):
        if r['sex']!=a['sex']: return -9
        return 2*difflib.SequenceMatcher(None,norm(r['given']),norm(a['given'])).ratio()-0.6
    for i in range(1,n+1): S[i][0]=-0.5*i;B[i][0]=1
    for j in range(1,m+1): S[0][j]=-0.5*j;B[0][j]=2
    for i in range(1,n+1):
        for j in range(1,m+1):
            c=[(S[i-1][j-1]+sim(Rlist[i-1],Alist[j-1]),0),(S[i-1][j]-0.5,1),(S[i][j-1]-0.5,2)];S[i][j],B[i][j]=max(c)
    pairs={};i,j=n,m
    while i>0 or j>0:
        b=B[i][j]
        if i>0 and j>0 and b==0:
            if Rlist[i-1]['sex']==Alist[j-1]['sex']: pairs[i-1]=j-1
            i-=1;j-=1
        elif i>0 and (j==0 or b==1): i-=1
        else: j-=1
    return pairs
def reflist(path,scan):
    out=[]
    for r in csv.reader(open(path,encoding='utf-8')):
        if r[0]!=scan or not r[4]: continue
        m=re.search(r'serial: (\d+)',r[15])
        if m: out.append(dict(given=r[4],patr=r[5],sur=r[3],serial=int(m.group(1)),sex='m' if r[10]=='Ч' else 'f'))
    return out
def score_aligned(path,ansfile,scan):
    R=reflist(path,scan);A=ans(ansfile,True);pr=align(R,A);n=wrong=0;serial_wrong=0
    for i,r in enumerate(R):
        if i not in pr: continue
        a=A[pr[i]]
        if a['serial']!=r['serial']: serial_wrong+=1
        for f,fn in (('given',norm),('sur',norm),('patr',stem)):
            if not r[f]: continue
            n+=1; wrong+= fn(r[f])!=fn(a[f])
    return dict(a_found=len(pr),a_missing=len(R)-len(pr),a_extra=len(A)-len(pr),a_wrong=wrong,a_wrong_per100=round(100*wrong/max(n,1),1),serial_wrong=serial_wrong)
def score(R,A,verbose=False):
    n=wrong=0;miss=extra=0;bad=[]
    for k,r in R.items():
        a=A.get(k)
        if a is None: miss+=1; continue
        for f,fn in (('given',norm),('sur',norm),('patr',stem)):
            if not r[f]: continue
            n+=1
            if fn(r[f])!=fn(a[f]):
                wrong+=1; bad.append((k,f,r[f],a[f]))
    extra=len([k for k in A if k not in R])
    if verbose:
        for b in bad: print(*b)
    return dict(persons=len(R),found=len(R)-miss,missing=miss,extra=extra,fields=n,wrong=wrong,wrong_per100=round(100*wrong/max(n,1),1))
if __name__=='__main__':
    R=ref(sys.argv[1],sys.argv[3]);A=ans(sys.argv[2]);print(score(R,A,'-v' in sys.argv))
