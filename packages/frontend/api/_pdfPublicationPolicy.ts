import { PDF_LIMITS } from "../src/lib/micrositePdfContract.js";

// Runs in the disposable guest. Parser data and diagnostics stay on its temporary filesystem.
export const pdfPublicationPolicy = String.raw`
import json, re, subprocess, sys, tempfile, time
from pathlib import Path

QPDF = '/vercel/pdf-deps/bin/qpdf'
INPUT = Path('/vercel/input.pdf')
LIMIT = 24 * 1024 * 1024
BLOCKED = {
  '/A', '/AA', '/AF', '/AcroForm', '/Annots', '/Collection', '/EmbeddedFile',
  '/EmbeddedFiles', '/Encrypt', '/EF', '/FDF', '/Filespec', '/JavaScript', '/JS',
  '/Launch', '/Movie', '/Next', '/OpenAction', '/Perms', '/Prev', '/RichMedia',
  '/Rendition', '/Sound', '/SubmitForm', '/URI', '/XFA', '/XRefStm', '/3D',
  '/GoTo', '/GoTo3DView', '/GoToE', '/GoToR', '/ImportData', '/ResetForm',
  '/SetOCGState', '/Thread', '/Trans', '/PS', '/Requirements', '/Extensions',
  '/AlternatePresentations',
}
FILTERS = {'/FlateDecode', '/DCTDecode'}
STRUCTURE = ['--suppress-recovery', '--global', '--parser-max-nesting=48',
             '--parser-max-errors=1', '--parser-max-container-size=12000',
             '--parser-max-container-size-damaged=12000', '--max-stream-filters=2', '--']

stage = 'input'
started = time.monotonic()
measurements = {}

class Decision(Exception):
    def __init__(self, status, reason):
        self.status, self.reason = status, reason

def reject(reason):
    raise Decision('rejected', reason)

def unavailable(reason='CHECK_UNAVAILABLE'):
    raise Decision('unavailable', reason)

def feature_reason(names):
    # Classify the rule that blocks publication, without returning PDF keys or values.
    for reason, keys in [
        ('PASSWORD_PROTECTED', {'/Encrypt'}),
        ('ACTIVE_CONTENT', {'/JavaScript', '/JS', '/Launch', '/AA', '/OpenAction', '/SubmitForm', '/ImportData'}),
        ('EMBEDDED_FILES', {'/AF', '/Collection', '/EmbeddedFile', '/EmbeddedFiles', '/EF', '/Filespec'}),
        ('UNSUPPORTED_FORM', {'/AcroForm', '/FDF', '/XFA', '/ResetForm'}),
        ('UNSAFE_REFERENCE', {'/URI', '/GoToE', '/GoToR'}),
    ]:
        if keys.intersection(names):
            return reason
    return 'UNSUPPORTED_FEATURE'

def inspect_with_qpdf(args, directory):
    output, errors = directory / 'output', directory / 'errors'
    with output.open('wb') as stdout, errors.open('wb') as stderr:
        result = subprocess.run(
            ['timeout', '--kill-after=1s', '4s', 'prlimit', '--as=268435456', '--cpu=3',
             '--fsize=25165824', '--nofile=32', '--core=0', '--', QPDF, *STRUCTURE, *args, INPUT],
            stdout=stdout, stderr=stderr, check=False,
        )
    measurements['outputBytes'] = min(output.stat().st_size, LIMIT)
    if output.stat().st_size >= LIMIT or result.returncode in (-25, 153):
        reject('DOCUMENT_LIMIT')
    if result.returncode in (124, -24, 152):
        unavailable('CHECK_TIMEOUT')
    if result.returncode not in (0, 2, 3):
        unavailable()
    # Only recognize fixed inspector messages inside the guest. Never return stderr.
    with errors.open('rb') as error_file:
        error_head = error_file.read(8192)
    if result.returncode == 2 and error_head.strip() == b'qpdf: ' + str(INPUT).encode() + b': invalid password':
        reject('PASSWORD_PROTECTED')
    if any(message in error_head for message in (b'std::bad_alloc', b'Cannot allocate memory', b'out of memory')):
        unavailable()
    if result.returncode in (2, 3) and any(message in error_head for message in
            (b'limits error(parser-max-nesting)', b'limits error(parser-max-container-size)',
             b'limits error(parser-max-container-size-damaged)')):
        reject('DOCUMENT_LIMIT')
    if result.returncode == 3:
        reject('UNSUPPORTED_FEATURE')
    if result.returncode != 0:
        reject('MALFORMED_PDF')
    if errors.stat().st_size:
        reject('UNSUPPORTED_FEATURE')
    return output

def reject_duplicate_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            reject('MALFORMED_PDF')
        result[key] = value
    return result

def validate_objects(document):
    if not isinstance(document, dict) or not isinstance(document.get('qpdf'), list) or len(document['qpdf']) != 2:
        raise RuntimeError('worker')
    metadata, objects = document['qpdf']
    if metadata.get('jsonversion') != 2 or not isinstance(objects, dict) or 'trailer' not in objects:
        raise RuntimeError('worker')
    measurements['objectCount'] = min(len(objects), 12001)
    if len(objects) > 12000:
        reject('DOCUMENT_LIMIT')
    trailer = objects['trailer'].get('value', {})
    if not isinstance(trailer, dict) or not isinstance(trailer.get('/Root'), str):
        reject('MALFORMED_PDF')
    root = objects.get('obj:' + trailer['/Root'], {}).get('value', {})
    if not isinstance(root, dict) or root.get('/Type') != '/Catalog':
        reject('MALFORMED_PDF')
    pending = [objects]
    global stage
    stage = 'features'
    nodes = 0
    while pending:
        item = pending.pop()
        nodes += 1
        measurements['nodeCount'] = min(nodes, 120001)
        if nodes > 120000:
            reject('DOCUMENT_LIMIT')
        if isinstance(item, dict):
            blocked = BLOCKED.intersection(item)
            blocked.update(item[key] for key in ('/Type', '/S', '/Subtype')
                           if isinstance(item.get(key), str) and item[key] in BLOCKED)
            if blocked:
                reject(feature_reason(blocked))
            if '/Filter' in item:
                filters = item['/Filter'] if isinstance(item['/Filter'], list) else [item['/Filter']]
                if not filters or len(filters) > 2 or any(not isinstance(f, str) or f not in FILTERS for f in filters):
                    reject('UNSUPPORTED_FEATURE')
            # Stream dictionaries may reference an external file with /F.
            if isinstance(item.get('stream'), dict):
                stream = item['stream']
                if not isinstance(stream.get('dict'), dict) or '/F' in stream['dict'] or not isinstance(stream.get('data'), str):
                    reject('UNSAFE_REFERENCE' if isinstance(stream.get('dict'), dict) and '/F' in stream['dict'] else 'MALFORMED_PDF')
            pending.extend(item.values())
        elif isinstance(item, list):
            pending.extend(item)

try:
    measurements['inputBytes'] = min(INPUT.stat().st_size, ${PDF_LIMITS.bytes})
    if not (0 < INPUT.stat().st_size <= ${PDF_LIMITS.bytes}):
        reject('DOCUMENT_LIMIT')
    with INPUT.open('rb') as pdf:
        if not re.fullmatch(rb'%PDF-[12]\.[0-9]', pdf.read(8)):
            reject('MALFORMED_PDF')
        pdf.seek(-min(64, INPUT.stat().st_size), 2)
        if not pdf.read().rstrip(b'\r\n\t ').endswith(b'%%EOF'):
            reject('MALFORMED_PDF')
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory)
        stage = 'structure'
        inspect_with_qpdf(['--check'], path)
        stage = 'objects'
        output = inspect_with_qpdf(['--json=2', '--json-key=qpdf', '--json-stream-data=inline', '--decode-level=generalized'], path)
        with output.open() as result:
            validate_objects(json.load(result, object_pairs_hook=reject_duplicate_keys))
    status, reason = 'passed', None
except Decision as decision:
    status, reason = decision.status, decision.reason
except (OSError, ValueError, TypeError, KeyError, AttributeError, RuntimeError, RecursionError):
    status, reason = 'unavailable', 'CHECK_UNAVAILABLE'
diagnostics = dict(version=1, stage=stage, durationMs=min(60000, max(0, int((time.monotonic() - started) * 1000))), **measurements)
if reason:
    diagnostics['reason'] = reason
print(json.dumps(dict(status=status, diagnostics=diagnostics)))
`;
