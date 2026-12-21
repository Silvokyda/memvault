from datetime import UTC, datetime, timedelta

from memvault.mcp_server import INSTRUCTIONS, SYNC_REMINDER, _freshness

NOW = datetime(2026, 12, 21, 12, tzinfo=UTC)


def test_recent_project_gets_no_staleness_note():
    assert _freshness(NOW - timedelta(days=1), now=NOW) == ""


def test_stale_project_says_how_old_it_is():
    note = _freshness(NOW - timedelta(days=5), now=NOW)
    assert "5 days ago" in note and "save it now" in note


def test_empty_project():
    assert "Nothing is saved" in _freshness(None, now=NOW)


def test_clients_are_told_to_save_without_being_asked():
    assert "without being asked" in INSTRUCTIONS
    assert "without waiting to be asked" in SYNC_REMINDER.format(freshness="")
