"""Exact PR287 child for two reviewed UI hunks; no CI/API/build repetition."""
from pathlib import Path
import argparse,hashlib,json,os,subprocess,importlib.util
ROOT=Path(__file__).resolve().parents[1]
PARENT='1e14689e4a858e0fb8c76dcc03862a3483a5b8f2'
BASE='e09fff0bd37f483f475d697c20d75c0839660141'
REL='release-sources/tennisnote-cross-device-remediation/announced-finalize-admission.json'
def need(ok,tag):
 if not ok:raise ValueError(tag)
def sha(b):return hashlib.sha256(b).hexdigest()
def git(*args):
 try:return subprocess.check_output(['git',*args],cwd=ROOT,stderr=subprocess.DEVNULL)
 except Exception:raise ValueError('source_read_failed') from None
def tree(x):return git('rev-parse',x+'^{tree}').decode().strip()
def parents(x):return git('show','-s','--format=%P',x).decode().strip().split()
def verify_child(candidate,expected):
 raw=(ROOT/REL).read_bytes();need(sha(raw)==expected,'contract_hash')
 c=json.loads(raw);need(c['schema']=='g4-announced-pr-only/1' and c['parent']==PARENT,'contract_source')
 need(parents(candidate)==[PARENT] and tree(PARENT)==c['parentTree'],'exact_child_parent')
 need(sorted(git('diff','--no-renames','--name-only',PARENT,candidate).decode().splitlines())==sorted(c['paths']),'exact_child_scope')
 for path,h in c['files'].items():need(sha(git('show',candidate+':'+path))==h,'child_file_hash')
 need(git('show',candidate+':'+REL)==raw,'contract_checkout')
 for path,row in c['patches'].items():
  before=git('show',PARENT+':'+path);need(sha(before)==row['beforeSha256'],'support_before')
  text=before.decode()
  for p in row['deltas']:
   need(text.count(p['before'])==1,'support_anchor')
   text=text.replace(p['before'],p['after'].replace('ANNOUNCED_CONTRACT_SHA',expected),1)
  need(git('show',candidate+':'+path)==text.encode(),'support_exact_inverse')
 # Existing admission is used only against its unchanged known parent.
 spec=importlib.util.spec_from_file_location('parent_admission',ROOT/'scripts/check_cross_device_623_promotion.py')
 m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
 m.verify_support(PARENT,'76127d99505da9af631ec4daf7e63de95b25b4b3fd0615d9c435eb33ccebe45c')
 return c
def verify_event(event,head):
 p=event['pull_request'];candidate=p['head']['sha']
 need(event['number']==287 and p['number']==287 and p['base']['sha']==BASE and p['base']['ref']=='main'
  and p['head']['ref']=='codex/tennisnote-cross-device-remediation-publication-20261211'
  and p['title']=='Release Tennis Note web 1.0.623'
  and p['base']['repo']['full_name']==p['head']['repo']['full_name']=='leisurewang0827/tennis-note-public','exact_pr')
 need(parents(head)==[BASE,candidate] and tree(head)==tree(candidate),'exact_merge_checkout')
 return candidate
def main():
 p=argparse.ArgumentParser();p.add_argument('--contract-sha',required=True);a=p.parse_args()
 need(os.environ.get('GITHUB_EVENT_NAME')=='pull_request' and os.environ.get('GITHUB_REF')=='refs/pull/287/merge'
  and os.environ.get('GITHUB_RUN_ATTEMPT')=='1' and os.environ.get('GITHUB_REPOSITORY')=='leisurewang0827/tennis-note-public'
  and os.environ.get('GITHUB_WORKFLOW')=='Tennis Note Public PWA CI','pr_only_no_production')
 head=git('rev-parse','HEAD').decode().strip();need(head==os.environ.get('GITHUB_SHA'),'checkout_head')
 candidate=verify_event(json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_text()),head)
 verify_child(candidate,a.contract_sha)
 with open(os.environ['GITHUB_OUTPUT'],'a') as f:f.write('scoped=true\nannounced_finalize_only=true\n')
 print(json.dumps({'candidate':candidate,'parent':PARENT,'coreRepeated':0,'browserRepeated':0,'production':'HOLD'}))
if __name__=='__main__':
 try:main()
 except Exception as e:
  print('ANNOUNCED_PR_HOLD:'+(str(e) if type(e) is ValueError else 'source_or_event_unreadable'));raise SystemExit(2)
