// Extrai linhas de texto de um PDF com pdf.js, separando colunas (faturas Santander têm 2 colunas).
export interface PdfPage { width: number; all: string[]; left: string[]; right: string[] }

interface Item { str: string; x: number; y: number; w: number }

type GetDocument = (src: { data: Uint8Array }) => { promise: Promise<any> };

function toLines(items: Item[]): string[] {
  const rows: { y: number; items: Item[] }[] = [];
  for (const it of items.filter(i => i.str.trim() !== '')) {
    const row = rows.find(r => Math.abs(r.y - it.y) < 2.5);
    if (row) row.items.push(it); else rows.push({ y: it.y, items: [it] });
  }
  rows.sort((a, b) => b.y - a.y);
  return rows.map(r => {
    r.items.sort((a, b) => a.x - b.x);
    let s = '', end = -Infinity;
    for (const it of r.items) {
      if (s && it.x - end > 1.5) s += ' ';
      s += it.str; end = it.x + it.w;
    }
    return s.replace(/\s+/g, ' ').trim();
  }).filter(Boolean);
}

export async function pdfPages(data: ArrayBuffer, getDocument: GetDocument): Promise<PdfPage[]> {
  const doc = await getDocument({ data: new Uint8Array(data) }).promise;
  const out: PdfPage[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const items: Item[] = tc.items.map((i: any) => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width }));
    const mid = vp.width / 2;
    out.push({
      width: vp.width,
      all: toLines(items),
      left: toLines(items.filter(i => i.x < mid)),
      right: toLines(items.filter(i => i.x >= mid)),
    });
  }
  return out;
}
