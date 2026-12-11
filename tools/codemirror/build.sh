#!/usr/bin/env bash
# Bundles CodeMirror 6 (MIT) into one ES module for the static site: public/vendor/codemirror/codemirror.js + its
# licences + BUILD.txt with the exact versions. Run by .github/workflows/build-codemirror.yml; package-lock.json pins
# the versions (the first build writes it, later builds install exactly it).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$here/../../public/vendor/codemirror"
cd "$here"
if [ -f package-lock.json ]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi
mkdir -p "$out"
npx esbuild entry.js --bundle --format=esm --minify --target=es2020 --legal-comments=eof --outfile="$out/codemirror.js"
: > "$out/LICENSE.txt"
for p in codemirror @codemirror/autocomplete @codemirror/commands @codemirror/lang-javascript @codemirror/language @codemirror/lint \
         @codemirror/search @codemirror/state @codemirror/theme-one-dark @codemirror/view @lezer/common @lezer/highlight @lezer/javascript @lezer/lr crelt style-mod w3c-keyname; do
  if [ -d "node_modules/$p" ]; then
    v=$(node -p "require('./node_modules/$p/package.json').version")
    l=$(node -p "require('./node_modules/$p/package.json').license")
    echo "$p $v $l" >> "$out/BUILD.txt.tmp"
    { echo "=== $p $v ($l)"; cat node_modules/$p/LICENSE* 2>/dev/null || true; echo; } >> "$out/LICENSE.txt"
  fi
done
mv "$out/BUILD.txt.tmp" "$out/BUILD.txt"
if grep -v ' MIT$' "$out/BUILD.txt"; then echo "a package is not MIT — stop (CLAUDE.md: free licences only)"; exit 1; fi
echo "built: $(wc -c < "$out/codemirror.js") bytes"
