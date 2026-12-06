import { loadContent, validateContent } from '../src/content.js';
import { loadDocuments } from '../src/knowledge.js';
validateContent(loadContent());
loadDocuments();
console.info('Content OK');
