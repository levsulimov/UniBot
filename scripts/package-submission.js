import { readdirSync, readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const roots=['README.md','package.json','package-lock.json','.env.example','.gitignore','.dockerignore','Dockerfile','Dockerfile.review','compose.yaml','compose.review.yaml','openapi.json','DATA-API.yaml','src','web','content','fixtures','test','scripts','docs','deploy'];
const files=[];
function walk(path){
 const entries=readdirSync(path,{withFileTypes:true});
 for(const e of entries){const p=join(path,e.name);if(e.isSymbolicLink())throw new Error('Symlinks are not allowed: '+p);if(e.isDirectory())walk(p);else files.push(p);}
}
for(const p of roots){if(!existsSync(p))throw new Error('Missing '+p);if(p.includes('.')||!['src','web','content','fixtures','test','scripts','docs','deploy'].includes(p))files.push(p);else walk(p);}
for(const p of files){
 if(/\.(sqlite|pem|key|log)$/i.test(p)||/(^|[\\/])\.env(?!\.example$)/.test(p))throw new Error('Private file in archive: '+p);
 if(/\.(png|pdf)$/i.test(p))continue;
 const s=readFileSync(p,'utf8');
 if(/sk-or-v1-[a-f0-9]{32,}/i.test(s)||/sk-[A-Za-z0-9]{40,}/.test(s)||/-----BEGIN (?:RSA |OPENSSH )?PRIVATE KEY-----/.test(s))throw new Error('Possible credential in '+p);
 if(/^\s*MAX_BOT_TOKEN\s*=\s*(?!replace-me\s*$)\S+/m.test(s))throw new Error('Bot token in '+p);
}
mkdirSync('submission',{recursive:true});
const manifest={team:'FinHub',product:'UniBot',createdAt:new Date().toISOString(),files:files.sort().map(path=>({path:path.replaceAll('\\','/'),sha256:createHash('sha256').update(readFileSync(path)).digest('hex')}))};
writeFileSync('submission/source-manifest.json',JSON.stringify(manifest,null,2)+'\n');
execFileSync('tar',['-czf','submission/unibot-source.tar.gz',...roots],{stdio:'inherit'});
const hash=createHash('sha256').update(readFileSync('submission/unibot-source.tar.gz')).digest('hex');
writeFileSync('submission/SHA256SUMS',`${hash}  unibot-source.tar.gz\n`);
console.log(`Source archive: ${files.length} files; SHA256 ${hash}`);
