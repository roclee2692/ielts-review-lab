"""Import a user-supplied table. Never overwrite an existing snapshot."""
from pathlib import Path
import json,re,sys
source=Path(sys.argv[1])
out=Path(sys.argv[2])
lines=[s.strip() for s in source.read_text(encoding='utf-8-sig').splitlines() if s.strip()]
expected=sum(int(m[1]) for line in lines if (m:=re.fullmatch(r'[A-Z](\d+)\s*个',line)))
rows=[]
for i,line in enumerate(lines):
    if not line.startswith('Part '):continue
    count,word,meaning,result=lines[i+1:i+5]
    error=re.fullmatch(r'错\s*(\d+)\s*次',lines[i+5] if i+5<len(lines) else '')
    if not re.fullmatch(r'Part [1-4](?: / [1-4])*',line) or not re.fullmatch(r'\d+篇',count) or (result!='已答对' and not error):
        raise ValueError(f'Invalid row {i}')
    rows.append(dict(id=word.lower(),say=word,key=word,meaning=meaning,parts=line,count=int(count[:-1]),passed=result=='已答对',mistake='' if result=='已答对' else result,errors=int(error[1]) if error else 0))
if not rows or expected!=len(rows) or len(set(r['id'] for r in rows))!=expected:raise ValueError('Check headings or duplicate entries')
with out.open('x',encoding='utf-8') as file:
    json.dump(rows,file,ensure_ascii=False)
assert json.loads(out.read_text())==rows
print('Verified',len(rows),'passed',sum(r['passed'] for r in rows),'previously missed',sum(r['passed'] and r['errors']>0 for r in rows))
