"""Repacking may change JS and Metro assets, never native code/config/extensions."""
import hashlib
import sys
from pathlib import PurePosixPath
from zipfile import ZipFile


def verify(source, output):
    with ZipFile(source) as base, ZipFile(output) as repacked:
        for archive in (base, repacked):
            if archive.testzip() is not None:
                raise ValueError('Corrupt IPA')
            names = archive.namelist()
            if len(names) != len(set(names)):
                raise ValueError('Duplicate archive entries')
            if any(PurePosixPath(n).is_absolute() or '..' in PurePosixPath(n).parts for n in names):
                raise ValueError('Unsafe archive path')
        roots = [n[:-len('Info.plist')] for n in base.namelist()
                 if n.startswith('Payload/') and n.count('/') == 2 and n.endswith('.app/Info.plist')]
        if len(roots) != 1:
            raise ValueError('Expected exactly one main app')
        root = roots[0]
        bundle = root + 'main.jsbundle'
        if bundle not in repacked.namelist() or not repacked.read(bundle):
            raise ValueError('Missing or empty JavaScript bundle')

        def native_hashes(archive):
            result = {}
            for entry in archive.infolist():
                name = entry.filename
                if entry.is_dir() or name == bundle or name.startswith(root + 'assets/'):
                    continue
                result[name] = (entry.external_attr >> 16, hashlib.sha256(archive.read(name)).hexdigest())
            return result

        before, after = native_hashes(base), native_hashes(repacked)
        changed = [n for n in before.keys() | after.keys() if before.get(n) != after.get(n)]
        if changed:
            raise ValueError(f'Repack changed native files or permissions: {changed[:10]}')
        print('Verified: native files and permissions unchanged; JavaScript bundle present')


if __name__ == '__main__':
    verify(*sys.argv[1:])
