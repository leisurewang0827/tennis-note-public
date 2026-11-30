import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,lstatSync,mkdirSync,writeFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
export const digest=b=>createHash('sha256').update(b).digest('hex');
const targets=['index.html',...['import','preview-ui','transport','worker'].map(k=>'shared/tennisnote-single-sheet-'+k+'.js')].sort();
const fingerprint=m=>digest(JSON.stringify(Object.fromEntries(Object.keys(m).sort().map(k=>[k,m[k]]))));
export function verify(lock,lane,baseline,out){
  assert(['dev','prod'].includes(lane)); const scope=lock.lanes[lane];
  assert.deepEqual(Object.keys(scope.assets).sort(),targets);
  assert.equal(lstatSync(baseline).isDirectory(),true);
  const before={}, after={}, files=new Map();
  function walk(dir, prefix=''){
    for(const x of readdirSync(dir,{withFileTypes:true})){
      const full=join(dir,x.name), key=prefix+x.name;
      assert(!x.isSymbolicLink() && !/[\\\x00-\x1f]/.test(x.name),'unsafe entry');
      if(x.isDirectory()){walk(full,key+'/'); continue;}
      assert(x.isFile()); let bytes=readFileSync(full); before[key]=digest(bytes);
      if(Object.hasOwn(scope.assets,key)){
        const spec=scope.assets[key]; assert.equal(before[key],spec.before,'previous static asset changed');
        const lines=bytes.toString('utf8').match(/[^\n]*\n|[^\n]+$/g)??[];
        assert(Buffer.from(lines.join('')).equals(bytes));let pos=0;const result=[];
        for(const [start,removed,inserted] of spec.edits){
          assert(Number.isSafeInteger(start)&&Number.isSafeInteger(removed)&&start>=pos&&removed>=0&&start+removed<=lines.length&&typeof inserted==='string');
          result.push(lines.slice(pos,start).join(''),inserted);pos=start+removed;
        }
        bytes=Buffer.from(result.join('')+lines.slice(pos).join(''));
        assert.equal(digest(bytes),spec.after,'candidate static asset mismatch');
      }
      after[key]=digest(bytes);if(out)files.set(key,bytes);
    }
  }
  walk(baseline);
  assert.equal(Object.keys(before).length,scope.baselineAssetCount);
  assert.equal(fingerprint(before),scope.baseTree);
  assert.deepEqual(Object.keys(after).filter(k=>after[k]!==before[k]).sort(),targets);
  assert.equal(fingerprint(after),scope.candidateTree);
  if(out){
    mkdirSync(out,{recursive:false});
    for(const [name,b] of files){const dest=join(out,name);mkdirSync(dirname(dest),{recursive:true});writeFileSync(dest,b,{flag:'wx'});}
    assert.deepEqual(hashDirectory(out),after,'output incomplete or changed');
  }
  return {lane,files:Object.keys(after).length,changed:targets.length,preserved:scope.untouched,tree:scope.candidateTree,before,after};
}
export function hashDirectory(dir){
  assert(lstatSync(dir).isDirectory());const files={};
  function visit(d,p=''){for(const x of readdirSync(d,{withFileTypes:true})){
    const key=p+x.name, f=join(d,x.name);assert(!x.isSymbolicLink());
    if(x.isDirectory())visit(f,key+'/');else{assert(x.isFile());files[key]=digest(readFileSync(f));}
  }}visit(dir);return files;
}

export function route(name){
  assert(/^[a-zA-Z0-9_.\/-]+$/.test(name)&&name.split('/').every(x=>x&&x!=='.'&&x!=='..'));
  return '/'+(name.endsWith('/index.html')||name==='index.html'?name.slice(0,-10):name.replace(/\.html$/,''));
}
export async function restoreDev(lock,out,read){
  const routes=lock.devRoutes;assert.equal(Object.keys(routes).length,173);
  const hashes=Object.fromEntries(Object.entries(routes).map(([k,v])=>[k,v.sha256]));
  assert.equal(fingerprint(hashes),lock.lanes.dev.baseTree);
  mkdirSync(out,{recursive:false});
  const entries=Object.entries(routes);let cursor=0;
  await Promise.all(Array.from({length:4},async()=>{while(cursor<entries.length){
    const [k,v]=entries[cursor++], urlPath=route(k);
    const git=k.startsWith('tennis-note-member-app/')||['_worker.js','_headers','_redirects'].includes(k);
    assert.equal(git,Object.hasOwn(v,'publicGitBlob'));
    const bytes=await read(k,v,urlPath);
    assert.equal(bytes.length,v.size);assert.equal(digest(bytes),v.sha256,'sealed DEV baseline '+k);
    const f=join(out,k);mkdirSync(dirname(f),{recursive:true});writeFileSync(f,bytes,{flag:'wx'});
  }}));
  assert.deepEqual(hashDirectory(out),hashes);
}
