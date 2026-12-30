"""Install a validated snapshot of main. The scheduled copy lives outside the skill."""
import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

REMOTE = 'https://github.com/seamacoff/submarine-ui.git'
REQUIRED = ('SKILL.md', 'agents/openai.yaml', 'assets/submarine.css', 'assets/example.html',
            'references/brief.md', 'references/design.md', 'references/product-design.md')


def digest(root):
    if root.is_symlink() or not root.is_dir():
        raise ValueError('Ожидалась обычная папка навыка')
    hashes = {}
    for path in sorted(root.rglob('*')):
        if path.is_symlink():
            raise ValueError('Символическая ссылка. Проверьте копию вручную')
        key = path.relative_to(root).as_posix()
        if path.is_file():
            hashes[key] = hashlib.sha256(path.read_bytes()).hexdigest()
        elif not path.is_dir():
            raise ValueError('Необычный тип файла')
    return hashes


def git(*args):
    env = {k:v for k,v in os.environ.items() if not k.startswith('GIT_')}
    env.update(GIT_TERMINAL_PROMPT='0', GIT_ALLOW_PROTOCOL='https')
    return subprocess.check_output(['git', '-c', 'core.hooksPath=' + os.devnull, *args],
                                   env=env, text=True, timeout=100).strip()


def fetch(stage, previous):
    if previous and git('ls-remote','--exit-code', REMOTE, 'refs/heads/main').split()[0] == previous:
        return previous
    git('clone', '--quiet', '--single-branch', '--branch', 'main', '--no-checkout', REMOTE, str(stage))
    def repo(*args):
        return git('-C', str(stage), *args)
    if previous:
        repo('merge-base', '--is-ancestor', previous, 'HEAD')
    if any(line.split()[0] not in ('100644', '100755')
           for line in repo('ls-tree', '-r', 'HEAD').splitlines()):
        raise ValueError('Недопустимый тип файла в Git')
    repo('checkout', '--quiet', '--detach', 'HEAD')
    commit = repo('rev-parse', 'HEAD')
    shutil.rmtree(stage / '.git')
    return commit


def sync(home, action, source=fetch):
    target = home / 'skills' / 'submarine-ui'
    base = home / 'submarine-ui-updater'
    base.mkdir(parents=True, exist_ok=True)
    with (base/'update.lock').open('a+b') as lock:
        if os.name == 'nt':
            import msvcrt
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        state = base / 'state.json'
        old = json.loads(state.read_text(encoding='utf8')) if state.exists() else None
        before = digest(target) if target.exists() or target.is_symlink() else None
        if action == 'status':
            print('Папка', target, 'Версия', old['commit'] if old else 'не подключена',
                  'Без правок' if old and before == old['files'] else 'Проверьте установку')
            return
        if old and before != old['files']:
            raise ValueError('Есть локальные изменения или удалённые файлы. Обновление остановлено')
        if not old and action == 'update':
            raise ValueError('Сначала выполните install')
        if not old and before is not None and action != 'migrate':
            raise ValueError('Уже есть локальная копия. Сравните файлы до явного migrate')
        if before is not None and not old and 'SKILL.md' not in before:
            raise ValueError('В папке нет SKILL.md')
        target.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=home) as temp:
            stage = Path(temp) / 'candidate'
            sha = source(stage, old and old['commit'])
            if old and sha == old['commit']:
                print('Актуальная версия', sha)
                return
            files = digest(stage)
            if not all(name in files and (stage/name).stat().st_size for name in REQUIRED):
                raise ValueError('Неполный комплект')
            if 'name: submarine-ui' not in (stage/'SKILL.md').read_text(encoding='utf8').split('---')[1].splitlines():
                raise ValueError('Другое имя навыка')
            import re
            for link in re.findall(r'\]\(([^)#]+)', (stage/'SKILL.md').read_text(encoding='utf8')):
                if '://' not in link and link not in files:
                    raise ValueError('Нет материала ' + link)
            pending = Path(temp) / 'next.json'
            pending.write_text(json.dumps(dict(commit=sha, files=files)), encoding='utf8')
            backup = base / ('backup-' + datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f'))
            if before is not None:
                if digest(target) != before:
                    raise ValueError('Файлы изменились во время загрузки')
                target.rename(backup)
                print('Резервная копия', backup)
            try:
                stage.rename(target)
                try:
                    pending.replace(state)
                except BaseException:
                    target.rename(stage)
                    raise
            except BaseException:
                if backup.exists():
                    backup.rename(target)
                raise
            print('Установлено', sha, target)



if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['install','migrate','update','status'])
    args = parser.parse_args()
    root = Path(os.environ.get('CODEX_HOME') or Path.home()/'.codex').expanduser().resolve()
    try:
        sync(root, args.action)
    except (OSError, ValueError, IndexError, subprocess.SubprocessError) as error:
        sys.exit('SUBMARINE UI: ' + str(error))
