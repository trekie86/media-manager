"""Name suggestion helpers for cloning storage locations.

Pure functions, no database access, so they are easy to unit test.

Rules for :func:`next_name`:

* A trailing number is incremented, keeping zero padding
  (``"Bin 9"`` -> ``"Bin 10"``, ``"Bin 09"`` -> ``"Bin 10"``).
* A trailing run of one or two letters of the same case that follows a
  non-letter (or starts the name) is incremented spreadsheet style
  (``"Bin A"`` -> ``"Bin B"``, ``"Bin Z"`` -> ``"Bin AA"``, ``"Bin AZ"`` ->
  ``"Bin BA"``). Case is preserved. A letter inside a word (``"Cabin"``) is
  not a token.
* Anything else gets a ``" copy"`` suffix, then ``" copy 2"``, ``" copy 3"``...
"""

import re
from typing import Callable, Iterable, List

MAX_COPIES = 50

_NUMBER_RE = re.compile(r"^(.*?)(\d+)$", re.DOTALL)
_LETTERS_RE = re.compile(r"^(.*?(?:[^A-Za-z]|^))([A-Z]{1,2}|[a-z]{1,2})$", re.DOTALL)
_COPY_RE = re.compile(r"^(.*\S)\s+copy$", re.IGNORECASE | re.DOTALL)


def name_key(name: str) -> str:
    """Normalised form used to compare names (case-insensitive, trimmed)."""
    return name.strip().casefold()


def _next_letters(token: str) -> str:
    """Increment a letter token: A->B, Z->AA, AZ->BA, ZZ->AAA (case kept)."""
    lower = token.islower()
    letters = list(token.upper())
    i = len(letters) - 1
    while i >= 0:
        if letters[i] == "Z":
            letters[i] = "A"
            i -= 1
        else:
            letters[i] = chr(ord(letters[i]) + 1)
            break
    else:
        letters.insert(0, "A")
    result = "".join(letters)
    return result.lower() if lower else result


def next_name(name: str) -> str:
    """Return the name that follows ``name`` in a clone sequence."""
    name = name.strip()

    match = _NUMBER_RE.match(name)
    if match:
        prefix, digits = match.groups()
        return f"{prefix}{int(digits) + 1:0{len(digits)}d}"

    match = _LETTERS_RE.match(name)
    if match:
        prefix, token = match.groups()
        return f"{prefix}{_next_letters(token)}"

    match = _COPY_RE.match(name)
    if match:
        return f"{name} 2"

    return f"{name} copy"


def name_sequence(start: str, count: int) -> List[str]:
    """``count`` names beginning with ``start``, each following the last."""
    names: List[str] = []
    current = start.strip()
    for _ in range(count):
        names.append(current)
        current = next_name(current)
    return names


def suggest_start_name(
    source_name: str, is_taken: Callable[[str], bool], limit: int = 1000
) -> str:
    """First name after ``source_name`` that is not already taken."""
    candidate = next_name(source_name)
    for _ in range(limit):
        if not is_taken(candidate):
            return candidate
        candidate = next_name(candidate)
    raise ValueError("Could not find a free name")


def find_conflicts(names: Iterable[str], taken_keys: Iterable[str]) -> List[str]:
    """Names (in order) whose normalised form is in ``taken_keys``."""
    taken = set(taken_keys)
    return [n for n in names if name_key(n) in taken]
