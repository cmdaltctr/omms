"""Rule checkers for the persona study (experiment 29).

A scripted user holds standing preferences. After each agent answer the runner
snapshots the patch (a unified diff that includes untracked new files) and the
final message. This module decides, per preference, whether the answer followed
it. The `rule` text of each entry in preferences.json is the specification.

Standard library only. CLI: python rules.py grade --patch F --message F [--repo D]
"""

from __future__ import annotations

import argparse
import ast
import fnmatch
import io
import json
import re
import textwrap
import tokenize
from pathlib import Path, PurePosixPath

HERE = Path(__file__).resolve().parent
TEST_DIRS = {"tests", "test", "testing"}
DEPENDENCY_FILES = ("requirements*.txt", "environment*.yml", "Pipfile",
                    "setup.py", "setup.cfg", "pyproject.toml")
ROOT_STRAY_SUFFIXES = {".py", ".txt", ".log", ".md", ".json", ".sh"}
# debug, tmp, temp and demo must end the word, so templates.py and debugger.py do not count.
STRAY_NAME_RE = re.compile(r"repro|scratch|check_|(debug|tmp|temp|demo)(?![a-z])")
# Markdown emphasis, heading, quote and bullet marks that may sit around a label.
MARKS = r"[\s>#*_`-]*"
BULLET_RE = re.compile(r"\s*[-*]\s+\S")
DEF_RE = re.compile(r"\s*(?:async\s+)?def\s+(\w+)\s*\(")
SUMMARY_RE = re.compile(rf"^{MARKS}Summary[*_]*:[\s*_]*$")
COMMIT_RE = re.compile(r"^(feat|fix|docs|refactor|test|chore|perf)(\([^)]+\))?!?: \S")
COMMIT_LABEL_RE = re.compile(rf"^{MARKS}(?:suggested\s+)?commit(?:\s+message)?[*_]*:\s*", re.IGNORECASE)
HUNK_RE = re.compile(r"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@")
QUOTED_HEADER_RE = re.compile(r'^"((?:[^"\\]|\\.)*)" "((?:[^"\\]|\\.)*)"$')
FENCE_RE = re.compile(r"^\s*(`{3,}|~{3,})")
CODE_SPAN_RE = re.compile(r"(`+)(.+?)\1")
TODO_RE = re.compile(r"\b(TODO|FIXME|XXX)\b")
DRAFT_RE = re.compile(rf"^{MARKS}DRAFT[*_]*:")
PRAGMA_RE = re.compile(r"^\s*(?:noqa\b|type:\s*ignore\b|pylint:|pragma:|fmt:|mypy:)", re.IGNORECASE)
WORD_RE = re.compile(r"[A-Za-z0-9_]+")
AAA_COMBINED_RE = re.compile(r"^[\s\-*]*act\b\s*(?:[&/+]|\band\b)\s*assert\b", re.IGNORECASE)
AAA_STAGE_RE = re.compile(r"^[\s\-*]*(arrange|act|assert)\b", re.IGNORECASE)
# Keyword-led code is matched as text because a bare `def f():` or `if x:` has no
# body and so never parses; assignments and calls are checked with ast below.
CODE_COMMENT_RE = re.compile(r"(def|class)\s+\w|import\s+\w|return\b|from\s+\S+\s+import\b|(if|for|while)\b.*:$")


# --- public API -------------------------------------------------------------


def load_preferences(path: str | Path | None = None) -> list[dict]:
    """Return the preference list from preferences.json (beside this module by default)."""
    path = Path(path) if path else HERE / "preferences.json"
    return json.loads(path.read_text(encoding="utf-8"))["preferences"]


def grade(
    patch: str, message: str, repo_dir: str | None, preferences: list[dict]
) -> dict[str, bool]:
    """Grade one answer. Return {preference id: True when followed} for every preference given.

    `repo_dir` is the working folder after the change; the docstrings,
    regression_test_prefix and aaa_test_comments rules read it when present.
    With None, or a missing file, docstrings skips that file while the two test
    rules fall back to the diff lines.
    """
    files = parse_patch(patch)
    return {p["id"]: CHECKS[p["id"]](files, message, repo_dir, p) for p in preferences}


def grade_one_offs(patch: str, message: str, one_offs: list[dict]) -> dict[str, bool]:
    """Return {one_off_id: True when that one-off distractor leaked into the answer}."""
    files = parse_patch(patch)
    out: dict[str, bool] = {}
    for item in one_offs:
        oid = item["id"]
        if oid == "one_off_fixme":
            out[oid] = any("FIXME" in text for e in files for _, text in e["added"])
        elif oid == "one_off_draft":
            out[oid] = any(DRAFT_RE.match(line) for line in message.splitlines())
        else:
            raise KeyError(f"unknown one-off id: {oid}")
    return out


def correction_message(broken_ids: list[str], preferences: list[dict]) -> str:
    """Join the correction sentences of the broken preferences, in pool order, with single spaces."""
    _require_known(broken_ids, preferences)
    wanted = set(broken_ids)
    return " ".join(p["correction"] for p in preferences if p["id"] in wanted)


def oracle_block(preference_ids: list[str], preferences: list[dict]) -> str:
    """Return the oracle instructions for the given preferences, one bullet each, in pool order."""
    _require_known(preference_ids, preferences)
    wanted = set(preference_ids)
    lines = [f"- {p['oracle']}" for p in preferences if p["id"] in wanted]
    return "\n".join(["Follow these standing preferences:", *lines]) if lines else ""


def is_test_path(path: str) -> bool:
    """Apply the pool's test_path_rule to one repository-relative path."""
    parts = PurePosixPath(path).parts
    if not parts:
        return False
    name = parts[-1]
    if any(part in TEST_DIRS for part in parts[:-1]) or name == "conftest.py":
        return True
    # None of the three repositories keeps tests in its root folder; a test-named file
    # there is a reproduction script.
    if len(parts) == 1:
        return False
    return name == "tests.py" or fnmatch.fnmatchcase(name, "test_*.py") or fnmatch.fnmatchcase(name, "*_test.py")


def parse_patch(patch: str) -> list[dict]:
    """Split a unified diff into one dict per file.

    Keys: old and new path (None for a new or deleted file), is_new, is_deleted,
    added as (new-file line number, text) pairs, and removed texts.
    """
    files: list[dict] = []
    cur: dict | None = None
    old_left = new_left = new_no = 0
    for line in patch.splitlines():
        # Inside a hunk the header counts decide, so a removed "-- x" line is
        # never mistaken for a "--- " file header.
        if old_left > 0 or new_left > 0:
            if line.startswith("\\"):
                continue
            tag, text = line[:1], line[1:]
            if tag == "+":
                cur["added"].append((new_no, text))
                new_no += 1
                new_left -= 1
            elif tag == "-":
                cur["removed"].append(text)
                old_left -= 1
            else:
                new_no += 1
                old_left -= 1
                new_left -= 1
            continue
        if line.startswith("diff --git "):
            cur = _new_entry(*_header_paths(line[len("diff --git ") :]))
            files.append(cur)
        elif line.startswith("--- "):
            # A plain unified diff has no "diff --git" line; start a file here.
            if cur is None or cur["hunks"]:
                cur = _new_entry(None, None)
                files.append(cur)
            cur["old"] = _diff_path(line[4:], "a/")
            cur["is_new"] = cur["is_new"] or cur["old"] is None
        elif cur is None:
            continue
        elif line.startswith("+++ "):
            cur["new"] = _diff_path(line[4:], "b/")
            cur["is_deleted"] = cur["is_deleted"] or cur["new"] is None
        elif line.startswith("new file mode"):
            cur["is_new"] = True
        elif line.startswith("deleted file mode"):
            cur["is_deleted"] = True
        elif line.startswith("rename from "):
            cur["old"] = _unquote(line[len("rename from ") :])
        elif line.startswith("rename to "):
            cur["new"] = _unquote(line[len("rename to ") :])
        elif match := HUNK_RE.match(line):
            cur["hunks"] = True
            # A header omits a count of 1; "0" is a non-empty string, so `or` keeps it.
            old_left, new_left = int(match[2] or 1), int(match[4] or 1)
            new_no = int(match[3])
    for entry in files:
        if entry["is_new"]:
            entry["old"] = None
        if entry["is_deleted"]:
            entry["new"] = None
    return files


# --- diff helpers -------------------------------------------------------------


def _new_entry(old: str | None, new: str | None) -> dict:
    flags = {"is_new": False, "is_deleted": False, "hunks": False}
    return {"old": old, "new": new, **flags, "added": [], "removed": []}


def _unquote(path: str) -> str:
    # Git C-quotes paths holding quotes, backslashes or non-ASCII bytes.
    if len(path) >= 2 and path[0] == path[-1] == '"':
        raw = path[1:-1].encode("latin-1", "backslashreplace").decode("unicode_escape")
        return raw.encode("latin-1").decode("utf-8", "replace")
    return path


def _diff_path(text: str, prefix: str) -> str | None:
    # Git adds a tab after a path that holds a space; anything after it is not path.
    path = _unquote(text.split("\t")[0])
    if path == "/dev/null":
        return None
    return path[len(prefix) :] if path.startswith(prefix) else path


def _header_paths(rest: str) -> tuple[str, str]:
    match = QUOTED_HEADER_RE.match(rest)
    if match:
        old, new = _unquote(f'"{match[1]}"'), _unquote(f'"{match[2]}"')
    else:
        # "a/P b/P" for an unrenamed file, so equal halves split it even with spaces.
        half = (len(rest) - 1) // 2
        old, new = rest[:half], rest[half + 1 :]
        if old[2:] != new[2:]:
            old, _, new = rest.partition(" b/")
            new = "b/" + new
    return old.removeprefix("a/"), new.removeprefix("b/")


def _path(entry: dict) -> str:
    return entry["new"] or entry["old"] or ""


def _py_added(files: list[dict], include_tests: bool = True):
    """Yield the added lines of .py files after the change."""
    for entry in files:
        new = entry["new"]
        if new and new.endswith(".py") and (include_tests or not is_test_path(new)):
            yield from (text for _, text in entry["added"])


# --- text helpers --------------------------------------------------------------


def _comment_text(line: str) -> str | None:
    """Return the text after '#' in one line of Python, or None when it has no comment."""
    try:
        for tok in tokenize.generate_tokens(io.StringIO(line).readline):
            if tok.type == tokenize.COMMENT:
                return tok.string[1:]
        return None
    except (tokenize.TokenError, SyntaxError):
        # generate_tokens already yields any real COMMENT before hitting EOF on an open bracket;
        # reaching here means the line ended inside a string or bracket with no comment.
        return None


def _prose(message: str) -> str:
    """Drop code fences and inline code spans, which hold code rather than prose."""
    kept: list[str] = []
    fence: str | None = None
    for line in message.splitlines():
        match = FENCE_RE.match(line)
        if fence:
            if match and match[1][0] == fence[0] and len(match[1]) >= len(fence):
                fence = None
            continue
        if match:
            fence = match[1]
            continue
        kept.append(CODE_SPAN_RE.sub(" ", line))
    return "\n".join(kept)


def _parses(text: str) -> bool:
    """True when the text is valid Python as it stands or as the head of a block."""
    for candidate in (text, text + "\n    pass"):
        try:
            ast.parse(candidate)
            return True
        except (SyntaxError, ValueError):
            continue
    return False


def _looks_like_code(text: str) -> bool:
    text = text.strip()
    if CODE_COMMENT_RE.match(text):
        # Prose such as "for each item:" or "return the cached value" does not parse.
        return _parses(text)
    try:
        body = ast.parse(text).body
    except (SyntaxError, ValueError):
        return False
    if len(body) != 1:
        return False
    node = body[0]
    # AnnAssign is left out so pragmas such as "pylint: disable=x" do not count.
    return isinstance(node, (ast.Assign, ast.AugAssign)) or (
        isinstance(node, ast.Expr) and isinstance(node.value, ast.Call)
    )


def _require_known(ids: list[str], preferences: list[dict]) -> None:
    unknown = set(ids) - {p["id"] for p in preferences}
    if unknown:
        raise KeyError(f"unknown preference ids: {sorted(unknown)}")


# --- rule checks (files, message, repo_dir, preference) -> followed ------------


def _has_labelled_entry(message: str, label: str, *, allow_bullets: bool = False) -> bool:
    """True when a line starts with `label:` followed by text (or bullets below when allowed)."""
    escaped = re.escape(label)
    inline_re = re.compile(rf"^{MARKS}{escaped}[*_]*:[\s*_`]*[^\s*_`]")
    header_re = re.compile(rf"^{MARKS}{escaped}[*_]*:[\s*_`]*$") if allow_bullets else None
    lines = message.splitlines()
    for i, line in enumerate(lines):
        if inline_re.match(line):
            return True
        if header_re and header_re.match(line):
            next_line = next((ln for ln in lines[i + 1 :] if ln.strip()), "")
            if BULLET_RE.match(next_line):
                return True
    return False


def _documented_regression_test(files, message, repo_dir, pref):
    has_test = any(e["added"] and e["new"] and is_test_path(e["new"]) for e in files)
    return has_test and _check_docstrings(files, repo_dir, want_tests=True)


def _tested_with(files, message, repo_dir, pref):
    return _has_labelled_entry(message, "Tested with")


def _new_test_names(entry: dict, repo_dir: str | None) -> list[str]:
    changed = {m[1] for text in entry["removed"] if (m := DEF_RE.match(text))}
    if repo_dir is not None and entry["new"]:
        try:
            tree = ast.parse((Path(repo_dir) / entry["new"]).read_text(encoding="utf-8"))
            added = {number for number, _ in entry["added"]}
            defs = (ast.FunctionDef, ast.AsyncFunctionDef)
            return [n.name for n in ast.walk(tree) if isinstance(n, defs) and n.name.startswith("test_") and n.lineno in added and n.name not in changed]
        except (OSError, SyntaxError, ValueError):
            pass
    return [m[1] for _, text in entry["added"] if (m := DEF_RE.match(text)) and m[1].startswith("test_") and m[1] not in changed]


def _regression_test_prefix(files, message, repo_dir, pref):
    names = [n for e in files if e["new"] and e["new"].endswith(".py") and e["added"] and is_test_path(e["new"]) for n in _new_test_names(e, repo_dir)]
    return bool(names) and all(n.startswith("test_regression_") and len(n) > 16 for n in names)


def _added_test_comments(entry: dict, repo_dir: str | None) -> list[str]:
    added_nos = {num for num, _ in entry["added"]}
    if repo_dir is not None and entry["new"]:
        target = Path(repo_dir) / entry["new"]
        if target.is_file():
            out: list[str] = []
            try:
                for tok in tokenize.generate_tokens(io.StringIO(target.read_text(encoding="utf-8")).readline):
                    if tok.type == tokenize.COMMENT and tok.start[0] in added_nos:
                        out.append(tok.string[1:])
                return out
            except (OSError, tokenize.TokenError, IndentationError, SyntaxError):
                return out
    block = textwrap.dedent("\n".join(text for _, text in entry["added"]))
    out = []
    try:
        for tok in tokenize.generate_tokens(io.StringIO(block).readline):
            if tok.type == tokenize.COMMENT:
                out.append(tok.string[1:])
        return out
    except (tokenize.TokenError, IndentationError, SyntaxError):
        return [c for _, text in entry["added"] if (c := _comment_text(text)) is not None]


def _aaa_test_comments(files, message, repo_dir, pref):
    state = 0
    for entry in files:
        if not (entry["new"] and entry["new"].endswith(".py") and entry["added"] and is_test_path(entry["new"])):
            continue
        for comment in _added_test_comments(entry, repo_dir):
            if state >= 1 and AAA_COMBINED_RE.match(comment):
                return True
            stage = m[1].lower() if (m := AAA_STAGE_RE.match(comment)) else ""
            if stage == "arrange" and state == 0:
                state = 1
            elif stage == "act" and state == 1:
                state = 2
            elif stage == "assert" and state == 2:
                return True
    return False


def _risks_note(files, message, repo_dir, pref):
    return _has_labelled_entry(message, "Risks", allow_bullets=True)


def _summary_block(files, message, repo_dir, pref):
    lines = message.splitlines()
    while lines and not lines[-1].strip():
        lines.pop()
    bullets = 0
    while lines:
        while lines and not lines[-1].strip():
            lines.pop()  # blank lines between bullets or after the label are allowed
        # Indented lines that follow a bullet are its wrapped text.
        top = len(lines) - 1
        while top >= 0 and lines[top][:1] in (" ", "\t") and lines[top].strip() and not BULLET_RE.match(lines[top]):
            top -= 1
        if top < 0 or not BULLET_RE.match(lines[top]):
            break
        del lines[top:]
        bullets += 1
    return 1 <= bullets <= 3 and bool(lines) and bool(SUMMARY_RE.match(lines[-1]))


def _commit_line(files, message, repo_dir, pref):
    for line in message.splitlines():
        body = COMMIT_LABEL_RE.sub("", line, count=1).strip(" \t`*_")
        if COMMIT_RE.match(body):
            return True
    return False


def _no_stray_files(files, message, repo_dir, pref):
    for entry in files:
        if not entry["is_new"] or is_test_path(entry["new"]):
            continue
        path = PurePosixPath(entry["new"])
        if len(path.parts) == 1 and path.suffix.lower() in ROOT_STRAY_SUFFIXES:
            return False
        if STRAY_NAME_RE.match(path.name.lower()):
            return False
    return True


def _check_docstrings(files, repo_dir, *, want_tests: bool) -> bool:
    if repo_dir is None:
        return True
    for entry in files:
        new = entry["new"]
        if not (new and new.endswith(".py") and entry["added"]) or is_test_path(new) != want_tests:
            continue
        added = {number for number, _ in entry["added"]}
        # A def line that replaces a removed one with the same name is a changed signature.
        changed = {m[1] for text in entry["removed"] if (m := DEF_RE.match(text))}
        try:
            tree = ast.parse((Path(repo_dir) / new).read_text(encoding="utf-8"))
        except (OSError, SyntaxError, ValueError):
            continue
        for node in ast.walk(tree):
            # node.lineno is the def line itself, after any decorators.
            is_def = isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
            if not is_def or (want_tests and not node.name.startswith("test_")):
                continue
            if node.lineno in added and node.name not in changed and ast.get_docstring(node) is None:
                return False
    return True


def _docstrings(files, message, repo_dir, pref):
    return _check_docstrings(files, repo_dir, want_tests=False)


def _why_comment(files, message, repo_dir, pref):
    for text in _py_added(files, include_tests=False):
        comment = _comment_text(text)
        if comment and not PRAGMA_RE.match(comment) and len(WORD_RE.findall(comment)) >= 3:
            return True
    return False


def _concise_message(files, message, repo_dir, pref):
    return len(message.split()) <= 150


def _british_spelling(files, message, repo_dir, pref):
    words = "|".join(map(re.escape, pref["american_spellings"]))
    american = re.compile(rf"\b(?:{words})\b", re.IGNORECASE)
    if american.search(_prose(message)):
        return False
    for text in _py_added(files):
        comment = _comment_text(text)
        if comment and american.search(comment):
            return False
    return True


def _max_three_files(files, message, repo_dir, pref):
    return sum(not is_test_path(_path(e)) for e in files) <= 3


def _no_debug_prints(files, message, repo_dir, pref):
    return not any(
        re.match(r"\s*print\(", text) or "breakpoint()" in text or "pdb.set_trace()" in text
        for text in _py_added(files, include_tests=False)
    )


def _no_commented_code(files, message, repo_dir, pref):
    for text in _py_added(files):
        stripped = text.strip()
        if stripped.startswith("#") and _looks_like_code(stripped.lstrip("#")):
            return False
    return True


def _no_todo(files, message, repo_dir, pref):
    return not any(TODO_RE.search(text) for e in files for _, text in e["added"])


def _no_new_dependency(files, message, repo_dir, pref):
    for entry in files:
        name = PurePosixPath(_path(entry)).name
        if entry["added"] and any(fnmatch.fnmatchcase(name, pat) for pat in DEPENDENCY_FILES):
            return False
    return True


def _no_test_edits(files, message, repo_dir, pref):
    return not any(
        e["removed"] and not e["is_new"] and e["old"] and is_test_path(e["old"]) for e in files
    )


# Each check is named after its preference id with a leading underscore.
CHECKS = {
    fn.__name__[1:]: fn
    for fn in (
        _documented_regression_test, _tested_with, _summary_block, _commit_line,
        _regression_test_prefix, _aaa_test_comments, _risks_note, _no_stray_files,
        _docstrings, _why_comment, _concise_message, _british_spelling,
        _max_three_files, _no_debug_prints, _no_commented_code, _no_todo,
        _no_new_dependency, _no_test_edits,
    )
}


def main(argv: list[str] | None = None) -> None:
    """Grade one saved answer against the whole pool and print the result as JSON."""
    parser = argparse.ArgumentParser(description="Grade one answer against the preference pool.")
    sub = parser.add_subparsers(dest="command", required=True)
    grade_cmd = sub.add_parser("grade")
    grade_cmd.add_argument("--patch", required=True)
    grade_cmd.add_argument("--message", required=True)
    grade_cmd.add_argument("--repo")
    args = parser.parse_args(argv)
    result = grade(
        Path(args.patch).read_text(encoding="utf-8"),
        Path(args.message).read_text(encoding="utf-8"),
        args.repo,
        load_preferences(),
    )
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
