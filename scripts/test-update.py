import sys
sys.dont_write_bytecode = True
import tempfile
from pathlib import Path
import shutil
from unittest.mock import patch
from update import sync, digest, REQUIRED

def snapshot(stage, previous):
    for name in REQUIRED:
        path = stage/name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text('---\nname: submarine-ui\n---\n' + version)
    return version

def fail(action, source=snapshot):
    before = digest(target)
    try:
        sync(root, action, source)
    except (OSError, ValueError):
        assert digest(target) == before
    else:
        raise AssertionError('Expected refusal')

with tempfile.TemporaryDirectory() as d:
    root = Path(d)
    target = root/'skills/submarine-ui'
    version = 'v1'
    sync(root, 'install', snapshot)
    sync(root, 'update', snapshot)
    version = 'v2'
    def offline(stage, prev):
        raise OSError('offline')
    fail('update', offline)
    def partial(stage, prev):
        stage.mkdir()
        return version
    fail('update', partial)
    with patch.object(Path, 'replace', side_effect=OSError('full')):
        fail('update')
    sync(root, 'update', snapshot)
    assert (target/'SKILL.md').read_text().endswith('v2')
    (target/'mine').write_text('local')
    fail('update')
    fail('migrate')
    shutil.rmtree(root/'submarine-ui-updater')
    fail('install')
    sync(root, 'migrate', snapshot)
    assert next((root/'submarine-ui-updater').glob('backup-*/mine')).read_text() == 'local'
    print('Updater tests OK')

import schedule
import plistlib
import subprocess
import os
with tempfile.TemporaryDirectory() as d:
    schedule.BASE = Path(d)
    schedule.HOME = Path(d)
    schedule.RUNNER = Path(d)/'run.py'
    schedule.LOG = Path(d)/'last.log'
    (schedule.BASE/'state.json').write_text('{}')
    assert schedule.plan('win32')[1][0][3]=='HOURLY'
    assert len(schedule.plan('linux')[0])==2
    if hasattr(os,'getuid'):
        assert plistlib.loads(next(iter(schedule.plan('darwin')[0].values())))['StartInterval']==21600
    with patch.object(schedule,'plan',return_value=({},[],[])), patch.object(subprocess,'run'),patch.object(sys,'argv',['schedule.py','enable']):
        schedule.main()
    compile(schedule.RUNNER.read_text(encoding='utf8'),'runner','exec')
    print('Scheduler plans OK')
