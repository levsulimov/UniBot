// node scripts/import-knowledge.js saved.txt https://www.fa.ru/path/ "Title" 2026-09-21
// PDF/DOCX must first be exported to plain text and checked against the original.
import { readFileSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import { loadDocuments, officialSource } from '../src/knowledge.js';

const [file, url, title, checkedAt, role] = process.argv.slice(2);
const source = { url, checkedAt, period: null };
if (!file || !['.txt', '.md', '.html', '.htm'].includes(extname(file).toLowerCase()) ||
  !officialSource(source) || !title?.trim() || title.length > 200 ||
  (role && !['applicant', 'freshman'].includes(role))) {
  throw new Error('Usage: node scripts/import-knowledge.js <txt|md|html> <official HTTPS URL> <title> <YYYY-MM-DD> [applicant|freshman]');
}
let text = readFileSync(file, 'utf8');
if (/\.html?$/i.test(file)) {
  text = text.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] || text;
  text = text.replace(/<(script|style|nav|header|footer)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(?:p|div|li|h[1-6]|tr)>|<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
text = text.replace(/[\t ]+/g, ' ').replace(/\n\s*\n/g, '\n\n').trim();
if (!text || text.length > 200000) throw new Error('Document must contain 1–200000 text characters');
const documents = loadDocuments().filter(doc => doc.source.url !== url);
documents.push({ title, text, source, ...(role ? { role } : {}) });
if (documents.length > 500) throw new Error('Too many documents');
writeFileSync(new URL('../content/knowledge.json', import.meta.url), JSON.stringify({ documents }, null, 2) + '\n');
console.log(`Imported document (${text.length} characters). Review content/knowledge.json before deployment.`);
