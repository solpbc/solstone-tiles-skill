PYTHON ?= python3
NODE ?= node
RUFF ?= ruff
PYTEST ?= pytest
PY_FILES := scripts/build-dist.py tests/test_dist.py
JS_FILES := skills/solstone-tiles/scripts/build-demo.mjs \
            skills/solstone-tiles/scripts/journal-mock.mjs \
            skills/solstone-tiles/assets/demo-runtime/engine.js \
            skills/solstone-tiles/assets/demo-runtime/local.js \
            skills/solstone-tiles/assets/client/solstone-tile.js \
            skills/solstone-tiles/assets/starter-private/app.js \
            skills/solstone-tiles/assets/starter-shareable/app.js \
            tests/solstone-tiles.test.mjs

.PHONY: install test ci format clean dist validate-plugin

install:
	@command -v $(PYTHON) >/dev/null 2>&1 || { echo "missing $(PYTHON) (Python 3.10+ required)" >&2; exit 1; }
	@command -v $(NODE) >/dev/null 2>&1 || { echo "missing $(NODE) (Node 18+ required)" >&2; exit 1; }
	@$(PYTHON) --version
	@$(NODE) --version
	@command -v $(RUFF) >/dev/null 2>&1 && $(RUFF) --version || echo "note: ruff not found (install ruff for make format / make ci)"
	@command -v $(PYTEST) >/dev/null 2>&1 && $(PYTEST) --version || echo "note: pytest not found (install pytest for make test)"
	@echo "solstone-tiles-skill runtime has zero external dependencies."

format:
	$(RUFF) format $(PY_FILES)
	$(RUFF) check --fix $(PY_FILES)

test:
	$(PYTEST) -q
	$(NODE) --test tests/solstone-tiles.test.mjs

dist:
	$(PYTHON) scripts/build-dist.py

validate-plugin:
	@command -v claude >/dev/null 2>&1 || { echo "claude CLI not installed" >&2; exit 1; }
	claude plugin validate --profile directory --strict .

ci:
	$(PYTHON) -m py_compile $(PY_FILES)
	@for f in $(JS_FILES); do $(NODE) --check "$$f" || exit 1; done
	$(RUFF) format --check $(PY_FILES)
	$(RUFF) check $(PY_FILES)
	$(PYTEST) -q
	$(NODE) --test tests/solstone-tiles.test.mjs
	$(PYTHON) scripts/build-dist.py

clean:
	rm -rf dist .pytest_cache .ruff_cache __pycache__ tests/__pycache__ scripts/__pycache__
