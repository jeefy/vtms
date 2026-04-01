from __future__ import annotations

import pytest

from lemons_db.normalize import parse_car_description, parse_entry_line


class TestParseCarDescription:
    def test_standard_year_make_model(self):
        year, make, model = parse_car_description("2006 Bmw Bmw")
        assert year == 2006
        assert make == "Bmw"
        assert model == "Bmw"

    def test_multiword_model(self):
        year, make, model = parse_car_description("1992 Ford Escort GT")
        assert year == 1992
        assert make == "Ford"
        assert model == "Escort Gt"

    def test_capitalize_tokens(self):
        year, make, model = parse_car_description("1995 JAGUAR XJR")
        assert year == 1995
        assert make == "Jaguar"
        assert model == "Xjr"

    def test_old_car(self):
        year, make, model = parse_car_description("1959 Edsel Ranger")
        assert year == 1959
        assert make == "Edsel"
        assert model == "Ranger"

    def test_no_model(self):
        year, make, model = parse_car_description("1970 Ford")
        assert year == 1970
        assert make == "Ford"
        assert model is None

    def test_no_year(self):
        year, make, model = parse_car_description("Ford Mustang")
        assert year is None
        assert make == "Ford"
        assert model == "Mustang"

    def test_empty_string(self):
        year, make, model = parse_car_description("")
        assert (year, make, model) == (None, None, None)

    def test_single_token(self):
        year, make, model = parse_car_description("Honda")
        assert (year, make, model) == (None, None, None)

    def test_year_out_of_range_low(self):
        year, make, _model = parse_car_description("1949 Ford Shoebox")
        assert year is None
        assert make == "1949"

    def test_year_out_of_range_high(self):
        year, make, _model = parse_car_description("2031 Ford Future")
        assert year is None
        assert make == "2031"

    def test_three_word_model(self):
        year, make, model = parse_car_description("1970 Ford Mavette Deluxe")
        assert year == 1970
        assert make == "Ford"
        assert model == "Mavette Deluxe"


class TestParseEntryLine:
    def test_full_format(self):
        number, car, location = parse_entry_line("#13 || 2006 Bmw Bmw, COOKEVILLE")
        assert number == 13
        assert car == "2006 Bmw Bmw"
        assert location == "COOKEVILLE"

    def test_location_with_state(self):
        number, car, location = parse_entry_line("#42 || 1995 Jaguar Xjr, Conyers GA")
        assert number == 42
        assert car == "1995 Jaguar Xjr"
        assert location == "Conyers GA"

    def test_no_separator(self):
        number, car, location = parse_entry_line("1992 Ford Escort GT, Atlanta GA")
        assert number is None
        assert car == "1992 Ford Escort GT"
        assert location == "Atlanta GA"

    def test_empty_string(self):
        number, car, location = parse_entry_line("")
        assert (number, car, location) == (None, None, None)

    def test_no_location(self):
        number, car, location = parse_entry_line("#7 || 2001 Honda Civic")
        assert number == 7
        assert car == "2001 Honda Civic"
        assert location is None

    def test_whitespace_handling(self):
        number, car, _location = parse_entry_line("  #13</span> || 2006 Bmw Bmw, COOKEVILLE    ")
        assert number is None
        assert car is not None

    def test_numeric_car_number(self):
        number, _car, _location = parse_entry_line("#100 || 2010 Mazda Miata, San Jose CA")
        assert number == 100

    @pytest.mark.parametrize(
        "text,expected_number",
        [
            ("#1 || Ford Pinto, Nowhere", 1),
            ("#999 || Chevy Corvair, Somewhere", 999),
        ],
    )
    def test_various_numbers(self, text, expected_number):
        number, _, _ = parse_entry_line(text)
        assert number == expected_number
