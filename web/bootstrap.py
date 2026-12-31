"""One-shot startup bootstrap run before Gunicorn loads ``web.app``.

Running indexes, CORS checks, migrations, and seeding in a short-lived
subprocess keeps heavy one-time imports (boto3/botocore) and startup database
connections out of the long-lived Gunicorn master and worker processes.
"""

import logging
import sys

from web import security, storage
from web.builtin_event_types import backfill_litter_type, reorder_default_tiles, seed_builtin_event_types
from web.configs import LOGGING_CONFIG
from web.db import client, db, ensure_indexes


def main() -> int:
    logging.basicConfig(
        level=getattr(logging, LOGGING_CONFIG["level"], logging.INFO),
        format=LOGGING_CONFIG["format"],
        datefmt=LOGGING_CONFIG["datefmt"],
        handlers=[logging.StreamHandler(sys.stdout)],
    )
    logger = logging.getLogger("bootstrap")
    ensure_indexes()
    if storage.storage_configured():
        storage.ensure_bucket_cors(logger)
        storage.reset_client()
    seed_builtin_event_types(db)
    backfill_litter_type(db)
    security.ensure_default_admin()
    reorder_default_tiles(db)
    client.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
