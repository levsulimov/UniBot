import http from 'node:http';
import { createAppHandler } from '../src/mini-app.js';
import { loadContent, validateContent } from '../src/content.js';

const port = Number(process.env.PREVIEW_PORT || 3001);
const server = http.createServer(createAppHandler({ content: validateContent(loadContent()) }));
server.listen(port, '127.0.0.1', () => console.info(`Mini-app preview: http://127.0.0.1:${port}/app/ (no MAX polling)`));
process.once('SIGINT', () => server.close());
process.once('SIGTERM', () => server.close());
