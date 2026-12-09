/* Sparse, bounded voxel model. Coordinates are local to a 32³ build. */
export const SIZE = 32;
export class World {
  constructor() { this.cells = new Map(); this.undoStack = []; this.redoStack = []; }
  key(x,y,z) { return `${x},${y},${z}`; }
  get(x,y,z) { return this.cells.get(this.key(x,y,z)) || 0; }
  set(x,y,z,id) {
    if (![x,y,z,id].every(Number.isInteger) || x<0 || y<0 || z<0 || x>=SIZE || y>=SIZE || z>=SIZE || id<0 || id>65535) return false;
    const before=this.get(x,y,z); if(before===id) return false;
    const key=this.key(x,y,z);
    this.apply(key,id); this.undoStack.push({key,before,after:id}); this.redoStack=[]; return true;
  }
  apply(key,id) { if(id) this.cells.set(key,id); else this.cells.delete(key); }
  undo() { const c=this.undoStack.pop(); if(!c)return false; this.apply(c.key,c.before); this.redoStack.push(c); return true; }
  redo() { const c=this.redoStack.pop(); if(!c)return false; this.apply(c.key,c.after); this.undoStack.push(c); return true; }
  schematic(name='voxel-build') {
    const blocks=new Uint32Array(32768); let size=[1,1,1];
    for(const [key,id] of this.cells) {
      const [x,y,z]=key.split(',').map(Number); blocks[x*1024+y*32+z]=id;
      size=size.map((v,i)=>Math.max(v,[x,y,z][i]+1));
    }
    return {name,size,chunks:[{pos:[0,0,0],blocks}]};
  }
}
