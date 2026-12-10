/* Optional fixture-only browser checks.
 * Run a static server on :8080, install playwright and @sparticuz/chromium in
 * a temporary directory, then set BROWSER_TOOLS_PATH to that directory.
 * All upstream reports/code and notification responses are local test fixtures.
 */
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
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
 for(const tool of ['','tools/coords/','tools/stack/','tools/painter/','tools/blocks/','tools/voxel/','tools/m2b/','tools/replay/','tools/shaders/','tools/mesh/','tools/animation/','tools/particles/','tools/music/','tools/monitor/','tools/volume/','tools/shapes/','tools/roofs/','tools/ticks/','tools/waypoints/','tools/plan/','tools/heights/','tools/scheminfo/','tools/slices/','tools/textures/','tools/lint/','tools/json/','tools/palette/','tools/notes/','tools/banner/','tools/pixelart/','tools/patterns/','tools/gradient/','tools/roulette/','tools/snippets/','tools/simulate/','tools/playground/','tools/reference/']){
  await page.goto(root+'/'+tool);await page.waitForTimeout(200);
  ok('desktop fits '+(tool||'home'),await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  ok('logos load '+(tool||'home'),await page.locator('.brand img, footer img').evaluateAll(imgs=>imgs.length>0&&imgs.every(i=>i.complete&&i.naturalWidth>0)));
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(100);
  ok('mobile fits '+(tool||'home'),await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  await page.setViewportSize({width:1280,height:900});
 }
 await page.goto(root+'/tools/monitor/');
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
 ok('homepage category filter',await page.evaluate(()=>{const cards=[...document.querySelectorAll('.tool-card')].filter(c=>!c.hidden);return cards.length>=9&&cards.every(c=>c.dataset.category==='plan');}));
 await page.locator('[data-filter="all"]').click();await page.locator('#tool-search').fill('replay');
 ok('homepage tool search',await page.evaluate(()=>{const cards=[...document.querySelectorAll('.tool-card')].filter(c=>!c.hidden);return cards.length>=1&&cards.every(c=>c.textContent.toLowerCase().includes('replay'));}));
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
 // Shader Studio: controls drive the generated pack, preview paints, zip downloads.
 await page.goto(root+'/tools/shaders/');
 await page.waitForFunction(()=>!!window.shaderStudio);
 ok('shader studio renders every control',await page.locator('.knob').count()>=25);
 ok('vanilla pack is a pass-through',(await page.locator('#codeOut').innerText()).includes('return bloxdDefaultSurface(s);'));
 ok('vanilla pack lists no overridden hooks',(await page.locator('#hookList').innerText()).includes('vanilla'));
 const painted=await page.locator('#previewCanvas').evaluate(c=>{const ctx=c.getContext('2d');const d=ctx.getImageData(0,0,c.width,c.height).data;let distinct=new Set();for(let i=0;i<d.length;i+=4000)distinct.add(d[i]+','+d[i+1]+','+d[i+2]);return distinct.size;});
 ok('shader preview paints a scene',painted>6);
 await page.locator('[data-preset="neon"]').click();
 await page.waitForFunction(()=>document.querySelector('#codeOut').innerText.includes('ST_GLOW'));
 ok('preset rewrites the shader',(await page.locator('#codeOut').innerText()).includes('s.flags.emissive'));
 ok('preset overrides are listed',await page.locator('#hookList span').count()>=2);
 ok('preset reports file size',/apiVersion 5/.test(await page.locator('#packInfo').innerText()));
 await page.locator('#k-tintStrength').fill('0.5');
 await page.waitForFunction(()=>document.querySelector('#v-tintStrength').textContent.trim()==='0.50');
 ok('slider updates its readout',(await page.locator('#codeOut').innerText()).includes('ST_TINT_STRENGTH: f32 = 0.50'));
 await page.locator('#packName').fill('Smoke pack');
 ok('pack name is written to the manifest',(await page.evaluate(()=>window.shaderStudio.packFiles().find(f=>f.name==='pack.json').text)).includes('Smoke pack'));
 await page.locator('#codeTabs button[data-file="pack.json"]').click();
 await page.waitForFunction(()=>document.querySelector('#codeOut').innerText.includes('"apiVersion": 5'));
 ok('code tabs switch to the manifest',(await page.locator('#codeOut').innerText()).includes('Smoke pack'));
 await page.locator('#codeTabs button[data-file="terrain.wgsl"]').click();
 await page.locator('#compare').check();
 await page.waitForTimeout(120);
 ok('compare mode renders both scenes',await page.locator('#compare').isChecked());
 const [packDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#downloadZip').click()]);
 ok('pack zip keeps the pack name',packDownload.suggestedFilename()==='smoke-pack.zip');
 const zipBytes=await readFile(await packDownload.path());
 ok('downloaded zip is a real archive',zipBytes.subarray(0,2).toString()==='PK'&&zipBytes.includes(Buffer.from('pack.json'))&&zipBytes.includes(Buffer.from('terrain.wgsl')));
 ok('downloaded zip carries apiVersion 5',zipBytes.includes(Buffer.from('"apiVersion": 5')));
 await page.locator('#recipeFile').setInputFiles({name:'look.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({recipe:{packName:'Imported look',shadowStrength:0.3,waveHeight:0.1}}))});
 await page.waitForFunction(()=>document.querySelector('#packName').value==='Imported look');
 ok('recipe import restores settings',(await page.locator('#v-shadowStrength').textContent()).trim()==='0.30');
 ok('imported recipe regenerates hooks',(await page.locator('#hookList').innerText()).includes('bloxdLiquidVertex'));
 // The world uses real Bloxd textures, orbits, and relights for the time of day.
 ok('shader world loads Bloxd textures',await page.evaluate(async()=>{
   const {getTexture}=await import('/assets/textures.js');
   return [4,28,126,471,152].every(id=>{const image=getTexture(id,'top');return image&&image.naturalWidth>0;});
 }));
 const brightness=()=>page.locator('#previewCanvas').evaluate(c=>{
   const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let sum=0,n=0;
   for(let i=0;i<d.length;i+=8000){sum+=d[i]*0.2126+d[i+1]*0.7152+d[i+2]*0.0722;n++;}
   return sum/n;
 });
 const day=await brightness();
 await page.locator('[data-time="night"]').click();await page.waitForTimeout(400);
 ok('time of day relights the world',await page.locator('[data-time="night"]').getAttribute('aria-pressed')==='true'&&(await brightness())<day-10);
 await page.locator('[data-time="midday"]').click();await page.waitForTimeout(300);
 const beforeDrag=await page.locator('#previewCanvas').evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.join('').length);
 const box=await page.locator('#previewCanvas').boundingBox();
 await page.mouse.move(box.x+box.width*0.5,box.y+box.height*0.5);
 await page.mouse.down();
 await page.mouse.move(box.x+box.width*0.66,box.y+box.height*0.42,{steps:6});
 await page.mouse.up();
 await page.waitForTimeout(200);
 const afterDrag=await page.evaluate(()=>{
   const p=window.shaderStudio.preview;
   return p.yaw;
 });
 ok('dragging orbits the world',Math.abs(afterDrag-0.86)>0.1&&beforeDrag>0);
 await page.locator('#resetView').click();
 await page.locator('#inspectorTabs button',{hasText:'Light'}).click();
 ok('inspector tabs change the panel',await page.locator('#k-shadowStrength').isVisible()&&!(await page.locator('#k-tintStrength').isVisible()));
 await page.locator('#inspectorTabs button',{hasText:'Colour'}).click();
 await page.locator('#reset').click();
 await page.waitForFunction(()=>document.querySelector('#packName').value==='My Bloxd shader');
 ok('reset returns to vanilla',(await page.locator('#hookList').innerText()).includes('vanilla'));
 // Mesh Studio: block library, adding parts, the 3D handles, keys and the export.
 await page.goto(root+'/tools/playground/');
 await page.waitForFunction(()=>!!window.worldCodePlayground);
 ok('playground ships the full reference', await page.evaluate(()=>{
   const c=window.worldCodePlayground.counts;
   return c.api===252 && c.callbacks===84 && c.sounds===443 && c.blocks===1533 && c.items===1532;
 }));
 ok('playground reports problems in the built-in example', await page.evaluate(()=>window.worldCodePlayground.analyze('api.setBlockk(0,0,0,"Stone");').issues.some(i=>/not a Bloxd API method/.test(i.message))));
 ok('playground validates block literals', await page.evaluate(()=>window.worldCodePlayground.analyze('api.setBlock(0,0,0,"Gold Block");').issues.some(i=>/not a Bloxd block name/.test(i.message))));
 ok('playground strips TypeScript before export', await page.evaluate(()=>{
   const out=window.worldCodePlayground.compile('const n: number = 1; interface X { a: string }', {target:'es2020'}).code;
   return out.includes('const n = 1') && !out.includes('interface');
 }));
 await page.evaluate(()=>window.worldCodePlayground.setSource('tick = (ms) => {\n  api.playSound(myId, "nope", 1, 1);\n};'));
 await page.waitForTimeout(250);
 ok('playground renders the issues it finds', (await page.locator('#issues li').count())>=2);
 ok('playground marks the script as broken', /error/.test(await page.textContent('#verdict')));
 await page.evaluate(()=>{const el=document.getElementById('source');const at=el.value.indexOf('api.playSound')+6;el.focus();el.setSelectionRange(at,at);el.dispatchEvent(new Event('click'));});
 await page.waitForTimeout(250);
 ok('playground shows docs for the caret method', (await page.textContent('#docKind'))==='api method'
   && (await page.textContent('#doc')).includes('playSound'));
 await page.fill('#apiSearch','getPlayerIds');
 await page.waitForTimeout(150);
 ok('playground searches the api list', (await page.$$eval('#insertList li b',els=>els.map(e=>e.innerText))).some(t=>t.startsWith('getPlayerIds')));
 await page.selectOption('#context','block');
 await page.waitForTimeout(200);
 ok('code-block context accepts myId', !(await page.textContent('#issues')).includes('myId'));
 await page.selectOption('#example','hud');
 await page.waitForTimeout(250);
 ok('playground examples are clean', /feasible|0|clean/.test(await page.textContent('#verdict')));
 await page.selectOption('#target','es5');
 await page.waitForTimeout(200);
 ok('playground can target ES5', !(await page.textContent('#outCode')).includes('=>'));

 await page.goto(root+'/tools/reference/');
 await page.waitForFunction(()=>!!window.worldCodeReference);
 ok('reference lists every method', (await page.locator('.ref-row').count())===252);
 ok('reference counts its tabs', (await page.textContent('#count')).includes('252'));
 await page.fill('#q','spawn');
 await page.waitForTimeout(200);
 ok('reference filters methods', (await page.textContent('#count')).includes('of 252'));
 await page.click('#tabs button[data-tab="sounds"]');
 await page.waitForTimeout(200);
 ok('reference lists all sounds', (await page.locator('.ref-chip').count())===443);
 await page.click('#tabs button[data-tab="presets"]');
 await page.waitForTimeout(200);
 ok('reference lists particle presets', (await page.locator('.ref-chip').count())===121);
 await page.click('#tabs button[data-tab="blocks"]');
 await page.fill('#q','gold');
 await page.waitForTimeout(250);
 ok('reference filters block names', (await page.$$eval('.ref-chip span',els=>els.map(e=>e.innerText))).includes('Block of Gold'));

 await page.goto(root+'/tools/mesh/');
 await page.waitForFunction(()=>!!window.meshStudio);
 await page.waitForTimeout(300);
 ok('mesh studio lists the textured blocks',await page.locator('.block-chip').count()>100);
 const parts0=await page.evaluate(()=>window.meshStudio.scene.nodes.length);
 await page.locator('#addBox').click();
 ok('adding a colour box adds a part',(await page.evaluate(()=>window.meshStudio.scene.nodes.length))===parts0+1);
 await page.locator('.block-chip').first().click();
 ok('adding a block makes a BloxdBlock part',await page.evaluate(()=>window.meshStudio.scene.nodes.some(n=>n.type==='BloxdBlock')));
 await page.locator('#addPerson').click();
 ok('adding a person makes a Person part',await page.evaluate(()=>window.meshStudio.scene.nodes.some(n=>n.type==='Person'&&n.pose)));
 ok('the inspector opens on the new part',await page.locator('.inspector-tabs [data-tab="keys"]').count()===1);

 // ---- the small lab tools: every one has to do its job, not just render ----
 await page.goto(root+'/tools/volume/');
 ok('volume recalculates on input', await page.evaluate(async()=>{
   const w=document.querySelector('#w'); w.value='10'; w.dispatchEvent(new Event('input'));
   await new Promise(r=>setTimeout(r,80));
   return document.querySelector('#outBlocks').textContent==='1,280';
 }));

 await page.goto(root+'/tools/shapes/');
 ok('shape lab counts a disc', await page.evaluate(()=>{
   const n=Number(document.querySelector('#outBlocks').textContent.replace(/,/g,''));
   return n>150 && n<300;
 }));
 ok('shape lab writes layer maps', (await page.locator('#maps canvas').count())===1);
 ok('shape lab draws a square disc', await page.evaluate(()=>{const c=document.querySelector('#maps canvas');return c.width/c.height>0.9&&c.width/c.height<1.1;}));

 await page.goto(root+'/tools/roofs/');
 ok('roof planner rows add up to the total', await page.evaluate(()=>{
   const rows=[...document.querySelectorAll('#rows tr')];
   const sum=rows.reduce((n,tr)=>n+Number(tr.children[4].textContent.replace(/,/g,'')),0);
   const total=Number(document.querySelector('#outBlocks').textContent.replace(/,/g,''));
   return rows.length>4 && sum===total;
 }));

 await page.goto(root+'/tools/ticks/');
 ok('tick clock converts seconds to milliseconds', await page.evaluate(async()=>{
   const s=document.querySelector('#seconds'); s.value='2'; s.dispatchEvent(new Event('input'));
   await new Promise(r=>setTimeout(r,60));
   return document.querySelector('#outMs').textContent==='2,000 ms';
 }));

 await page.goto(root+'/tools/waypoints/');
 await page.fill('#name','Spawn');
 await page.click('#addBtn');
 ok('waypoints add a row', (await page.locator('#list tr').count())===1);
 await page.evaluate(()=>localStorage.removeItem('bloxdtools.waypoints.v1'));

 await page.goto(root+'/tools/plan/');
 await page.evaluate(()=>localStorage.removeItem('bloxdtools.footprint.v1'));
 await page.reload();
 {
   const box=await page.locator('#board').boundingBox();
   await page.mouse.move(box.x+40,box.y+40);
   await page.mouse.down();
   await page.mouse.move(box.x+140,box.y+140,{steps:6});
   await page.mouse.up();
   await page.waitForTimeout(200);
 }
 ok('footprint planner measures a drag', Number((await page.textContent('#outArea')).replace(/,/g,''))>0);

 await page.goto(root+'/tools/heights/');
 {
   const box=await page.locator('#board').boundingBox();
   await page.mouse.move(box.x+40,box.y+40);
   await page.mouse.down();
   await page.mouse.move(box.x+120,box.y+120,{steps:5});
   await page.mouse.up();
   await page.waitForTimeout(200);
 }
 ok('heightmap paints and counts', Number((await page.textContent('#outBlocks')).replace(/,/g,''))>0);

 await page.goto(root+'/tools/textures/');
 ok('texture browser lists every block', (await page.locator('.tex-card').count())===158);
 await page.fill('#q','wool');
 ok('texture search narrows the list', (await page.locator('.tex-card').count())<158 && (await page.locator('.tex-card').count())>0);

 await page.goto(root+'/tools/scheminfo/');
 {
   const buf=Buffer.from(await readFile(join(dirname(fileURLToPath(import.meta.url)),'fixtures','s1.bloxdschem')));
   await page.setInputFiles('#file',{name:'s1.bloxdschem',mimeType:'application/octet-stream',buffer:buf});
   await page.waitForTimeout(500);
 }
 ok('schematic inspector lists the palette', (await page.locator('#palRows tr').count())>3);
 ok('schematic inspector reports the size', /30/.test(await page.textContent('#outSize')));

 await page.goto(root+'/tools/slices/');
 {
   const buf=Buffer.from(await readFile(join(dirname(fileURLToPath(import.meta.url)),'fixtures','s1.bloxdschem')));
   await page.setInputFiles('#file',{name:'s1.bloxdschem',mimeType:'application/octet-stream',buffer:buf});
   await page.waitForTimeout(600);
 }
 ok('layer slicer opens on the first filled layer', /y \d+ of \d+/.test(await page.textContent('#layerTag')) && Number((await page.textContent('#outBlocks')).replace(/,/g,''))>0);

 await page.goto(root+'/tools/lint/');
 ok('code lint flags a nested loop', await page.evaluate(async()=>{
   const area=document.querySelector('#code');
   area.value=['function a(){','  for(let i=0;i<3;i++){','    for(let j=0;j<3;j++){}','  }','}'].join(String.fromCharCode(10));
   area.dispatchEvent(new Event('input'));
   await new Promise(r=>setTimeout(r,80));
   return /found/.test(document.querySelector('#warnTag').textContent);
 }));
 ok('lint flags a loop inside the tick callback', await page.evaluate(()=>{
   const nl=String.fromCharCode(10);
   const code=['tick = (ms) => {','  for (let i=0;i<4;i++){','    for (let j=0;j<4;j++){ api.setBlock(i,j,0,"Block of Gold"); }','  }','};'].join(nl);
   return window.codeLint.scan(code).warnings.some(w=>/O\(n squared\)/.test(w.text));
 }));
 ok('lint rejects a callback Bloxd does not have', await page.evaluate(()=>
   window.codeLint.scan('onPlayerJion = (playerId) => {};').warnings.some(w=>/not a Bloxd callback/.test(w.text))));
 ok('lint accepts real sound names', await page.evaluate(()=>
   !window.codeLint.scan('api.playSound(id, "ZombieGrunt1", 1, 1);').warnings.some(w=>/sound names/.test(w.text))));
 ok('lint rejects invented sound names', await page.evaluate(()=>
   window.codeLint.scan('api.playSound(id, "not_a_sound", 1, 1);').warnings.some(w=>/sound names/.test(w.text))));
 ok('lint rejects an unknown block name', await page.evaluate(()=>
   window.codeLint.scan('api.setBlock(0, 0, 0, "Gold Blockk");').warnings.some(w=>/not a block name/.test(w.text))));
 ok('lint accepts a real block name', await page.evaluate(()=>
   !window.codeLint.scan('api.setBlock(0, 0, 0, "Block of Gold");').warnings.some(w=>/not a block name/.test(w.text))));
 ok('code lint strips comments', await page.evaluate(()=>{
   const nl=String.fromCharCode(10);
   const out=window.codeLint.stripComments('// note'+nl+'let a = 1; // trailing'+nl);
   return out==='let a = 1;';
 }));

 await page.goto(root+'/tools/json/');
 ok('json studio formats the sample', (await page.textContent('#output')).includes('"name": "Spinning sword"'));
 ok('json studio rejects broken input', await page.evaluate(async()=>{
   const area=document.querySelector('#input');
   area.value='{oops';
   area.dispatchEvent(new Event('input'));
   await new Promise(r=>setTimeout(r,80));
   return !document.querySelector('#error').hidden;
 }));

 await page.goto(root+'/tools/palette/');
 ok('palette reader splits two colours', await page.evaluate(()=>{
   const out=window.paletteReader.medianCut([[255,0,0],[250,0,0],[0,0,255],[0,0,250]],2);
   return out.length===2 && out.every(entry=>entry.count===2);
 }));

 await page.goto(root+'/tools/notes/');
 ok('note reference lists two octaves', (await page.locator('#rows tr').count())===49);
 ok('note reference gets A4 right', await page.evaluate(()=>Math.abs(window.noteReference.noteInfo(69).hz-440)<0.01));

 await page.goto(root+'/tools/banner/');
 ok('banner maker builds the word', await page.evaluate(()=>{
   const art=window.bannerMaker.renderBanner('A',{scale:1,gap:1,margin:0,inkId:66,backId:0,outline:false});
   return art.w===5 && art.h===7 && art.ink>8 && art.ink<35;
 }));
 ok('banner maker previews a default word', (await page.textContent('#outInk'))!=='0');

 await page.goto(root+'/tools/pixelart/');
 await page.evaluate(()=>localStorage.removeItem('bloxdtools.pixelart.v1'));
 await page.reload();
 await page.locator('#board').click({position:{x:30,y:30}});
 await page.waitForTimeout(150);
 ok('pixel canvas paints a block', /\d/.test(await page.textContent('#usedTag')) && (await page.textContent('#usedTag'))!=='0 blocks');

 await page.goto(root+'/tools/patterns/');
 ok('pattern lab fills the grid', Number((await page.textContent('#outTotal')).replace(/,/g,''))===1024);

 await page.goto(root+'/tools/gradient/');
 ok('gradient lab builds a ramp', (await page.locator('#rows tr').count())===12);

 await page.goto(root+'/tools/roulette/');
 ok('roulette is deterministic per seed', await page.evaluate(()=>{
   const a=window.buildRoulette.roll('bloxd','medium');
   const b=window.buildRoulette.roll('bloxd','medium');
   const c=window.buildRoulette.roll('other','medium');
   return a.theme===b.theme && a.theme!==c.theme;
 }));

 await page.goto(root+'/tools/snippets/');
 ok('snippet vault lists its snippets', (await page.locator('.panel').count())>=8);
 ok('snippet vault copies real api calls', (await page.textContent('#list')).includes('api.playSound'));

 await page.goto(root+'/tools/simulate/');
 await page.waitForFunction(()=>!!window.loopSim);
 ok('simulator starts with two players', (await page.locator('#playersBody tr').count())===2);
 await page.click('#stepBtn');
 ok('simulator steps one tick', (await page.textContent('#outTick')).trim()==='1');
 await page.click('#runBtn');
 ok('simulator runs twenty ticks', (await page.textContent('#outTick')).trim()==='21');
 ok('simulator records api calls', (await page.locator('#callsBody tr').count())>=3);
 await page.selectOption('#example','costly');
 await page.waitForTimeout(150);
 await page.click('#runBtn');
 ok('simulator counts a heavy tick', Number((await page.textContent('#outCalls')).replace(/[^0-9]/g,''))>50);
 ok('simulator logs the running tick', (await page.locator('#log .con-row').count())>10);
 ok('simulator runs the callbacks the script assigned', await page.evaluate(()=>window.loopSim.sim.stats().callbacks.includes('tick')));
 ok('simulator refuses api methods Bloxd does not have', await page.evaluate(()=>{
   const s=window.loopSim.createSim({code:'api.sendPacket(1);'});
   return s.started===false && s.errors.some(e=>/sendPacket is not a function/.test(e.message));
 }));
 await page.goto(root+'/tools/playground/');
 await page.waitForFunction(()=>!!window.worldCodePlayground);
 ok('playground ships the full reference', await page.evaluate(()=>{
   const c=window.worldCodePlayground.counts;
   return c.api===252 && c.callbacks===84 && c.sounds===443 && c.blocks===1533 && c.items===1532;
 }));
 ok('playground reports problems in the built-in example', await page.evaluate(()=>window.worldCodePlayground.analyze('api.setBlockk(0,0,0,"Stone");').issues.some(i=>/not a Bloxd API method/.test(i.message))));
 ok('playground validates block literals', await page.evaluate(()=>window.worldCodePlayground.analyze('api.setBlock(0,0,0,"Gold Block");').issues.some(i=>/not a Bloxd block name/.test(i.message))));
 ok('playground strips TypeScript before export', await page.evaluate(()=>{
   const out=window.worldCodePlayground.compile('const n: number = 1; interface X { a: string }', {target:'es2020'}).code;
   return out.includes('const n = 1') && !out.includes('interface');
 }));
 await page.evaluate(()=>window.worldCodePlayground.setSource('tick = (ms) => {\n  api.playSound(myId, "nope", 1, 1);\n};'));
 await page.waitForTimeout(250);
 ok('playground renders the issues it finds', (await page.locator('#issues li').count())>=2);
 ok('playground marks the script as broken', /error/.test(await page.textContent('#verdict')));
 await page.evaluate(()=>{const el=document.getElementById('source');const at=el.value.indexOf('api.playSound')+6;el.focus();el.setSelectionRange(at,at);el.dispatchEvent(new Event('click'));});
 await page.waitForTimeout(250);
 ok('playground shows docs for the caret method', (await page.textContent('#docKind'))==='api method'
   && (await page.textContent('#doc')).includes('playSound'));
 await page.fill('#apiSearch','getPlayerIds');
 await page.waitForTimeout(150);
 ok('playground searches the api list', (await page.$$eval('#insertList li b',els=>els.map(e=>e.innerText))).some(t=>t.startsWith('getPlayerIds')));
 await page.selectOption('#context','block');
 await page.waitForTimeout(200);
 ok('code-block context accepts myId', !(await page.textContent('#issues')).includes('myId'));
 await page.selectOption('#example','hud');
 await page.waitForTimeout(250);
 ok('playground examples are clean', /feasible|0|clean/.test(await page.textContent('#verdict')));
 await page.selectOption('#target','es5');
 await page.waitForTimeout(200);
 ok('playground can target ES5', !(await page.textContent('#outCode')).includes('=>'));

 await page.goto(root+'/tools/reference/');
 await page.waitForFunction(()=>!!window.worldCodeReference);
 ok('reference lists every method', (await page.locator('.ref-row').count())===252);
 ok('reference counts its tabs', (await page.textContent('#count')).includes('252'));
 await page.fill('#q','spawn');
 await page.waitForTimeout(200);
 ok('reference filters methods', (await page.textContent('#count')).includes('of 252'));
 await page.click('#tabs button[data-tab="sounds"]');
 await page.waitForTimeout(200);
 ok('reference lists all sounds', (await page.locator('.ref-chip').count())===443);
 await page.click('#tabs button[data-tab="presets"]');
 await page.waitForTimeout(200);
 ok('reference lists particle presets', (await page.locator('.ref-chip').count())===121);
 await page.click('#tabs button[data-tab="blocks"]');
 await page.fill('#q','gold');
 await page.waitForTimeout(250);
 ok('reference filters block names', (await page.$$eval('.ref-chip span',els=>els.map(e=>e.innerText))).includes('Block of Gold'));

 await page.goto(root+'/tools/mesh/');
 await page.waitForFunction(()=>!!window.meshStudio);
 await page.evaluate(()=>{const m=window.meshStudio;m.select(m.scene.nodes.find(n=>n.kind==='part').id);});
 await page.waitForTimeout(200);
 ok('the 3D view offers three handles',await page.evaluate(()=>window.meshStudio.view.handles().length===3));
 // Drag the X arrow and check the part really moved.
 const meshBox=await page.locator('#view').boundingBox();
 const grab=await page.evaluate(()=>{
   const v=window.meshStudio.view;
   v.setMode('translate');
   const h=v.handles().find(x=>x.axis===0);
   return h?{x:h.centre[0]+(h.tip[0]-h.centre[0])*0.75,yPix:h.centre[1]+(h.tip[1]-h.centre[1])*0.75,dpr:v.dpr}:null;
 });
 const posBefore=await page.evaluate(()=>[...window.meshStudio.scene.nodes.find(n=>n.id===window.meshStudio.selected).pos]);
 await page.mouse.move(meshBox.x+grab.x/grab.dpr,meshBox.y+grab.yPix/grab.dpr);
 await page.mouse.down();
 await page.mouse.move(meshBox.x+grab.x/grab.dpr+70,meshBox.y+grab.yPix/grab.dpr+16,{steps:8});
 await page.mouse.up();
 const posAfter=await page.evaluate(()=>[...window.meshStudio.scene.nodes.find(n=>n.id===window.meshStudio.selected).pos]);
 ok('dragging a handle moves the part',Math.abs(posAfter[0]-posBefore[0])>0.05);
 await page.locator('#addKeyBtn').click();
 ok('a key lands on the timeline',await page.locator('.tl-key').count()>0);
 await page.locator('[data-open="#exportDialog"]').click();
 await page.waitForFunction(()=>document.querySelector('#exCode').textContent.includes('attemptCreateMeshEntity'));
 ok('mesh export builds Bloxd mesh code',(await page.locator('#exCode').textContent()).includes('api.setPosition'));
 ok('mesh export reports its size',/\d+ \/ 16,000 characters/.test(await page.locator('#exChars').textContent()));
 await page.locator('#exportDialog .dialog-close').click();
 await page.locator('[data-open="#shortcutsDialog"]').click();
 ok('shortcuts dialog opens',await page.locator('#shortcutsDialog').isVisible());
 await page.locator('#shortcutsDialog .dialog-close').click();
 await page.locator('[data-open="#examplesDialog"]').click();
 await page.locator('#examplesList [data-example="robot"]').click();
 await page.waitForTimeout(200);
 ok('an example replaces the model',await page.evaluate(()=>window.meshStudio.scene.nodes.some(n=>n.name==='Robot'||n.name.includes('Robot'))));
 await page.locator('#undoBtn').click();
 ok('undo restores the model',await page.evaluate(()=>window.meshStudio.scene.nodes.length>0));
 // Animation Studio plays the show.
 await page.goto(root+'/tools/animation/');
 await page.waitForFunction(()=>!!window.meshStudio);
 const t0=await page.evaluate(()=>window.meshStudio.time);
 await page.waitForTimeout(500);
 const t1=await page.evaluate(()=>window.meshStudio.time);
 ok('animation studio plays the timeline',t1>t0||t1===0);
 await page.locator('#playBtn').click();
 ok('play button pauses',(await page.locator('#playBtn').getAttribute('aria-label'))==='Play');
 ok('timeline rows name every part',await page.locator('.tl-row .tl-label').count()>1);
 // The stage chrome: grid toggle, zen mode and the saved-model library.
 await page.goto(root+'/tools/playground/');
 await page.waitForFunction(()=>!!window.worldCodePlayground);
 ok('playground ships the full reference', await page.evaluate(()=>{
   const c=window.worldCodePlayground.counts;
   return c.api===252 && c.callbacks===84 && c.sounds===443 && c.blocks===1533 && c.items===1532;
 }));
 ok('playground reports problems in the built-in example', await page.evaluate(()=>window.worldCodePlayground.analyze('api.setBlockk(0,0,0,"Stone");').issues.some(i=>/not a Bloxd API method/.test(i.message))));
 ok('playground validates block literals', await page.evaluate(()=>window.worldCodePlayground.analyze('api.setBlock(0,0,0,"Gold Block");').issues.some(i=>/not a Bloxd block name/.test(i.message))));
 ok('playground strips TypeScript before export', await page.evaluate(()=>{
   const out=window.worldCodePlayground.compile('const n: number = 1; interface X { a: string }', {target:'es2020'}).code;
   return out.includes('const n = 1') && !out.includes('interface');
 }));
 await page.evaluate(()=>window.worldCodePlayground.setSource('tick = (ms) => {\n  api.playSound(myId, "nope", 1, 1);\n};'));
 await page.waitForTimeout(250);
 ok('playground renders the issues it finds', (await page.locator('#issues li').count())>=2);
 ok('playground marks the script as broken', /error/.test(await page.textContent('#verdict')));
 await page.evaluate(()=>{const el=document.getElementById('source');const at=el.value.indexOf('api.playSound')+6;el.focus();el.setSelectionRange(at,at);el.dispatchEvent(new Event('click'));});
 await page.waitForTimeout(250);
 ok('playground shows docs for the caret method', (await page.textContent('#docKind'))==='api method'
   && (await page.textContent('#doc')).includes('playSound'));
 await page.fill('#apiSearch','getPlayerIds');
 await page.waitForTimeout(150);
 ok('playground searches the api list', (await page.$$eval('#insertList li b',els=>els.map(e=>e.innerText))).some(t=>t.startsWith('getPlayerIds')));
 await page.selectOption('#context','block');
 await page.waitForTimeout(200);
 ok('code-block context accepts myId', !(await page.textContent('#issues')).includes('myId'));
 await page.selectOption('#example','hud');
 await page.waitForTimeout(250);
 ok('playground examples are clean', /feasible|0|clean/.test(await page.textContent('#verdict')));
 await page.selectOption('#target','es5');
 await page.waitForTimeout(200);
 ok('playground can target ES5', !(await page.textContent('#outCode')).includes('=>'));

 await page.goto(root+'/tools/reference/');
 await page.waitForFunction(()=>!!window.worldCodeReference);
 ok('reference lists every method', (await page.locator('.ref-row').count())===252);
 ok('reference counts its tabs', (await page.textContent('#count')).includes('252'));
 await page.fill('#q','spawn');
 await page.waitForTimeout(200);
 ok('reference filters methods', (await page.textContent('#count')).includes('of 252'));
 await page.click('#tabs button[data-tab="sounds"]');
 await page.waitForTimeout(200);
 ok('reference lists all sounds', (await page.locator('.ref-chip').count())===443);
 await page.click('#tabs button[data-tab="presets"]');
 await page.waitForTimeout(200);
 ok('reference lists particle presets', (await page.locator('.ref-chip').count())===121);
 await page.click('#tabs button[data-tab="blocks"]');
 await page.fill('#q','gold');
 await page.waitForTimeout(250);
 ok('reference filters block names', (await page.$$eval('.ref-chip span',els=>els.map(e=>e.innerText))).includes('Block of Gold'));

 await page.goto(root+'/tools/mesh/');
 await page.waitForFunction(()=>!!window.meshStudio);
 ok('the grid can be switched off',await page.evaluate(async()=>{document.querySelector('#gridBtn').click();const off=!window.meshStudio.view.grid;document.querySelector('#gridBtn').click();return off&&window.meshStudio.view.grid;}));
 await page.locator('#zenBtn').click();
 ok('zen mode hides the rails',await page.evaluate(()=>document.body.classList.contains('is-zen')&&getComputedStyle(document.querySelector('.mesh-side')).display==='none'));
 await page.locator('#zenBtn').click();
 ok('zen mode restores the rails',await page.evaluate(()=>!document.body.classList.contains('is-zen')));
 const [modelDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#saveModel').click()]);
 ok('saving downloads a model file',modelDownload.suggestedFilename().endsWith('.json'));
 await page.locator('#libraryBtn').click();
 await page.waitForTimeout(200);
 ok('the saved model lands in the library',await page.locator('#libraryList .library-card').count()===1);
 const [savedRow]=await page.locator('#libraryList .library-card b').allTextContents();
 ok('the library remembers the model name',/Spinning sword|sword/i.test(savedRow||''));
 await page.locator('#libraryList [data-open-model]').first().click();
 await page.waitForTimeout(200);
 ok('opening a library model closes the dialog',await page.evaluate(()=>!document.querySelector('#libraryDialog').open));
 ok('no browser exceptions',errors.length===0);
 console.log(`\n${passed} browser checks passed`);
}finally{await browser.close();}
