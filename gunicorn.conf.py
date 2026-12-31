"""Gunicorn configuration file for production deployment."""

import ctypes
import gc
import multiprocessing
import os
import subprocess
import sys

# Server socket
bind = "0.0.0.0:5000"
backlog = 2048

# Worker processes
#
# "sync" gives each worker exactly one request at a time — every other
# request queues behind it even though the worker spends nearly all of
# that time idle, waiting on MongoDB's network round trip rather than
# doing CPU work. Load-testing the two side by side against a real
# Mongo instance (2 workers, 60 concurrent clients hitting a ~5ms
# endpoint) showed the difference is not marginal: sync's queueing
# pushed median latency to 102ms with throughput capped around 560
# req/s, while gthread with the same 2 workers held median latency at
# 69ms with throughput near 820 req/s — and 4 workers pushed that past
# 1100 req/s. Threads share a worker's memory (unlike more worker
# processes), and PyMongo's client and Flask's request-local `g` are
# both thread-safe, so this costs nothing to switch to.
worker_class = "gthread"
# Gunicorn's own docs (https://docs.gunicorn.org/en/stable/design.html):
# "(2 x $num_cores) + 1" workers, with a documented example of pairing
# that with 2-4 threads per worker for a threaded worker class — total
# concurrent capacity is workers * threads. Scaling the *default* by
# the host's actual core count (rather than a hardcoded guess) means
# it's sized correctly wherever this deploys; GUNICORN_WORKERS still
# overrides it for a specific box. Threads are left as a flat default
# instead of also scaling by core count — our own load test showed
# diminishing returns past 4-8 threads per worker at this app's request
# cost (~5-10ms of mostly I/O wait), so multiplying both by core count
# would just add idle threads and idle MongoDB connections.
workers = int(os.getenv("GUNICORN_WORKERS", min(2, max(1, multiprocessing.cpu_count()))))
threads = int(os.getenv("GUNICORN_THREADS", 4))
worker_connections = 1000
timeout = 30
keepalive = 5

# Logging
accesslog = "-"  # Log to stdout
errorlog = "-"  # Log to stderr
# Use LOG_LEVEL from environment, convert to lowercase for Gunicorn (default: info)
log_level = os.getenv("LOG_LEVEL", "INFO").lower()
loglevel = log_level if log_level in ["debug", "info", "warning", "error", "critical"] else "info"
# No query string, the same reason nginx logs no_query (nginx/nginx.conf): a
# password-reset or e-mail confirmation link keeps its token there. %(r)s is
# the whole request line, query included; %(U)s is the path alone, beside the
# method and the protocol.
access_log_format = '%(h)s %(l)s %(u)s %(t)s "%(m)s %(U)s %(H)s" %(s)s %(b)s "%(f)s" "%(a)s" %(D)s'

# Process naming
proc_name = "petzy"

# Server mechanics
daemon = False
pidfile = None
umask = 0
user = None
group = None
tmp_upload_dir = None

# SSL (uncomment if using SSL)
# keyfile = None
# certfile = None

# Performance
preload_app = os.getenv("GUNICORN_PRELOAD_APP", "true" if workers > 1 else "false").lower() == "true"
# Recycling a worker leaks whatever it cannot hand back; the request in flight when
# it happens is answered by nginx with 502. On the stand there is a single worker
# (the outbox lives in its memory), so a recycle takes the whole backend down for a
# moment — which is why the stand keeps it high: GUNICORN_MAX_REQUESTS.
max_requests = int(os.getenv("GUNICORN_MAX_REQUESTS", 1000))
max_requests_jitter = int(os.getenv("GUNICORN_MAX_REQUESTS_JITTER", 50))


def _ensure_bootstrapped() -> None:
    """Run startup DB bootstrap once in a short-lived subprocess so boto3 and
    startup connections never remain resident in Gunicorn master or workers."""
    if os.getenv("PETZY_BOOTSTRAP_DONE") != "1":
        subprocess.run([sys.executable, "-m", "web.bootstrap"], check=True)
        os.environ["PETZY_BOOTSTRAP_DONE"] = "1"


# Arbiter.setup() calls app.wsgi() (preload_app) BEFORE on_starting(), so run
# the one-shot bootstrap here when preloading to avoid loading boto3 or opening
# MongoDB monitor threads in the master process prior to fork.
if preload_app:
    _ensure_bootstrapped()


def on_starting(server) -> None:
    _ensure_bootstrapped()


def when_ready(server) -> None:
    """Freeze preloaded Python objects before fork to preserve copy-on-write pages."""
    if preload_app:
        gc.collect()
        gc.freeze()
        try:
            ctypes.CDLL("libc.so.6").malloc_trim(0)
        except Exception:
            pass
