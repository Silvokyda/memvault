# Contributing

Thanks for your interest! memvault is early, so issues and discussion are as welcome as code.

1. Open an issue describing the bug or idea before large changes.
2. Fork, create a branch, and keep pull requests focused.
3. Run `ruff check .` and `pytest` (see README → Development) before pushing.
4. Add tests for behaviour changes. Retrieval changes should also report
   `eval/run_stale_facts.py` results before and after.

Keep the core small: business logic belongs in `service.py`; the REST and MCP layers stay thin.
