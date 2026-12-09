// Bound both axes to avoid unbounded canvases/chunk allocations on tall images.
export function targetSize(width,height,wanted=128){
 if(![width,height,wanted].every(n=>Number.isFinite(n)&&n>0))throw new Error('Invalid image dimensions.');
 const scale=Math.min(Math.min(448,wanted)/width,448/height);
 return {w:Math.max(1,Math.round(width*scale)),h:Math.max(1,Math.round(height*scale))};
}
