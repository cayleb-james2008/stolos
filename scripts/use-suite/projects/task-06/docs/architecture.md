# Architecture

## Retry policy

The retry backoff is owned by `server/retry.js`. Delays double from 1 second and are capped at 60 seconds.
