const BASE = 'https://www.fa.ru';
export const EMPLOYEE_DIRECTORY_URL = `${BASE}/university/employee/`;

function plain(value) {
  return value.replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/gu, ' ').trim();
}

function normalized(value) {
  return plain(value).toLocaleLowerCase('ru-RU').replace(/ё/g, 'е');
}

export function matchingEmployee(name, candidate) {
  const requested = normalized(name).split(/\s+/u);
  const actual = normalized(candidate).split(/\s+/u);
  if (requested.length < 2 || actual.length < 2 || requested[0] !== actual[0]) return false;
  const tail = requested.slice(1).join(' ');
  const parts = /^(?:[а-я]\.?\s*){1,3}$/iu.test(tail)
    ? [...tail.replace(/[^а-я]/giu, '')] : requested.slice(1);
  return parts.every((part, index) => {
    const expected = part.replace(/\./g, '');
    return expected.length === 1 ? actual[index + 1]?.startsWith(expected) : actual[index + 1] === expected;
  });
}

export function employeeSearchResults(html) {
  return [...html.matchAll(/<article\b[^>]*class="[^"]*person-card[^"]*"[^>]*>([\s\S]*?)<\/article>/gi)]
    .map(([, card]) => {
      const name = card.match(/<h4\b[^>]*>([\s\S]*?)<\/h4>/i)?.[1];
      const path = card.match(/href="(\/university\/employee\/[a-z0-9-]+)"/i)?.[1];
      return name && path ? { name: plain(name), url: `${BASE}${path}` } : null;
    }).filter(Boolean);
}

export function employeeContacts(html) {
  const block = html.match(/<div\b[^>]*class="[^"]*staff-detail-block__person-wrapper[^"]*"[^>]*>([\s\S]*?)<div\b[^>]*class="[^"]*staff-detail-block__main/gi)?.[0] || '';
  const fields = [...block.matchAll(/<div\b[^>]*class="[^"]*ui-links(?:\s[^"]*)?"[^>]*>\s*<span\b[^>]*class="[^"]*ui-links__label[^"]*"[^>]*>([\s\S]*?)<\/span>([\s\S]*?)(?=<\/div>\s*<div\b[^>]*class="[^"]*ui-links|<\/div>\s*<\/div>)/gi)];
  const result = { email: null, phone: null };
  for (const [, label, body] of fields) {
    const value = plain(body);
    if (/e-?mail|почта/i.test(plain(label))) {
      result.email ||= value.match(/[\w.+-]+@fa\.ru\b/i)?.[0] || null;
    } else if (/телефон/i.test(plain(label))) {
      const phone = value.match(/\+?[\d\s()\-]{7,24}/)?.[0]?.trim();
      if (phone && phone.replace(/\D/g, '').length >= 7) result.phone ||= phone;
    }
  }
  return result;
}

export class EmployeeDirectory {
  constructor(fetchImpl = fetch) { this.fetch = fetchImpl; this.cache = new Map(); this.pending = new Map(); }
  async read(url) {
    const response = await this.fetch(url, { signal: AbortSignal.timeout(6000), headers: { Accept: 'text/html' } });
    if (!response.ok) throw new Error(`Employee directory HTTP ${response.status}`);
    const html = await response.text();
    if (html.length > 1_000_000) throw new Error('Employee directory response too large');
    return html;
  }
  async lookup(name) {
    const key = normalized(name);
    if (!/^[а-яa-z\s.\-]{3,100}$/iu.test(key)) return null;
    const cached = this.cache.get(key);
    if (cached && cached.until > Date.now()) return cached.value;
    if (this.pending.has(key)) return this.pending.get(key);
    if (this.pending.size >= 6) throw new Error('Employee directory busy');
    const operation = (async () => {
      const query = key.split(/\s+/u)[0];
      const searchUrl = new URL('/ajax/employees.php?blockId=19685', BASE);
      searchUrl.searchParams.set('search', query);
      const matches = employeeSearchResults(await this.read(searchUrl))
        .filter(person => matchingEmployee(name, person.name));
      const person = matches.length === 1 ? matches[0] : null;
      const value = person ? { ...person, ...employeeContacts(await this.read(person.url)) } : null;
      if (this.cache.size >= 256) this.cache.delete(this.cache.keys().next().value);
      this.cache.set(key, { value, until: Date.now() + (value ? 86400000 : 3600000) });
      return value;
    })().finally(() => this.pending.delete(key));
    this.pending.set(key, operation);
    return operation;
  }
}
