# d2e Webapi Service

## Run the server locally

```bash
deno task dev
```

## Deno check and lint

```bash
deno task check
```

## Request correlation

WebAPI returns `x-req-correlation-id` on responses and propagates it to
Analytics and Bookmarks. An incoming ID can contain 1–64 ASCII letters,
digits, dots, underscores or hyphens. For missing or invalid IDs WebAPI
creates a UUID. Use opaque IDs and keep patient identifiers out of them.

Set `D2E_WEBAPI_TIMINGS=true` in the function environment to log one
`webapi.request` JSON event per response. Events contain the correlation
ID, method, route template, status and elapsed milliseconds. The default
is off. This setting only controls these timing events.
