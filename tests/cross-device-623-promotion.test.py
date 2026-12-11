"""Only new support admission boundaries; no product/browser/network tests."""
from pathlib import Path
import importlib.util,json,unittest,os
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('promotion623',ROOT/'scripts/check_cross_device_623_promotion.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Admission(unittest.TestCase):
    def pr(self):return {'pull_request':{'number':287,'title':m.TITLE,'base':{'ref':'main','sha':m.BASE,'repo':{'full_name':m.REPO}},'head':{'ref':m.BRANCH,'sha':'a'*40,'repo':{'full_name':m.REPO}}}}
    def test_ci_source_and_attempt(self):
        good={'id':48728135475,'head_sha':m.SOURCE,'head_branch':m.BRANCH,'event':'pull_request','run_attempt':1,'status':'completed','conclusion':'success','name':'Tennis Note Public PWA CI','repository':{'full_name':m.REPO}}
        m.verify_ci(good)
        for key,val in [('head_sha','a'*40),('run_attempt',2),('conclusion','failure'),('status','in_progress')]:
            with self.subTest(key=key),self.assertRaises(ValueError):m.verify_ci({**good,key:val})
    def test_pr_exact_merge(self):
        with patch.object(m,'parents',return_value=[m.BASE,'a'*40]),patch.object(m,'tree',return_value='b'*40):self.assertEqual(m.verify_pr(self.pr(),'c'*40),'a'*40)
        with patch.object(m,'parents',return_value=['d'*40,'a'*40]),self.assertRaises(ValueError):m.verify_pr(self.pr(),'c'*40)
        p=self.pr();p['pull_request']['head']['repo']['full_name']='foreign/repo'
        with self.assertRaises(ValueError):m.verify_pr(p,'c'*40)
    def test_main_squash_and_pr_binding(self):
        head='c'*40;e={'before':m.BASE,'after':head,'ref':'refs/heads/main','head_commit':{'message':m.TITLE}}
        pr=self.pr()['pull_request'];pr.update(merged=True,merge_commit_sha=head)
        with patch.object(m,'parents',return_value=[m.BASE]),patch.object(m,'tree',return_value='b'*40):self.assertEqual(m.verify_main(e,head,pr),'a'*40)
        for field,val in [('merged',False),('merge_commit_sha','d'*40)]:
            with self.subTest(field=field),self.assertRaises(ValueError):m.verify_main(e,head,{**pr,field:val})
        with patch.object(m,'parents',return_value=[m.BASE,'a'*40]),self.assertRaises(ValueError):m.verify_main(e,head,pr)
    def test_unknown_candidate(self):
        with self.assertRaisesRegex(ValueError,'candidate_unknown'):m.verify_support(None,'unknown')
    def test_fixed_support_only_graph_and_bytes(self):
        raw=(ROOT/m.REL).read_bytes();contract=json.loads(raw);head='a'*40
        def blob(rev,path):
            if rev==head:return (ROOT/path).read_bytes()
            return m.subprocess.check_output(['git','show',rev+':'+path],cwd=os.environ.get('PROMOTION_READONLY_GIT_ROOT',str(ROOT)),stderr=m.subprocess.DEVNULL)
        # CI has exact source history. Local sparse staging uses the canonical
        # checkout only as a read-only source of unchanged Git blobs.
        original_git=m.git
        def fakegit(*args):
            if args[0]=='diff':return ('\n'.join(contract['supportPaths'])+'\n').encode()
            return original_git(*args)
        with patch.object(m,'parents',return_value=[m.SOURCE]),patch.object(m,'tree',side_effect=lambda rev,path=None:'b'*40 if path else m.SOURCE_TREE),patch.object(m,'blob',side_effect=blob),patch.object(m,'git',side_effect=fakegit):
            self.assertEqual(m.verify_support_structure(head,m.sha(raw))['source'],m.SOURCE)
            with patch.object(m,'parents',return_value=['c'*40]),self.assertRaisesRegex(ValueError,'support_parent'):m.verify_support_structure(head,m.sha(raw))
            with patch.object(m,'tree',side_effect=lambda rev,path=None:('c'*40 if rev==head else 'b'*40) if path else m.SOURCE_TREE),self.assertRaisesRegex(ValueError,'product_tree_changed'):m.verify_support_structure(head,m.sha(raw))
            with patch.object(m,'git',return_value=b'unknown\n'),self.assertRaisesRegex(ValueError,'support_scope'):m.verify_support_structure(head,m.sha(raw))
            def drift(rev,path):return b'third-state' if rev==head and path=='scripts/check_cross_device_623_promotion.py' else blob(rev,path)
            with patch.object(m,'blob',side_effect=drift),self.assertRaisesRegex(ValueError,'support_file_changed'):m.verify_support_structure(head,m.sha(raw))
    def test_support_anchor_unique(self):
        self.assertEqual(m.once('one','one','two'),'two')
        with self.assertRaises(ValueError):m.once('one one','one','two')
    def test_new_support_ci_required_for_main_deploy(self):
        run={'id':123,'head_sha':'a'*40,'head_branch':m.BRANCH,'event':'pull_request','run_attempt':1,'status':'completed','conclusion':'success','name':'Tennis Note Public PWA CI','repository':{'full_name':m.REPO},'pull_requests':[{'number':287}]}
        self.assertEqual(m.verify_support_ci({'total_count':1,'workflow_runs':[run]},'a'*40),123)
        for change in ({'head_sha':m.SOURCE},{'run_attempt':2},{'conclusion':'failure'},{'pull_requests':[]}):
            with self.subTest(change=change),self.assertRaises(ValueError):m.verify_support_ci({'total_count':1,'workflow_runs':[{**run,**change}]},'a'*40)
        with self.assertRaises(ValueError):m.verify_support_ci({'total_count':0,'workflow_runs':[]},'a'*40)
if __name__=='__main__':unittest.main(verbosity=2)
