// This profile admits bounded provenance data, not provenance authenticity.
// cbor2 and asn1crypto are pinned in scripts/fixtures/pdf-inspection/c2pa-requirements.txt.
export const pdfC2paProfile = String.raw`
import base64, struct, io
from importlib.metadata import version as package_version

def c2pa_view(document):
    global stage
    stage = 'features'
    objects = document.get('qpdf', [None, None])[1]
    if not isinstance(objects, dict):
        reject('MALFORMED_PDF')
    ref_pattern = re.compile(r'^[1-9][0-9]* [0-9]+ R$')
    def obj(ref):
        if not isinstance(ref, str) or not ref_pattern.fullmatch(ref):
            reject('C2PA_UNSUPPORTED')
        value = objects.get('obj:' + ref)
        if not isinstance(value, dict) or set(value) not in ({'value'},{'stream'}):
            reject('MALFORMED_PDF')
        return value
    catalog_ref = objects.get('trailer', {}).get('value', {}).get('/Root')
    catalog = obj(catalog_ref).get('value', {})
    if '/AF' not in catalog:
        return document
    # A revision-aware attachment enumerator is deliberately not part of profile 1.
    if '/Prev' in objects['trailer']['value'] or INPUT.read_bytes().count(b'startxref') != 1:
        reject('C2PA_UNSUPPORTED')
    af = catalog['/AF']
    if not isinstance(af, list) or len(af) != 1:
        reject('EMBEDDED_FILES')
    file_ref = af[0]
    filespec = obj(file_ref).get('value')
    if not isinstance(filespec, dict) or filespec.get('/Type') not in ('/Filespec','/FileSpec') or filespec.get('/AFRelationship') != '/C2PA_Manifest':
        reject('EMBEDDED_FILES')
    if set(filespec) - {'/Type','/Subtype','/AFRelationship','/EF','/F','/UF','/Desc'} or filespec.get('/Subtype','/application/c2pa') != '/application/c2pa':
        reject('C2PA_UNSUPPORTED')
    if any(not isinstance(filespec[k], str) or not filespec[k].startswith('u:') or len(filespec[k]) > 1024 for k in ('/F','/UF','/Desc') if k in filespec):
        reject('C2PA_UNSUPPORTED')
    # Viewers may hand an extracted attachment to an application by filename.
    # A manifest must not masquerade as HTML, a script, or a filesystem path.
    for key in ('/F','/UF'):
        if key in filespec and not re.fullmatch(r'u:[A-Za-z0-9 _-]{1,128}(?:\.c2pa)?',filespec[key]):
            reject('C2PA_UNSUPPORTED')
    ef = filespec.get('/EF')
    if not isinstance(ef, dict) or not ef or set(ef) - {'/F','/UF'}:
        reject('EMBEDDED_FILES')
    stream_ref = ef.get('/F')
    if stream_ref is None or any(v != stream_ref for v in ef.values()):
        reject('EMBEDDED_FILES')
    stream = obj(stream_ref).get('stream')
    if not isinstance(stream, dict) or set(stream) != {'dict','data'} or not isinstance(stream.get('dict'), dict):
        reject('MALFORMED_PDF')
    desc = stream['dict']
    if set(desc) - {'/Type','/Subtype','/Length','/DL','/Params','/Filter'} or desc.get('/Type','/EmbeddedFile') != '/EmbeddedFile' or desc.get('/Subtype','/application/c2pa') != '/application/c2pa':
        reject('C2PA_UNSUPPORTED')
    if desc.get('/Filter') not in (None, '/FlateDecode'):
        reject('C2PA_UNSUPPORTED')
    params = desc.get('/Params', {})
    if not isinstance(params, dict) or set(params) - {'/Size','/CheckSum','/CreationDate','/ModDate'}:
        reject('C2PA_UNSUPPORTED')
    for key in ('/Length','/DL'):
        if key in desc and (type(desc[key]) is not int or not 0<=desc[key]<=15728640):
            reject('C2PA_MALFORMED')
    for key,value in params.items():
        if key == '/Size':
            if type(value) is not int or not 0<=value<=1048576: reject('C2PA_MALFORMED')
        elif not isinstance(value,str) or not value.startswith(('u:','b:')) or len(value)>4096:
            reject('C2PA_UNSUPPORTED')
    names_ref = catalog.get('/Names')
    names = obj(names_ref).get('value') if isinstance(names_ref, str) else names_ref
    if not isinstance(names, dict) or '/EmbeddedFiles' not in names:
        reject('EMBEDDED_FILES')
    tree_ref = names['/EmbeddedFiles']
    tree = obj(tree_ref).get('value')
    pairs = tree.get('/Names') if isinstance(tree, dict) else None
    if not isinstance(tree, dict) or set(tree) - {'/Names','/Limits'} or not isinstance(pairs, list) or len(pairs) != 2 or pairs[1] != file_ref or not isinstance(pairs[0], str) or not pairs[0].startswith('u:'):
        reject('EMBEDDED_FILES')
    if '/Limits' in tree and tree['/Limits'] != [pairs[0],pairs[0]]:
        reject('C2PA_MALFORMED')
    if pairs[0] not in (filespec.get('/F'),filespec.get('/UF')):
        reject('C2PA_UNSUPPORTED')
    # Protected objects may have only the recognized incoming graph edges.
    expected = {file_ref: 2, stream_ref: len(ef), tree_ref: 1}
    if len(expected) != 3 or catalog_ref in expected or isinstance(names_ref,str) and names_ref in expected:
        reject('EMBEDDED_FILES')
    counts = dict.fromkeys(expected, 0)
    pending = [objects]; nodes = 0
    while pending:
        value = pending.pop(); nodes += 1
        if nodes > 120000 or len(objects) > 12000:
            reject('DOCUMENT_LIMIT')
        if isinstance(value, str) and value in counts:
            counts[value] += 1
        elif isinstance(value, dict):
            if value.get('/Type') in ('/Filespec','/FileSpec','/EmbeddedFile') and value is not filespec and value is not desc:
                reject('EMBEDDED_FILES')
            pending.extend(value.values())
        elif isinstance(value, list):
            pending.extend(value)
    if counts != expected:
        reject('EMBEDDED_FILES')
    encoded = stream.get('data')
    if not isinstance(encoded, str) or len(encoded) > 1398104:
        reject('DOCUMENT_LIMIT')
    try:
        payload = base64.b64decode(encoded, validate=True)
    except ValueError:
        reject('C2PA_MALFORMED')
    if not payload or len(payload) > 1048576:
        reject('DOCUMENT_LIMIT')
    if '/Size' in params and params['/Size'] != len(payload):
        reject('C2PA_MALFORMED')
    c2pa_manifest(payload)
    # Change only the in-memory inspection view. Never rewrite original PDF bytes.
    view = dict(objects)
    clean_catalog = dict(catalog); clean_catalog.pop('/AF')
    clean_names = dict(names); clean_names.pop('/EmbeddedFiles')
    if isinstance(names_ref, str):
        view['obj:' + names_ref] = {'value': clean_names}
    else:
        clean_catalog['/Names'] = clean_names
    view['obj:' + catalog_ref] = {'value': clean_catalog}
    for ref in expected:
        view['obj:' + ref] = {'value': None}
    return {'qpdf': [document['qpdf'][0], view]}

def c2pa_manifest(payload):
    # No parser import, filesystem resolver or network client is supplied an asset URI.
    if package_version('cbor2') != '6.3.0' or package_version('asn1crypto') != '1.5.1':
        unavailable()
    import cbor2
    from asn1crypto import x509
    total_boxes = 0
    def boxes(data, depth=0):
        nonlocal total_boxes
        if depth > 16:
            reject('DOCUMENT_LIMIT')
        result = []; pos = 0
        while pos < len(data):
            total_boxes += 1
            if total_boxes > 4096:
                reject('DOCUMENT_LIMIT')
            if len(data)-pos < 8:
                reject('C2PA_MALFORMED')
            size, kind = struct.unpack_from('>I4s', data, pos)
            if size < 8 or size > len(data)-pos:
                reject('C2PA_MALFORMED')
            body = data[pos+8:pos+size]
            result.append((kind, boxes(body,depth+1) if kind == b'jumb' else body, data[pos:pos+size]))
            pos += size
        return result
    def container(value, uuid):
        if value[0] != b'jumb' or len(value[1]) < 2:
            reject('C2PA_MALFORMED')
        children = value[1]; kind, desc, _ = children[0]
        if kind != b'jumd' or not isinstance(desc, bytes) or len(desc) < 19 or desc[:16].hex() != uuid or desc[16] not in (3,19):
            reject('C2PA_UNSUPPORTED')
        try:
            end = desc.index(b'\0',17)
            label = desc[17:end].decode('utf8')
        except (UnicodeError,ValueError):
            reject('C2PA_MALFORMED')
        tail = desc[end+1:]
        if desc[16] == 3 and tail or desc[16] == 19 and (len(tail) != 24 or tail[:8] != b'\x00\x00\x00\x18c2sh'):
            reject('C2PA_UNSUPPORTED')
        if not label or '\0' in label or len(label) > 256:
            reject('C2PA_MALFORMED')
        return label, children[1:]
    def decode(data):
        if len(data) > 262144:
            reject('DOCUMENT_LIMIT')
        # Preflight primitive framing before the general decoder allocates containers.
        position = 0; nodes = 0
        def item(depth=0):
            nonlocal position, nodes
            nodes += 1
            if depth > 24 or nodes > 8192:
                reject('DOCUMENT_LIMIT')
            if position >= len(data):
                reject('C2PA_MALFORMED')
            first = data[position]; position += 1; major, n = first >> 5, first & 31
            if n >= 28:
                reject('C2PA_UNSUPPORTED')
            if n >= 24:
                width = 1 << (n-24)
                if position+width > len(data):
                    reject('C2PA_MALFORMED')
                n = int.from_bytes(data[position:position+width], 'big'); position += width
            if major in (2,3):
                if n > 65536 or position+n > len(data):
                    reject('C2PA_MALFORMED')
                position += n
            elif major in (4,5):
                if n > 4096:
                    reject('DOCUMENT_LIMIT')
                for _ in range(n * (2 if major == 5 else 1)): item(depth+1)
            elif major == 6:
                if n != 18:
                    reject('C2PA_UNSUPPORTED')
                item(depth+1)
            elif major == 7 and first not in (0xf4,0xf5,0xf6):
                reject('C2PA_UNSUPPORTED')
        item()
        if position != len(data):
            reject('C2PA_MALFORMED')
        source = io.BytesIO(data)
        try:
            return cbor2.CBORDecoder(source,max_depth=24,allow_indefinite=False,allow_duplicate_keys=False).decode()
        except (ValueError, cbor2.CBORDecodeError):
            reject('C2PA_MALFORMED')
    def record(value, allowed, required=()):
        if not isinstance(value, dict) or set(value)-set(allowed) or not set(required)<=set(value):
            reject('C2PA_UNSUPPORTED')
    def bounded_text(value):
        if not isinstance(value,str) or not value or len(value)>4096 or any(ord(c)<32 for c in value):
            reject('C2PA_MALFORMED')
    def hash_ref(value):
        record(value, ('url','hash','alg'), ('url','hash'))
        bounded_text(value['url'])
        if not value['url'].startswith('self#jumbf=') or any(x in value['url'] for x in ('..','\\','%','?')):
            reject('C2PA_UNSUPPORTED')
        if value.get('alg','sha256')!='sha256' or not isinstance(value['hash'],bytes) or len(value['hash'])!=32:
            reject('C2PA_UNSUPPORTED')
    top = boxes(payload)
    if len(top)!=1:
        reject('C2PA_MALFORMED')
    label, manifests = container(top[0], '6332706100110010800000aa00389b71')
    if label!='c2pa' or not 1<=len(manifests)<=8:
        reject('C2PA_UNSUPPORTED')
    from collections.abc import Mapping
    def fields(value, allowed, required=()):
        if not isinstance(value,Mapping) or set(value)-set(allowed) or not set(required)<=set(value):
            reject('C2PA_UNSUPPORTED')
    def leaf(value, uuid):
        name, children = container(value,uuid)
        if len(children)!=1 or children[0][0]!=b'cbor':
            reject('C2PA_UNSUPPORTED')
        return name, decode(children[0][1])
    def plain(value, depth=0):
        if depth>8: reject('DOCUMENT_LIMIT')
        if isinstance(value,str): bounded_text(value)
        elif value is None or isinstance(value,(bool,int)): pass
        elif isinstance(value,Mapping):
            for k,v in value.items(): bounded_text(k); plain(v,depth+1)
        elif isinstance(value,(list,tuple)):
            for v in value: plain(v,depth+1)
        else: reject('C2PA_UNSUPPORTED')
    manifest_ids=set(); references=[]; ingredient_edges={}
    for manifest in manifests:
        identifier, parts=container(manifest,'63326d6100110010800000aa00389b71')
        if not re.fullmatch(r'urn:uuid:[0-9a-f-]{36}',identifier) or identifier in manifest_ids or len(parts)!=3:
            reject('C2PA_UNSUPPORTED')
        manifest_ids.add(identifier)
        ingredient_edges[identifier]=[]
        assertion_label, assertions=container(parts[0],'6332617300110010800000aa00389b71')
        claim_label, claim=leaf(parts[1],'6332636c00110010800000aa00389b71')
        sig_label, sig=leaf(parts[2],'6332637300110010800000aa00389b71')
        if assertion_label!='c2pa.assertions' or claim_label!='c2pa.claim' or sig_label!='c2pa.signature' or not 1<=len(assertions)<=64:
            reject('C2PA_UNSUPPORTED')
        fields(claim,('dc:title','dc:format','instanceID','claim_generator','claim_generator_info','signature','assertions','alg'),('signature','assertions','alg'))
        if claim['alg']!='sha256' or claim['signature'] not in ('self#jumbf=c2pa.signature','self#jumbf=/c2pa/'+identifier+'/c2pa.signature') or not isinstance(claim['assertions'],list) or len(claim['assertions'])!=len(assertions):
            reject('C2PA_UNSUPPORTED')
        for key in ('dc:title','dc:format','instanceID','claim_generator'):
            if key in claim: bounded_text(claim[key])
        if claim.get('claim_generator_info') is not None:
            info=claim['claim_generator_info']
            if not isinstance(info,list) or len(info)>8: reject('C2PA_UNSUPPORTED')
            for generator in info:
                fields(generator,('name','version','org.contentauth.c2pa_rs'),('name',))
                for text_value in generator.values(): bounded_text(text_value)
        labels=set()
        for assertion in assertions:
            name,value=leaf(assertion,'63626f7200110010800000aa00389b71')
            if name in labels: reject('C2PA_MALFORMED')
            labels.add(name)
            if name in ('c2pa.actions','c2pa.actions.v2'):
                fields(value,('actions','metadata'),('actions',))
                if not isinstance(value['actions'],list) or not 1<=len(value['actions'])<=64: reject('C2PA_UNSUPPORTED')
                for action in value['actions']:
                    fields(action,('action','softwareAgent','digitalSourceType','when','parameters'),('action',))
                    # Parameters are exporter-specific and cannot safely be treated
                    # as arbitrary opaque data in the initial admission profile.
                    if 'parameters' in action: reject('C2PA_UNSUPPORTED')
                    for text_value in action.values(): bounded_text(text_value)
                if 'metadata' in value:
                    fields(value['metadata'],('dateTime','reviewRatings'))
                    if value['metadata'].get('reviewRatings',[])!=[]: reject('C2PA_UNSUPPORTED')
                    plain(value['metadata'])
            elif name=='c2pa.hash.data':
                fields(value,('exclusions','name','alg','hash','pad'),('exclusions','alg','hash'))
                if value['alg']!='sha256' or not isinstance(value['hash'],bytes) or len(value['hash'])!=32 or not isinstance(value['exclusions'],list) or len(value['exclusions'])>32:
                    reject('C2PA_UNSUPPORTED')
                for exclusion in value['exclusions']:
                    fields(exclusion,('start','length'),('start','length'))
                    if any(type(n) is not int or n<0 or n>15728640 for n in exclusion.values()): reject('C2PA_MALFORMED')
                if 'name' in value: bounded_text(value['name'])
                if 'pad' in value and (not isinstance(value['pad'],bytes) or len(value['pad'])>16384 or any(value['pad'])): reject('C2PA_UNSUPPORTED')
            elif name=='c2pa.ingredient':
                fields(value,('dc:title','dc:format','instanceID','relationship','c2pa_manifest'),('relationship','c2pa_manifest'))
                hash_ref(value['c2pa_manifest']); references.append(value['c2pa_manifest']['url'])
                ingredient_edges[identifier].append(value['c2pa_manifest']['url'].removeprefix('self#jumbf=/c2pa/'))
                for k,v in value.items():
                    if k!='c2pa_manifest': bounded_text(v)
            else:
                reject('C2PA_UNSUPPORTED')
        if 'c2pa.hash.data' not in labels: reject('C2PA_UNSUPPORTED')
        assertion_urls=set()
        for assertion in claim['assertions']:
            hash_ref(assertion)
            if assertion['url'] in assertion_urls or assertion['url'].removeprefix('self#jumbf=c2pa.assertions/') not in labels:
                reject('C2PA_MALFORMED')
            assertion_urls.add(assertion['url'])
        if not isinstance(sig,cbor2.CBORTag) or sig.tag!=18 or not isinstance(sig.value,(list,tuple)) or len(sig.value)!=4:
            reject('C2PA_MALFORMED')
        protected, headers, detached, signature=sig.value
        if not isinstance(protected,bytes) or detached is not None or not isinstance(signature,bytes) or len(signature) not in (64,96,132,256,384,512):
            reject('C2PA_UNSUPPORTED')
        algorithms=decode(protected)
        fields(algorithms,(1,33),(1,))
        if algorithms[1] not in (-7,-35,-36,-37,-38,-39,-8): reject('C2PA_UNSUPPORTED')
        sizes={-7:(64,),-35:(96,),-36:(132,),-8:(64,),-37:(256,384,512),-38:(256,384,512),-39:(256,384,512)}
        if len(signature) not in sizes[algorithms[1]]: reject('C2PA_MALFORMED')
        fields(headers,('x5chain','pad','sigTst'))
        if 33 in algorithms and 'x5chain' in headers: reject('C2PA_MALFORMED')
        chain=algorithms.get(33,headers.get('x5chain')); chain=[chain] if isinstance(chain,bytes) else chain
        if not isinstance(chain,(list,tuple)) or not 1<=len(chain)<=5: reject('C2PA_UNSUPPORTED')
        for certificate in chain:
            if not isinstance(certificate,bytes) or len(certificate)>16384: reject('C2PA_UNSUPPORTED')
            try:
                parsed=x509.Certificate.load(certificate,strict=True)
                if parsed.dump()!=certificate: reject('C2PA_MALFORMED')
                parsed.native
                if parsed['tbs_certificate']['subject_public_key_info']['algorithm']['algorithm'].native not in ('ec','rsa','ed25519') or parsed['signature_algorithm']['algorithm'].native not in ('sha256_ecdsa','sha384_ecdsa','sha512_ecdsa','sha256_rsa','sha384_rsa','sha512_rsa','rsassa_pss','ed25519'):
                    reject('C2PA_UNSUPPORTED')
                for extension in parsed['tbs_certificate']['extensions']:
                    if extension['extn_id'].native not in ('key_identifier','authority_key_identifier','key_usage','extended_key_usage','basic_constraints'):
                        reject('C2PA_UNSUPPORTED')
                    extension['extn_value'].parsed.native
            except (ValueError,TypeError): reject('C2PA_MALFORMED')
        if 'pad' in headers and (not isinstance(headers['pad'],bytes) or len(headers['pad'])>16384 or any(headers['pad'])): reject('C2PA_UNSUPPORTED')
        # Timestamp CMS containers require an additional audited payload profile.
        # Recognizing an ASN.1 envelope does not establish that its contents are safe.
        if 'sigTst' in headers: reject('C2PA_UNSUPPORTED')
    if any(url.removeprefix('self#jumbf=/c2pa/') not in manifest_ids for url in references):
        reject('C2PA_MALFORMED')
    def ingredients(identifier,path):
        if identifier in path: reject('C2PA_MALFORMED')
        for target in ingredient_edges[identifier]: ingredients(target,path | {identifier})
    for identifier in manifest_ids: ingredients(identifier,set())
`;
