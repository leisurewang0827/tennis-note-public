"""Exact local/PR source admission. No network, commits, writes or CI skip."""
from pathlib import Path
import argparse,hashlib,json,os,re,subprocess
ROOT=Path(__file__).resolve().parents[1]
REL="release-sources/tennisnote-cross-device-remediation/source-admission.json"
def need(ok,code):
    if not ok:raise ValueError(code)
def sha(b):return hashlib.sha256(b).hexdigest()
def git(*args):return subprocess.check_output(["git",*args],cwd=ROOT,stderr=subprocess.DEVNULL)
def exact(value):return bool(re.fullmatch(r"[0-9a-f]{40}",value or ""))
def tree(rev):return git("rev-parse",rev+"^{tree}").decode().strip()
def parents(rev):return git("show","-s","--format=%P",rev).decode().strip().split()
def blob(rev,path):return git("show",rev+":"+path)
def changed(a,b):return set(git("diff","--name-only",a,b).decode().splitlines())
def expected_workflow(c,contract_raw,base_bytes):
    need(sha(base_bytes)==c["workflowBaseSha256"],"workflow_base_changed")
    text=base_bytes.decode()
    for patch in c["workflowPatches"]:
        need(text.count(patch["before"])==1,"workflow_anchor_changed")
        text=text.replace(patch["before"],patch["after"].replace("CONTRACT_SHA_PLACEHOLDER",sha(contract_raw)),1)
    return text.encode()
def validate_graph(c,product_parent,product_tree,release_parent,product_sha,paths):
    need(product_parent==[c["publicationBase"]],"product_parent_changed")
    need(product_tree==c["expectedProductTree"],"product_tree_changed")
    need(release_parent==[product_sha],"release_parent_changed")
    need(paths==set(c["releaseFiles"])|set(c["supportPaths"]),"release_scope_changed")
def verify(candidate,expected_contract):
    need(exact(candidate),"candidate_sha_required")
    raw=(ROOT/REL).read_bytes();need(sha(raw)==expected_contract,"contract_hash_changed");c=json.loads(raw)
    need(c["schema"]=="cross-device-release/1" and c["sourceBase"]=="c68601e38f902c80e603ea5c5a51ac8d82ae2b60" and c["publicationBase"]=="e09fff0bd37f483f475d697c20d75c0839660141","base_pair_changed")
    need(tree(c["sourceBase"])==tree(c["publicationBase"])==c["baselineTree"],"baseline_tree_changed")
    ps=parents(candidate);need(len(ps)==1,"release_not_linear");product=ps[0]
    validate_graph(c,parents(product),tree(product),ps,product,changed(product,candidate))
    need(changed(c["publicationBase"],product)==set(c["productGitBlobs"]),"product_scope_changed")
    for path,oid in c["productGitBlobs"].items():need(git("rev-parse",product+":"+path).decode().strip()==oid,"product_blob_changed")
    for path,h in c["releaseFiles"].items():need(sha(blob(candidate,path))==h,"release_blob_changed")
    need(blob(candidate,REL)==raw,"release_contract_changed")
    need(sha(blob(candidate,"scripts/check_cross_device_release_623.py"))==c["checkerSha256"],"checker_changed")
    wf=expected_workflow(c,raw,blob(c["sourceBase"],c["workflowPath"]))
    need(blob(candidate,c["workflowPath"])==wf,"workflow_delta_changed")
    return {"productCommit":product,"candidateCommit":candidate,"productTree":tree(product),"candidateTree":tree(candidate),"fullCiRequired":True}
def main():
    p=argparse.ArgumentParser();p.add_argument("--pr",action="store_true");p.add_argument("--candidate");p.add_argument("--contract-sha");a=p.parse_args()
    expected=a.contract_sha or os.environ.get("CROSS_DEVICE_CONTRACT_SHA","")
    if a.pr:
        need(os.environ.get("GITHUB_EVENT_NAME")=="pull_request" and os.environ.get("GITHUB_REPOSITORY")=="leisurewang0827/tennis-note-public","event_not_approved_pr")
        event=json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text());pr=event["pull_request"]
        need(pr["head"]["ref"]=="codex/tennisnote-cross-device-remediation-publication-20261211" and pr["base"]["ref"]=="main" and pr["base"]["sha"]=="e09fff0bd37f483f475d697c20d75c0839660141","pr_target_changed")
        candidate=pr["head"]["sha"];head=git("rev-parse","HEAD").decode().strip();need(head==os.environ["GITHUB_SHA"],"checkout_changed")
        need(parents(head)==[pr["base"]["sha"],candidate] and tree(head)==tree(candidate),"pr_merge_tree_changed")
    else:
        candidate=a.candidate;need(git("rev-parse","HEAD").decode().strip()==candidate,"source_checkout_changed")
    print(json.dumps(verify(candidate,expected),sort_keys=True))
    # Deliberately no scoped=true/GITHUB_OUTPUT: required PR full checks run once.
if __name__=="__main__":
    try:main()
    except Exception as e:
        print("CROSS_DEVICE_ADMISSION_HOLD:"+(str(e) if isinstance(e,ValueError) else type(e).__name__));raise SystemExit(2)
