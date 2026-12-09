import { targetSize as fitSize } from './size.js';
    import { PALETTE } from './palette.js';
    import { quantize, flatChunks, splitFlatParts } from './convert.js';
    import { writeBloxdschem } from '../lib/schem.js';
    import { makeZip } from '../m2b/js/util.js';

    const $ = id => document.getElementById(id);
    let img = null;
    let lastResult = null;
    let loadVersion = 0;
    let rendering = false;

    const status = (msg, isErr = false) => {
      const el = $('status');
      el.textContent = msg;
      el.classList.toggle('err', isErr);
    };

    function loadFile(file) {
      if (!file) return;
      const version = ++loadVersion;
      if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type) && !/\.(png|jpe?g|webp|gif)$/i.test(file.name)) {
        status('Choose a PNG, JPG, WEBP or GIF image.', true); return;
      }
      if(file.size > 40 * 1024 * 1024) { status('That image is too large. Please choose one under 40 MB.', true); return; }
      status('Opening image…');
      const url = URL.createObjectURL(file), image = new Image();
      image.onload = () => {
        URL.revokeObjectURL(url);
        if(version !== loadVersion) return;
        img = image;
        $('work').classList.add('on');
        $('drop').classList.add('has-image');
        $('droptitle').textContent = file.name;
        scheduleRender();
      };
      image.onerror = () => {URL.revokeObjectURL(url); if(version === loadVersion)status('This image could not be decoded. Try saving it as PNG or JPG.', true);};
      image.src = url;
    }
    function targetSize() { return fitSize(img.naturalWidth, img.naturalHeight, Number($('width').value)); }
    function scheduleRender() {
      lastResult = null; $('export').disabled = true;
      if(rendering) return;
      rendering = true; status('Matching image colors to blocks…');
      setTimeout(() => {
        try { render(); } catch(e) { status('Conversion failed: ' + e.message, true); }
        finally { rendering = false; $('export').disabled = !lastResult; }
      }, 20);
    }

    function render() {
      if (!img) return;
      const { w, h } = targetSize();
      $('widthval').textContent = `${w} blocks`;

      // original preview
      const orig = $('orig');
      orig.width = w;
      orig.height = h;
      orig.getContext('2d').drawImage(img, 0, 0, w, h);

      // scaled source pixels
      const src = document.createElement('canvas');
      src.width = w;
      src.height = h;
      const sctx = src.getContext('2d', { willReadFrequently: true });
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = 'high';
      sctx.clearRect(0, 0, w, h);
      sctx.drawImage(img, 0, 0, w, h);
      const rgba = sctx.getImageData(0, 0, w, h).data;

      const { indices, ids } = quantize(rgba, w, h, {
        dither: $('dither').checked,
        fillAir: $('fillair').checked,
      });

      // paint result from palette colors
      const res = $('result');
      res.width = w;
      res.height = h;
      const rctx = res.getContext('2d');
      const out = rctx.createImageData(w, h);
      const used = new Set();
      for (let i = 0; i < w * h; i++) {
        const pi = indices[i];
        const [r, g, b] = pi < 0 ? [0, 0, 0] : PALETTE[pi].rgb;
        out.data[i * 4] = r;
        out.data[i * 4 + 1] = g;
        out.data[i * 4 + 2] = b;
        out.data[i * 4 + 3] = pi < 0 ? 0 : 255;
        if (pi >= 0) used.add(ids[i]);
      }
      rctx.putImageData(out, 0, 0);

      const cx = Math.ceil(w / 32);
      const cz = Math.ceil(h / 32);
      lastResult = { w, h, ids, used: used.size };
      status(`${w}×${h} blocks · ${cx * cz} chunks · ${used.size} distinct block types`);
    }

    function download(bytes, name) {
      const blob = new Blob([bytes], { type: 'application/octet-stream' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    }

    async function exportSchem() {
      if (!lastResult) return;
      const { w, h, ids } = lastResult;
      const btn = $('export');
      btn.disabled = true;
      btn.textContent = 'Building…';
      try {
        const chunks = flatChunks(ids, w, h);
        const parts = splitFlatParts(chunks, w, h);
        const base = ($('droptitle').textContent || 'image').replace(/\.[a-z0-9]+$/i, '').replace(/[^\w-]+/g, '_') || 'image';
        if (parts.length === 1) {
          const bytes = writeBloxdschem({
            name: base,
            size: parts[0].size,
            chunks: parts[0].chunks,
          });
          download(bytes, `${base}.bloxdschem`);
          status(`Saved ${base}.bloxdschem (${bytes.length.toLocaleString()} bytes)`);
        } else {
          const files = parts.map(p => ({
            name: `${base}${p.suffix}.bloxdschem`,
            data: writeBloxdschem({ name: base, size: p.size, chunks: p.chunks }),
          }));
          const zip = makeZip(files);
          download(zip, `${base}.zip`);
          status(`Saved ${base}.zip with ${files.length} parts`);
        }
      } catch (e) {
        status(`Export failed: ${e.message}`, true);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Download .bloxdschem';
      }
    }

    $('drop').addEventListener('click', () => $('file').click());
    $('file').addEventListener('change', e => { loadFile(e.target.files[0]); e.target.value = ''; });
    $('drop').addEventListener('dragover', e => { e.preventDefault(); $('drop').classList.add('over'); });
    $('drop').addEventListener('dragleave', () => $('drop').classList.remove('over'));
    $('drop').addEventListener('drop', e => {
      e.preventDefault();
      $('drop').classList.remove('over');
      loadFile(e.dataTransfer.files[0]);
    });
    $('width').addEventListener('input', scheduleRender);
    $('dither').addEventListener('change', scheduleRender);
    $('fillair').addEventListener('change', scheduleRender);
    $('reset').addEventListener('click', () => {
      ++loadVersion;
      img = null;
      lastResult = null;
      $('work').classList.remove('on');
      $('drop').classList.remove('has-image');
      $('droptitle').textContent = 'Drop an image here or click to browse';
      $('file').value = '';
      status('');
      $('file').click();
    });
    $('export').addEventListener('click', exportSchem);
