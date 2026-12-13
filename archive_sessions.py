"""Copy original Codex logs for this workspace without converting them."""
import json
from pathlib import Path

project = Path(__file__).resolve().parent
destination = project / "prompts"
destination.mkdir(exist_ok=True)
for source in (Path.home() / ".codex/sessions").rglob("*.jsonl"):
    with source.open("rb") as stream:
        first = stream.readline()
        if not first.endswith(b"\n"):
            continue
        cwd = json.loads(first).get("payload", {}).get("cwd")
        if not cwd:
            continue
        workspace = Path(cwd).resolve()
        if workspace != project.parent and not workspace.is_relative_to(project):
            continue
        data = first + stream.read()
    target = destination / source.name
    if target.exists() and not data.startswith(target.read_bytes()):
        raise RuntimeError(f"Archive diverged: {target.name}")
    target.write_bytes(data)
    print("Saved", target.name, len(data))
