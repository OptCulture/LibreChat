"""Offline structural checks for Xio's Agent Plugins and skill resources.

Run from any directory with Python 3 and PyYAML. This is not the LibreChat loader.
"""

import json
import re
from pathlib import Path

import yaml


ROOT = Path(__file__).resolve().parent / "plugin"
SCHEMA = "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json"
SECTIONS = (
    "Purpose",
    "When to use",
    "Required inputs",
    "Step-by-step instructions",
    "Expected output",
    "Guardrails",
)
RESERVED = {
    "help", "clear", "compact", "model", "exit", "quit", "settings",
    "anthropic", "claude",
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def unique_mapping(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, f"Duplicate key: {key}")
        result[key] = value
    return result


class UniqueSafeLoader(yaml.SafeLoader):
    """Reject duplicate YAML keys instead of silently overwriting them."""


def construct_mapping(loader, node):
    return unique_mapping(loader.construct_pairs(node, deep=True))


UniqueSafeLoader.add_constructor(
    yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, construct_mapping
)


def validate():
    packages = sorted(ROOT.iterdir())
    require(packages, "No plugin packages found")
    skill_names = set()
    for package in packages:
        require(package.is_dir() and not package.is_symlink(), f"Invalid package: {package}")
        require(
            {entry.name for entry in package.iterdir()} == {"plugin.json", "skills"},
            f"{package.name}: expected only plugin.json and skills/ in this POC",
        )
        manifest_path = package / "plugin.json"
        require(not manifest_path.is_symlink(), f"Symlink not allowed: {manifest_path}")
        manifest = json.loads(manifest_path.read_text(), object_pairs_hook=unique_mapping)
        require(isinstance(manifest, dict), f"{package.name}: manifest must be an object")
        require(
            set(manifest) == {"$schema", "name", "version", "description"},
            f"{package.name}: expected the four-field POC manifest",
        )
        require(all(isinstance(value, str) for value in manifest.values()), "Manifest types")
        require(manifest["$schema"] == SCHEMA, f"{package.name}: unsupported schema")
        require(manifest["name"] == package.name, f"{package.name}: manifest name mismatch")
        require(
            len(package.name) <= 64
            and re.fullmatch(r"(?!.*(?:--|\.\.))[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?", package.name),
            f"{package.name}: invalid plugin name",
        )
        skills_root = package / "skills"
        require(skills_root.is_dir() and not skills_root.is_symlink(), "Invalid skills directory")
        folders = sorted(skills_root.iterdir())
        require(folders, f"{package.name}: no skills")
        for folder in folders:
            require(folder.is_dir() and not folder.is_symlink(), f"Invalid skill folder: {folder}")
            entries = {entry.name: entry for entry in folder.iterdir()}
            require("SKILL.md" in entries, f"{folder}: missing SKILL.md")
            require(set(entries) <= {"SKILL.md", "references", "evals"},
                    f"{folder}: unexpected skill resource directory")
            for resource_name in ("references", "evals"):
                resource = entries.get(resource_name)
                if resource is None:
                    continue
                require(resource.is_dir() and not resource.is_symlink(),
                        f"{folder / resource_name}: invalid directory")
                require(bool(list(resource.iterdir())),
                        f"{folder / resource_name}: empty resource directory")
                for file in resource.iterdir():
                    require(file.is_file() and not file.is_symlink(),
                            f"{file}: expected a regular resource file")
                    if resource_name == "evals":
                        require(file.name == "cases.json",
                                f"{file}: unexpected evaluation file")
                        payload = json.loads(file.read_text(encoding="utf-8"),
                                             object_pairs_hook=unique_mapping)
                        require(payload.get("skill") == folder.name,
                                f"{file}: skill name mismatch")
                        cases = payload.get("cases")
                        require(isinstance(cases, list) and len(cases) == 5,
                                f"{file}: expected five evaluation cases")
                        ids = [case.get("id") for case in cases]
                        require(all(isinstance(case_id, str) for case_id in ids)
                                and len(ids) == len(set(ids)),
                                f"{file}: evaluation case IDs must be unique")
                        require(all(isinstance(case.get("checks"), list)
                                    and case["checks"] for case in cases),
                                f"{file}: every case needs observable checks")
            skill_path = folder / "SKILL.md"
            require(not skill_path.is_symlink(), f"Symlink not allowed: {skill_path}")
            content = skill_path.read_text(encoding="utf-8")
            match = re.fullmatch(r"---\n(.*?)\n---\n(.*)", content, flags=re.DOTALL)
            require(match is not None, f"{folder.name}: missing YAML frontmatter")
            metadata = yaml.load(match.group(1), Loader=UniqueSafeLoader)
            require(isinstance(metadata, dict), f"{folder.name}: invalid frontmatter")
            require(set(metadata) == {"name", "description"}, "Unexpected POC frontmatter fields")
            name, description = metadata["name"], metadata["description"]
            require(isinstance(name, str) and name == folder.name, "Skill/folder name mismatch")
            require(
                len(name) <= 64 and re.fullmatch(r"[a-z0-9][a-z0-9-]*", name)
                and name not in RESERVED and not name.startswith(("anthropic-", "claude-")),
                f"Invalid skill name: {name}",
            )
            require(name not in skill_names, f"Duplicate skill name: {name}")
            require(
                isinstance(description, str) and 20 <= len(description.strip()) <= 250,
                f"{name}: use a concrete catalog description of 20-250 characters",
            )
            require(len(content) <= 100_000, f"{name}: skill body too long")
            for section in SECTIONS:
                require(f"\n## {section}\n" in content, f"{name}: missing {section}")
            require("## Evaluation\n" in content,
                    f"{name}: missing evaluation reference")
            require("references/tools.md" in content or name != "metric-lookup",
                    f"{name}: missing tool map reference")
            skill_names.add(name)
            print(f"PASS {package.name}/skills/{name}/SKILL.md")
    print(f"PASS {len(packages)} packages, {len(skill_names)} skills; static checks only")


if __name__ == "__main__":
    validate()
