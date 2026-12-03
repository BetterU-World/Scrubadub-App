// QPDF JSON v2 has unambiguous names, strings and references. Never inspect raw
// stream contents or trust Producer metadata. Runs only inside the deny-all guest.
export const pdfSemanticValidation = String.raw`
import math, ipaddress
from urllib.parse import urlsplit

def validate_business_objects(document):
    global stage
    stage = 'features'
    if not isinstance(document, dict) or not isinstance(document.get('qpdf'), list) or len(document['qpdf']) != 2:
        unavailable()
    metadata, objects = document['qpdf']
    if not isinstance(metadata, dict) or metadata.get('jsonversion') != 2 or not isinstance(objects, dict) or 'trailer' not in objects:
        unavailable()
    measurements['objectCount'] = min(len(objects), 12001)
    if len(objects) > 12000:
        reject('DOCUMENT_LIMIT')
    reference = re.compile(r'^[1-9][0-9]* [0-9]+ R$')
    def resolve(value):
        seen = set()
        while isinstance(value, str) and reference.fullmatch(value):
            if value in seen:
                reject('MALFORMED_PDF')
            seen.add(value)
            if len(seen) > 48:
                reject('DOCUMENT_LIMIT')
            wrapper = objects.get('obj:' + value)
            if not isinstance(wrapper, dict) or set(wrapper) not in ({'value'}, {'stream'}):
                reject('MALFORMED_PDF')
            if 'stream' in wrapper:
                return wrapper
            value = wrapper['value']
        return value
    def dictionary(value):
        value = resolve(value)
        if not isinstance(value, dict) or 'stream' in value:
            reject('MALFORMED_PDF')
        return value
    def array(value):
        value = resolve(value)
        if not isinstance(value, list):
            reject('MALFORMED_PDF')
        return value
    def text(value):
        value = resolve(value)
        if not isinstance(value, str):
            reject('MALFORMED_PDF')
        if value.startswith('u:'):
            return value[2:]
        if value.startswith('b:'):
            try:
                return bytes.fromhex(value[2:]).decode('ascii')
            except (ValueError, UnicodeError):
                reject('UNSUPPORTED_FEATURE')
        reject('MALFORMED_PDF')
    def number(value):
        value = resolve(value)
        return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)
    def absent(obj, keys, reason):
        if any(key in obj for key in keys):
            reject(reason)
    def host(value):
        if not isinstance(value, str):
            reject('UNSAFE_REFERENCE')
        value = value.removesuffix('.')
        if not value or len(value) > 253 or value.lower() == 'localhost' or value.lower().endswith(('.localhost', '.local', '.internal')):
            reject('UNSAFE_REFERENCE')
        try:
            ipaddress.ip_address(value)
            reject('UNSAFE_REFERENCE')
        except ValueError:
            pass
        labels = value.split('.')
        if len(labels) < 2 or any(not re.fullmatch(r'[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?', label) for label in labels) or labels[-1].isdigit():
            reject('UNSAFE_REFERENCE')
    def uri(value):
        value = text(value)
        if not value.isascii() or len(value) > 2048 or re.search(r'[\x00-\x20\x7f\\]', value) or re.search(r'%(?:0[0-9a-f]|1[0-9a-f]|7f|5c)', value, re.I) or re.search(r'%(?![0-9a-f]{2})', value, re.I):
            reject('UNSAFE_REFERENCE')
        if value.lower().startswith('https://'):
            try:
                parsed = urlsplit(value)
                if parsed.scheme != 'https' or parsed.username is not None or parsed.password is not None or parsed.port not in (None, 443):
                    reject('UNSAFE_REFERENCE')
                host(parsed.hostname)
            except ValueError:
                reject('UNSAFE_REFERENCE')
        elif value.startswith('mailto:'):
            address = value[7:]
            if not re.fullmatch(r'[A-Za-z0-9._+\-]+@[A-Za-z0-9.\-]+', address):
                reject('UNSAFE_REFERENCE')
            host(address.split('@')[1])
        elif value.startswith('tel:'):
            if not re.fullmatch(r'\+?[0-9][0-9().\-]{2,31}', value[4:]):
                reject('UNSAFE_REFERENCE')
        else:
            reject('UNSAFE_REFERENCE')

    # Bound the entire normalized graph, including unreferenced objects. This pass
    # resolves scalar references but does not follow normal Parent backlinks.
    pending, nodes, typed_actions = [objects], 0, []
    action_names = {'/URI', '/GoTo', '/GoToR', '/GoToE', '/JavaScript', '/Launch', '/Named', '/SubmitForm', '/ResetForm', '/ImportData', '/Hide', '/SetOCGState', '/Rendition', '/Movie', '/Sound', '/Thread', '/Trans', '/GoTo3DView'}
    inert_annotations = {'/Text', '/Highlight', '/Underline', '/StrikeOut', '/Squiggly', '/FreeText', '/Ink', '/Line', '/Square', '/Circle', '/Polygon', '/PolyLine', '/Stamp', '/Caret', '/Popup'}
    all_annotations = []
    while pending:
        value = pending.pop()
        nodes += 1
        measurements['nodeCount'] = min(nodes, 120001)
        if nodes > 120000:
            reject('DOCUMENT_LIMIT')
        if isinstance(value, str) and reference.fullmatch(value):
            resolve(value)
        elif isinstance(value, list):
            pending.extend(value)
        elif isinstance(value, dict):
            kind, subtype, action_type = (resolve(value.get(key)) for key in ('/Type', '/Subtype', '/S'))
            if kind in ('/Filespec', '/EmbeddedFile') or ('/EF' in value and ('/F' in value or '/UF' in value)):
                reject('EMBEDDED_FILES')
            if '/AF' in value and isinstance(resolve(value['/AF']), list):
                reject('EMBEDDED_FILES')
            if kind == '/Action' or isinstance(action_type, str) and action_type in action_names:
                typed_actions.append(value)
                if action_type in ('/JavaScript', '/Launch', '/SubmitForm', '/ImportData'):
                    reject('ACTIVE_CONTENT')
            if kind in ('/Catalog', '/Page', '/Pages'):
                absent(value, ('/AA', '/OpenAction'), 'ACTIVE_CONTENT')
                absent(value, ('/AF', '/Collection'), 'EMBEDDED_FILES')
                absent(value, ('/AcroForm', '/XFA'), 'UNSUPPORTED_FORM')
                absent(value, ('/Extensions', '/Requirements', '/AlternatePresentations', '/Threads', '/PresSteps'), 'UNSUPPORTED_FEATURE')
                if '/Trans' in value and dictionary(value['/Trans']):
                    reject('UNSUPPORTED_FEATURE')
                if kind == '/Catalog' and '/Names' in value:
                    named = dictionary(value['/Names'])
                    absent(named, ('/JavaScript',), 'ACTIVE_CONTENT')
                    absent(named, ('/EmbeddedFiles',), 'EMBEDDED_FILES')
            if kind == '/XObject' or subtype in ('/Form', '/Image'):
                absent(value, ('/Ref', '/OPI', '/Alternates'), 'UNSAFE_REFERENCE')
            if kind in ('/Sound', '/Movie', '/Rendition', '/MediaClip', '/3D', '/RichMediaContent'):
                reject('UNSUPPORTED_FEATURE')
            if kind == '/Annot' or isinstance(subtype, str) and subtype in inert_annotations | {'/Link', '/Widget', '/FileAttachment', '/RichMedia', '/Screen', '/Movie', '/Sound', '/3D'}:
                all_annotations.append(value)
            if subtype in ('/PS', '/RichMedia', '/Screen', '/Movie', '/Sound', '/3D'):
                reject('UNSUPPORTED_FEATURE')
            if 'stream' in value:
                stream = value['stream']
                if not isinstance(stream, dict) or not isinstance(stream.get('dict'), dict) or not isinstance(stream.get('data'), str):
                    reject('MALFORMED_PDF')
                descriptor = stream['dict']
                absent(descriptor, ('/F', '/FFilter', '/FDecodeParms'), 'UNSAFE_REFERENCE')
                filters = resolve(descriptor.get('/Filter', []))
                filters = filters if isinstance(filters, list) else [filters]
                allowed = {'/FlateDecode', '/DCTDecode', '/ASCIIHexDecode', '/ASCII85Decode', '/LZWDecode', '/RunLengthDecode'}
                if len(filters) > 2 or any(resolve(f) not in allowed for f in filters):
                    reject('UNSUPPORTED_FEATURE')
            pending.extend(value.values())

    trailer = dictionary(objects['trailer'].get('value'))
    absent(trailer, ('/Encrypt',), 'PASSWORD_PROTECTED')
    catalog = dictionary(trailer.get('/Root'))
    if resolve(catalog.get('/Type')) != '/Catalog':
        reject('MALFORMED_PDF')
    for value in array(catalog.get('/OutputIntents', [])):
        intent = dictionary(value)
        if '/Type' in intent and resolve(intent['/Type']) != '/OutputIntent':
            reject('MALFORMED_PDF')
        absent(intent, ('/DestOutputProfileRef',), 'UNSAFE_REFERENCE')
        if '/DestOutputProfile' in intent:
            profile = resolve(intent['/DestOutputProfile'])
            if not isinstance(profile, dict) or 'stream' not in profile:
                reject('MALFORMED_PDF')
    pages, page_list, page_seen = set(), [], set()
    def page_tree(value, parent=None, depth=0):
        if depth > 48:
            reject('DOCUMENT_LIMIT')
        obj = dictionary(value)
        if id(obj) in page_seen:
            reject('MALFORMED_PDF')
        page_seen.add(id(obj))
        if parent is not None and dictionary(obj.get('/Parent')) is not parent:
            reject('MALFORMED_PDF')
        kind = resolve(obj.get('/Type'))
        if kind == '/Page':
            pages.add(id(obj)); page_list.append(obj)
            if '/Contents' in obj:
                contents = resolve(obj['/Contents'])
                contents = contents if isinstance(contents, list) else [contents]
                if any(not isinstance(resolve(c), dict) or 'stream' not in resolve(c) for c in contents):
                    reject('MALFORMED_PDF')
            return 1
        if kind != '/Pages':
            reject('MALFORMED_PDF')
        count = sum(page_tree(child, obj, depth + 1) for child in array(obj.get('/Kids')))
        if resolve(obj.get('/Count')) != count:
            reject('MALFORMED_PDF')
        return count
    if page_tree(catalog.get('/Pages')) < 1:
        reject('MALFORMED_PDF')

    destinations = {}
    def name(value):
        value = resolve(value)
        result = value[1:] if isinstance(value, str) and value.startswith('/') else text(value)
        if not result or len(result) > 1024 or any(ord(c) < 32 for c in result):
            reject('MALFORMED_PDF')
        return result
    if '/Dests' in catalog:
        for key, value in dictionary(catalog['/Dests']).items():
            destinations[name(key)] = value
    if '/Names' in catalog:
        names = dictionary(catalog['/Names'])
        absent(names, ('/JavaScript',), 'ACTIVE_CONTENT')
        absent(names, ('/EmbeddedFiles',), 'EMBEDDED_FILES')
        if any(key != '/Dests' for key in names):
            reject('UNSUPPORTED_FEATURE')
        if '/Dests' in names:
            stack, seen = [names['/Dests']], set()
            while stack:
                node = dictionary(stack.pop())
                if id(node) in seen or ('/Kids' in node and '/Names' in node):
                    reject('MALFORMED_PDF')
                seen.add(id(node))
                if '/Kids' in node:
                    stack.extend(array(node['/Kids']))
                else:
                    pairs = array(node.get('/Names'))
                    if len(pairs) % 2:
                        reject('MALFORMED_PDF')
                    for i in range(0, len(pairs), 2):
                        key = name(pairs[i])
                        if key in destinations:
                            reject('MALFORMED_PDF')
                        destinations[key] = pairs[i + 1]
    def destination(value, seen=None, depth=0, object_path=None):
        seen = set() if seen is None else seen
        object_path = set() if object_path is None else object_path
        if depth > 48:
            reject('DOCUMENT_LIMIT')
        value = resolve(value)
        if isinstance(value, str):
            key = name(value)
            if key in seen or key not in destinations or len(seen) >= 48:
                reject('MALFORMED_PDF')
            destination(destinations[key], seen | {key}, depth + 1, object_path); return
        if isinstance(value, dict):
            if set(value) != {'/D'} or id(value) in object_path:
                reject('MALFORMED_PDF')
            destination(value['/D'], seen, depth + 1, object_path | {id(value)}); return
        value = array(value)
        modes = {'/XYZ': 3, '/Fit': 0, '/FitH': 1, '/FitV': 1, '/FitR': 4, '/FitB': 0, '/FitBH': 1, '/FitBV': 1}
        if len(value) < 2 or id(dictionary(value[0])) not in pages:
            reject('MALFORMED_PDF')
        mode = resolve(value[1])
        if not isinstance(mode, str) or mode not in modes or len(value) != modes[mode] + 2 or any(resolve(v) is not None and not number(v) for v in value[2:]):
            reject('MALFORMED_PDF')
        if mode == '/FitR' and any(not number(v) for v in value[2:]):
            reject('MALFORMED_PDF')
    for value in destinations.values():
        destination(value)

    allowed_actions = set()
    def action(value):
        obj = dictionary(value)
        absent(obj, ('/Next',), 'UNSUPPORTED_FEATURE')
        kind = resolve(obj.get('/S'))
        if kind == '/URI':
            if set(obj) - {'/Type', '/S', '/URI', '/IsMap'} or resolve(obj.get('/IsMap', False)) is not False:
                reject('UNSAFE_REFERENCE')
            uri(obj.get('/URI'))
        elif kind == '/GoTo':
            if set(obj) - {'/Type', '/S', '/D'}:
                reject('UNSAFE_REFERENCE')
            destination(obj.get('/D'))
        elif kind in ('/JavaScript', '/Launch', '/SubmitForm', '/ImportData'):
            reject('ACTIVE_CONTENT')
        elif kind in ('/GoToR', '/GoToE'):
            reject('UNSAFE_REFERENCE')
        else:
            reject('UNSUPPORTED_FEATURE')
        if '/Type' in obj and resolve(obj['/Type']) != '/Action':
            reject('MALFORMED_PDF')
        allowed_actions.add(id(obj))
    def navigation(obj):
        if '/A' in obj and '/Dest' in obj:
            reject('MALFORMED_PDF')
        if '/A' in obj:
            action(obj['/A'])
        if '/Dest' in obj:
            destination(obj['/Dest'])

    annotation_seen = set()
    common_keys = {'/Type', '/Subtype', '/Rect', '/Contents', '/P', '/NM', '/M', '/F', '/AP', '/AS', '/Border', '/C', '/StructParent', '/OC', '/CA', '/T', '/Popup', '/CreationDate', '/IRT', '/Subj', '/RT', '/IT', '/BS', '/BE', '/QuadPoints', '/Open', '/Name', '/State', '/StateModel', '/RC', '/DA', '/Q', '/DS', '/CL', '/LE', '/RD', '/L', '/IC', '/Vertices', '/InkList', '/Sy'}
    for page in page_list:
        for value in array(page.get('/Annots', [])):
            obj = dictionary(value)
            if id(obj) in annotation_seen:
                reject('MALFORMED_PDF')
            annotation_seen.add(id(obj))
            absent(obj, ('/AA',), 'ACTIVE_CONTENT')
            absent(obj, ('/AF', '/FS'), 'EMBEDDED_FILES')
            absent(obj, ('/RC', '/DS'), 'UNSUPPORTED_FEATURE')
            subtype = resolve(obj.get('/Subtype'))
            if not isinstance(subtype, str) or '/Type' in obj and resolve(obj['/Type']) != '/Annot':
                reject('MALFORMED_PDF')
            if subtype == '/Widget':
                reject('UNSUPPORTED_FORM')
            if subtype == '/FileAttachment':
                reject('EMBEDDED_FILES')
            if subtype not in inert_annotations | {'/Link'}:
                reject('UNSUPPORTED_FEATURE')
            if set(obj) - common_keys - ({'/A', '/Dest', '/H', '/PA'} if subtype == '/Link' else {'/Parent'}):
                reject('UNSUPPORTED_FEATURE')
            # Previous web-capture actions are not part of the supported link model.
            absent(obj, ('/PA',), 'UNSUPPORTED_FEATURE')
            rect = array(obj.get('/Rect'))
            if len(rect) != 4 or any(not number(v) for v in rect):
                reject('MALFORMED_PDF')
            for key in ('/Contents', '/T', '/NM', '/M', '/Subj', '/CreationDate'):
                if key in obj:
                    text(obj[key])
            if '/F' in obj and (not isinstance(resolve(obj['/F']), int) or isinstance(resolve(obj['/F']), bool)):
                reject('MALFORMED_PDF')
            if '/QuadPoints' in obj:
                quads = array(obj['/QuadPoints'])
                if not quads or len(quads) % 8 or any(not number(v) for v in quads):
                    reject('MALFORMED_PDF')
            if '/P' in obj and dictionary(obj['/P']) is not page:
                reject('MALFORMED_PDF')
            if subtype == '/Link':
                navigation(obj)
    if any(id(obj) not in annotation_seen for obj in all_annotations):
        reject('UNSUPPORTED_FEATURE')

    if '/Outlines' in catalog:
        outline = dictionary(catalog['/Outlines'])
        visited = set()
        def outline_level(parent, depth=0):
            if depth > 48:
                reject('DOCUMENT_LIMIT')
            if ('/First' in parent) != ('/Last' in parent):
                reject('MALFORMED_PDF')
            current, previous = parent.get('/First'), None
            while current is not None:
                obj = dictionary(current)
                if id(obj) in visited or dictionary(obj.get('/Parent')) is not parent:
                    reject('MALFORMED_PDF')
                visited.add(id(obj))
                if (previous is None and '/Prev' in obj) or (previous is not None and dictionary(obj.get('/Prev')) is not previous):
                    reject('MALFORMED_PDF')
                if set(obj) - {'/Title', '/Parent', '/Prev', '/Next', '/First', '/Last', '/Count', '/Dest', '/A', '/C', '/F', '/SE'}:
                    reject('UNSUPPORTED_FEATURE')
                text(obj.get('/Title')); navigation(obj); outline_level(obj, depth + 1)
                previous, current = obj, obj.get('/Next')
            if previous is not None and dictionary(parent['/Last']) is not previous:
                reject('MALFORMED_PDF')
        if set(outline) - {'/Type', '/First', '/Last', '/Count'}:
            reject('UNSUPPORTED_FEATURE')
        outline_level(outline)
    if any(id(obj) not in allowed_actions for obj in typed_actions):
        reject('UNSUPPORTED_FEATURE')
`;
