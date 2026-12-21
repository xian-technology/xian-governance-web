"""Run with the sibling xian-abci environment to refresh node loader fixtures.

Each fixture keeps the original bundle text and either the node's bundle hash
or ``"rejected": true`` when the node refuses to load the file.
"""
import json
import random
import struct
import math
import tempfile
from pathlib import Path

from xian.utils.state_patches import StatePatchManager

root = Path(__file__).absolute().parents[1]
SAFE = 2**53 - 1


def bundle(value, **fields):
    return json.dumps(
        dict(version=1, patch_id='numeric-test', activation_height=12,
             changes=[dict(key='con_x.value', value=value)]) | fields,
        ensure_ascii=False,
    )


# V2 JSON: plain integer tokens must be safe and not -0; fractions need __fixed__.
values = [0, 1, -1, SAFE, -SAFE, SAFE + 2, -(SAFE + 2), 10**40, 1.0, -0.0, 1e-7, 1e-5,
          1e-4, 1e16, 1e20, 1e21, 1.2345678901234568, 5e-324, 1.7976931348623157e308,
          {'__fixed__': '1.5'}, {'__fixed__': '-0.000001'},
          {'__big_int__': str(10**40)}, [1, {'nested': SAFE}]]
rng = random.Random(20261031)
for _ in range(500):
    number = struct.unpack("!d", rng.randbytes(8))[0]
    if math.isfinite(number):
        values.append(number)
sources = [bundle(value) for value in values]
sources += [
    bundle(1).replace('"value": 1', '"value": -0'),
    bundle(1).replace('"value": 1', '"value": 1E3'),
    bundle(1, summary=1.5),
    bundle(1, activation_height=SAFE),
    bundle(1, activation_height=SAFE + 2),
    json.dumps(dict(version=1, patch_id='null-test', activation_height=SAFE,
                    summary=None, uri=None, changes=[dict(key='con_x.value', value=1, comment=None)])),
]
fixtures = []
with tempfile.TemporaryDirectory() as directory:
    path = Path(directory) / 'bundle.json'
    for source in sources:
        path.write_text(source)
        try:
            loaded = StatePatchManager(None)._load_bundle_file(path)
        except ValueError:
            fixtures.append(dict(source=source, rejected=True))
        else:
            fixtures.append(dict(source=source, hash=loaded.bundle_hash))
(root / 'tests/fixtures/state-patch-node.json').write_text(json.dumps(fixtures, indent=2)+'\n')
