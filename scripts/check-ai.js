import { loadConfig } from '../src/config.js';
import { loadContent } from '../src/content.js';
import { loadDocuments } from '../src/knowledge.js';
import { QuestionAnswerer } from '../src/question-answerer.js';

const config = loadConfig();
if (!config.openRouterApiKey) { console.error('OPENROUTER_API_KEY is not configured'); process.exit(1); }
const service = new QuestionAnswerer(loadContent(), {
  apiKey: config.openRouterApiKey, model: config.openRouterModel, documents: loadDocuments(),
});
// Public university question only. Never print configuration or authentication headers.
const result = await service.answer('Где заказать справку об обучении?', { role: 'freshman' });
const generated = result.text.includes('Ответ подготовлен ИИ');
console.log(generated ? 'AI OK: generated answer with source references' : 'AI unavailable or response rejected; source fallback is active');
process.exitCode = generated ? 0 : 1;
