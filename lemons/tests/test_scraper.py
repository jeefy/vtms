# ruff: noqa: E501
from __future__ import annotations

from lemons_db.scraper.events import parse_event_list
from lemons_db.scraper.results import parse_race_results

_EVENT_LIST_HTML = """
<!DOCTYPE html>
<html>
<body>
<div class="container mb-20 d-none d-md-flex">
  <div class="row bg-beige px-70 py-30 flex-fill">
    <div class="col-sm my-auto">
      <h4 class="caps font-weight-bold">Barber Motorsports Park, Leeds AL</h4>
    </div>
    <div class="col-sm my-auto">
      <p class="text-medium">Feb 03 - Feb 04, 2024</p>
    </div>
    <div class="col-sm my-auto">
      <h4 class="font-weight-bold">Shine Country Classic 2024</h4>
    </div>
    <div class="col-sm my-auto">
      <div class="text-end">
        <a href="/results/?id=372" class="btn btn-outline-dark btn-ghost d-print-none">View Results</a>
      </div>
    </div>
  </div>
</div>
<div class="container mb-20 d-none d-md-flex">
  <div class="row bg-beige px-70 py-30 flex-fill">
    <div class="col-sm my-auto">
      <h4 class="caps font-weight-bold">Thunderhill Raceway Park, Willows CA</h4>
    </div>
    <div class="col-sm my-auto">
      <p class="text-medium">Nov 11 - Nov 12, 2023</p>
    </div>
    <div class="col-sm my-auto">
      <h4 class="font-weight-bold">California Cheeseburger 2023</h4>
    </div>
    <div class="col-sm my-auto">
      <div class="text-end">
        <a href="/results-2/?id=350" class="btn btn-outline-dark btn-ghost d-print-none">View Results</a>
      </div>
    </div>
  </div>
</div>
</body>
</html>
"""

_RACE_RESULTS_HTML = """
<!DOCTYPE html>
<html>
<head><title>Shine Country Classic 2024</title></head>
<body>
<h1>Shine Country Classic 2024</h1>
<a href="https://speedhive.mylaps.com/Organizations/145414" class="btn btn-outline-dark btn-ghost w-60 w-md-auto" target='_blank'>View Full Results</a>

<div class="col-12 col-md-4">
  <div class="pt-90 pt-md-80 px-30 bg-yellow box-356 text-center">
    <img src="/wp-content/themes/lemons/assets/images/Trophy.png" class="pb-3" />
    <h4>Winner on Laps</h4>
    <h3 class="caps">Froning Farms</h3>
    <p>
      #13</span> || 2006 Bmw Bmw, COOKEVILLE    </p>
  </div>
</div>

<div class="col-12 col-md-4">
  <div class="pt-90 pt-md-80 px-30 bg-yellow box-356 text-center">
    <img src="/wp-content/themes/lemons/assets/images/Trophy.png" class="pb-3" />
    <h4>Winner on Index of Effluency</h4>
    <h3 class="caps">Team Scruffy</h3>
    <p>
      #42</span> || 1992 Ford Escort GT, Conyers GA    </p>
  </div>
</div>

<div class="col-12 col-md-4">
  <div class="pt-90 pt-md-80 px-30 bg-yellow box-356 text-center">
    <img src="/wp-content/themes/lemons/assets/images/Trophy.png" class="pb-3" />
    <h4>I Got Screwed</h4>
    <h3 class="caps">Unlucky Racing</h3>
    <p>
      #99</span> || 1995 Jaguar Xjr, Nashville TN    </p>
  </div>
</div>
</body>
</html>
"""


class TestParseEventList:
    def test_parses_two_events(self):
        events = parse_event_list(_EVENT_LIST_HTML)
        assert len(events) == 2

    def test_first_event_fields(self):
        events = parse_event_list(_EVENT_LIST_HTML)
        e = events[0]
        assert e.source_id == 372
        assert e.name == "Shine Country Classic 2024"
        assert e.location == "Barber Motorsports Park, Leeds AL"
        assert e.date == "2024-02-03"

    def test_second_event_source_id(self):
        events = parse_event_list(_EVENT_LIST_HTML)
        e = events[1]
        assert e.source_id == 350
        assert e.name == "California Cheeseburger 2023"

    def test_results_url_absolute(self):
        events = parse_event_list(_EVENT_LIST_HTML)
        assert events[0].results_url.startswith("http")

    def test_empty_html(self):
        events = parse_event_list("<html><body></body></html>")
        assert events == []


class TestParseRaceResults:
    def test_speedhive_url_extracted(self):
        results = parse_race_results(_RACE_RESULTS_HTML, 372)
        assert results.speedhive_url == "https://speedhive.mylaps.com/Organizations/145414"

    def test_three_awards_parsed(self):
        results = parse_race_results(_RACE_RESULTS_HTML, 372)
        assert len(results.awards) == 3

    def test_first_award_fields(self):
        results = parse_race_results(_RACE_RESULTS_HTML, 372)
        award = results.awards[0]
        assert award.award_type == "Winner on Laps"
        assert award.team_name == "Froning Farms"
        assert award.car_number == 13
        assert "2006 Bmw Bmw" in award.car_description
        assert award.team_location == "COOKEVILLE"

    def test_second_award_car_number(self):
        results = parse_race_results(_RACE_RESULTS_HTML, 372)
        award = results.awards[1]
        assert award.car_number == 42
        assert award.award_type == "Winner on Index of Effluency"

    def test_source_id_stored(self):
        results = parse_race_results(_RACE_RESULTS_HTML, 372)
        assert results.source_id == 372

    def test_no_speedhive_url(self):
        html = "<html><body><h1>Race</h1></body></html>"
        results = parse_race_results(html, 999)
        assert results.speedhive_url is None
        assert results.awards == []
