"""Exact append-only repair admission; reuses only the pinned failed Core run.

No Git mutations, uploads, test execution or broad scoped-CI bypass.
"""
from pathlib import Path
import argparse,hashlib,importlib.util,json,os,re,subprocess
ROOT=Path(__file__).resolve().parents[1]
REL='release-sources/tennisnote-cross-device-remediation/ci-repair-admission.json'
OLD='97bfdb6d8f9d64b241ec1d0577db1a23119db831'
BASE='e09fff0bd37f483f475d697c20d75c0839660141'
BRANCH='codex/tennisnote-cross-device-remediation-publication-20261211'
REPO='leisurewang0827/tennis-note-public'
def need(ok,code):
    if not ok:raise ValueError(code)
def sha(b):return hashlib.sha256(b).hexdigest()
def exact(x):return bool(re.fullmatch('[a-f0-9]{40}',x or ''))
def safe_read(cmd,kind):
    try:return subprocess.check_output(cmd,cwd=ROOT,stderr=subprocess.PIPE)
    except subprocess.CalledProcessError as e:
        stderr=(e.stderr or b'').decode('utf-8',errors='replace')
        http=re.search(r'HTTP (\d{3})',stderr)
        categories=[('allow-escape-sequences','terminal_escape_refused'),('Resource not accessible by integration','integration_access'),('authentication','authentication'),('Not Found','not_found'),('bad object','bad_object'),('unknown revision','unknown_revision'),('not a git repository','not_git_repository'),('ambiguous argument','ambiguous_revision')]
        hint=next((label for text,label in categories if text.lower() in stderr.lower()),'unclassified')
        # Raw argv/stderr/stdout, URLs and environment values are never emitted.
        operation=cmd[1] if kind=='git' else 'api'
        public_target=None
        if kind=='git':
            public_target=next((x for x in cmd[2:] if re.fullmatch(r'[0-9a-f]{40}(?::(?:app|scripts|tests|release-sources|\.github)/[a-zA-Z0-9_./-]+|\^\{tree\})?',x)),None)
        elif re.fullmatch(r'repos/leisurewang0827/tennis-note-public/actions/(?:runs|jobs)/[0-9]+(?:/logs)?',cmd[-1]):
            public_target=cmd[-1]
        raise ValueError('read_failure:'+json.dumps({'kind':kind,'operation':operation,'publicTarget':public_target,'exit':e.returncode,'http':http.group(1) if http else None,'stderrCategory':hint},sort_keys=True)) from None
def git(*args):return safe_read(['git',*args],'git')
def blob(rev,p):return git('show',rev+':'+p)
def tree(rev):return git('rev-parse',rev+'^{tree}').decode().strip()
def parents(rev):return git('show','-s','--format=%P',rev).decode().strip().split()
def changed(a,b):return set(git('diff','--name-only','--no-renames',a,b).decode().splitlines())
def hashes(rev,p):
    listed=git('ls-tree','-r','--name-only',rev,'--',p).decode().splitlines()
    return sha(blob(rev,p)) if p in listed else None
def api(path):
    cmd=['gh','api']
    if path=='actions/jobs/149751474213/logs':
        # New gh rejects control sequences even on a pipe. This exact old log is
        # captured privately, parsed for pinned evidence, and never printed.
        help_text=safe_read(['gh','api','--help'],'gh_help')
        if b'--allow-escape-sequences' in help_text:cmd.append('--allow-escape-sequences')
    return safe_read(cmd+['repos/'+REPO+'/'+path],'gh_api')
def prior_core(c):
    run=json.loads(api('actions/runs/48716272826'))
    need(run['head_sha']==OLD and run['event']=='pull_request' and run['run_attempt']==1 and run['status']=='completed' and run['conclusion']=='failure','prior_run_changed')
    job=json.loads(api('actions/jobs/149751474213'))
    need(job['run_id']==48716272826 and job['conclusion']=='failure','prior_job_changed')
    steps={x['name']:x for x in job['steps']}
    need(steps['Verify']['conclusion']=='failure' and steps['Prepare pinned browser runtime']['conclusion']=='success','prior_failure_phase_changed')
    log=api('actions/jobs/149751474213/logs').decode('utf-8')
    for label,n in [('tests',502),('pass',497),('fail',3),('skipped',2)]:
        need(re.search(r'# '+label+r' '+str(n)+r'(?:\r?\n|\s)',log) is not None,'prior_core_counts_changed')
    for title in c['failedTitles']:need(title in log,'prior_failure_set_changed')
    return {'run':48716272826,'passedReused':497,'skipped':2,'failedRepaired':3}
def workflow(c,raw):
    before=blob(OLD,c['workflowPath']);need(sha(before)==c['workflowBeforeSha256'],'workflow_preimage')
    text=before.decode()
    for p in c['workflowPatches']:
        need(text.count(p['before'])==1,'workflow_anchor')
        text=text.replace(p['before'],p['after'].replace('REPAIR_CONTRACT_SHA',sha(raw)),1)
    return text.encode()
def verify(candidate,expected,check_prior=True):
    need(exact(candidate),'candidate_required')
    raw=(ROOT/REL).read_bytes();need(sha(raw)==expected,'contract_hash_changed');c=json.loads(raw)
    need(c['schema']=='cross-device-ci-repair/1' and c['failedSource']==OLD and c['publicationBase']==BASE,'contract_base_changed')
    # Preserve the original two-commit admission, including all old product bytes.
    old_checker='scripts/check_cross_device_release_623.py'
    need((ROOT/old_checker).read_bytes()==blob(OLD,old_checker),'original_checker_changed')
    spec=importlib.util.spec_from_file_location('original_admission',ROOT/old_checker)
    original=importlib.util.module_from_spec(spec);spec.loader.exec_module(original)
    original.git=git  # Same bytes/arguments; expose safe diagnostics for old Git reads too.
    original.verify(OLD,c['originalAdmissionSha256'])
    ps=parents(candidate)
    preserved=c['preservedSupportCommit'];fix=c['preservedCorrectionCommit']
    previous=c['previousCandidateCommit']
    log_parent=c['logReaderParentCommit']
    need(log_parent=='933a439e6202be888bfb313d6d59d5bfa52c3916' and ps==[log_parent],'log_reader_parent_changed')
    need(tree(log_parent)==c['logReaderParentTree'] and c['logReaderParentTree']=='215429caa8a8696b0cad49e7909166d7fe77e88a','log_reader_parent_tree_changed')
    need(previous=='1319867b20af07aa8bfe9be25e98861491df17ae' and parents(log_parent)==[previous],'previous_candidate_parent_changed')
    need(tree(previous)==c['previousCandidateTree'] and c['previousCandidateTree']=='55d259810eabae677e7a4dc80391482febbd7199','previous_candidate_tree_changed')
    need(parents(previous)==[preserved] and preserved=='aa2661dfb847e9dab4adc4533b25aac5791f4159','preserved_support_parent_changed')
    need(tree(preserved)==c['preservedSupportTree'] and c['preservedSupportTree']=='686e447b55b5bd0ddfee5e6487a4f7305a0d05fa','preserved_support_tree_changed')
    need(parents(preserved)==[fix] and fix=='8543d5df531ec6bbef30eddca133b63901252f97','preserved_correction_changed')
    need(changed(log_parent,candidate)==set(c['appendOnlyPaths']),'append_only_scope_changed')
    need(parents(fix)==[OLD] and tree(fix)==c['expectedRepairTree'],'repair_parent_or_tree_changed')
    need(changed(OLD,fix)==set(c['repairFiles']),'repair_scope_changed')
    for p,h in c['repairFiles'].items():need(hashes(fix,p)==h,'repair_blob_changed:'+p)
    need(changed(fix,candidate)==set(c['supportPaths']),'support_scope_changed')
    need(blob(candidate,REL)==raw,'contract_blob_changed')
    for p,h in c['supportFiles'].items():need(sha(blob(candidate,p))==h,'support_blob_changed:'+p)
    need(blob(candidate,c['workflowPath'])==workflow(c,raw),'workflow_delta_changed')
    prior=prior_core(c) if check_prior else None
    return {'repairCommit':fix,'candidateCommit':candidate,'candidateTree':tree(candidate),'priorCore':prior,'continuationRequired':True}
def main():
    p=argparse.ArgumentParser();group=p.add_mutually_exclusive_group(required=True);group.add_argument('--pr',action='store_true');group.add_argument('--candidate');p.add_argument('--contract-sha');a=p.parse_args()
    head=git('rev-parse','HEAD').decode().strip()
    if a.pr:
        need(os.environ.get('GITHUB_EVENT_NAME')=='pull_request' and os.environ.get('GITHUB_REPOSITORY')==REPO,'event_changed')
        event=json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_text());pr=event['pull_request']
        need(pr['number']==287 and pr['head']['ref']==BRANCH and pr['base']['ref']=='main' and pr['base']['sha']==BASE,'pr_changed')
        candidate=pr['head']['sha']
        need(head==os.environ['GITHUB_SHA'] and parents(head)==[BASE,candidate] and tree(head)==tree(candidate),'checkout_merge_changed')
    else:
        candidate=a.candidate;need(head==candidate,'source_checkout_changed')
    result=verify(candidate,a.contract_sha or os.environ.get('CROSS_DEVICE_REPAIR_SHA',''))
    print(json.dumps(result,sort_keys=True))
    # The generic full path is replaced only by this exact failed+remaining path.
    if a.pr:
        with open(os.environ['GITHUB_OUTPUT'],'a',encoding='utf-8') as f:f.write('repair=true\n')
if __name__=='__main__':
    try:main()
    except Exception as e:
        print('CROSS_DEVICE_REPAIR_HOLD:'+(str(e) if isinstance(e,ValueError) else type(e).__name__));raise SystemExit(2)
