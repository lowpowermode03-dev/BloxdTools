// A single private JSON blob, not a database. Conditional writes coordinate visitors.
import {get,put,BlobPreconditionFailedError} from '@vercel/blob';
const path='bloxdtools/monitor-state.json';
const options={access:'private',addRandomSuffix:false,contentType:'application/json',cacheControlMaxAge:60};
export const blobStore={
 async claim(){
  const result=await get(path,{access:'private',useCache:false});
  const state=result?await new Response(result.stream).json():{hash:null,checkedAt:0};
  if(Date.now()-state.checkedAt<300000)return null;
  try{
   const write=await put(path,JSON.stringify({...state,checkedAt:Date.now()}),{...options,...(result?{ifMatch:result.blob.etag}:{allowOverwrite:false})});
   return {hash:state.hash,etag:write.etag};
  }catch(e){
   // Another visitor won the race. Other storage errors must be reported.
   if(e instanceof BlobPreconditionFailedError || e.constructor.name==='BlobAlreadyExistsError')return null;
   throw e;
  }
 },
 async finish(lease,hash){await put(path,JSON.stringify({hash,checkedAt:Date.now()}),{...options,ifMatch:lease.etag});}
};
