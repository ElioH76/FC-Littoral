import { strToU8, zipSync } from "fflate";

/**
 * Exports CSV et Excel sans grosse dépendance : un .xlsx est une archive zip de
 * fichiers XML, et nos tableaux n'ont besoin que de texte et de nombres.
 */
export interface Sheet {
  name: string;
  header: string[];
  rows: (string | number)[][];
  /** Présentation d'une feuille à imprimer (Excel seulement) ; sans elle, un simple tableau. */
  layout?: SheetLayout;
}

export interface SheetLayout {
  /** Lignes au-dessus du tableau ; `height` en points, pour laisser la place aux photos. */
  intro: { cells: string[]; title?: boolean; height?: number }[];
  /** Largeur des colonnes, en caractères. */
  widths: number[];
  /** Hauteur des lignes du tableau, en points. */
  rowHeight: number;
  landscape?: boolean;
  /** Photos JPEG ; colonne et ligne comptées à partir de 0, taille en pixels. */
  images: { jpeg: Uint8Array; col: number; row: number; width: number; height: number }[];
}

/** Séparateur « ; » et BOM : s'ouvre directement dans Excel en français. */
export function toCsv(sheet: Sheet): string {
  const cell = (v: string | number): string => {
    if (typeof v === "number") return String(v).replace(".", ",");
    // Un texte commençant par = + - @ serait exécuté comme formule par Excel.
    const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return `\uFEFF${[sheet.header, ...sheet.rows].map((r) => r.map(cell).join(";")).join("\r\n")}\r\n`;
}

const XML_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

function xml(s: string): string {
  return s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "") // interdits en XML
    .replace(/[&<>"]/g, (c) => XML_ESCAPES[c]);
}

function column(index: number): string {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

/** Styles de `xl/styles.xml` : 1 gras, 2 titre, 3 en-tête encadré, 4 case encadrée. */
function layoutXml({ header, rows }: Sheet, l: SheetLayout): string {
  const top = l.intro.length + 1; // ligne de l'en-tête du tableau
  const line = (cells: (string | number)[], r: number, style: number, height?: number) =>
    `<row r="${r}"${height ? ` ht="${height}" customHeight="1"` : ""}>${cells
      .map((v, c) => {
        const at = `r="${column(c)}${r}" s="${style}"`;
        return typeof v === "number"
          ? `<c ${at}><v>${v}</v></c>`
          : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
      })
      .join("")}</row>`;
  const body = [
    ...l.intro.map((i, n) => line(i.cells, n + 1, i.title ? 2 : 0, i.height)),
    line(header, top, 3, 32),
    ...rows.map((r, n) => line(r, top + 1 + n, 4, l.rowHeight)),
  ].join("");
  const range = `A1:${column(header.length - 1)}${top + Math.max(rows.length, 1)}`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews><cols>${l.widths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join("")}</cols><sheetData>${body}</sheetData><pageMargins left="0.5" right="0.5" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${l.landscape ? "landscape" : "portrait"}" fitToHeight="0"/><ignoredErrors><ignoredError sqref="${range}" numberStoredAsText="1"/></ignoredErrors>${l.images.length ? '<drawing r:id="rId1"/>' : ""}</worksheet>`;
}

const EMU = 9525; // un pixel, dans l'unité des dessins Office

function drawingXml(images: SheetLayout["images"]): string {
  const ns = "http://schemas.openxmlformats.org/drawingml/2006";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="${ns}/spreadsheetDrawing" xmlns:a="${ns}/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${images
    .map((p, i) => {
      const size = `cx="${p.width * EMU}" cy="${p.height * EMU}"`;
      return `<xdr:oneCellAnchor><xdr:from><xdr:col>${p.col}</xdr:col><xdr:colOff>${4 * EMU}</xdr:colOff><xdr:row>${p.row}</xdr:row><xdr:rowOff>${4 * EMU}</xdr:rowOff></xdr:from><xdr:ext ${size}/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${i + 2}" name="Photo ${i + 1}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${i + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`;
    })
    .join("")}</xdr:wsDr>`;
}

function sheetXml(sheet: Sheet): string {
  if (sheet.layout) return layoutXml(sheet, sheet.layout);
  const { header, rows } = sheet;
  const widths = header.map((h, c) =>
    Math.min(45, Math.max(h.length, ...rows.map((r) => String(r[c]).length)) + 3),
  );
  const line = (cells: (string | number)[], r: number) =>
    `<row r="${r}">${cells
      .map((v, c) => {
        const ref = `${column(c)}${r}`;
        return typeof v === "number"
          ? `<c r="${ref}"><v>${v}</v></c>`
          : `<c r="${ref}" t="inlineStr"${r === 1 ? ' s="1"' : ""}><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
      })
      .join("")}</row>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join("")}</cols><sheetData>${[header, ...rows].map((r, i) => line(r, i + 1)).join("")}</sheetData></worksheet>`;
}

export function toXlsx(sheets: Sheet[]): Uint8Array {
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const pkg = "http://schemas.openxmlformats.org/package/2006";
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const files: Record<string, string> = {
    "[Content_Types].xml": `${head}<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/>${sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}.worksheet+xml"/>${s.layout?.images.length ? `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>` : ""}`).join("")}</Types>`,
    "_rels/.rels": `${head}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${head}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${head}<Relationships xmlns="${pkg}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `${head}<styleSheet xmlns="${main}"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="18"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7E6E6"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${["left", "right", "top", "bottom"].map((b) => `<${b} style="thin"><color rgb="FFA6A6A6"/></${b}>`).join("")}<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  };
  const photos: Record<string, Uint8Array> = {};
  sheets.forEach((s, i) => {
    const n = i + 1;
    files[`xl/worksheets/sheet${n}.xml`] = sheetXml(s);
    const images = s.layout?.images ?? [];
    if (!images.length) return;
    files[`xl/worksheets/_rels/sheet${n}.xml.rels`] = `${head}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/drawing" Target="../drawings/drawing${n}.xml"/></Relationships>`;
    files[`xl/drawings/drawing${n}.xml`] = drawingXml(images);
    files[`xl/drawings/_rels/drawing${n}.xml.rels`] = `${head}<Relationships xmlns="${pkg}/relationships">${images.map((_, p) => `<Relationship Id="rId${p + 1}" Type="${rel}/image" Target="../media/photo${n}-${p + 1}.jpg"/>`).join("")}</Relationships>`;
    images.forEach((p, k) => (photos[`xl/media/photo${n}-${k + 1}.jpg`] = p.jpeg));
  });
  const texts = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]));
  return zipSync({ ...texts, ...photos });
}
