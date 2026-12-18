"""Upgrade an existing local Review Lab after a tested desktop build."""
from datetime import datetime
from pathlib import Path
import os
import plistlib
import re
import subprocess
import sys
import time

APP = 'IELTS Review Lab'
REG = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister'


def inspect_app(path):
    if path.is_symlink() or not path.is_dir():
        raise ValueError('Invalid app path')
    with (path/'Contents/Info.plist').open('rb') as file:
        info = plistlib.load(file)
    version = info['CFBundleShortVersionString']
    if (info['CFBundleIdentifier'] != 'studio.ieltsreviewlab.mac'
            or info['CFBundleExecutable'] != 'IELTSReviewLab'
            or not re.fullmatch(r'\d+\.\d+\.\d+', version)):
        raise ValueError('Unexpected application or version')
    subprocess.run(['codesign','--verify','--strict',path],check=True)
    return version, int(info['CFBundleVersion'])


def running(path):
    executable = str(path/'Contents/MacOS/IELTSReviewLab')
    return executable in subprocess.check_output(['ps','-axo','comm='],text=True).splitlines()


def upgrade(source, apps, root):
    old_apps = list(apps.glob(APP+' *.app'))
    if not old_apps:
        return 'No existing local installation'
    if len(old_apps) != 1:
        raise RuntimeError('Ambiguous installation. Preserving all copies.')
    old = old_apps[0]
    previous, number = inspect_app(old)
    version, build = inspect_app(source)
    dest = apps/f'{APP} {version}.app'
    if build <= number or tuple(map(int,version.split('.'))) < tuple(map(int,previous.split('.'))):
        return 'Already installed or newer'
    if old.name != f'{APP} {previous}.app' or not (root/'.agent-trash').is_dir():
        raise RuntimeError('Unexpected installation or missing archive directory')
    identity = old.stat().st_ino
    if running(old):
        print('Waiting for IELTS Review Lab to exit normally…',flush=True)
        while running(old):
            time.sleep(3)
    now = datetime.now()
    folder = root/'.agent-trash'/now.strftime('%Y%m%d-%H%M%S-%f-ielts-upgrade')
    folder.mkdir()
    backup = folder/(old.name+'.archived')
    stage = folder/'candidate.staged'
    subprocess.run(['ditto',source,stage],check=True)
    if inspect_app(stage) != (version,build):
        raise RuntimeError('Staged version mismatch')
    subprocess.run(['diff','-qr',source,stage],check=True)
    if (old.stat().st_ino != identity or inspect_app(old) != (previous,number)
            or (old != dest and os.path.lexists(dest)) or running(old)
            or apps.stat().st_dev != folder.stat().st_dev):
        raise RuntimeError('Installation changed. Keeping original.')
    size = subprocess.check_output(['du','-sk',old],text=True).split()[0]
    with (root/'TRASH-LOG.md').open('a',encoding='utf8') as log:
        old.rename(backup)
        try:
            stage.rename(dest)
            inspect_app(dest)
            log.write(f'\n- {now:%Y-%m-%d} · {size} KiB · {old} → {backup} · {version} 已校验，自动归档旧版 {previous}。恢复时先移开新版，再将归档移回原路径。\n')
            log.flush()
        except BaseException:
            if not stage.exists() and dest.exists():
                dest.rename(stage)
            backup.rename(old)
            raise
    if apps == Path.home()/'Applications' and Path(REG).exists():
        subprocess.run([REG,'-u',source],check=False)
        subprocess.run([REG,'-f',dest],check=False)
    return str(dest)


if __name__ == '__main__':
    project = Path(__file__).resolve().parents[1]
    app = Path(sys.argv[1]).absolute()
    if app.parent.parent != project/'_artifact_reviews' or app.name != APP+'.app':
        raise ValueError('Expected a local Review Lab build')
    print(upgrade(app,Path.home()/'Applications',project.parents[2]))
