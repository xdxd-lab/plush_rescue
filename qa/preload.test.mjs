// index.html must preload exactly the modules main.js reaches: a missing entry brings back the
// request waterfall, an extra one downloads a file the game never runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const read=file=>fs.readFileSync(path.join(root,file),'utf8');

test('modulepreload links match the module graph',()=>{
  const graph=new Set();
  (function visit(file){
    if(graph.has(file)) return;
    graph.add(file);
    for(const [,to] of read(file).matchAll(/(?:^|[;\n}])\s*(?:import|export)\s*(?:[^'"();]*?from\s*)?['"](\.[^'"]+)['"]/g))
      visit(path.posix.normalize(path.posix.join(path.posix.dirname(file),to)));
  })('main.js');
  assert.ok(graph.size>30&&graph.has('vendor/three.core.js'));
  const links=[...read('index.html').matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map(m=>m[1]);
  assert.equal(new Set(links).size,links.length,'no duplicates');
  assert.deepEqual([...links].sort(),[...graph].sort());
});
