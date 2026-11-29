const form = document.querySelector('#details');
const link = document.querySelector('#link');
const artwork = document.querySelector('#artwork');
const artist = document.querySelector('#artist');
const stackCaption = document.querySelector('#stack-caption');
const correction = document.querySelector('#qr-correction');
const paperColor = document.querySelector('#paper-color');
const cardPaper = document.querySelector('#card-paper');
const stickerPreview = document.querySelector('#sticker-preview');
const generate = form.querySelector('button');
const print = document.querySelector('#print');
const save = document.querySelector('#save');
const tile = document.querySelector('#tile');
const copies = document.querySelector('#copies');
const cutLines = document.querySelector('#cut-lines');
const empty = document.querySelector('#empty');
const error = document.querySelector('#error');
const liveStatus = document.querySelector('#status');

const paper = { width: 210, height: 297 };
const tileWidth = 51;
const captionMargin = 2.8;
const cutLineWidth = 0.15;
const qrInset = 5;
const qrSize = tileWidth - 2 * qrInset;
const cardTop = Number(cardPaper.getAttribute('y'));
const columns = 4;
const rows = 5;
const positions = [];
const leftMargin = (paper.width - columns * tileWidth) / 2;
const rightEdge = paper.width - leftMargin;
const guides = [];
const captionFamily = '"Noto Sans KR", system-ui, sans-serif';
let image;
let generation = 0;
let tileHeight = 54.8;

tile.setAttribute('width', tileWidth);
function layoutSheet() {
  const topMargin = (paper.height - rows * tileHeight) / 2;
  const bottomEdge = paper.height - topMargin;
  positions.length = 0;
  guides.length = 0;
  copies.replaceChildren();
  tile.setAttribute('height', tileHeight);
  cardPaper.setAttribute('height', tileHeight);
  stickerPreview.setAttribute('viewBox', `0 0 ${tileWidth} ${cardTop + tileHeight}`);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const position = { x: leftMargin + column * tileWidth, y: topMargin + row * tileHeight };
      positions.push(position);
      const copy = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      copy.setAttribute('x', position.x);
      copy.setAttribute('y', position.y);
      copy.setAttribute('href', '#tile');
      copies.append(copy);
    }
  }
  for (let column = 0; column <= columns; column++) {
    const x = leftMargin + column * tileWidth;
    guides.push([x, topMargin, x, bottomEdge]);
  }
  for (let row = 0; row <= rows; row++) {
    const y = topMargin + row * tileHeight;
    guides.push([leftMargin, y, rightEdge, y]);
  }
  cutLines.setAttribute('d', guides.map(([x1, y1, x2, y2]) => `M${x1} ${y1}L${x2} ${y2}`).join(' '));
}

function updatePreview() {
  document.body.classList.toggle('ready', Boolean(image));
  print.disabled = save.disabled = !image;
  empty.hidden = Boolean(image);
  if (image) tile.setAttribute('href', image);
  else tile.removeAttribute('href');
}

function updatePaperColor() {
  cardPaper.setAttribute('fill', paperColor.value);
}

function showError(message) {
  error.textContent = message;
  error.hidden = !message;
}

function measureRun(context, run, size) {
  const font = `${run.weight} ${size}px ${captionFamily}`;
  context.font = font;
  return { ...run, font, size, bounds: context.measureText(run.text) };
}

function fitCaption(context, caption, stacked) {
  const gap = stacked ? 1 : caption.length === 2 ? 0.7 : 0;
  const width = tileWidth - 1.5 - (stacked ? 0 : gap);
  const maxSize = 6.4;
  context.textAlign = 'left';
  const initial = caption.map(run => measureRun(context, run, maxSize));
  const advance = runs => stacked
    ? Math.max(...runs.map(run => run.bounds.width))
    : runs.reduce((sum, run) => sum + run.bounds.width, 0);
  const ascent = runs => Math.max(...runs.map(run => run.bounds.actualBoundingBoxAscent));
  const descent = runs => Math.max(...runs.map(run => run.bounds.actualBoundingBoxDescent));
  const glyphHeight = ({ bounds }) => bounds.actualBoundingBoxAscent + bounds.actualBoundingBoxDescent;
  const inkHeight = runs => stacked
    ? runs.reduce((sum, run) => sum + glyphHeight(run), 0)
    : ascent(runs) + descent(runs);
  const fitWidth = Math.max(2.2, maxSize * width / Math.max(advance(initial), 1));
  const fitHeight = maxSize * (stacked ? 5.8 : 3.8) / Math.max(inkHeight(initial), 1);
  const size = Math.min(maxSize, fitWidth, fitHeight);
  const runs = caption.map(run => measureRun(context, run, size));
  const scale = Math.min(1, width / Math.max(advance(runs), 1));
  return {
    runs, gap, scale, stacked, ascent: ascent(runs),
    width: advance(runs) * scale + (stacked ? 0 : gap),
    height: inkHeight(runs) + (stacked ? gap : 0),
  };
}

function drawCaption(context, caption, top) {
  const { runs, gap, scale, width, ascent, stacked } = caption;
  if (stacked) {
    context.textAlign = 'center';
    for (const { text, font, bounds } of runs) {
      context.font = font;
      const baseline = top + bounds.actualBoundingBoxAscent;
      context.fillText(text, tileWidth / 2, baseline, bounds.width * scale);
      top = baseline + bounds.actualBoundingBoxDescent + gap;
    }
    return;
  }
  const baseline = top + ascent;
  let x = (tileWidth - width) / 2;
  context.textAlign = 'left';
  for (const { text, font, bounds } of runs) {
    const runWidth = bounds.width * scale;
    context.font = font;
    context.fillText(text, x, baseline, runWidth);
    x += runWidth + gap;
  }
}

function makeTile(modules, caption, stacked) {
  const pixelsPerMm = 20;
  const canvas = document.createElement('canvas');
  canvas.width = tileWidth * pixelsPerMm;
  const context = canvas.getContext('2d');
  context.scale(pixelsPerMm, pixelsPerMm);
  const fitted = caption.length ? fitCaption(context, caption, stacked) : null;
  const qrBottom = qrInset + qrSize;
  const inkHeight = fitted?.height ?? 0;
  canvas.height = fitted
    ? Math.ceil((qrBottom + inkHeight + 2 * captionMargin + cutLineWidth / 2) * pixelsPerMm)
    : canvas.width;
  const height = canvas.height / pixelsPerMm;
  context.scale(pixelsPerMm, pixelsPerMm);

  const unit = qrSize / modules.size;
  const edge = index => Math.round((qrInset + index * unit) * pixelsPerMm) / pixelsPerMm;
  context.fillStyle = '#000';
  for (let row = 0; row < modules.size; row++) {
    const y = edge(row);
    for (let column = 0; column < modules.size; column++) {
      if (!modules.get(row, column)) continue;
      const x = edge(column);
      context.fillRect(x, y, edge(column + 1) - x, edge(row + 1) - y);
    }
  }

  if (fitted) {
    const captionTop = (qrBottom + height - cutLineWidth / 2 - inkHeight) / 2;
    drawCaption(context, fitted, captionTop);
  }
  return { height, image: canvas.toDataURL('image/png') };
}

form.addEventListener('input', (event) => {
  if (event.target === paperColor) {
    updatePaperColor();
    return;
  }
  if (event.target === correction || event.target === stackCaption) return;
  generation++;
  generate.disabled = false;
  image = undefined;
  updatePreview();
  showError('');
  liveStatus.textContent = '';
});

for (const control of [correction, stackCaption]) {
  control.addEventListener('change', () => {
    if (image || generate.disabled) form.requestSubmit();
  });
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  showError('');
  let url;
  try {
    url = new URL(link.value.trim());
  } catch {
    showError('올바른 주소를 입력하세요.');
    link.focus();
    return;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    showError('https:// 또는 http://로 시작하는 작품 링크를 입력하세요.');
    link.focus();
    return;
  }
  if (url.href.length > 700) {
    showError('링크가 너무 깁니다. 더 짧은 링크를 입력하세요.');
    link.focus();
    return;
  }

  const currentGeneration = ++generation;
  generate.disabled = true;
  image = undefined;
  updatePreview();
  try {
    const qr = QRCode.create(url.href, { errorCorrectionLevel: correction.value });
    const title = artwork.value.trim();
    const name = artist.value.trim();
    const caption = [];
    if (title) caption.push({ text: `〈${title}〉`, weight: 500 });
    if (name) caption.push({ text: name, weight: 400 });
    if (caption.length) {
      await Promise.allSettled(caption.map(({ text, weight }) =>
        document.fonts.load(`${weight} 16px "Noto Sans KR"`, text)));
    }
    if (currentGeneration !== generation) return;
    const result = makeTile(qr.modules, caption, stackCaption.checked && caption.length === 2);
    tileHeight = result.height;
    image = result.image;
    layoutSheet();
  } catch {
    if (currentGeneration !== generation) return;
    showError(url.href.length > 400 ? '링크가 너무 깁니다. 더 짧은 링크를 입력하세요.' : 'QR을 만들 수 없습니다. 페이지를 새로고침한 뒤 다시 시도하세요.');
    return;
  } finally {
    if (currentGeneration === generation) generate.disabled = false;
  }
  updatePreview();
  liveStatus.textContent = `QR ${positions.length}개를 만들었습니다. 바로 인쇄하거나 PDF로 저장할 수 있습니다.`;
});

print.addEventListener('click', () => window.print());

function pdfFilename() {
  const parts = [artwork.value, artist.value]
    .map(value => value.normalize().replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '-').trim().replace(/^\.+|[. ]+$/g, ''))
    .filter(Boolean);
  if (!parts.length) return '전시-QR-A4.pdf';

  const encoder = new TextEncoder();
  const maximumBytes = 230 / parts.length;
  const names = parts.map(part => {
    let name = '';
    for (const character of part) {
      if (encoder.encode(name + character).length > maximumBytes) break;
      name += character;
    }
    return name.replace(/[. ]+$/g, '');
  });
  return `${names.join(' - ')} - QR-A4.pdf`;
}

save.addEventListener('click', () => {
  showError('');
  try {
    const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: [paper.width, paper.height], compress: true });
    for (const { x, y } of positions) pdf.addImage(image, 'PNG', x, y, tileWidth, tileHeight, 'qr-label');
    pdf.setDrawColor(136).setLineWidth(cutLineWidth);
    for (const guide of guides) pdf.line(...guide);
    pdf.save(pdfFilename());
  } catch {
    showError('PDF를 저장할 수 없습니다. 바로 인쇄에서 PDF로 저장할 수 있습니다.');
  }
});

layoutSheet();
updatePaperColor();
updatePreview();
