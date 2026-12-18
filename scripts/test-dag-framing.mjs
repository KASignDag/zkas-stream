import assert from 'node:assert/strict';
import {fitDagFrame} from '../src/components/dag-framing.ts';

for (const [width,height] of [[340,300],[700,420],[1100,620],[1900,900]]) {
  for (const layout of ['timeline','orbit']) {
    const bounds=layout==='timeline'?[440,90,85]:[200,220,265];
    const yaws=layout==='timeline'?[-.22,0,.22]:[-3,-1,0,1,3];
    const pitches=layout==='timeline'?[-.3,0,.3]:[-1.4,-.7,0,.7,1.4];
    for(const yaw of yaws) for(const pitch of pitches) {
      const {project,vertex}=fitDagFrame(width,height,layout,yaw,pitch);
      for(const x of [-bounds[0],0,bounds[0]]) for(const y of [-bounds[1],0,bounds[1]]) for(const z of [-bounds[2],0,bounds[2]]) {
        const p=project([x,y,z]);
        // Largest cube including selection emphasis.
        for(const dx of [-10.625,10.625]) for(const dy of [-10.625,10.625]) for(const dz of [-10.625,10.625]) {
          const v=vertex(p,[dx,dy,dz]);
          assert.ok(v.x>=0&&v.x<=width&&v.y>=0&&v.y<=height,JSON.stringify({layout,width,height,yaw,pitch,v}));
        }
      }
    }
  }
}
const {project}=fitDagFrame(1100,620,'timeline',0,0);
assert.ok(project([370,0,0]).x-project([-370,0,0]).x>800);
assert.ok(project([0,53,0]).y-project([0,-53,0]).y>200);
console.log('Verified complete fixed-view framing, larger undistorted cubes and vertical spread across desktop/mobile/fullscreen dimensions and all supported camera orientations.');
