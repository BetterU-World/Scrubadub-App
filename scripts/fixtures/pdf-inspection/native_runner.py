"""Exact Linux policy harness. Only fictional fixture bytes; never logs parser output."""
import json, os, subprocess, sys, tempfile
from pathlib import Path

root = Path(__file__).resolve().parent
qpdf = os.environ.get('SCRUB_TEST_QPDF', '/vercel/pdf-deps/bin/qpdf')
python = os.environ.get('SCRUB_TEST_PYTHON', sys.executable)
assert sys.platform == 'linux', 'Native validation requires Linux'
assert subprocess.check_output([qpdf, '--version']).decode().startswith('qpdf version 12.4.2\n'), 'Pinned QPDF unavailable'
for tool in ('timeout', 'prlimit'):
    assert subprocess.run(['which', tool], capture_output=True).returncode == 0, 'Resource limiting utility unavailable'

results = []
with tempfile.TemporaryDirectory() as directory:
    directory = Path(directory)
    source = root.joinpath('policy.py').read_text()
    input_file = directory / 'input.pdf'
    source = source.replace("QPDF = '/vercel/pdf-deps/bin/qpdf'", 'QPDF = ' + repr(qpdf))
    source = source.replace("INPUT = Path('/vercel/input.pdf')", 'INPUT = Path(' + repr(str(input_file)) + ')')
    def check(name, data, status, reason, policy=source):
        input_file.write_bytes(data)
        command = subprocess.run(['timeout', '--kill-after=1s', '12s', 'prlimit', '--as=402653184', '--core=0', '--', python, '-c', policy], capture_output=True, timeout=15)
        assert command.returncode == 0, name + ': policy command failed: ' + command.stderr.decode(errors='replace')[-900:]
        assert len(command.stdout) <= 2048 and not command.stderr, name + ': unexpected policy output'
        result = json.loads(command.stdout)
        assert result['status'] == status and result['diagnostics'].get('reason') == reason, name + ': ' + json.dumps(result)
        assert set(result) == {'status', 'diagnostics'}
        assert set(result['diagnostics']).issubset({'version', 'stage', 'reason', 'durationMs', 'inputBytes', 'outputBytes', 'objectCount', 'nodeCount'})
        results.append(dict(name=name, **result))
    fixtures = json.loads(root.joinpath('cases.json').read_text())
    import base64
    for case in fixtures:
        check(case['name'], base64.b64decode(case['data']), case['status'], case['reason'])
    # Exercise graph-only rejection branches using synthetic QPDF JSON, not parser text.
    import copy
    namespace = {}
    exec(source.split('\ntry:\n', 1)[0], namespace)
    base = {'qpdf': [{'jsonversion': 2}, {'trailer': {'value': {'/Root': '1 0 R'}}, 'obj:1 0 R': {'value': {'/Type': '/Catalog'}}}]}
    def graph(name, modify, reason):
        value = copy.deepcopy(base)
        modify(value['qpdf'][1])
        try:
            namespace['validate_objects'](value)
            raise AssertionError(name + ': unexpected pass')
        except namespace['Decision'] as decision:
            assert decision.reason == reason, name + ': unexpected reason'
            results.append(dict(name=name, status=decision.status, diagnostics=dict(version=1,stage='features',reason=reason)))
    graph('missing-root', lambda objects: objects['trailer']['value'].clear(), 'MALFORMED_PDF')
    graph('wrong-catalog', lambda objects: objects['obj:1 0 R']['value'].update({'/Type': '/Page'}), 'MALFORMED_PDF')
    graph('unsupported-filter', lambda objects: objects.update({'obj:2 0 R': {'value': {'/Filter': '/JBIG2Decode'}}}), 'UNSUPPORTED_FEATURE')
    graph('empty-filter', lambda objects: objects.update({'obj:2 0 R': {'value': {'/Filter': []}}}), 'UNSUPPORTED_FEATURE')
    graph('external-stream', lambda objects: objects.update({'obj:2 0 R': {'stream': {'dict': {'/F': 'external'}, 'data': ''}}}), 'UNSAFE_REFERENCE')
    graph('missing-stream-data', lambda objects: objects.update({'obj:2 0 R': {'stream': {'dict': {}}}}), 'MALFORMED_PDF')
    graph('object-budget', lambda objects: objects.update({str(n): {} for n in range(12000)}), 'DOCUMENT_LIMIT')
    graph('node-budget', lambda objects: objects.update({'extra': [0]*120001}), 'DOCUMENT_LIMIT')
    try:
        json.loads('{"duplicate":1,"duplicate":2}', object_pairs_hook=namespace['reject_duplicate_keys'])
        raise AssertionError('duplicate JSON unexpectedly accepted')
    except namespace['Decision'] as decision:
        assert decision.reason == 'MALFORMED_PDF'
        results.append(dict(name='duplicate-json',status=decision.status,diagnostics=dict(version=1,stage='objects',reason=decision.reason)))
    plain = base64.b64decode(fixtures[0]['data'])
    input_file.write_bytes(plain)
    encrypted = directory / 'encrypted.pdf'
    subprocess.run([qpdf, '--encrypt', 'fictional-user', 'fictional-owner', '256', '--', str(input_file), str(encrypted)], check=True, capture_output=True)
    check('password-protected', encrypted.read_bytes(), 'rejected', 'PASSWORD_PROTECTED')
    # Controlled process substitutes exercise the real Linux timeout/file-size wrappers.
    fake = directory / 'controlled-parser'
    for name, program, status, reason in [
        ('inner-timeout', 'import time; time.sleep(6)', 'unavailable', 'CHECK_TIMEOUT'),
        ('process-killed', 'import sys; sys.exit(137)', 'unavailable', 'CHECK_UNAVAILABLE'),
        ('output-file-limit', 'import os; os.write(1,b"x"*(25*1024*1024))', 'rejected', 'DOCUMENT_LIMIT'),
        ('parser-warning', 'import sys; sys.exit(3)', 'rejected', 'UNSUPPORTED_FEATURE'),
    ]:
        fake.write_text('#!' + python + '\n' + program + '\n')
        fake.chmod(0o700)
        check(name, plain, status, reason, source.replace('QPDF = ' + repr(qpdf), 'QPDF = ' + repr(str(fake))))
    v1_passed = len(results)
    source2 = root.joinpath('policy-v2.py').read_text().replace("QPDF = '/vercel/pdf-deps/bin/qpdf'", 'QPDF = ' + repr(qpdf)).replace("INPUT = Path('/vercel/input.pdf')", 'INPUT = Path(' + repr(str(input_file)) + ')')
    cases2 = json.loads(root.joinpath('cases-v2.json').read_text())
    for case in cases2:
        check('v2-' + case['name'], base64.b64decode(case['data']), case['status'], case['reason'], source2)
    check('v2-password-protected', encrypted.read_bytes(), 'rejected', 'PASSWORD_PROTECTED', source2)
    for name, program, status, reason in [
        ('inner-timeout', 'import time; time.sleep(6)', 'unavailable', 'CHECK_TIMEOUT'),
        ('process-killed', 'import sys; sys.exit(137)', 'unavailable', 'CHECK_UNAVAILABLE'),
        ('output-file-limit', 'import os; os.write(1,b"x"*(25*1024*1024))', 'rejected', 'DOCUMENT_LIMIT'),
        ('parser-warning', 'import sys; sys.exit(3)', 'rejected', 'UNSUPPORTED_FEATURE'),
    ]:
        fake.write_text('#!' + python + '\n' + program + '\n'); fake.chmod(0o700)
        check('v2-' + name, plain, status, reason, source2.replace('QPDF = ' + repr(qpdf), 'QPDF = ' + repr(str(fake))))
    namespace2 = {}
    exec(source2.split('\ntry:\n', 1)[0], namespace2)
    graph_base = {'qpdf': [{'jsonversion': 2}, {
        'trailer': {'value': {'/Root': '1 0 R'}},
        'obj:1 0 R': {'value': {'/Type': '/Catalog', '/Pages': '2 0 R'}},
        'obj:2 0 R': {'value': {'/Type': '/Pages', '/Kids': ['3 0 R'], '/Count': 1}},
        'obj:3 0 R': {'value': {'/Type': '/Page', '/Parent': '2 0 R'}},
    }]}
    def graph2(name, modify, reason):
        value = copy.deepcopy(graph_base); modify(value['qpdf'][1])
        try:
            namespace2['validate_business_objects'](value)
            raise AssertionError(name + ': unexpected pass')
        except namespace2['Decision'] as decision:
            assert decision.status == 'rejected' and decision.reason == reason, name + ': unexpected reason'
            results.append(dict(name='v2-' + name,status=decision.status,diagnostics=dict(version=1,stage='features',reason=reason)))
    graph2('reference-cycle', lambda o: o.update({'obj:6 0 R': {'value': '7 0 R'}, 'obj:7 0 R': {'value': '6 0 R'}}), 'MALFORMED_PDF')
    graph2('dangling-reference', lambda o: o['obj:3 0 R']['value'].update({'/Annots': ['6 0 R']}), 'MALFORMED_PDF')
    graph2('page-cycle', lambda o: o['obj:2 0 R']['value'].update({'/Kids': ['2 0 R']}), 'MALFORMED_PDF')
    graph2('missing-page-tree', lambda o: o['obj:1 0 R']['value'].pop('/Pages'), 'MALFORMED_PDF')
    graph2('orphan-uri-action', lambda o: o.update({'obj:6 0 R': {'value': {'/S': '/URI', '/URI': 'u:https://example.test'}}}), 'UNSUPPORTED_FEATURE')
    graph2('orphan-script-action', lambda o: o.update({'obj:6 0 R': {'value': {'/S': '/JavaScript', '/JS': 'u:fictional'}}}), 'ACTIVE_CONTENT')
    graph2('external-stream', lambda o: o.update({'obj:6 0 R': {'stream': {'dict': {'/F': 'u:external'}, 'data': ''}}}), 'UNSAFE_REFERENCE')
    graph2('node-budget', lambda o: o.update({'extra': [0]*120001}), 'DOCUMENT_LIMIT')
    def cyclic_destination(o):
        o['obj:1 0 R']['value']['/Dests'] = {'/loop': '6 0 R'}
        o['obj:6 0 R'] = {'value': {'/D': '6 0 R'}}
    graph2('destination-dictionary-cycle', cyclic_destination, 'MALFORMED_PDF')
    source3 = root.joinpath('policy-v3.py').read_text().replace("QPDF = '/vercel/pdf-deps/bin/qpdf'", 'QPDF = ' + repr(qpdf)).replace("INPUT = Path('/vercel/input.pdf')", 'INPUT = Path(' + repr(str(input_file)) + ')')
    cases3 = json.loads(root.joinpath('cases-v3.json').read_text())
    for case in cases3:
        check('v3-' + case['name'], base64.b64decode(case['data']), case['status'], case['reason'], source3)
print(json.dumps(dict(python=sys.version.split()[0],qpdf='12.4.2',exactLinuxLimits=True,passed=len(results),v1Passed=v1_passed,v2Documents=len(cases2),v2Graph=9,v2Faults=5,v3Documents=len(cases3),results=results)))
