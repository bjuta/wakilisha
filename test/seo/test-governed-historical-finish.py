import importlib.util, subprocess, tempfile, unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('finish',ROOT/'scripts/deploy/governed-repeat-finish.py')
finish=importlib.util.module_from_spec(spec)
spec.loader.exec_module(finish)

class HistoricalFinishTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.repo=Path(self.tmp.name)
        self.git('init','-b','main')
        self.git('config','user.email','test@example.invalid')
        self.git('config','user.name','Test')
        for name in ('package.json','package-lock.json','source.txt'):
            (self.repo/name).write_text('old')
        (self.repo/'.gitignore').write_text('node_modules\n')
        self.git('add','.');self.git('commit','-m','old')
        self.old=self.git('rev-parse','HEAD')
        (self.repo/'source.txt').write_text('new')
        self.git('add','.');self.git('commit','-m','new')
        self.head=self.git('rev-parse','HEAD')
        self.git('update-ref','refs/remotes/origin/main',self.head)
        (self.repo/'node_modules').mkdir()
    def tearDown(self):self.tmp.cleanup()
    def git(self,*args):
        return subprocess.check_output(['git','-C',str(self.repo),*args],stderr=subprocess.DEVNULL,text=True).strip()
    def capture(self,args,**kw):
        if args==['git','remote','get-url','origin']:return b'https://github.com/bjuta/wakilisha.git'
        if args[:2]==['git','fetch']:return b''
        return subprocess.check_output(args,cwd=self.repo,stderr=subprocess.DEVNULL)
    def test_clean_ancestor_and_exact_historical_bytes(self):
        self.assertEqual(finish.verified_finish_checkout(self,self.old),self.head)
        with finish.historical_checkout(self.repo,self.old) as tree:
            self.assertEqual((tree/'source.txt').read_text(),'old')
            self.assertEqual((tree/'node_modules').resolve(),self.repo/'node_modules')
        self.assertNotIn(str(tree),self.git('worktree','list','--porcelain'))
    def test_dirty_and_nonancestor_rejected(self):
        with self.assertRaises(subprocess.CalledProcessError):
            finish.verified_finish_checkout(self,'a'*40)
        (self.repo/'source.txt').write_text('dirty')
        with self.assertRaises(RuntimeError):finish.verified_finish_checkout(self,self.old)
    def test_dependency_drift_rejected(self):
        (self.repo/'package-lock.json').write_text('changed')
        self.git('add','.');self.git('commit','-m','dependency change')
        with self.assertRaises(subprocess.CalledProcessError):
            with finish.historical_checkout(self.repo,self.old):pass

if __name__=='__main__':unittest.main()
