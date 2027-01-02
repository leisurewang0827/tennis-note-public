"""Validate DEV club candidate inputs. This does not authorize a release."""
from pathlib import Path
import hashlib
import json
import subprocess

root = Path(__file__).resolve().parents[1]
manifest = json.loads((root / 'tests/fixtures/club-schedule-development.json').read_text())
member = root / 'app/tennis-note-member-app'
expected = {'views/schedule.js', 'views/home.js', 'views/journal.js', 'views/club-schedule.js',
            'index.html', 'service-worker.js', 'styles.css', 'data/auth.js', 'data/club-schedule.js'}
if manifest['environment'] != 'development' or set(manifest['files']) != {
    'app/tennis-note-member-app/'+key for key in expected
}:
    raise SystemExit('DEV scope mismatch')
for path, digest in manifest['files'].items():
    body = (root / path).read_text(encoding='utf8').encode()
    if hashlib.sha256(body).hexdigest() != digest:
        raise SystemExit('candidate digest mismatch: '+path)
    if path.endswith('.js'):
        subprocess.run(['node', '--check', str(root / path)], check=True)
module = (member / 'views/club-schedule.js').read_text(encoding='utf8')
for marker in ('tennisnote-app-dev.pages.dev', 'requestClubSchedule', 'tennisnoteEnvironment', 'hasLiveMemberSession()', 'clubInvite'):
    if marker not in module:
        raise SystemExit('missing DEV contract: '+marker)
for name in ['index.html','service-worker.js']:
    shell = (member / name).read_text(encoding='utf8')
    if shell.count('./views/club-schedule.js?') != 1 or shell.count('./data/club-schedule.js?') != 1:
        raise SystemExit('missing or duplicated club module')
subprocess.run(['node', str(root / 'tests/club-schedule-dev.cjs')], check=True)
print('DEV candidate hashes, syntax, member module and offline shell passed. Release admission remains separate.')
