// One topmost occupied chunk for each recorded X/Z column.
export function footprint(chunks){
 const columns=new Map();let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
 for(const {x,y,z} of chunks){
  const key=`${x},${z}`,old=columns.get(key);
  if(!old||y>old.y)columns.set(key,{x,y,z});
  minX=Math.min(minX,x);maxX=Math.max(maxX,x);minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z);
 }
 return columns.size?{columns:[...columns.values()],minX,maxX,minZ,maxZ}:null;
}
