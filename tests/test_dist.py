# SPDX-License-Identifier: MIT
# Copyright (c) 2026 sol pbc
"""Offline packaging, schema, manifest, and integrity tests for solstone-tiles-skill."""

from __future__ import annotations

import hashlib
import importlib.util
import json
import re
import zipfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
SKILL_ROOT = REPO_ROOT / "skills" / "solstone-tiles"
EXPECTED_CLIENT_SHA256 = "fd01b244fdcd6ab6f326cac0f0777525fecfc9630af14099340fb6857b67455d"
EXPECTED_SCHEMA_FILES = {
    "activities.schema.json",
    "activityRollup.schema.json",
    "bodyDays.schema.json",
    "coPresence.schema.json",
    "entities.schema.json",
    "entity.schema.json",
    "facets.schema.json",
    "glows.schema.json",
    "media.schema.json",
    "photos.schema.json",
    "places.schema.json",
    "search.schema.json",
    "speakers.schema.json",
    "transcriptLines.schema.json",
    "vectors.json",
    "vocabulary-envelope.v1.schema.json",
}


def _load_build_dist():
    spec = importlib.util.spec_from_file_location(
        "build_dist", REPO_ROOT / "scripts" / "build-dist.py"
    )
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_canonical_client_sha256_and_starter_parity() -> None:
    client = SKILL_ROOT / "assets" / "client" / "solstone-tile.js"
    data = client.read_bytes()
    assert hashlib.sha256(data).hexdigest() == EXPECTED_CLIENT_SHA256
    for starter in ("starter-private", "starter-shareable"):
        copy = SKILL_ROOT / "assets" / starter / "lib" / "solstone-tile.js"
        assert copy.read_bytes() == data


def test_schemas_and_vectors_are_valid_json() -> None:
    schemas_dir = SKILL_ROOT / "references" / "schemas"
    found = {p.name for p in schemas_dir.iterdir() if p.is_file()}
    assert found == EXPECTED_SCHEMA_FILES
    for name in sorted(found):
        parsed = json.loads((schemas_dir / name).read_text(encoding="utf-8"))
        if name == "vectors.json":
            assert isinstance(parsed, list)
            assert {row["op"] for row in parsed} == {
                f"journal.v1.{filename.removesuffix('.schema.json')}"
                for filename in found
                if filename.endswith(".schema.json")
                and filename != "vocabulary-envelope.v1.schema.json"
            }
        else:
            assert isinstance(parsed, dict)


def test_manifests_and_skill_frontmatter_align() -> None:
    plugin = json.loads((REPO_ROOT / "plugin.json").read_text(encoding="utf-8"))
    claude_plugin = json.loads(
        (REPO_ROOT / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8")
    )
    claude_mkt = json.loads(
        (REPO_ROOT / ".claude-plugin" / "marketplace.json").read_text(encoding="utf-8")
    )
    agent_mkt = json.loads(
        (REPO_ROOT / ".agents" / "plugins" / "marketplace.json").read_text(encoding="utf-8")
    )
    skill_text = (SKILL_ROOT / "SKILL.md").read_text(encoding="utf-8")

    assert plugin["name"] == "solstone-tiles"
    assert claude_plugin["name"] == "solstone-tiles"
    assert claude_mkt["plugins"][0]["name"] == "solstone-tiles"
    assert agent_mkt["plugins"][0]["name"] == "solstone-tiles"
    assert plugin["license"] == "MIT"
    assert claude_plugin["license"] == "MIT"

    m_ver = re.search(r'^\s*version:\s*"([^"]+)"\s*$', skill_text, flags=re.M)
    assert m_ver is not None
    ver = m_ver.group(1)
    assert ver == plugin["version"] == claude_plugin["version"]
    assert ver == claude_mkt["metadata"]["version"] == claude_mkt["plugins"][0]["version"]

    # No symlinks and every skill file below 256 KiB scanner ceiling
    for path in SKILL_ROOT.rglob("*"):
        assert not path.is_symlink(), f"unexpected symlink under skills/: {path}"
        if path.is_file():
            assert path.stat().st_size <= 256 * 1024, f"oversized skill file: {path}"


def test_build_dist_is_deterministic_and_complete(tmp_path: Path) -> None:
    mod = _load_build_dist()
    out_a = tmp_path / "run-a"
    out_b = tmp_path / "run-b"
    res_a = mod.build_dist(REPO_ROOT, out_a)
    res_b = mod.build_dist(REPO_ROOT, out_b)

    assert len(res_a["artifacts"]) == 3
    for a, b in zip(res_a["artifacts"], res_b["artifacts"], strict=True):
        assert a["name"] == b["name"]
        assert a["sha256"] == b["sha256"]
        assert a["bytes"] == b["bytes"]

    sums = (out_a / "SHA256SUMS.txt").read_text(encoding="utf-8").strip().splitlines()
    assert len(sums) == 3

    ver = res_a["version"]
    with zipfile.ZipFile(out_a / f"solstone-tiles-skill-v{ver}.zip") as zf:
        names = set(zf.namelist())
        assert "solstone-tiles/SKILL.md" in names
        assert "solstone-tiles/LICENSE.txt" in names
        assert "solstone-tiles/assets/client/solstone-tile.js" in names
        assert "solstone-tiles/references/mcp-sync.md" in names
        assert not any(n.endswith(".tile") for n in names)

    with zipfile.ZipFile(out_a / f"solstone-tiles-claude-plugin-v{ver}.zip") as zf:
        names = set(zf.namelist())
        assert ".claude-plugin/plugin.json" in names
        assert "assets/logo.png" in names
        assert "skills/solstone-tiles/SKILL.md" in names

    with zipfile.ZipFile(out_a / f"solstone-tiles-agent-plugin-v{ver}.zip") as zf:
        names = set(zf.namelist())
        assert "plugin.json" in names
        assert "assets/icon.png" in names
        assert "assets/logo.png" in names
        assert "skills/solstone-tiles/SKILL.md" in names
