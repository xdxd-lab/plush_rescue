import test from 'node:test';
import assert from 'node:assert/strict';
import {latestLaunch} from './chrome-launch.mjs';

test('Chrome supervisors follow a fresh profile without reusing a stale or partial PID',()=>{
 const first='loopback origin http://127.0.0.1:9000\nprofile /tmp/one\nchrome pid 1234\n';
 assert.deepEqual(latestLaunch(first),{profile:'/tmp/one',pid:1234});
 const retry=first+'retrying startup\nprofile /tmp/two\nchrome pid 56';
 assert.deepEqual(latestLaunch(retry),{profile:'/tmp/two',pid:0});
 assert.deepEqual(latestLaunch(retry+'78\ndevtools port 4000\n'),{profile:'/tmp/two',pid:5678});
});
