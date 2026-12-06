// Isolated reviewer entrypoint: no MAX polling, no credentials and no live RUZ requests.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { createAppHandler } from './mini-app.js';
import { loadContent, validateContent } from './content.js';
const fixture = JSON.parse(readFileSync(new URL('../fixtures/review-schedule.json', import.meta.url), 'utf8'));
const schedule = { async load(group, date) {
  return group.toUpperCase() === fixture.group
    ? { found: true, synthetic: true, notice: fixture.notice, group: fixture.group, lessons: fixture.lessons.map(lesson => ({ ...lesson, date })) }
    : { found: false, synthetic: true, notice: fixture.notice, group, lessons: [], suggestions: [fixture.group] };
} };
const handler = createAppHandler({ content: validateContent(loadContent()), schedule,
  employeeDirectory: { async lookup() { return null; } }, reviewMode: true });
const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ status: 'ok', mode: 'review', liveIntegrations: false })); return;
  }
  void handler(req, res);
});
server.listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1', () => console.info('REVIEW MODE: synthetic DEMO-1 schedule; MAX polling disabled'));
process.once('SIGINT', () => server.close());
process.once('SIGTERM', () => server.close());
