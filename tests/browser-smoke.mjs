/* Optional fixture-only browser checks.
 * Run a static server on :8080, install playwright and @sparticuz/chromium in
 * a temporary directory, then set BROWSER_TOOLS_PATH to that directory.
 * All upstream reports/code and notification responses are local test fixtures.
 */
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {parseBloxdschem} from '../tools/m2b/js/bloxd.js';
const deps=process.env.BROWSER_TOOLS_PATH;
const resolve=createRequire(deps?`${deps}/package.json`:import.meta.url);
const pwModule=await import(pathToFileURL(resolve.resolve('playwright')).href);
const playwright=(pwModule.default||pwModule).chromium;
const {default:chromium}=await import(pathToFileURL(resolve.resolve('@sparticuz/chromium')).href);
const browser=await playwright.launch({headless:true,executablePath:await chromium.executablePath(),args:chromium.args.filter(a=>!a.includes('disable-web-security'))});
const root=process.env.TEST_BASE_URL||'http://localhost:8080';
let passed=0;const errors=[];
const ok=(name,value)=>{assert.ok(value,name);passed++;console.log('✓ '+name);};
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}});
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/build-monitor',r=>r.fulfill({status:503,contentType:'application/json',body:'{"status":"not-configured"}'}));
 await page.route('https://api.github.com/**',r=>{
  const path=new URL(r.request().url()).pathname;
  const raw=r.request().headers().accept?.includes('raw');
  let data=path.endsWith('/commits/main')?{sha:'a'.repeat(40)}:path.endsWith('CHANGES.md')?'Fixture build report':raw?'// Educational fixture only\nconst fixture = 42;\nconsole.log(fixture);':[{type:'file',name:'main.js',size:70,path:'bundles/bloxd.io/main.js'},{type:'file',name:'main.css',size:16,path:'bundles/bloxd.io/main.css'}];
  return r.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*'},contentType:typeof data==='string'?'text/plain':'application/json',body:typeof data==='string'?data:JSON.stringify(data)});
 });
 await page.goto(root+'/tools/img2schem/');
 let chooserCount=0;page.on('filechooser',()=>chooserCount++);
 await page.locator('#drop').click();await page.waitForTimeout(150);
 ok('image picker opens exactly once',chooserCount===1);
 // Invalid files must surface an error even before the workspace opens.
 await page.locator('#file').setInputFiles({name:'bad.txt',mimeType:'text/plain',buffer:Buffer.from('not an image')});
 ok('invalid upload error is visible',await page.locator('#status').isVisible()&&(await page.locator('#status').textContent()).includes('Choose a PNG'));
 const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=64;c.height=32;const ctx=c.getContext('2d');ctx.fillStyle='#e73535';ctx.fillRect(0,0,32,32);ctx.fillStyle='#26a8cf';ctx.fillRect(32,0,32,32);ctx.clearRect(0,0,2,2);return c.toDataURL().split(',')[1];});
 await page.locator('#file').setInputFiles({name:'fixture.png',mimeType:'',buffer:Buffer.from(png,'base64')});
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('distinct block'));
 ok('image with empty MIME type converts',await page.locator('#export').isEnabled());
 await page.locator('#dither').check();await page.waitForFunction(()=>!document.querySelector('#export').disabled);
 const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#export').click()]);
 const parsed=parseBloxdschem(new Uint8Array(await readFile(await download.path())));
 ok('image export is a readable schematic',parsed.name==='fixture'&&parsed.chunks.length===8);
 ok('image export preserves dimensions',JSON.stringify(parsed.size)==='[128,1,64]');
 ok('image preview matches exported size',await page.locator('#result').evaluate(c=>c.width===128&&c.height===64));
 ok('image export contains painted blocks',parsed.chunks.some(c=>c.blocks.some(b=>b!==0)));
 for(const tool of ['','tools/coords/','tools/stack/','tools/painter/','tools/blocks/','tools/voxel/','tools/m2b/','tools/replay/','tools/monitor/']){
  await page.goto(root+'/'+tool);await page.waitForTimeout(200);
  ok('desktop fits '+(tool||'home'),await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  ok('logos load '+(tool||'home'),await page.locator('img').evaluateAll(imgs=>imgs.every(i=>i.complete&&i.naturalWidth>0)));
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(100);
  ok('mobile fits '+(tool||'home'),await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  await page.setViewportSize({width:1280,height:900});
 }
 await page.locator('#code-status').filter({hasText:'files'}).waitFor();
 const file=page.locator('#file + .select-trigger');
 await file.click();ok('file list uses site-styled listbox',await page.locator('.select-menu:not([hidden])').isVisible());
 await file.press('End');await file.press('Enter');
 ok('custom select supports keyboard',await page.locator('#file').inputValue()==='bundles/bloxd.io/main.css');
 await page.locator('#load-code').click();await page.waitForFunction(()=>document.querySelector('#source').value.includes('fixture = 42'));
 ok('frontend source loads as inert text',(await page.locator('#source').inputValue()).includes('Educational fixture'));
 await page.locator('#query').fill('fixture =');await page.locator('#find').click();
 ok('source search selects result',await page.locator('#source').evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)==='fixture ='));
 await page.locator('#line').fill('2.8');await page.locator('#jump').click();
 ok('line jump rounds safely',await page.locator('#source').evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd)==='const fixture = 42;'));
 ok('no browser exceptions',errors.length===0);
 console.log(`\n${passed} browser checks passed`);
}finally{await browser.close();}
