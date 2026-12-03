import { pdf, stream, fixtures } from './fixtures.mjs';
import { deflateSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const link = action => pdf({ page: '/Annots [6 0 R]', extra: [`<< /Type /Annot /Subtype /Link /Rect [0 0 100 100] /A ${action} >>`] });
const linked = value => link(`<< /S /URI /URI (${value}) >>`);
function incremental(original) {
  const prior = Number(original.toString('latin1').match(/startxref\n(\d+)\n%%EOF/)[1]);
  const object = Buffer.from('6 0 obj\n<< /Producer (Fictional exporter) /A (plain metadata) /Next (plain metadata) >>\nendobj\n');
  return Buffer.concat([original, object, Buffer.from(`xref\n6 1\n${String(original.length).padStart(10,'0')} 00000 n \ntrailer\n<< /Root 1 0 R /Info 6 0 R /Size 7 /Prev ${prior} >>\nstartxref\n${original.length+object.length}\n%%EOF\n`)]);
}
const ascii85 = bytes => {
  let result = '';
  for(let i=0;i<bytes.length;i+=4){const n=Math.min(4,bytes.length-i),padded=Buffer.alloc(4);bytes.copy(padded,0,i,i+n);let value=padded.readUInt32BE();const chars=Array(5);for(let j=4;j>=0;j--){chars[j]=String.fromCharCode(value%85+33);value=Math.floor(value/85);}result+=chars.slice(0,n+1).join('');}
  return Buffer.from(result+'~>');
};
const runLength = bytes => {const chunks=[];for(let i=0;i<bytes.length;i+=128){const part=bytes.subarray(i,i+128);chunks.push(Buffer.from([part.length-1]),part);}return Buffer.concat([...chunks,Buffer.from([128])]);};
const lzw = bytes => {const codes=[256];for(let i=0;i<bytes.length;i++){if(i&&i%200===0)codes.push(256);codes.push(bytes[i]);}codes.push(257);let bits=codes.map(n=>n.toString(2).padStart(9,'0')).join('');bits=bits.padEnd(Math.ceil(bits.length/8)*8,'0');return Buffer.from(bits.match(/.{8}/g).map(b=>parseInt(b,2)));};

export async function fixturesV2(){
  const base=await fixtures();
  const provenance=JSON.parse(await readFile(new URL('./exports/provenance.json',import.meta.url),'utf8'));
  const exports=[];
  for(const [filename,sha] of Object.entries(provenance.files)){
    const bytes=await readFile(new URL('./exports/'+filename,import.meta.url));
    if(createHash('sha256').update(bytes).digest('hex')!==sha)throw Error('Fixture provenance mismatch');
    exports.push(['reportlab-'+filename,bytes,'passed']);
  }
  const {default:sharp}=await import('sharp');
  const photograph=await sharp({create:{width:1024,height:1024,channels:3,background:'#0D7568'}}).jpeg().toBuffer();
  const content=Buffer.from('BT /F1 18 Tf 72 700 Td (Fictional business pricing guide) Tj ET');
  const cases=[
    ...exports,
    ['image-heavy-guide',pdf({resources:'/XObject << '+Array.from({length:12},(_,i)=>`/Photo${i} ${6+i} 0 R`).join(' ')+' >>',content:stream(Buffer.from(Array.from({length:12},(_,i)=>`q 100 0 0 100 ${i%4*120} ${Math.floor(i/4)*120} cm /Photo${i} Do Q`).join('\n'))),extra:Array.from({length:12},()=>stream(photograph,'/Type /XObject /Subtype /Image /Width 1024 /Height 1024 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode'))}),'passed'],
    ...base.filter(c=>!['email-link','internal-navigation','external-reference-rule'].includes(c.name)).map(c=>({...c,...(['https-link','empty-annotations'].includes(c.name)?{status:'passed',reason:null}:{} )})),
    ['https-annotation',linked('https://example.test/welcome?guide=1#prices'),'passed'],
    ['mailto-annotation',linked('mailto:hello@example.test'),'passed'],
    ['tel-annotation',linked('tel:+1-407-555-0100'),'passed'],
    ['goto-annotation',link('<< /S /GoTo /D [3 0 R /Fit] >>'),'passed'],
    ['direct-destination',pdf({page:'/Annots [<< /Subtype /Link /Rect [0 0 10 10] /Dest [3 0 R /XYZ null null null] >>]'}),'passed'],
    ['named-destination',pdf({catalog:'/Names << /Dests << /Names [(pricing) [3 0 R /FitH null]] >> >>',page:'/Annots [<< /Subtype /Link /Rect [0 0 10 10] /Dest (pricing) >>]'}),'passed'],
    ['legacy-named-destination',pdf({catalog:'/Dests << /pricing [3 0 R /Fit] >>',page:'/Annots [<< /Subtype /Link /Rect [0 0 10 10] /Dest /pricing >>]'}),'passed'],
    ['bookmarks-with-siblings',pdf({catalog:'/Outlines 6 0 R',extra:['<< /Type /Outlines /First 7 0 R /Last 8 0 R /Count 2 >>','<< /Title (Welcome) /Parent 6 0 R /Next 8 0 R /Dest [3 0 R /Fit] >>','<< /Title (Pricing) /Parent 6 0 R /Prev 7 0 R /A << /S /URI /URI (https://example.test/pricing) >> >>']}),'passed'],
    ['highlight-and-note',pdf({page:'/Annots [<< /Type /Annot /Subtype /Highlight /Rect [0 0 10 10] /QuadPoints [0 0 10 0 0 10 10 10] /Contents (Fictional highlight) >> << /Subtype /Text /Rect [20 20 30 30] /Contents (Fictional note) >>]'}),'passed'],
    ['harmless-dictionary-names',pdf({catalog:'/FictionalMetadata << /A (plain text) /Next (not an action chain) /Prev 0 /JS (not a script context) >>'}),'passed'],
    ['incremental-info-update',incremental(pdf()),'passed'],
    ['indirect-https-action',pdf({page:'/Annots [6 0 R]',extra:['<< /Subtype /Link /Rect [0 0 10 10] /A 7 0 R >>','<< /S /URI /URI 8 0 R >>','(https://example.test/guide)']}),'passed'],
    ['hex-string-uri',link('<< /S /URI /URI <'+Buffer.from('https://example.test/guide').toString('hex')+'> >>'),'passed'],
    ['asciihex-stream',pdf({content:stream(Buffer.from(content.toString('hex')+'>'),'/Filter /ASCIIHexDecode')}),'passed'],
    ['ascii85-stream',pdf({content:stream(ascii85(content),'/Filter /ASCII85Decode')}),'passed'],
    ['runlength-stream',pdf({content:stream(runLength(content),'/Filter /RunLengthDecode')}),'passed'],
    ['lzw-stream',pdf({content:stream(lzw(content),'/Filter /LZWDecode')}),'passed'],
    ['two-filter-stream',pdf({content:stream(ascii85(deflateSync(content)),'/Filter [/ASCII85Decode /FlateDecode]')}),'passed'],
    ...['http://example.test','javascript:alert','file:///fictional','data:text/plain,fictional','https://user:pass@example.test','https://127.0.0.1/','https://localhost/','https://example.test/%0d%0aX','https://example.test/%zz','mailto:hello@example.test?bcc=other@example.test','tel:+123;ext=4','//example.test','https://fictional.local./','https://fictional.internal./'].map((value,i)=>['unsafe-uri-'+i,linked(value),'rejected','UNSAFE_REFERENCE']),
    ['catalog-uri-action',pdf({catalog:'/A << /S /URI /URI (https://example.test) >>'}),'rejected','UNSUPPORTED_FEATURE'],
    ['automatic-https',pdf({catalog:'/OpenAction << /S /URI /URI (https://example.test) >>'}),'rejected','ACTIVE_CONTENT'],
    ['page-additional-action',pdf({page:'/AA << /O << /S /URI /URI (https://example.test) >> >>'}),'rejected','ACTIVE_CONTENT'],
    ['encoded-javascript-key',pdf({catalog:'/Open#41ction << /S /Java#53cript /J#53 (fictional) >>'}),'rejected','ACTIVE_CONTENT'],
    ['indirect-script-action',pdf({page:'/Annots [6 0 R]',extra:['<< /Subtype /Link /Rect [0 0 10 10] /A 7 0 R >>','<< /S 8 0 R /JS (fictional) >>','/JavaScript']}),'rejected','ACTIVE_CONTENT'],
    ['action-chain',link('<< /S /URI /URI (https://example.test) /Next << /S /GoTo /D [3 0 R /Fit] >> >>'),'rejected','UNSUPPORTED_FEATURE'],
    ['indirect-action-chain',pdf({page:'/Annots [6 0 R]',extra:['<< /Subtype /Link /Rect [0 0 10 10] /A 7 0 R >>','<< /S /URI /URI (https://example.test) /Next 8 0 R >>','<< /S /GoTo /D [3 0 R /Fit] >>']}),'rejected','UNSUPPORTED_FEATURE'],
    ['remote-navigation',link('<< /S /GoToR /F (fictional.pdf) /D [0 /Fit] >>'),'rejected','UNSAFE_REFERENCE'],
    ['launch-action',link('<< /S /Launch /F (fictional.exe) >>'),'rejected','ACTIVE_CONTENT'],
    ['ambiguous-link',pdf({page:'/Annots [<< /Subtype /Link /Rect [0 0 10 10] /Dest [3 0 R /Fit] /A << /S /URI /URI (https://example.test) >> >>]'}),'rejected','MALFORMED_PDF'],
    ['non-page-destination',link('<< /S /GoTo /D [5 0 R /Fit] >>'),'rejected','MALFORMED_PDF'],
    ['missing-named-destination',link('<< /S /GoTo /D (missing) >>'),'rejected','MALFORMED_PDF'],
    ['xfa-form',pdf({catalog:'/AcroForm << /XFA (fictional) >>'}),'rejected','UNSUPPORTED_FORM'],
    ['widget',pdf({page:'/Annots [<< /Subtype /Widget /Rect [0 0 10 10] >>]'}),'rejected','UNSUPPORTED_FORM'],
    ['rich-media',pdf({page:'/Annots [<< /Subtype /RichMedia /Rect [0 0 10 10] >>]'}),'rejected','UNSUPPORTED_FEATURE'],
    ['reference-form-xobject',pdf({resources:'/XObject << /Form 6 0 R >>',extra:[stream(Buffer.from(''),' /Type /XObject /Subtype /Form /BBox [0 0 100 100] /Ref << /F (https://example.test/external.pdf) /Page 0 >>')]}),'rejected','UNSAFE_REFERENCE'],
    ['opi-image',pdf({resources:'/XObject << /Photo 6 0 R >>',extra:[stream(Buffer.from([0]),'/Type /XObject /Subtype /Image /Width 1 /Height 1 /BitsPerComponent 8 /ColorSpace /DeviceGray /OPI << /2.0 << /F (fictional.tif) >> >>')]}),'rejected','UNSAFE_REFERENCE'],
    ['external-output-profile',pdf({catalog:'/OutputIntents [<< /Type /OutputIntent /S /GTS_PDFX /OutputConditionIdentifier (Fictional) /DestOutputProfileRef << /URLs [(https://example.test/profile.icc)] >> >>]'}),'rejected','UNSAFE_REFERENCE'],
    ['string-action-subtype',link('<< /S (URI) /URI (https://example.test) >>'),'rejected','UNSUPPORTED_FEATURE'],
    ['invalid-annotation-type',pdf({page:'/Annots [<< /Type /Page /Subtype /Link /Rect [0 0 10 10] >>]'}),'rejected','MALFORMED_PDF'],
    ['note-with-action',pdf({page:'/Annots [<< /Subtype /Text /Rect [0 0 10 10] /A << /S /URI /URI (https://example.test) >> >>]'}),'rejected','UNSUPPORTED_FEATURE'],
    ['duplicate-key',pdf({catalog:'/Pages 2 0 R /Pages 2 0 R'}),'rejected','MALFORMED_PDF'],
    ['filter-depth',pdf({content:stream(Buffer.from(ascii85(deflateSync(content)).toString('hex')+'>'),'/Filter [/ASCIIHexDecode /ASCII85Decode /FlateDecode]')}),'rejected','MALFORMED_PDF'],
  ];
  return cases.map(c=>Array.isArray(c)?{name:c[0],bytes:c[1],status:c[2],reason:c[3]??null}:c);
}
