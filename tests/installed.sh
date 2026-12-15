#!/usr/bin/env bash
# Exercise installations from files on disk, without importing the working tree.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
cd "$root"
python="$root/${HA_ENV:-.current}/bin/python"
baseline=343b4ed527e6633710432159e07109c07fcdf3f8 # v0.2.0b1
previous=e084726b43c033dcc1d08281ea1c01fe286143fc # v1.0.0b1
git cat-file -e "$baseline^{commit}" || {
  echo "Fetch the 0.2 beta history before running installed tests." >&2
  exit 1
}
version=$("$python" -I -c 'import json; print(json.load(open("custom_components/patch_panel/manifest.json"))["version"])')
archive="$root/dist/patch_panel-$version.zip"
(cd dist && sha256sum --check SHA256SUMS)
tmp=$(mktemp -d "$root/.installed.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
mkdir "$tmp/clean" "$tmp/upgrade" "$tmp/opted-in"
git archive "$baseline" -- custom_components/patch_panel bridge/patch_panel.py | tar -x -C "$tmp/upgrade"
git archive "$previous" -- custom_components/patch_panel bridge/patch_panel.py | tar -x -C "$tmp/opted-in"
cp dist/patch_panel_reporter.py "$tmp/reporter.py"

# Separate processes force Home Assistant to read the saved pairing and new module.
cd "$tmp"
export HOME="$tmp"
unzip -q "$archive" -d clean
"$python" -I -B "$root/tests/installed.py" clean "$version"
"$python" -I -B "$root/tests/installed.py" baseline 0.2.0b1
unzip -qo "$archive" -d upgrade
"$python" -I -B "$root/tests/installed.py" upgrade "$version"
"$python" -I -B "$root/tests/installed.py" baseline 1.0.0b1 opted-in
unzip -qo "$archive" -d opted-in
"$python" -I -B "$root/tests/installed.py" retain "$version" opted-in

# Roll back only the component in the disposable installation. Keep its config and pairing.
mv opted-in/custom_components/patch_panel opted-in/candidate
git -C "$root" archive "$previous" -- custom_components/patch_panel | tar -x -C opted-in
"$python" -I -B "$root/tests/installed.py" rollback 1.0.0b1 opted-in
mv opted-in/custom_components/patch_panel opted-in/restored
unzip -q "$archive" -d opted-in
"$python" -I -B "$root/tests/installed.py" recover "$version" opted-in
