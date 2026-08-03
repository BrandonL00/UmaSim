# Race Logs

Use this folder for exported simulator run logs.

## Development Uma library

When the app is served with `npm.cmd run dev`, its Uma Library is persisted to:

```text
race-logs/uma-library.json
```

This file is ignored by Git and is directly editable. The Vite development
server reads and writes it through a local endpoint. Production builds keep the
browser `localStorage` library instead, so deployed users do not need a server
or local-file permission. On the first development launch, an existing browser
library is migrated into this file.

For now the app keeps only the latest run in browser storage and exports it as:

```text
latest-race-run.json
```

The browser cannot silently write into this project directory without a backend or a native file permission prompt, so move the exported JSON here when you want a workspace copy.
