const form = document.querySelector('#details');
const link = document.querySelector('#link');
const artwork = document.querySelector('#artwork');
const artist = document.querySelector('#artist');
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
const tileHeight = 58.6;
const qrInset = 0.1;
const maxQrSize = tileWidth - 2 * qrInset;
const columns = 4;
const rows = 5;
const positions = [];
const leftMargin = (paper.width - columns * tileWidth) / 2;
const topMargin = (paper.height - rows * tileHeight) / 2;
const rightEdge = paper.width - leftMargin;
const bottomEdge = paper.height - topMargin;
const guides = [];
const captionFamily = '"Noto Sans KR", system-ui, sans-serif';
let image;
let generation = 0;

tile.setAttribute('width', tileWidth);
tile.setAttribute('height', tileHeight);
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

function updatePreview() {
  document.body.classList.toggle('ready', Boolean(image));
  print.disabled = save.disabled = !image;
  empty.hidden = Boolean(image);
  if (image) tile.setAttribute('href', image);
  else tile.removeAttribute('href');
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

function drawCaption(context, caption, qrBottom, quietMargin) {
  const gap = caption.length === 2 ? 0.7 : 0;
  const width = tileWidth - 1.5 - gap;
  const maxSize = 6;
  context.textAlign = 'left';
  const initial = caption.map(run => measureRun(context, run, maxSize));
  const fitted = initial.map((run, index) => {
    const otherWidth = initial[1 - index]?.bounds.width ?? 0;
    const budget = Math.max(width / caption.length, width - otherWidth);
    const size = Math.min(maxSize, Math.max(2.2, maxSize * budget / Math.max(run.bounds.width, 1)));
    return { ...measureRun(context, run, size), budget };
  });
  const ascent = runs => Math.max(...runs.map(run => run.bounds.actualBoundingBoxAscent));
  const descent = runs => Math.max(...runs.map(run => run.bounds.actualBoundingBoxDescent));
  const height = tileHeight - qrBottom - 2 * quietMargin;
  const scale = Math.min(1, height / Math.max(ascent(fitted) + descent(fitted), 1));
  const runs = fitted.map(run => measureRun(context, run, run.size * scale));
  const runWidth = run => Math.min(run.bounds.width, run.budget);
  const totalWidth = runs.reduce((sum, run) => sum + runWidth(run), gap);
  const baseline = (qrBottom + tileHeight + ascent(runs) - descent(runs)) / 2;
  let x = (tileWidth - totalWidth) / 2;
  for (const run of runs) {
    const { text, font, budget } = run;
    context.font = font;
    context.fillText(text, x, baseline, budget);
    x += runWidth(run) + gap;
  }
}

function makeTile(modules, caption) {
  const pixelsPerMm = 20;
  const canvas = document.createElement('canvas');
  canvas.width = tileWidth * pixelsPerMm;
  canvas.height = tileHeight * pixelsPerMm;
  const context = canvas.getContext('2d');
  context.scale(pixelsPerMm, pixelsPerMm);
  context.fillStyle = '#fff';
  context.fillRect(0, 0, tileWidth, tileHeight);

  const quietZone = 4;
  const moduleCount = modules.size + 2 * quietZone;
  const unit = maxQrSize / moduleCount;
  const qrTop = caption.length ? qrInset : (tileHeight - maxQrSize) / 2;
  const edge = (origin, index) => Math.round((origin + (index + quietZone) * unit) * pixelsPerMm) / pixelsPerMm;
  context.fillStyle = '#000';
  for (let row = 0; row < modules.size; row++) {
    const y = edge(qrTop, row);
    for (let column = 0; column < modules.size; column++) {
      if (!modules.get(row, column)) continue;
      const x = edge(qrInset, column);
      context.fillRect(x, y, edge(qrInset, column + 1) - x, edge(qrTop, row + 1) - y);
    }
  }

  if (caption.length) {
    const qrBottom = edge(qrTop, modules.size);
    drawCaption(context, caption, qrBottom, qrTop + maxQrSize - qrBottom);
  }
  return canvas.toDataURL('image/png');
}

form.addEventListener('input', () => {
  generation++;
  generate.disabled = false;
  image = undefined;
  updatePreview();
  showError('');
  liveStatus.textContent = '';
});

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
  try {
    const options = { errorCorrectionLevel: 'M' };
    const minimumVersion = 6;
    let qr = QRCode.create(url.href, options);
    // A denser grid uses less physical space for the required four-module border.
    if (qr.version < minimumVersion) qr = QRCode.create(url.href, { ...options, version: minimumVersion });
    const { modules } = qr;
    if (modules.size > 77) {
      showError('이 크기로 읽기에는 링크가 너무 깁니다. 더 짧은 링크를 입력하세요.');
      link.focus();
      return;
    }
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
    image = makeTile(modules, caption);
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

save.addEventListener('click', () => {
  showError('');
  try {
    const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: [paper.width, paper.height], compress: true });
    for (const { x, y } of positions) pdf.addImage(image, 'PNG', x, y, tileWidth, tileHeight, 'qr-label');
    pdf.setDrawColor(136).setLineWidth(0.15);
    for (const guide of guides) pdf.line(...guide);
    pdf.save('전시-QR-A4.pdf');
  } catch {
    showError('PDF를 저장할 수 없습니다. 바로 인쇄에서 PDF로 저장할 수 있습니다.');
  }
});

updatePreview();
