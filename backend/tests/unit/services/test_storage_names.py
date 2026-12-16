"""Unit tests for storage clone name suggestions."""

import pytest

from app.services.storage_names import (
    find_conflicts,
    name_key,
    name_sequence,
    next_name,
    suggest_start_name,
)


@pytest.mark.parametrize(
    "name,expected",
    [
        ("Bin A", "Bin B"),
        ("Bin 1", "Bin 2"),
        ("Bin 9", "Bin 10"),
        ("Bin 09", "Bin 10"),
        ("Bin 009", "Bin 010"),
        ("Bin 99", "Bin 100"),
        ("Bin Z", "Bin AA"),
        ("Bin AA", "Bin AB"),
        ("Bin AZ", "Bin BA"),
        ("Bin ZZ", "Bin AAA"),
        ("Bin z", "Bin aa"),
        ("Bin a", "Bin b"),
        ("Z", "AA"),
        ("Bin-A", "Bin-B"),
        ("Shelf 2 Bin A", "Shelf 2 Bin B"),
        ("  Bin A  ", "Bin B"),
    ],
)
def test_next_name_increments_trailing_token(name, expected):
    assert next_name(name) == expected


@pytest.mark.parametrize(
    "name,expected",
    [
        ("Cabinet", "Cabinet copy"),  # letter inside a word is not a token
        ("Bin A Top", "Bin A Top copy"),  # letter in the middle is ignored
        ("Bin Ab", "Bin Ab copy"),  # mixed case is not a token
        ("Bin copy", "Bin copy 2"),
        ("Bin Copy", "Bin Copy 2"),
        ("Bin copy 2", "Bin copy 3"),
    ],
)
def test_next_name_falls_back_to_copy(name, expected):
    assert next_name(name) == expected


def test_name_sequence():
    assert name_sequence("Bin B", 3) == ["Bin B", "Bin C", "Bin D"]
    assert name_sequence("Bin Y", 3) == ["Bin Y", "Bin Z", "Bin AA"]
    assert name_sequence("Bin 9", 2) == ["Bin 9", "Bin 10"]
    assert name_sequence("  Bin B ", 1) == ["Bin B"]


def test_suggest_start_name_skips_taken_names():
    taken = {name_key("Bin B"), name_key("BIN C")}
    assert suggest_start_name("Bin A", lambda n: name_key(n) in taken) == "Bin D"
    assert suggest_start_name("Bin A", lambda n: False) == "Bin B"


def test_suggest_start_name_gives_up_eventually():
    with pytest.raises(ValueError):
        suggest_start_name("Bin A", lambda n: True, limit=5)


def test_find_conflicts_is_case_insensitive_and_ordered():
    taken = {name_key("bin c"), name_key("Bin B")}
    assert find_conflicts(["Bin A", "BIN B", "Bin C"], taken) == ["BIN B", "Bin C"]
