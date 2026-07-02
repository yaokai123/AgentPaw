import argparse
import ast
import os
import re
from pathlib import Path


EXCLUDED_PARTS = {
    ".git",
    ".tox",
    ".venv",
    "build",
    "dist",
    "node_modules",
    "site-packages",
    "vendor",
    "vendors",
}


def parse_args():
    parser = argparse.ArgumentParser()
    parser.add_argument("--workspace", required=True)
    parser.add_argument("--problem-file", required=True)
    parser.add_argument("--max-files", type=int, default=300)
    parser.add_argument("--max-symbols", type=int, default=500)
    parser.add_argument("--max-chars", type=int, default=18000)
    return parser.parse_args()


def issue_terms(text):
    priority = set()
    priority.update(value.lower() for value in re.findall(
        r"\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b",
        text,
    ))
    priority.update(value.lower() for value in re.findall(
        r"\b[A-Z][A-Za-z0-9]+(?:[A-Z][A-Za-z0-9]+)+\b",
        text,
    ))
    for value in re.findall(r"`([A-Za-z_][\w.]*)`", text):
        priority.update(part.lower() for part in value.split(".") if len(part) >= 3)
    for value in re.findall(r"\b(?:django|flask|requests|astropy)(?:\.[A-Za-z_][\w]*)+\b", text):
        priority.update(part.lower() for part in value.split(".") if len(part) >= 3)
    if priority:
        return priority
    values = re.findall(r"[A-Za-z_][A-Za-z0-9_]{2,}", text)
    ignored = {
        "and", "are", "bug", "does", "expected", "from", "have", "into",
        "issue", "not", "should", "that", "the", "this", "when", "with",
    }
    return {value.lower() for value in values if value.lower() not in ignored}


def is_source_file(path, root):
    relative = path.relative_to(root)
    if any(part in EXCLUDED_PARTS for part in relative.parts):
        return False
    if any(part.lower() in {"test", "tests", "testing"} for part in relative.parts):
        return False
    return path.suffix == ".py" and not path.name.startswith("test_")


def signature(node):
    args = []
    positional = list(node.args.posonlyargs) + list(node.args.args)
    defaults = [None] * (len(positional) - len(node.args.defaults)) + list(node.args.defaults)
    for arg, default in zip(positional, defaults):
        value = arg.arg
        if arg.annotation:
            value += f": {ast.unparse(arg.annotation)}"
        if default:
            value += f"={ast.unparse(default)}"
        args.append(value)
    if node.args.vararg:
        args.append(f"*{node.args.vararg.arg}")
    elif node.args.kwonlyargs:
        args.append("*")
    for arg, default in zip(node.args.kwonlyargs, node.args.kw_defaults):
        value = arg.arg
        if arg.annotation:
            value += f": {ast.unparse(arg.annotation)}"
        if default:
            value += f"={ast.unparse(default)}"
        args.append(value)
    if node.args.kwarg:
        args.append(f"**{node.args.kwarg.arg}")
    result = f"{node.name}({', '.join(args)})"
    if node.returns:
        result += f" -> {ast.unparse(node.returns)}"
    return result


def collect_symbols(path):
    try:
        source = path.read_text(encoding="utf-8")
        tree = ast.parse(source)
    except (OSError, UnicodeError, SyntaxError):
        return []
    symbols = []
    for node in tree.body:
        if isinstance(node, ast.ClassDef):
            bases = ", ".join(ast.unparse(base) for base in node.bases)
            label = f"class {node.name}" + (f"({bases})" if bases else "")
            doc = ast.get_docstring(node, clean=True) or ""
            first_line = doc.splitlines()[0].strip() if doc else ""
            symbols.append((node.name.lower(), label, first_line))
            for member in node.body:
                if isinstance(member, (ast.FunctionDef, ast.AsyncFunctionDef)):
                    member_label = (
                        "  async def " if isinstance(member, ast.AsyncFunctionDef) else "  def "
                    ) + signature(member)
                    member_doc = ast.get_docstring(member, clean=True) or ""
                    member_first_line = member_doc.splitlines()[0].strip() if member_doc else ""
                    symbols.append((member.name.lower(), member_label, member_first_line))
            continue
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            label = ("async def " if isinstance(node, ast.AsyncFunctionDef) else "def ") + signature(node)
        else:
            continue
        doc = ast.get_docstring(node, clean=True) or ""
        first_line = doc.splitlines()[0].strip() if doc else ""
        symbols.append((node.name.lower(), label, first_line))
    return symbols


def main():
    args = parse_args()
    root = Path(args.workspace).resolve()
    problem = Path(args.problem_file).read_text(encoding="utf-8")
    terms = issue_terms(problem)
    records = []
    for path in root.rglob("*.py"):
        if not is_source_file(path, root):
            continue
        relative = path.relative_to(root).as_posix()
        symbols = collect_symbols(path)
        if not symbols:
            continue
        relative_lower = relative.lower()
        symbol_names = {item[0] for item in symbols}
        symbol_text = " ".join(symbol_names)
        score = 0
        for term in terms:
            if term in symbol_names:
                score += 16
            elif term in symbol_text:
                score += 6
            elif term in relative_lower:
                score += 4
        records.append((score, relative, symbols))
    records.sort(key=lambda item: (-item[0], item[1]))
    records = records[: args.max_files]

    lines = [
        "AST REPOSITORY MAP (ranked, source-only, orientation evidence)",
        f"workspace={root.name} files={len(records)} issue_terms={', '.join(sorted(terms)[:30])}",
    ]
    symbol_count = 0
    for score, relative, symbols in records:
        if symbol_count >= args.max_symbols:
            break
        lines.append(f"\n[{relative}] relevance={score}")
        for _, label, doc in symbols:
            if symbol_count >= args.max_symbols:
                break
            suffix = f" - {doc}" if doc else ""
            lines.append(f"  {label}{suffix}")
            symbol_count += 1
            if sum(len(line) + 1 for line in lines) >= args.max_chars:
                print("\n".join(lines)[: args.max_chars])
                return
    print("\n".join(lines)[: args.max_chars])


if __name__ == "__main__":
    main()
