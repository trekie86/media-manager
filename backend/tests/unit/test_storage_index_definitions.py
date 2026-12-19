"""Guard against re-introducing a global unique index on storage names."""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]


def test_mongo_init_script_uses_per_parent_name_index():
    script = (ROOT / "docker/development/mongo-init.js").read_text()
    storage_lines = [ln for ln in script.splitlines() if "db.storage.createIndex" in ln]
    assert not any(
        '{ "name": 1 }' in ln and "unique" in ln for ln in storage_lines
    ), "storage names must be unique per parent, not globally"
    assert '"parent_id": 1, "name": 1' in script
    assert "parent_id_1_name_1" in script


def test_dev_seed_script_does_not_create_global_name_index():
    script = (ROOT / "backend/scripts/dev_data.py").read_text()
    assert 'storage.create_index("name"' not in script
    assert "ensure_storage_indexes" in script
