from __future__ import annotations

import re

_YEAR_RE = re.compile(r"^(1[9][5-9]\d|20[012]\d)$")


def parse_car_description(desc: str) -> tuple[int | None, str | None, str | None]:
    if not desc or not desc.strip():
        return (None, None, None)

    tokens = desc.strip().split()
    if len(tokens) < 2:
        return (None, None, None)

    year: int | None = None
    make: str | None = None
    model: str | None = None

    if _YEAR_RE.match(tokens[0]):
        year = int(tokens[0])
        tokens = tokens[1:]

    if not tokens:
        return (year, None, None)

    make = tokens[0].capitalize()
    tokens = tokens[1:]

    if tokens:
        model = " ".join(t.capitalize() for t in tokens)

    return (year, make, model)


def parse_entry_line(text: str) -> tuple[int | None, str | None, str | None]:
    if not text or not text.strip():
        return (None, None, None)

    car_number: int | None = None
    car_description: str | None = None
    location: str | None = None

    if " || " in text:
        number_part, rest = text.split(" || ", 1)
        num_str = number_part.strip().lstrip("#").strip()
        try:
            car_number = int(num_str)
        except ValueError:
            car_number = None
    else:
        rest = text.strip()

    rest = rest.strip()

    last_comma = rest.rfind(",")
    if last_comma != -1:
        car_description = rest[:last_comma].strip()
        location = rest[last_comma + 1 :].strip()
    else:
        car_description = rest
        location = None

    return (car_number, car_description or None, location or None)
