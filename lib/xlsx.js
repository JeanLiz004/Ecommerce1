'use strict';
const zlib = require('node:zlib');
const path = require('node:path');

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function xmlEscape(v) { return String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '\uFFFD').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;'); }
function colName(n) { let s = ''; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; }
function zip(entries) {
  const locals = [], centrals = []; let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const filename = Buffer.from(name), raw = Buffer.from(content), compressed = zlib.deflateRawSync(raw), crc = crc32(raw);
    const local = Buffer.alloc(30 + filename.length);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 6); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(filename.length, 26); filename.copy(local, 30);
    locals.push(local, compressed);
    const central = Buffer.alloc(46 + filename.length);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0, 8); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(filename.length, 28); central.writeUInt32LE(offset, 42); filename.copy(central, 46);
    centrals.push(central); offset += local.length + compressed.length;
  }
  const centralBytes = Buffer.concat(centrals), localBytes = Buffer.concat(locals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(centrals.length, 8); end.writeUInt16LE(centrals.length, 10);
  end.writeUInt32LE(centralBytes.length, 12); end.writeUInt32LE(localBytes.length, 16);
  return Buffer.concat([localBytes, centralBytes, end]);
}
function createWorkbook(sheetName, headers, rows) {
  const all = [headers, ...rows];
  const sheetRows = all.map((row, ri) => {
    const cells = row.map((value, ci) => {
      const ref = `${colName(ci)}${ri + 1}`;
      if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}"><v>${value}</v></c>`;
      if (typeof value === 'boolean') return `<c r="${ref}" t="b"><v>${value ? 1 : 0}</v></c>`;
      return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
    }).join('');
    return `<row r="${ri + 1}">${cells}</row>`;
  }).join('');
  const safeName = String(sheetName || 'Report').replace(/[\\/*?:\[\]]/g, '').slice(0, 31) || 'Report';
  return zip({
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xmlEscape(safeName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/></styleSheet>`,
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`
  });
}
function decodeXml(s) {
  return String(s || '').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e] || _;
  });
}
function unzipEntries(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) throw new Error('This is not a valid .xlsx workbook.');
  if (buffer.length > 5 * 1024 * 1024) throw new Error('Workbook is too large.');
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65558); i--) if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('This is not a valid .xlsx workbook.');
  const count = buffer.readUInt16LE(eocd + 10), size = buffer.readUInt32LE(eocd + 12); let off = buffer.readUInt32LE(eocd + 16);
  if (!count || count > 100 || off + size > buffer.length) throw new Error('Workbook contains too many or invalid files.');
  const files = new Map(); let total = 0;
  for (let i = 0; i < count; i++) {
    if (buffer.readUInt32LE(off) !== 0x02014b50) throw new Error('Invalid workbook directory.');
    const method = buffer.readUInt16LE(off + 10), expectedCrc = buffer.readUInt32LE(off + 16), compSize = buffer.readUInt32LE(off + 20), rawSize = buffer.readUInt32LE(off + 24);
    const nl = buffer.readUInt16LE(off + 28), el = buffer.readUInt16LE(off + 30), cl = buffer.readUInt16LE(off + 32), localOff = buffer.readUInt32LE(off + 42);
    const name = buffer.subarray(off + 46, off + 46 + nl).toString('utf8'); off += 46 + nl + el + cl;
    if (name.startsWith('/') || name.split('/').includes('..')) throw new Error('Invalid workbook path.');
    total += rawSize; if (total > 8 * 1024 * 1024) throw new Error('Workbook expands beyond the allowed size.');
    if (!['[Content_Types].xml', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml'].includes(name) && !/^xl\/worksheets\/sheet\d+\.xml$/.test(name)) continue;
    if (buffer.readUInt32LE(localOff) !== 0x04034b50) throw new Error('Invalid workbook file entry.');
    const lnl = buffer.readUInt16LE(localOff + 26), lel = buffer.readUInt16LE(localOff + 28), dataOff = localOff + 30 + lnl + lel;
    const packed = buffer.subarray(dataOff, dataOff + compSize);
    const data = method === 0 ? Buffer.from(packed) : method === 8 ? zlib.inflateRawSync(packed, { maxOutputLength: 8 * 1024 * 1024 }) : null;
    if (!data || data.length !== rawSize || crc32(data) !== expectedCrc) throw new Error('Unsupported or corrupt workbook compression.');
    files.set(name, data.toString('utf8'));
  }
  return files;
}
function readWorkbook(buffer) {
  const files = unzipEntries(buffer);
  const workbook = files.get('xl/workbook.xml') || '', rels = files.get('xl/_rels/workbook.xml.rels') || '';
  const sheetTag = workbook.match(/<sheet\b[^>]*r:id="([^"]+)"/);
  if (!sheetTag) throw new Error('Workbook has no worksheet.');
  const relRe = new RegExp(`<Relationship\\b(?=[^>]*\\bId="${sheetTag[1]}")[^>]*\\bTarget="([^"]+)"[^>]*/>`);
  const rel = rels.match(relRe); if (!rel) throw new Error('Worksheet reference is missing.');
  const target = rel[1].replace(/^\//, '').startsWith('xl/') ? rel[1].replace(/^\//, '') : path.posix.normalize(path.posix.join('xl', rel[1]));
  const sheet = files.get(target); if (!sheet) throw new Error('The first worksheet could not be read.');
  const shared = files.get('xl/sharedStrings.xml') || '';
  const sharedStrings = [...shared.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(m => [...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(t => decodeXml(t[1])).join(''));
  const result = [];
  for (const rowMatch of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const cell of rowMatch[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
      const attrs = cell[1], body = cell[2], ref = attrs.match(/\br="([A-Z]+)\d+"/i), type = (attrs.match(/\bt="([^"]+)"/) || [])[1] || 'n';
      if (!ref) continue;
      let col = 0; for (const ch of ref[1].toUpperCase()) col = col * 26 + ch.charCodeAt(0) - 64; col--;
      const v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      const inline = (body.match(/<is\b[^>]*>([\s\S]*?)<\/is>/) || [])[1];
      let value = '';
      if (type === 's') value = sharedStrings[Number(v)] ?? '';
      else if (type === 'inlineStr') value = [...String(inline || '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(t => decodeXml(t[1])).join('');
      else if (type === 'b') value = v === '1';
      else if (type === 'str' || type === 'e') value = decodeXml(v || '');
      else if (v !== undefined) value = Number(v);
      row[col] = value;
    }
    result.push(row.map(v => v === undefined ? '' : v));
  }
  if (!result.length) throw new Error('The worksheet is empty.');
  return result;
}
module.exports = { createWorkbook, readWorkbook };
