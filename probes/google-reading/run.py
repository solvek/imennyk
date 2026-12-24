"""One agy call on an empty folder: run.py VARIANT SCAN PROMPT_FILE [image ...]  (images are copied beside the call).
Saves runs/<variant>/<scan>.txt|.json, appends a ledger line (tokens and weekly quota before/after) and scores it."""
import json,os,re,shutil,subprocess,sys,tempfile,time
H=os.path.dirname(os.path.abspath(__file__));sys.path.insert(0,H)
import score_st
REF='/home/user/imennyk/benchmarks/stenzharychi/reference-661-663.csv'
RUNS=os.environ.get('RUNS','/home/user/st-runs')
MODEL=os.environ.get('MODEL','gemini-4-neon-low')
EFFORT=os.environ.get('EFFORT','')
WORKDIR=os.environ.get('WORKDIR','')  # persistent folder, kept for --continue sessions
def quota():
    o=subprocess.run(['agy','usage'],capture_output=True,text=True).stdout
    m=re.search(r'Gemini Models\tWeekly Limit Remaining\t(\d+)%',o);return m.group(1) if m else '?'
def run(variant,scan,prompt,images=(),resume=False):
    d=WORKDIR or tempfile.mkdtemp(prefix='st-');os.makedirs(d,exist_ok=True);[shutil.copy(i,d) for i in images]
    os.makedirs(f'{RUNS}/{variant}',exist_ok=True)
    q0=quota();t=time.time()
    cmd=['agy','--model',MODEL,'--output-format','json']+(['--effort',EFFORT] if EFFORT else [])+(['--continue'] if resume else [])+[f'-p={prompt}']
    r=subprocess.run(cmd,cwd=d,capture_output=True,text=True,timeout=1500)
    sec=round(time.time()-t);q1=quota()
    try: j=json.loads(r.stdout.strip().split('\n')[-1])
    except Exception: j={'status':'UNPARSED','response':'','raw':r.stdout[-500:]}
    open(f'{RUNS}/{variant}/{scan}.txt','w').write(j.get('response','').strip()+'\n')
    open(f'{RUNS}/{variant}/{scan}.json','w').write(json.dumps(j,ensure_ascii=False))
    u=j.get('usage',{});sc=score_st.score(score_st.ref(REF,scan),score_st.ans(f'{RUNS}/{variant}/{scan}.txt'));sc.update(score_st.score_aligned(REF,f'{RUNS}/{variant}/{scan}.txt',scan))
    line=dict(variant=variant,scan=scan,status=j.get('status'),sec=sec,turns=j.get('num_turns'),input=u.get('input_tokens'),cached=u.get('cache_read_tokens'),output=u.get('output_tokens'),thinking=u.get('thinking_tokens'),quota_before=q0,quota_after=q1,**sc)
    open(f'{RUNS}/ledger.jsonl','a').write(json.dumps(line,ensure_ascii=False)+'\n');print(json.dumps(line,ensure_ascii=False))
    (None if WORKDIR else shutil.rmtree(d,ignore_errors=True));return line
if __name__=='__main__':
    run(sys.argv[1],sys.argv[2],open(sys.argv[3]).read(),sys.argv[4:],resume=bool(os.environ.get('RESUME')))
