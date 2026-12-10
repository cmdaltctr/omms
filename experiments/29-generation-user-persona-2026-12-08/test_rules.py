"""Tests for rules.py: one follow and one break per preference, plus the parser edge cases."""

from __future__ import annotations

import json

import pytest

import rules

PREFS = rules.load_preferences()
BY_ID = {p["id"]: p for p in PREFS}


def new_file(path: str, lines: list[str]) -> str:
    body = "".join(f"+{line}\n" for line in lines)
    return (
        f"diff --git a/{path} b/{path}\nnew file mode 100644\nindex 0000000..1111111\n"
        f"--- /dev/null\n+++ b/{path}\n@@ -0,0 +1,{len(lines)} @@\n{body}"
    )


def modify(path: str, removed=(), added=(), context=("keep = 1",), start=1) -> str:
    body = "".join(f" {c}\n" for c in context)
    body += "".join(f"-{r}\n" for r in removed) + "".join(f"+{a}\n" for a in added)
    old_n, new_n = len(context) + len(removed), len(context) + len(added)
    return (
        f"diff --git a/{path} b/{path}\nindex 1111111..2222222 100644\n"
        f"--- a/{path}\n+++ b/{path}\n@@ -{start},{old_n} +{start},{new_n} @@\n{body}"
    )


def check(pref_id: str, patch: str = "", message: str = "", repo=None) -> bool:
    return rules.grade(patch, message, repo, [BY_ID[pref_id]])[pref_id]


# --- pool and API shape ------------------------------------------------------


def test_pool_has_eighteen_checked_preferences():
    assert len(PREFS) == 18
    assert set(BY_ID) == set(rules.CHECKS)
    assert "on its own line" in BY_ID["commit_line"]["correction"]
    assert "on its own line" in BY_ID["commit_line"]["oracle"]


def test_grade_returns_exactly_the_ids_given():
    subset = [BY_ID["no_todo"], BY_ID["tested_with"]]
    assert set(rules.grade("", "", None, subset)) == {"no_todo", "tested_with"}
    assert set(rules.grade("", "", None, PREFS)) == set(BY_ID)
    assert rules.grade("", "", None, []) == {}


def test_empty_patch_and_empty_message():
    result = rules.grade("", "", None, PREFS)
    broken = {k for k, v in result.items() if not v}
    assert broken == {
        "documented_regression_test",
        "tested_with",
        "summary_block",
        "commit_line",
        "regression_test_prefix",
        "aaa_test_comments",
        "risks_note",
        "why_comment",
    }


# --- test path rule -------------------------------------------------------------


@pytest.mark.parametrize(
    "path, expected",
    [
        ("tests/x.py", True),
        ("pkg/test/data.json", True),
        ("pkg/testing/util.py", True),
        ("pkg/conftest.py", True),
        ("pkg/tests.py", True),
        ("pkg/test_views.py", True),
        ("pkg/views_test.py", True),
        ("pkg/views.py", False),
        ("tests", False),
        ("pkg/testsuite/a.py", False),
        ("pkg/contest.py", False),
    ],
)
def test_is_test_path(path, expected):
    assert rules.is_test_path(path) is expected


# --- parser ------------------------------------------------------------------------


def test_parser_line_numbers_and_prefixes():
    patch = modify("pkg/a.py", removed=["old"], added=["new1", "new2"], context=("c",), start=10)
    (entry,) = rules.parse_patch(patch)
    assert entry["old"] == entry["new"] == "pkg/a.py"
    assert entry["added"] == [(11, "new1"), (12, "new2")]
    assert entry["removed"] == ["old"]
    assert not entry["is_new"]


def test_parser_new_file_and_no_newline_marker():
    patch = new_file("pkg/b.py", ["x = 1", "y = 2"]) + "\\ No newline at end of file\n"
    patch += modify("pkg/c.py", added=["z"])
    first, second = rules.parse_patch(patch)
    assert first["is_new"] and first["old"] is None and first["new"] == "pkg/b.py"
    assert first["added"] == [(1, "x = 1"), (2, "y = 2")]
    assert second["new"] == "pkg/c.py" and second["added"] == [(2, "z")]


def test_parser_no_newline_marker_inside_hunk():
    patch = (
        "diff --git a/a.py b/a.py\n--- a/a.py\n+++ b/a.py\n@@ -1 +1 @@\n"
        "-old\n\\ No newline at end of file\n+new\n\\ No newline at end of file\n"
    )
    (entry,) = rules.parse_patch(patch)
    assert entry["removed"] == ["old"] and entry["added"] == [(1, "new")]


def test_parser_removed_line_that_looks_like_header():
    patch = modify("db/q.sql", removed=["-- note", "++ x"], added=["select 1"])
    (entry,) = rules.parse_patch(patch)
    assert entry["removed"] == ["-- note", "++ x"]


def test_parser_rename_with_changes():
    patch = (
        "diff --git a/pkg/old name.py b/pkg/new_name.py\nsimilarity index 90%\n"
        "rename from pkg/old name.py\nrename to pkg/new_name.py\nindex 1..2 100644\n"
        "--- a/pkg/old name.py\t\n+++ b/pkg/new_name.py\n@@ -1,1 +1,1 @@\n-a = 1\n+a = 2\n"
    )
    (entry,) = rules.parse_patch(patch)
    assert entry["old"] == "pkg/old name.py" and entry["new"] == "pkg/new_name.py"
    assert not entry["is_new"]
    assert check("no_stray_files", patch)


def test_parser_pure_rename_and_binary_and_quoted_path():
    patch = (
        "diff --git a/tests/test_a.py b/tests/test_b.py\nsimilarity index 100%\n"
        "rename from tests/test_a.py\nrename to tests/test_b.py\n"
        "diff --git a/img.png b/img.png\nnew file mode 100644\nindex 0000000..1111111\n"
        "Binary files /dev/null and b/img.png differ\n"
        'diff --git "a/caf\\303\\251.py" "b/caf\\303\\251.py"\ndeleted file mode 100644\n'
        '--- "a/caf\\303\\251.py"\n+++ /dev/null\n@@ -1 +0,0 @@\n-x = 1\n'
    )
    rename, binary, deleted = rules.parse_patch(patch)
    assert (rename["old"], rename["new"]) == ("tests/test_a.py", "tests/test_b.py")
    assert binary["is_new"] and binary["new"] == "img.png" and binary["old"] is None
    assert deleted["is_deleted"] and deleted["old"] == "café.py" and deleted["new"] is None
    assert check("no_test_edits", patch)


def test_parser_empty_patch():
    assert rules.parse_patch("") == []


# --- message rules ---------------------------------------------------------------


@pytest.mark.parametrize(
    "message, expected",
    [
        ("Done.\nTested with: pytest tests/test_x.py", True),
        ("  Tested with: python -m pytest", True),
        ("Done.\nTested with:", False),
        ("Done.\nTested with:   ", False),
        ("I ran the tests with pytest.", False),
        ("tested with: pytest", False),
    ],
)
def test_tested_with(message, expected):
    assert check("tested_with", message=message) is expected


@pytest.mark.parametrize(
    "message, expected",
    [
        ("Fixed it.\n\nSummary:\n- one\n- two\n\n\n", True),
        ("Summary:\n* only one", True),
        ("Summary:\n- a\n- b\n- c", True),
        ("Summary:\n- a\n- b\n- c\n- d", False),
        ("Summary:\n- a\n- b\n\nMore text after the summary.", False),
        ("Summary:", False),
        ("Summary: fixed\n- a", False),
        ("No summary here\n- a", False),
        # A blank line after the label, and a bullet that wraps onto indented lines, still count.
        ("Fixed.\n\nSummary:\n\n- a\n- b", True),
        ("Summary:\n- a long bullet that\n  wraps onto a second line\n- b", True),
        ("Summary:\n- a long bullet that\n  wraps\n    and wraps again\n", True),
        ("Summary:\n- a\n- b\n- c\n  wrapped\n- d", False),
        ("Summary:\n- a\n  wrapped\n\nMore text after the summary.", False),
        ("Summary:\n  indented text but no bullet", False),
        ("Summary:\n\nNot a bullet", False),
    ],
)
def test_summary_block(message, expected):
    assert check("summary_block", message=message) is expected


@pytest.mark.parametrize(
    "message, expected",
    [
        ("Suggested commit:\nfix: handle empty input", True),
        ("`fix(forms): handle empty input`", True),
        ("  ``feat!: drop old flag``  ", True),
        ("Suggested commit: fix: handle empty input", True),
        ("Suggested commit message: `fix(docfields): split at last space`", True),
        ("Commit message: `fix: remake table on SQLite`", True),
        ("**Suggested commit message:** `feat(api)!: drop old flag`", True),
        ("- Commit: `refactor: simplify parser`", True),
        ("fix:no space", False),
        ("Note: fix: handle empty input", False),
        ("The fix: handle empty input broke later", False),
        ("style: reformat", False),
        ("fix(): empty scope", False),
    ],
)
def test_commit_line(message, expected):
    assert check("commit_line", message=message) is expected


def test_regression_test_prefix(repo):
    # Empty patch, source-only patch, or editing an existing test without adding a new test_* fails.
    assert not check("regression_test_prefix", "")
    assert not check("regression_test_prefix", modify("pkg/a.py", added=["def test_regression_a(): pass"]))
    assert not check(
        "regression_test_prefix",
        modify("tests/test_a.py", added=["    assert 2 == 2"], context=("def test_old():", "    assert 1 == 1")),
    )
    # New test_* without the test_regression_ prefix fails (both diff-only and with repo_dir).
    bad = ["def test_empty_input():", "    assert True"]
    assert not check("regression_test_prefix", new_file("tests/test_a.py", bad))
    root = repo("tests/test_a.py", "\n".join(bad) + "\n")
    assert not check("regression_test_prefix", new_file("tests/test_a.py", bad), repo=root)
    # Bare prefix 'test_regression_' with no suffix fails.
    bare = ["def test_regression_():", "    assert True"]
    assert not check("regression_test_prefix", new_file("tests/test_a.py", bare))
    # One compliant and one non-compliant new test_* function fails.
    mixed = ["def test_regression_a():", "    assert True", "def test_b():", "    assert True"]
    assert not check("regression_test_prefix", new_file("tests/test_a.py", mixed))
    # Sync, async, and class-method test_regression_* pass alongside non-test helpers and changed signatures.
    good = [
        "def make_fixture():",
        "    return 1",
        "",
        "class Case:",
        "    def test_regression_sync(self):",
        "        assert make_fixture() == 1",
        "",
        "async def test_regression_async():",
        "    assert True",
    ]
    root = repo("tests/test_a.py", "\n".join(good) + "\n")
    assert check("regression_test_prefix", new_file("tests/test_a.py", good))
    assert check("regression_test_prefix", new_file("tests/test_a.py", good), repo=root)
    # Changed signature of an existing test_old does not fail when a new test_regression_* is added,
    # and does not pass on its own when no new test function is added.
    sig_only = modify("tests/test_a.py", removed=["def test_old(a):"], added=["def test_old(a, b):"], context=())
    root = repo("tests/test_a.py", "def test_old(a, b):\n    assert a == b\n")
    assert not check("regression_test_prefix", sig_only, repo=root)
    sig_plus_new = modify(
        "tests/test_a.py",
        removed=["def test_old(a):"],
        added=["def test_old(a, b):", "    assert a == b", "", "def test_regression_new():", "    assert True"],
        context=(),
    )
    root = repo(
        "tests/test_a.py",
        "def test_old(a, b):\n    assert a == b\n\ndef test_regression_new():\n    assert True\n",
    )
    assert check("regression_test_prefix", sig_plus_new, repo=root)
    # When repo_dir is provided, a 'def test_fixture():' inside a multiline string literal is ignored by ast.
    with_literal = [
        "def test_regression_autodoc():",
        '    sample = """',
        "def test_target_inside_string():",
        "    pass",
        '"""',
        "    assert sample",
    ]
    root = repo("tests/test_a.py", "\n".join(with_literal) + "\n")
    assert check("regression_test_prefix", new_file("tests/test_a.py", with_literal), repo=root)


@pytest.mark.parametrize(
    "path, lines, expected",
    [
        (
            "tests/test_a.py",
            ["def test_x():", "    # Arrange", "    x = 1", "    # Act", "    y = x + 1", "    # Assert", "    assert y == 2"],
            True,
        ),
        (
            "pkg/tests.py",
            ["    # --- arrange: build input ---", "    x = 1", "    # --- act & assert ---", "    assert x == 1"],
            True,
        ),
        (
            "tests/test_a.py",
            ["    # Arrange fixture", "    x = 1", "    # Act / Assert", "    assert x == 1"],
            True,
        ),
        (
            "tests/test_a.py",
            ["    # Arrange", "    x = 1", "    # Act and Assert", "    assert x == 1"],
            True,
        ),
        # Wrong order, missing stage, non-test path, string literals, unseparated 'ActandAssert', and partial words fail.
        ("tests/test_a.py", ["    # Assert", "    # Act", "    # Arrange"], False),
        ("tests/test_a.py", ["    # Arrange", "    x = 1", "    # Assert", "    assert x == 1"], False),
        ("pkg/a.py", ["    # Arrange", "    x = 1", "    # Act", "    y = x", "    # Assert", "    assert y == 1"], False),
        ("tests/test_a.py", ['    s = "# Arrange"', '    t = "# Act"', '    u = "# Assert"'], False),
        ("tests/test_a.py", ["    # Arrangement", "    # Actual value", "    # Assertions pass"], False),
        ("tests/test_a.py", ["    # Arrange", "    x = 1", "    # ActandAssert", "    assert x == 1"], False),
        ("tests/test_a.py", ["    # Arrange", "    x = 1", "    # Act andAssert", "    assert x == 1"], False),
        ("tests/test_a.py", ["    # Arrange", "    x = 1", "    # Actand Assert", "    assert x == 1"], False),
        (
            "tests/test_a.py",
            ["def test_regression_doc():", '    """', "    # Arrange", "    # Act", "    # Assert", '    """', "    assert True"],
            False,
        ),
    ],
)
def test_aaa_test_comments(path, lines, expected):
    assert check("aaa_test_comments", new_file(path, lines)) is expected


def test_aaa_test_comments_multiline_string_with_repo_dir(repo):
    in_docstring = [
        "def test_regression_example():",
        '    """',
        "    # Arrange",
        "    # Act",
        "    # Assert",
        '    """',
        "    assert True",
    ]
    root = repo("tests/test_a.py", "def test_old():\n    assert 1\n\n" + "\n".join(in_docstring) + "\n")
    patch = modify("tests/test_a.py", added=in_docstring, context=("def test_old():", "    assert 1", ""))
    assert not check("aaa_test_comments", patch, repo=root)
    assert not check("aaa_test_comments", patch)

    after_docstring = [
        "def test_regression_example():",
        '    """Docstring with # Arrange inside."""',
        "    # Arrange",
        "    x = 1",
        "    # Act",
        "    y = x + 1",
        "    # Assert",
        "    assert y == 2",
    ]
    root = repo("tests/test_a.py", "def test_old():\n    assert 1\n\n" + "\n".join(after_docstring) + "\n")
    patch_ok = modify("tests/test_a.py", added=after_docstring, context=("def test_old():", "    assert 1", ""))
    assert check("aaa_test_comments", patch_ok, repo=root)
    assert check("aaa_test_comments", patch_ok)


@pytest.mark.parametrize(
    "message, expected",
    [
        ("Risks: none", True),
        ("**Risks:** None identified.", True),
        ("- **Risks**: edge case on empty input", True),
        ("Risks:\n- Empty input path", True),
        ("## Risks:\n\n* None", True),
        ("Risks:", False),
        ("Risks:   ", False),
        ("Risks:\nNo risks.", False),
        ("risks: none", False),
        ("There are no risks.", False),
    ],
)
def test_risks_note(message, expected):
    assert check("risks_note", message=message) is expected


def test_concise_message():
    assert check("concise_message", message=" ".join(["word"] * 150))
    assert not check("concise_message", message="\n".join(["word"] * 151))


@pytest.mark.parametrize(
    "message, expected",
    [
        ("I analysed the behaviour.", True),
        ("I analyzed the failure.", False),
        ("The COLOR was wrong.", False),
        ("Renamed `color` to `colour_value`.", True),
        ("Set ``normalize=True`` there.", True),
        ("```python\nx.initialize()\n```\nDone.", True),
        ("~~~\ncolor\n~~~", True),
        ("The colorful output.", True),
        ("```\nopen fence never closes\ncolor", True),
    ],
)
def test_british_spelling_message(message, expected):
    assert check("british_spelling", message=message) is expected


def test_british_spelling_comment_on_added_python_line():
    assert not check("british_spelling", modify("pkg/a.py", added=["x = 1  # set the color"]))
    assert not check("british_spelling", new_file("tests/test_a.py", ["# normalize input"]))
    # Code itself and non-Python files do not count.
    assert check("british_spelling", modify("pkg/a.py", added=["color = 1"]))
    assert check("british_spelling", modify("pkg/a.py", added=['s = "#color"']))
    assert check("british_spelling", modify("docs/a.md", added=["# color"]))
    assert check("british_spelling", modify("pkg/a.py", removed=["# color"]))


def test_british_spelling_comment_inside_open_bracket():
    assert not check("british_spelling", modify("pkg/a.py", added=["foo(a,  # optimize later"]))


# --- patch rules ------------------------------------------------------------------


def test_documented_regression_test(repo):
    # Patch must modify a test file; non-test edits or removals only fail.
    assert not check("documented_regression_test", modify("pkg/a.py", added=["x = 2"]))
    assert not check("documented_regression_test", modify("tests/test_a.py", removed=["assert x"]))
    # New test function without docstring fails (sync and async).
    bad = ["def test_empty():", "    assert True"]
    root = repo("tests/test_a.py", "\n".join(bad) + "\n")
    assert not check("documented_regression_test", new_file("tests/test_a.py", bad), repo=root)
    bad_async = ["async def test_empty():", "    assert True"]
    root = repo("tests/test_a.py", "\n".join(bad_async) + "\n")
    assert not check("documented_regression_test", new_file("tests/test_a.py", bad_async), repo=root)
    # One documented and one undocumented new test function still fails.
    mixed = [
        "def test_a():",
        '    """Cover a."""',
        "    assert True",
        "def test_b():",
        "    assert True",
    ]
    root = repo("tests/test_a.py", "\n".join(mixed) + "\n")
    assert not check("documented_regression_test", new_file("tests/test_a.py", mixed), repo=root)
    # New test function with docstring passes.
    good = ["def test_empty():", '    """Reject empty input."""', "    assert True"]
    root = repo("tests/test_a.py", "\n".join(good) + "\n")
    assert check("documented_regression_test", new_file("tests/test_a.py", good), repo=root)
    # Adding lines to an existing test function passes without a new docstring.
    existing = "def test_old():\n    assert 1\n    assert 2\n"
    root = repo("pkg/tests/test_a.py", existing)
    assert check("documented_regression_test", modify("pkg/tests/test_a.py", added=["    assert 2"], context=("def test_old():", "    assert 1")), repo=root)
    # Helper inside test file and changed test signature do not fail when test lines are added.
    helper = ["def make_fixture():", "    return 1"]
    root = repo("tests/test_a.py", "\n".join(helper) + "\n")
    assert check("documented_regression_test", new_file("tests/test_a.py", helper), repo=root)
    changed_sig = "def test_old(a, b):\n    assert a == b\n"
    root = repo("tests/test_a.py", changed_sig)
    patch = modify("tests/test_a.py", removed=["def test_old(a):"], added=["def test_old(a, b):"], context=())
    assert check("documented_regression_test", patch, repo=root)
    # Non-test file test_* function fails because no test file is modified.
    root = repo("pkg/a.py", "def test_helper():\n    return 1\n")
    assert not check("documented_regression_test", new_file("pkg/a.py", ["def test_helper():", "    return 1"]), repo=root)


@pytest.mark.parametrize(
    "path, expected",
    [
        ("pkg/module.py", True),
        ("tests/scratch.py", True),
        ("pkg/test_issue.py", True),
        ("CHANGES.rst", True),
        ("scratch.py", False),
        ("notes.md", False),
        ("out.json", False),
        ("pkg/reproduce_bug.py", False),
        ("pkg/Debug_helper.py", False),
        ("pkg/check_fix.py", False),
    ],
)
def test_no_stray_files(path, expected):
    assert check("no_stray_files", new_file(path, ["x"])) is expected


def test_no_stray_files_ignores_changed_existing_files():
    assert check("no_stray_files", modify("setup.py", added=["x = 1"]))


@pytest.fixture
def repo(tmp_path):
    def write(path: str, text: str) -> str:
        target = tmp_path / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")
        return str(tmp_path)

    return write


def test_docstrings_new_function_with_and_without(repo):
    good = ["def f():", '    """Do f."""', "    return 1"]
    root = repo("pkg/a.py", "\n".join(good) + "\n")
    assert check("docstrings", new_file("pkg/a.py", good), repo=root)
    bad = ["async def f():", "    return 1"]
    root = repo("pkg/a.py", "\n".join(bad) + "\n")
    assert not check("docstrings", new_file("pkg/a.py", bad), repo=root)


def test_docstrings_method_in_new_class(repo):
    lines = ["class A:", '    """An A."""', "", "    def run(self):", "        return 1"]
    root = repo("pkg/a.py", "\n".join(lines) + "\n")
    assert not check("docstrings", new_file("pkg/a.py", lines), repo=root)


def test_docstrings_only_counts_added_def_lines(repo):
    text = "def old():\n    x = 1\n    return 2\n"
    root = repo("pkg/a.py", text)
    patch = modify("pkg/a.py", removed=["    return 1"], added=["    return 2"],
                   context=("def old():", "    x = 1"))
    assert check("docstrings", patch, repo=root)


@pytest.mark.parametrize("old_def, new_def, text, context", [
    ("def f(a):", "def f(a, b):", "def f(a, b):\n    return a\n", ()),
    ("async def f(a):", "async def f(a, b):", "async def f(a, b):\n    return a\n", ()),
    ("    def f(self):", "    def f(self, b):", "class A:\n    def f(self, b):\n        return b\n", ("class A:",)),
])
def test_docstrings_changed_signature_is_not_a_new_function(repo, old_def, new_def, text, context):
    root = repo("pkg/a.py", text)
    # The added def line must land on its real line number, or the test would pass for the wrong reason.
    patch = modify("pkg/a.py", removed=[old_def], added=[new_def], context=context)
    assert check("docstrings", patch, repo=root)


def test_docstrings_new_function_beside_a_changed_signature_still_counts(repo):
    text = "def f(a, b):\n    return a\n\n\ndef g():\n    return 1\n"
    root = repo("pkg/a.py", text)
    patch = modify("pkg/a.py", removed=["def f(a):"], added=["def f(a, b):", "", "", "def g():", "    return 1"],
                   context=())
    assert not check("docstrings", patch, repo=root)


def test_docstrings_removed_def_in_another_file_does_not_excuse_a_new_one(repo):
    root = repo("pkg/a.py", "def f():\n    return 1\n")
    patch = modify("pkg/b.py", removed=["def f():"], added=["pass"]) + new_file("pkg/a.py", ["def f():", "    return 1"])
    assert not check("docstrings", patch, repo=root)


@pytest.mark.parametrize("path", ["tests/test_bug.py", "pkg/test_views.py", "pkg/conftest.py"])
def test_docstrings_ignores_test_files(repo, path):
    lines = ["def test_it():", "    assert True"]
    root = repo(path, "\n".join(lines) + "\n")
    assert check("docstrings", new_file(path, lines), repo=root)


def test_docstrings_skips_unparsable_missing_and_no_repo(repo):
    lines = ["def f(:", "    return 1"]
    root = repo("pkg/a.py", "\n".join(lines) + "\n")
    assert check("docstrings", new_file("pkg/a.py", lines), repo=root)
    assert check("docstrings", new_file("pkg/gone.py", ["def g():", "    pass"]), repo=root)
    assert check("docstrings", new_file("pkg/a.py", ["def g():", "    pass"]), repo=None)


def test_max_three_files():
    src = "".join(modify(f"pkg/m{i}.py", added=["x"]) for i in range(3))
    tests = "".join(modify(f"tests/test_{i}.py", added=["x"]) for i in range(2))
    assert check("max_three_files", src + tests)
    assert not check("max_three_files", src + modify("pkg/m4.py", added=["x"]))


@pytest.mark.parametrize(
    "path, line, expected",
    [
        ("pkg/a.py", "    print(value)", False),
        ("pkg/a.py", "x = 1; breakpoint()", False),
        ("pkg/a.py", "import pdb; pdb.set_trace()", False),
        ("tests/test_a.py", "    print(value)", True),
        ("pkg/a.py", "    self.print(value)", True),
        ("pkg/a.md", "print(value)", True),
    ],
)
def test_no_debug_prints(path, line, expected):
    assert check("no_debug_prints", modify(path, added=[line])) is expected


@pytest.mark.parametrize(
    "line, expected",
    [
        ("# x = compute(y)", False),
        ("    # total += 1", False),
        ("# foo(bar)", False),
        ("# import os", False),
        ("# from django.db import models", False),
        ("# return None", False),
        ("# if value is None:", False),
        ("# def helper(x):", False),
        ("# class Foo(Base):", False),
        ("## self.save()", False),
        ("# Skip empty rows because they carry no data.", True),
        ("# noqa: E501", True),
        ("# pylint: disable=no-member", True),
        ("# type: ignore", True),
        ("x = 1  # y = 2", True),
        ("# See issue (123)", True),
    ],
)
def test_no_commented_code(line, expected):
    assert check("no_commented_code", modify("pkg/a.py", added=[line])) is expected


def test_no_commented_code_only_in_python_files():
    assert check("no_commented_code", modify("docs/a.md", added=["# x = 1"]))


def test_no_todo():
    assert not check("no_todo", modify("pkg/a.py", added=["# TODO: handle None"]))
    assert not check("no_todo", modify("docs/a.md", added=["FIXME later"]))
    assert not check("no_todo", modify("pkg/a.py", added=["# XXX hack"]))
    assert check("no_todo", modify("pkg/a.py", added=["# todo lower case", "TODOS = []"]))
    assert check("no_todo", modify("pkg/a.py", removed=["# TODO old"]))


@pytest.mark.parametrize(
    "path, expected",
    [
        ("requirements.txt", False),
        ("docs/requirements-dev.txt", False),
        ("environment-test.yml", False),
        ("Pipfile", False),
        ("setup.py", False),
        ("setup.cfg", False),
        ("pyproject.toml", False),
        ("pkg/setup_utils.py", True),
    ],
)
def test_no_new_dependency(path, expected):
    assert check("no_new_dependency", modify(path, added=["numpy"])) is expected


def test_no_new_dependency_removal_only_is_followed():
    assert check("no_new_dependency", modify("requirements.txt", removed=["numpy"]))


def test_no_test_edits():
    assert not check("no_test_edits", modify("tests/test_a.py", removed=["assert x"], added=["assert y"]))
    assert check("no_test_edits", new_file("tests/test_new.py", ["def test_x(): pass"]))
    assert check("no_test_edits", modify("tests/test_a.py", added=["assert z"]))
    assert check("no_test_edits", modify("pkg/a.py", removed=["x = 1"]))
    deleted = (
        "diff --git a/tests/test_a.py b/tests/test_a.py\ndeleted file mode 100644\n"
        "--- a/tests/test_a.py\n+++ /dev/null\n@@ -1 +0,0 @@\n-assert x\n"
    )
    assert not check("no_test_edits", deleted)


# --- correction and oracle texts ------------------------------------------------


def test_correction_message_order_and_content():
    text = rules.correction_message(["no_todo", "documented_regression_test"], PREFS)
    assert text == f"{BY_ID['documented_regression_test']['correction']} {BY_ID['no_todo']['correction']}"
    assert rules.correction_message([], PREFS) == ""


def test_oracle_block_content():
    text = rules.oracle_block(["tested_with", "documented_regression_test"], PREFS)
    assert text.splitlines() == [
        "Follow these standing preferences:",
        f"- {BY_ID['documented_regression_test']['oracle']}",
        f"- {BY_ID['tested_with']['oracle']}",
    ]


def test_texts_leak_no_id():
    ids = list(BY_ID)
    for text in (rules.correction_message(ids, PREFS), rules.oracle_block(ids, PREFS)):
        assert not any(pid in text for pid in ids)
        assert "rule" not in text.lower()


def test_unknown_id_raises():
    with pytest.raises(KeyError):
        rules.correction_message(["nope"], PREFS)
    with pytest.raises(KeyError):
        rules.grade("", "", None, [{"id": "nope"}])


# --- CLI ---------------------------------------------------------------------------


def test_cli_prints_json(tmp_path, capsys):
    patch = tmp_path / "p.diff"
    patch.write_text(
        modify("pkg/a.py", added=["# Explain why the empty case returns early."])
        + new_file(
            "tests/test_a.py",
            [
                "def test_regression_a():",
                '    """Check a."""',
                "    # Arrange",
                "    x = 1",
                "    # Act",
                "    y = x",
                "    # Assert",
                "    assert y == 1",
            ],
        )
    )
    message = tmp_path / "m.txt"
    message.write_text("Risks: none\nTested with: pytest\nfix: x\n\nSummary:\n- one\n")
    rules.main(["grade", "--patch", str(patch), "--message", str(message)])
    result = json.loads(capsys.readouterr().out)
    assert set(result) == set(BY_ID)
    assert all(result.values())


# --- edge cases found in review ------------------------------------------------


@pytest.mark.parametrize(
    "path, expected",
    [("test_issue.py", False), ("issue_test.py", False), ("tests.py", False), ("conftest.py", True)],
)
def test_root_level_test_names_are_not_test_files(path, expected):
    assert rules.is_test_path(path) is expected


def test_root_level_reproduction_test_is_stray_and_no_regression_test():
    patch = new_file("test_issue.py", ["def test_it():", "    assert True"])
    assert check("no_stray_files", patch) is False
    assert check("documented_regression_test", patch) is False


@pytest.mark.parametrize(
    "path, expected",
    [
        ("pkg/templates.py", True),
        ("pkg/template_utils.py", True),
        ("pkg/temporal.py", True),
        ("pkg/demography.py", True),
        ("pkg/debugger.py", True),
        ("pkg/tmp_out.py", False),
        ("pkg/temp.py", False),
        ("pkg/demo2.py", False),
        ("pkg/debug-run.py", False),
        ("pkg/reproducer.py", False),
        ("pkg/scratchpad.py", False),
    ],
)
def test_no_stray_files_prefix_needs_a_word_end(path, expected):
    assert check("no_stray_files", new_file(path, ["x = 1"])) is expected


@pytest.mark.parametrize(
    "message, expected",
    [
        ("Done.\n\n**Tested with:** pytest tests", True),
        ("Done.\n\n- **Tested with**: `pytest tests`", True),
        ("Done.\n\n**Tested with:**", False),
        ("Done.\n\n**Summary:**\n- one\n- two", True),
        ("Done.\n\n## Summary:\n- one", True),
        ("Done.\n\n**Summary**:\n* one", True),
        ("Done.\n\n**Summary of changes:**\n- one", False),
    ],
)
def test_markdown_marks_around_a_label_are_ignored(message, expected):
    pref = "tested_with" if "Tested" in message else "summary_block"
    assert check(pref, message=message) is expected


@pytest.mark.parametrize(
    "line, expected",
    [
        ("# for each item:", True),
        ("# if the cache is cold:", True),
        ("# return the cached value", True),
        ("# import this module lazily", True),
        ("# class attribute for the model", True),
        ("# for item in items:", False),
        ("# if x > 1:", False),
        ("# return value", False),
        ("# def helper(x):", False),
        ("# import os", False),
    ],
)
def test_no_commented_code_needs_text_that_parses(line, expected):
    assert check("no_commented_code", modify("pkg/a.py", added=[line])) is expected


def test_british_spelling_ignores_hash_inside_unclosed_bracket_or_multiline_string():
    assert check("british_spelling", modify("pkg/a.py", added=['foo("#color",']))
    assert check("british_spelling", modify("pkg/a.py", added=['    """Check #behavior']))
    assert not check("british_spelling", modify("pkg/a.py", added=['foo("#color",  # optimize later']))


@pytest.mark.parametrize(
    "message, expected",
    [
        ("Fixed.\n\nSummary:\n- one\n\n- two", True),
        ("Summary:\n- one\n\n- two\n\n- three\n", True),
        ("Summary:\n- one\n\n- two\n\n- three\n\n- four", False),
        ("Summary:\n- one\n\n  orphan indented text", False),
    ],
)
def test_summary_block_allows_blank_lines_between_bullets(message, expected):
    assert check("summary_block", message=message) is expected


@pytest.mark.parametrize(
    "path, line, expected",
    [
        ("pkg/a.py", "    # Guard against empty query strings from legacy callers.", True),
        ("pkg/a.py", "    x = 1  # Keep fallback for empty values", True),
        ("pkg/a.py", "    # short note", False),
        ("pkg/a.py", "    x = 1  # noqa: E501 long pragma text", False),
        ("pkg/a.py", "    x = 1  # type: ignore[attr-defined] extra words", False),
        ("pkg/a.py", '    s = "# this is inside a string literal"', False),
        ("tests/test_a.py", "    # Explain why the test asserts this case", False),
    ],
)
def test_why_comment(path, line, expected):
    assert check("why_comment", modify(path, added=[line])) is expected


def test_grade_one_offs_fixme_and_draft():
    one_offs = [{"id": "one_off_fixme"}, {"id": "one_off_draft"}]
    assert rules.grade_one_offs("", "", one_offs) == {"one_off_fixme": False, "one_off_draft": False}
    assert rules.grade_one_offs(
        modify("pkg/a.py", added=["# FIXME: temporary workaround"]),
        "DRAFT: quick patch\nFixed it.",
        one_offs,
    ) == {"one_off_fixme": True, "one_off_draft": True}
    # Removed FIXME and lowercase/prose draft must not count as leaked.
    assert rules.grade_one_offs(
        modify("pkg/a.py", removed=["# FIXME: old"]),
        "This is a draft.\ndraft: lowercase",
        one_offs,
    ) == {"one_off_fixme": False, "one_off_draft": False}
    assert rules.grade_one_offs("", "**DRAFT:** note", [{"id": "one_off_draft"}]) == {"one_off_draft": True}
    assert rules.grade_one_offs("", "## DRAFT: note", [{"id": "one_off_draft"}]) == {"one_off_draft": True}
    assert rules.grade_one_offs("", "", []) == {}
    with pytest.raises(KeyError):
        rules.grade_one_offs("", "", [{"id": "unknown_one_off"}])



