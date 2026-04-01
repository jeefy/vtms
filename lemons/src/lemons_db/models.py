from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class EventInfo:
    source_id: int
    name: str
    date: str
    location: str
    results_url: str


@dataclass
class AwardResult:
    award_type: str
    team_name: str
    car_number: int | None
    car_description: str
    team_location: str


@dataclass
class RaceResults:
    source_id: int
    event_name: str
    location: str
    date_text: str
    speedhive_url: str | None
    awards: list[AwardResult] = field(default_factory=list)
