"""User-level scheduler. No administrator privileges and no system-wide tasks."""
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys

NAME = 'com.seamacoff.submarine-ui'
HOME = Path(os.environ.get('CODEX_HOME') or Path.home()/'.codex').expanduser().resolve()
BASE = HOME/'submarine-ui-updater'
RUNNER = BASE/'run.py'
PYTHON = sys.executable
LOG = BASE/'last.log'


def plan(platform):
    if platform == 'darwin':
        path = Path.home()/'Library/LaunchAgents'/(NAME+'.plist')
        body = plistlib.dumps(dict(Label=NAME, ProgramArguments=[PYTHON,str(RUNNER)],
                                   StartInterval=21600, RunAtLoad=True))
        domain = 'gui/' + str(os.getuid())
        return {path:body}, [['launchctl','bootstrap',domain,str(path)]], [['launchctl','bootout',domain+'/'+NAME]]
    if platform == 'win32':
        command = f'"{PYTHON}" "{RUNNER}"'
        return {}, [['schtasks','/Create','/SC','HOURLY','/MO','6','/TN',NAME,'/TR',command]], [['schtasks','/Delete','/TN',NAME,'/F']]
    if platform.startswith('linux'):
        folder = Path.home()/'.config/systemd/user'
        def quote(value):
            return '"' + str(value).replace('\\','\\\\').replace('"','\\"').replace('%','%%').replace('$','$$') + '"'
        service = '[Service]\nType=oneshot\nExecStart='+quote(PYTHON)+' '+quote(RUNNER)+'\n'
        timer = '[Timer]\nOnCalendar=*-*-* 00,06,12,18:00:00\nPersistent=true\n[Install]\nWantedBy=timers.target\n'
        units = {folder/(NAME+'.service'):service.encode(),folder/(NAME+'.timer'):timer.encode()}
        ctl = ['systemctl','--user']
        return units,[ctl+['daemon-reload'],ctl+['enable','--now',NAME+'.timer']],[ctl+['disable','--now',NAME+'.timer']]
    raise SystemExit('Нужен пользовательский планировщик macOS, Windows или Linux с systemd')


def main():
    if sys.argv[1:] not in (['enable'],['disable'],['check']):
        raise SystemExit('schedule.py enable | check | disable')
    files, add, remove = plan(sys.platform)
    if sys.argv[1]=='disable':
        if not RUNNER.is_file():
            raise SystemExit('Нет установленного обработчика')
        for command in remove:
            subprocess.run(command,check=True)
        for path in files:
            if path.exists() and path.read_bytes()==files[path]:
                path.unlink()
        if sys.platform.startswith('linux'):
            subprocess.run(['systemctl','--user','daemon-reload'],check=True)
        print('Расписание отключено. Навык и резервные копии сохранены')
        return
    if sys.argv[1]=='check':
        subprocess.run([PYTHON,str(RUNNER)],check=True)
        print(LOG.read_text(encoding='utf8'))
        return
    if not (BASE/'state.json').is_file() or not shutil.which('git'):
        raise SystemExit('Сначала установите Git и выполните update.py install или migrate')
    if any(p.exists() for p in files):
        raise SystemExit('Расписание уже существует. Проверьте его перед изменением')
    git_dir = str(Path(shutil.which('git')).parent)
    # Pin a separate runner. A future skill update cannot replace the scheduled code.
    if not RUNNER.exists():
        shutil.copyfile(Path(__file__).with_name('update.py'), BASE/'pinned.py')
        RUNNER.write_text(f"""import os, subprocess, sys, datetime
os.environ['CODEX_HOME'] = {str(HOME)!r}
os.environ['PATH'] = {git_dir!r} + os.pathsep + os.environ.get('PATH','')
os.environ['PYTHONIOENCODING'] = 'utf-8'
with open({str(LOG)!r},'w',encoding='utf8') as log:
    print(datetime.datetime.now().isoformat(),file=log,flush=True)
    sys.exit(subprocess.call([sys.executable,'-I',{str(BASE/'pinned.py')!r},'update'],stdout=log,stderr=log))
""",encoding='utf8')
    subprocess.run([PYTHON,str(RUNNER)],check=True)
    for path, data in files.items():
        path.parent.mkdir(parents=True,exist_ok=True)
        with path.open('xb') as f:
            f.write(data)
    for command in add:
        subprocess.run(command,check=True)
    print('Проверка каждые 6 часов. Журнал',LOG)

if __name__=='__main__':
    main()
