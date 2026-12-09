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
 ok('image preview matches exported size',await page.locator('#result').evaluate(c=>Number(c.dataset.blockWidth)===128&&Number(c.dataset.blockHeight)===64));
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
 // Homepage category filters and search are real, not decorative controls.
 await page.goto(root+'/');
 await page.locator('[data-filter="plan"]').click();
 ok('homepage category filter',await page.locator('.tool-card:visible').count()===2);
 await page.locator('[data-filter="all"]').click();await page.locator('#tool-search').fill('replay');
 ok('homepage tool search',await page.locator('.tool-card:visible').count()===1);
 await page.locator('#tool-search').fill('no-matching-fixture');
 ok('homepage empty search state',await page.locator('#no-tools').isVisible());
 // Stub only the decoder boundary; exercise the real replay UI, reconstruction and exporters.
 const replayFixture=JSON.parse(await readFile(new URL('./fixtures/replay-ui.json',import.meta.url),'utf8'));
 await page.route('**/tools/replay/decoder.js',r=>r.fulfill({contentType:'application/javascript',body:`window.ReplayDecoder={decodeReplay:async bytes=>{if(bytes[0]===0)throw new Error('Invalid fixture replay');const r=${JSON.stringify(replayFixture)};r.initialChunks[0].rle=new Uint8Array(r.initialChunks[0].rle);return r;}};`}));
 await page.goto(root+'/tools/replay/');
 await page.locator('#file').setInputFiles({name:'fixture.bloxdreplay',mimeType:'application/octet-stream',buffer:Buffer.from([1])});
 await page.waitForFunction(()=>document.querySelector('#loadState').dataset.state==='ready');
 ok('replay summary reflects loaded data',await page.locator('#metricChunks').textContent()==='1'&&await page.locator('#metricPlayers').textContent()==='1');
 ok('replay map shows real chunk bounds',await page.locator('#mapBounds').textContent()==='1 × 1 chunk footprint'&&!await page.locator('#mapEmpty').isVisible());
 const [replayDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#btnSchem').click()]);
 ok('replay terrain export preserved',replayDownload.suggestedFilename()==='fixture_schematics.zip');
 await page.locator('#tab-video').click();
 await page.waitForFunction(()=>!document.querySelector('#videoExport').disabled);
 ok('replay video preview prepares terrain',await page.locator('#videoStatus').textContent().then(t=>t.includes('surface tiles')));
 await page.evaluate(()=>{for(const [id,value] of [['videoDuration','4'],['videoResolution','640']]){const el=document.getElementById(id);el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));}});
 await page.locator('#videoExport').click();
 await page.waitForFunction(()=>{const el=document.querySelector('#videoDownload');return el&&!el.hidden;},null,{timeout:60000});
 ok('replay video records to a file',/Video ready/.test(await page.locator('#videoStatus').textContent()));
 const [videoDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#videoDownload').click()]);
 ok('replay video export downloads MP4 or WebM',/replay-terrain-flyover\.(mp4|webm)$/.test(videoDownload.suggestedFilename()));
 await page.locator('#tab-players').click();
 ok('replay section navigation',await page.locator('#panel-players').isVisible()&&await page.locator('#viewTitle').textContent()==='Player records');
 await page.locator('#searchRecords').fill('Fixture player');
 ok('replay record search finds player',await page.locator('#searchCount').textContent()==='1 / 1 records');
 await page.locator('#searchRecords').fill('missing player');
 ok('replay record search filters player',await page.locator('#searchCount').textContent()==='0 / 1 records'&&!await page.locator('#playersTable tbody tr.clickable').isVisible());
 await page.locator('#searchRecords').fill('');
 await page.locator('#playersTable tbody tr.clickable').click();
 ok('replay player details expand',await page.locator('#pdetails-0').isVisible());
 await page.locator('#tab-players').focus();await page.keyboard.press('End');
 ok('replay tab keyboard navigation',await page.locator('#panel-json').isVisible());
 const [jsonDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#btnJson').click()]);
 ok('replay JSON export preserved',JSON.parse(await readFile(await jsonDownload.path(),'utf8')).meta.gameNameWithVariation==='Fixture world');
 await page.locator('#file').setInputFiles({name:'broken.bloxdreplay',mimeType:'application/octet-stream',buffer:Buffer.from([0])});
 await page.waitForFunction(()=>document.querySelector('#loadState').dataset.state==='error');
 ok('replay failure clears stale data',await page.locator('#metricChunks').textContent()==='—'&&await page.locator('#btnJson').isDisabled()&&await page.locator('#btnSchem').isDisabled());
 await page.goto(root+'/tools/blocks/');
 await page.waitForSelector('.swatch[style*="background-image"]');
 ok('block explorer uses texture swatches',await page.locator('.swatch[style*="background-image"]').count()>0);
 await page.goto(root+'/tools/painter/');
 await page.waitForFunction(()=>[...document.querySelectorAll('#pal .sw')].some(e=>e.style.backgroundImage.includes('.png')));
 ok('painter palette uses real block textures',await page.locator('#pal .sw[style*="background-image"]').count()>0);
 await page.goto(root+'/tools/voxel/');
 await page.waitForFunction(()=>!!document.querySelector('#block option[data-texture]'));
 await page.waitForSelector('.texture-chip');
 ok('voxel block selector has texture chips',await page.locator('.texture-chip').count()>0);
 const textureHealth=await page.evaluate(async()=>{const {BLOCK_TEXTURES}=await import('/assets/texture-manifest.js');const {textureUrl}=await import('/assets/textures.js');const urls=[...new Set(Object.keys(BLOCK_TEXTURES).flatMap(id=>[textureUrl(id),textureUrl(id,'side')]))];const results=await Promise.all(urls.map(url=>new Promise(resolve=>{const i=new Image();i.onload=()=>resolve(i.naturalWidth>0);i.onerror=()=>resolve(false);i.src=url;})));return results.every(Boolean);});
 ok('every mapped texture decodes in browser',textureHealth);
 ok('no browser exceptions',errors.length===0);
 console.log(`\n${passed} browser checks passed`);
}finally{await browser.close();}
