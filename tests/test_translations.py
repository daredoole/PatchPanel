"""Keep configuration translations aligned with the packaged forms."""

import json
from pathlib import Path
from string import Formatter


def test_translation_keys_and_placeholders():
    component = Path(__file__).resolve().parents[1] / "custom_components" / "patch_panel"

    def shape(value):
        if isinstance(value, dict):
            return {key: shape(item) for key, item in value.items()}
        assert value.strip()
        return sorted(name for _, name, _, _ in Formatter().parse(value) if name)

    english = shape(json.loads((component / "strings.json").read_text()))
    for language in ("en", "es"):
        translation = component / "translations" / f"{language}.json"
        assert shape(json.loads(translation.read_text())) == english
