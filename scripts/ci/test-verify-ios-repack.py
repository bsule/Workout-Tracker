"""Run with python3 scripts/ci/test-verify-ios-repack.py."""
import importlib.util
import sys
sys.dont_write_bytecode = True
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

spec = importlib.util.spec_from_file_location('verify', Path(__file__).with_name('verify-ios-repack.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class VerifyRepack(unittest.TestCase):
    def test_rejects_native_changes_and_accepts_bundle_changes(self):
        files = {'Payload/LIFT.app/Info.plist': b'config',
                 'Payload/LIFT.app/LIFT': b'native',
                 'Payload/LIFT.app/PlugIns/Timer.appex/Timer': b'extension',
                 'Payload/LIFT.app/main.jsbundle': b'old JS',
                 'Payload/LIFT.app/assets/image.png': b'image'}
        with tempfile.TemporaryDirectory() as directory:
            source, output = Path(directory)/'base.ipa', Path(directory)/'output.ipa'

            def archive(path, contents):
                with ZipFile(path, 'w') as target:
                    for name, data in contents.items():
                        target.writestr(name, data)

            archive(source, files)
            updated = {**files, 'Payload/LIFT.app/main.jsbundle': b'new JS',
                       'Payload/LIFT.app/assets/new.png': b'new asset'}
            archive(output, updated)
            module.verify(source, output)
            for name in ['Payload/LIFT.app/LIFT', 'Payload/LIFT.app/Info.plist',
                         'Payload/LIFT.app/PlugIns/Timer.appex/Timer', 'Payload/LIFT.app/new.dylib']:
                with self.subTest(path=name):
                    archive(output, {**updated, name: b'changed native'})
                    with self.assertRaisesRegex(ValueError, 'native files'):
                        module.verify(source, output)
            del updated['Payload/LIFT.app/main.jsbundle']
            archive(output, updated)
            with self.assertRaisesRegex(ValueError, 'JavaScript bundle'):
                module.verify(source, output)


if __name__ == '__main__':
    unittest.main()
