// Schematic Converter UI — drag & drop, direction detection, report, downloads.

import { mcFileToBloxd, bloxdFileToMc } from './pipeline.js';
import { downloadBlob, makeZip } from './util.js';

const $ = (id) => document.getElementById(id);
const drop = $('drop');
const fileInput = $('file');
const report = $('report');
const statsEl = $('stats');
const logEl = $('log');
const titleEl = $('report-title');
const downloadBtn = $('download');
const resetBtn = $('reset');

let pending = null; // { blob, filename }

function log(line, cls = 'info') {
  const span = document.createElement('span');
  span.className = cls;
  span.textContent = line + '\n';
  logEl.appendChild(span);
  logEl.scrollTop = logEl.scrollHeight;
}

function stats(entries) {
  statsEl.innerHTML = '';
  for (const [label, value, sub] of entries) {
    const div = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = value;
    if (sub) {
      const small = document.createElement('small');
      small.textContent = ' ' + sub;
      dd.appendChild(small);
    }
    div.append(dt, dd);
    statsEl.appendChild(div);
  }
}

function showReport() {
  report.classList.remove('hidden');
  report.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function setDownload(blob, filename) {
  pending = { blob, filename };
  downloadBtn.disabled = false;
  downloadBtn.textContent = `Download ${filename}`;
}

function countDirt(bloxdJson) {
  let dirt = 0;
  for (const chunk of bloxdJson.chunks) {
    for (const id of chunk.blocks) if (id === 2) dirt++;
  }
  return dirt;
}

async function handleFile(file) {
  const name = file.name;
  const ext = (name.split('.').pop() ?? '').toLowerCase();

  logEl.innerHTML = '';
  report.classList.remove('hidden');
  titleEl.textContent = `Converting ${name}…`;
  downloadBtn.disabled = true;
  downloadBtn.textContent = 'Download';
  pending = null;
  stats([['File', name.length > 22 ? name.slice(0, 20) + '…' : name], ['Status', 'Working…']]);
  showReport();
  drop.classList.add('busy');

  // Let the spinner paint before the (synchronous) heavy lifting.
  await new Promise((r) => setTimeout(r, 30));

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const t0 = performance.now();

    if (ext === 'bloxdschem') {
      // Bloxd → Minecraft
      const { schem, mcJson, bloxdJson, base } = bloxdFileToMc(bytes, name);
      const elapsed = Math.round(performance.now() - t0);
      titleEl.textContent = 'Bloxd.io → Minecraft';
      stats([
        ['Direction', 'Bloxd → MC'],
        ['Size', mcJson.size.join(' × '), 'blocks'],
        ['Palette', String(mcJson.palette.length)],
        ['Chunks', String(bloxdJson.chunks.length)],
        ['Time', String(elapsed), 'ms'],
      ]);
      log(`Parsed .bloxdschem “${bloxdJson.name}” (${bloxdJson.chunks.length} chunks)`, 'ok');
      if (bloxdJson.blockdatas?.length) {
        log(`${bloxdJson.blockdatas.length} block-data entries (chests/signs…) have no .schem equivalent — dropped`, 'warn');
      }
      log('Wrote Sponge v2 .schem (DataVersion 3463 · Java 1.20)', 'ok');
      setDownload(new Blob([schem], { type: 'application/octet-stream' }), `${base}.schem`);
    } else {
      // Minecraft → Bloxd
      const { parts, mcJson, bloxdJson, sliceSize } = await mcFileToBloxd(bytes, name);
      const elapsed = Math.round(performance.now() - t0);
      const dirt = countDirt(bloxdJson);
      titleEl.textContent = 'Minecraft → Bloxd.io';

      stats([
        ['Direction', 'MC → Bloxd'],
        ['Size', mcJson.size.join(' × '), 'blocks'],
        ['Palette', String(mcJson.palette.length)],
        ['Chunks', String(bloxdJson.chunks.length)],
        ['Dirt fallback', String(dirt)],
        ['Time', String(elapsed), 'ms'],
      ]);
      log(`Parsed schematic (${mcJson.size.join(' × ')})`, 'ok');
      log(`Mapped ${mcJson.palette.length} block types → Bloxd palette`, 'ok');
      if (dirt) log(`${dirt} blocks had no Bloxd equivalent → dirt`, 'warn');

      if (parts.length === 1) {
        log('Wrote 1 .bloxdschem', 'ok');
        setDownload(
          new Blob([parts[0].bytes], { type: 'application/octet-stream' }),
          `${bloxdJson.name}.bloxdschem`,
        );
      } else {
        const named = parts.map((p, i) => ({
          name: `${bloxdJson.name}-x${i * sliceSize}.bloxdschem`,
          data: p.bytes,
        }));
        log(`Exceeds Bloxd's chunk limit → split into ${parts.length} parts (.zip)`, 'warn');
        for (const p of named) log(`  • ${p.name}`, 'info');
        setDownload(makeZip(named), `${bloxdJson.name}.zip`);
      }
    }
  } catch (err) {
    console.error(err);
    titleEl.textContent = 'Conversion failed';
    stats([['Error', 'Failed']]);
    log(String(err?.message ?? err), 'err');
    log('Supported: .bloxdschem, .schem, .schematic, .litematic', 'info');
  } finally {
    drop.classList.remove('busy');
  }
}

// ---------- events ----------

$('browse').addEventListener('click', (e) => { e.stopPropagation(); fileInput.click(); });
drop.addEventListener('click', () => fileInput.click());
drop.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
});
fileInput.addEventListener('change', () => {
  if (fileInput.files[0]) handleFile(fileInput.files[0]);
  fileInput.value = '';
});

for (const ev of ['dragenter', 'dragover']) {
  drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); });
}
for (const ev of ['dragleave', 'drop']) {
  drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); });
}
drop.addEventListener('drop', (e) => {
  const file = e.dataTransfer?.files?.[0];
  if (file) handleFile(file);
});

downloadBtn.addEventListener('click', () => {
  if (pending) downloadBlob(pending.blob, pending.filename);
});

resetBtn.addEventListener('click', () => {
  report.classList.add('hidden');
  logEl.innerHTML = '';
  pending = null;
  drop.focus();
});
