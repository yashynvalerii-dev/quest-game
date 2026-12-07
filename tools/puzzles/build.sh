#!/usr/bin/env bash
# Builds the pinned puzzle collection to WebAssembly with the upstream Emscripten front end (emcc.c, emccpre.js,
# emcclib.js) plus one hook (status.patch): Quest Game hears when a puzzle is solved. Output: public/vendor/puzzles.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; root="$(cd "$here/../.." && pwd)"
source "$here/UPSTREAM"
work="$(mktemp -d)"
git clone -q "$REPO" "$work/src" || git clone -q "$MIRROR" "$work/src"
git -C "$work/src" checkout -q "$COMMIT"
# the hook: by script, so a moved line upstream fails loudly instead of patching the wrong place
python3 - "$work/src/emcc.c" <<'PY'
import sys; p = sys.argv[1]; s = open(p).read()
a = '#include "puzzles.h"'; assert s.count(a) == 1; s = s.replace(a, '#include <emscripten.h>\n' + a)
b = """                         midend_current_key_label(me, CURSOR_SELECT));
}"""
assert s.count(b) == 1
s = s.replace(b, """                         midend_current_key_label(me, CURSOR_SELECT));
    /* Quest Game: the game is told when the puzzle is solved (midend_status, the documented frontend API) */
    EM_ASM({ if (Module.qgStatus) Module.qgStatus($0); }, midend_status(me));
}""")
open(p, 'w').write(s)
PY
emcmake cmake -S "$work/src" -B "$work/build" -DCMAKE_BUILD_TYPE=Release >/dev/null
out="$root/public/vendor/puzzles"; mkdir -p "$out"
for p in $PUZZLES; do
  cmake --build "$work/build" --target "$p" -j4 >/dev/null
  cp "$work/build/$p.js" "$work/build/$p.wasm" "$out/"
done
cp "$work/src/LICENCE" "$out/LICENCE"
echo "upstream $COMMIT, emsdk $EMSDK, puzzles: $PUZZLES" > "$out/BUILD.txt"
ls -la "$out"
