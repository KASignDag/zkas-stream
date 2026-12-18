// Fit the entire visible timeline to the stage, keeping cube size independent
// of the horizontal and vertical spacing of block centers.
export type Vec = [number, number, number];
export type Layout = 'timeline' | 'orbit';
export type Point = { x:number; y:number; z:number; scale:number };
export const clamp = (n:number,min:number,max:number) => Math.max(min,Math.min(max,n));

export function fitDagFrame(width:number,height:number,layout:Layout,yaw:number,pitch:number) {
  const cy=Math.cos(yaw), sy=Math.sin(yaw), cp=Math.cos(pitch), sp=Math.sin(pitch);
  const rotate=(v:Vec):Vec=>{
    const x=v[0]*cy+v[2]*sy,z=-v[0]*sy+v[2]*cy;
    return [x,v[1]*cp-z*sp,v[1]*sp+z*cp];
  };
  // Include entry/exit motion in the fixed bounds, not just settled blocks.
  const bounds=layout==='timeline'?[440,90,85]:[200,220,265];
  const extentX=Math.abs(cy)*bounds[0]+Math.abs(sy)*bounds[2];
  const extentY=Math.abs(cp)*bounds[1]+Math.abs(sp)*(Math.abs(sy)*bounds[0]+Math.abs(cy)*bounds[2]);
  const cubeScale=Math.min(width/830,height/390)*1.20;
  const padding=Math.max(20,cubeScale*27);
  const top=(width<460?84:58)+padding, bottom=38+padding;
  const centerY=(top+height-bottom)/2;
  const sx=Math.max(1,width/2-padding-12)/Math.max(1,extentX);
  const syFit=Math.max(1,(height-top-bottom)/2)/Math.max(1,extentY);
  const project=(v:Vec):Point=>{
    const [x,y,z]=rotate(v);
    // A small depth cue without perspective zoom; the fixed center bounds
    // always include the oldest and newest observed blocks.
    const scale=cubeScale*clamp(1+z/1600,.85,1.15);
    return {x:width/2+x*sx,y:centerY+y*syFit,z,scale};
  };
  const vertex=(center:Point,offset:Vec):Point=>{
    const [x,y,z]=rotate(offset);
    return {x:center.x+x*center.scale,y:center.y+y*center.scale,z:center.z+z,scale:center.scale};
  };
  return {project,vertex};
}
