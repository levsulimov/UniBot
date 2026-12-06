import { writeFileSync } from 'node:fs';
const str = { type: 'string' }, obj = { type: 'object', additionalProperties: true };
const object = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required });
const ref = name => ({ $ref: `#/components/schemas/${name}` });
const response = (description, schema) => ({ description, content: { 'application/json': { schema } } });
const error = response('Request rejected or external service unavailable', ref('Error'));
const query = (name, schema = str, required = true) => ({ name, in: 'query', required, schema });
const paths = {};
function get(path, id, parameters, schema, failures = []) {
  paths[path] = { get: { operationId: id, parameters, responses: { 200: response('Success', schema), ...Object.fromEntries(failures.map(s => [s, error])) } } };
}
get('/health', 'health', [], object({ status: str, mode: str, liveIntegrations: { type: 'boolean' } }, ['status']), [503]);
get('/api/calculator/catalog', 'catalog', [], object(Object.fromEntries(['programs','calculator','prices','passingScores'].map(k => [k,obj]))));
get('/api/app/content', 'content', [], object(Object.fromEntries(['dates','dormitories','scholarships','study','events'].map(k => [k,obj]))));
get('/api/app/schedule', 'schedule', [query('group',{ type:'string',minLength:1,maxLength:64 }), query('date',{ type:'string',format:'date' },false), query('mode',{type:'string',enum:['day','map'],default:'day'},false)], ref('Schedule'), [400,503]);
get('/api/app/teacher', 'teacher', [query('name',{type:'string',minLength:3,maxLength:100})], object({ teacher: { ...object({ name:str,url:{type:'string',format:'uri'},email:{type:'string',nullable:true},phone:{type:'string',nullable:true} }), nullable:true } }), [400,503]);
for (const [path,id,schema,result] of [
  ['/api/app/profile','profile',object({initData:str,action:{type:'string',enum:['load','save']},group:str},['initData','action']),object({group:str,events:obj})],
  ['/api/calculator/state','calculatorState',object({initData:str,action:{type:'string',enum:['load','save']},state:ref('CalculatorState')},['initData','action']),{oneOf:[object({userId:str,state:{...ref('CalculatorState'),nullable:true}}),object({saved:{type:'boolean'}})]}],
]) {
  paths[path]={post:{operationId:id,description:'Requires current signed MAX initData in JSON. Save requires group (profile) or state (calculator). No bearer/API-key bypass.',requestBody:{required:true,content:{'application/json':{schema}}},responses:{200:response('Success',result),...Object.fromEntries([400,401,405,413,415,503].map(s=>[s,error]))}}};
}
const contract={openapi:'3.0.3',info:{title:'UniBot / FinHub API',version:'1.0.0',description:'Public reads; authenticated writes require signed MAX initData. Review mode uses synthetic DEMO-1 and never polls MAX.'},servers:[{url:'https://unibot-helper.ru'},{url:'http://localhost:3000',description:'Isolated review mode'}],paths,components:{schemas:{
 Error:object({error:str}),
 CalculatorState:object({scores:{type:'object',additionalProperties:{type:'integer',minimum:0,maximum:100}},filters:obj,page:{type:'integer'}},['scores']),
 Lesson:object({date:{type:'string',format:'date'},beginLesson:str,endLesson:str,discipline:str,auditorium:str,building:str,lecturer:str,subGroup:str},['date','beginLesson','endLesson','discipline']),
 Schedule:object({found:{type:'boolean'},group:str,date:{type:'string',format:'date'},finish:{type:'string',format:'date'},lessons:{type:'array',items:ref('Lesson')},buildings:{type:'array',items:obj},missing:{type:'integer'},source:{type:'string',format:'uri',nullable:true},synthetic:{type:'boolean'},notice:str,suggestions:{type:'array',items:str},ambiguous:{type:'boolean'}},['found','date','finish','buildings','missing','source']),
}}};
writeFileSync('openapi.json',JSON.stringify(contract,null,2)+'\n');
const checks=[
 {name:'catalog',method:'GET',path:'/api/calculator/catalog',role:'anonymous',parameters:{},expected:{status:[200],contentType:'application/json',required:['programs','calculator','prices','passingScores']}},
 {name:'content',method:'GET',path:'/api/app/content',role:'anonymous',parameters:{},expected:{status:[200],contentType:'application/json',required:['dates','dormitories','scholarships','study','events']}},
 {name:'invalid-group',method:'GET',path:'/api/app/schedule',role:'anonymous',parameters:{query:{group:''}},expected:{status:[400],contentType:'application/json',required:['error']}},
 {name:'reject-unsigned-profile',method:'POST',path:'/api/app/profile',role:'anonymous',parameters:{headers:{'Content-Type':'application/json'},body:{action:'load',initData:''}},expected:{status:[401],contentType:'application/json',required:['error']}},
 {name:'demo-schedule',environment:'review-only',method:'GET',path:'/api/app/schedule',role:'anonymous',parameters:{query:{group:'DEMO-1',date:'2026-09-29',mode:'day'}},expected:{status:[200],contentType:'application/json',required:['found','group','lessons']}},
];
writeFileSync('DATA-API.yaml',JSON.stringify({schemaVersion:'1.0',solution:'UniBot',team:'FinHub',baseUrl:'https://unibot-helper.ru',reviewBaseUrl:'http://localhost:3000',schemaNote:'JSON-compatible YAML 1.2. Field names must be checked against organizer template when supplied.',accounts:{anonymous:'No credentials',max_user:'Own MAX account; signed initData from actual application. Do not publish secrets.'},checks},null,2)+'\n');
