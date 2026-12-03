import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pdf, stream } from './fixtures.mjs';

const box = (type, data) => { const h=Buffer.alloc(8);h.writeUInt32BE(data.length+8);h.write(type,4);return Buffer.concat([h,data]); };
function nestedPayload(data){
  const result=[];
  for(let p=0;p<data.length;){const n=data.readUInt32BE(p),type=data.toString('ascii',p+4,p+8),body=data.subarray(p+8,p+n);
    if(type==='jumb' && body.includes(Buffer.from('c2pa.actions.v2')) && body.toString('ascii',4,8)==='jumd' && body.indexOf(Buffer.from('c2pa.actions.v2'))<80){
      const description=Buffer.concat([Buffer.from('40cb0c32bb8a489da70b2ad6f47f4369','hex'),Buffer.from([3]),Buffer.from('c2pa.embedded-data\0')]);
      result.push(box('jumb',Buffer.concat([box('jumd',description),box('bidb',Buffer.from('%PDF-1.4 arbitrary nested document'))])));
    }else result.push(box(type,type==='jumb'?nestedPayload(body):body));p+=n;
  }return Buffer.concat(result);
}
const attached=(bytes, {af='[6 0 R]',extra=[],filespec=''}={})=>pdf({catalog:`/AF ${af} /Names << /EmbeddedFiles 8 0 R >>`,extra:[
  `<< /Type /Filespec /AFRelationship /C2PA_Manifest /F (Content Credentials) /EF << /F 7 0 R >> ${filespec} >>`,
  stream(bytes,'/Type /EmbeddedFile /Subtype /application#2Fc2pa'),
  '<< /Names [(Content Credentials) 6 0 R] >>',...extra]});
export async function fixturesV3(){
 const genuine=await readFile(new URL('./c2pa/fictional-signed.pdf',import.meta.url));
 const manifest=await readFile(new URL('./c2pa/fictional-manifest.c2pa',import.meta.url));
 const provenance=JSON.parse(await readFile(new URL('./c2pa/provenance.json',import.meta.url),'utf8'));
 for(const [name,bytes] of [['fictional-signed.pdf',genuine],['fictional-manifest.c2pa',manifest]])if(createHash('sha256').update(bytes).digest('hex')!==provenance.files[name])throw Error('C2PA fixture hash mismatch');
 const external=Buffer.from(manifest);const prefix=Buffer.from('self#jumbf=c2pa.assertions/');const offset=external.indexOf(prefix);if(offset<0)throw Error('Missing local fixture reference');Buffer.from('file:///'+'.'.repeat(prefix.length-8)).copy(external,offset);
 return [
  ['genuine-independent-signed-pdf',genuine,'passed',null],
  ['unchanged-genuine-store-in-fictional-wrapper',attached(manifest),'passed',null],
  ['ordinary-attachment',pdf({catalog:'/AF [6 0 R]',extra:['<< /Type /Filespec /F (ordinary.txt) /EF << /F 7 0 R >> >>',stream(Buffer.from('ordinary attachment'))]}),'rejected','EMBEDDED_FILES'],
  ['spoofed-labels',attached(Buffer.from('MZ arbitrary executable payload')),'rejected','C2PA_MALFORMED'],
  ['malformed-manifest',attached(manifest.subarray(0,manifest.length-1)),'rejected','C2PA_MALFORMED'],
  ['nested-payload',attached(nestedPayload(manifest)),'rejected','C2PA_UNSUPPORTED'],
  ['additional-association',attached(manifest,{af:'[6 0 R 9 0 R]',extra:['<< /Type /Filespec /F (extra.txt) >>']}),'rejected','EMBEDDED_FILES'],
  ['orphan-attachment',attached(manifest,{extra:['<< /Type /Filespec /F (orphan.txt) >>']}),'rejected','EMBEDDED_FILES'],
  ['aliased-manifest',attached(manifest,{filespec:'/Other 7 0 R'}),'rejected','C2PA_UNSUPPORTED'],
  ['unsafe-attachment-filename',attached(manifest,{filespec:'/UF (manifest.html)'}),'rejected','C2PA_UNSUPPORTED'],
  ['manifest-size-limit',attached(Buffer.alloc(1048577)),'rejected','DOCUMENT_LIMIT'],
  ['external-reference',attached(external),'rejected','C2PA_UNSUPPORTED'],
 ].map(([name,bytes,status,reason])=>({name,bytes,status,reason}));
}
