## Overview

`agents` installs three reusable guides. `AGENTS.md` covers localization, architecture, Effect services, schemas, APIs, and testing. `AGENTS.react.md` and `AGENTS.effect-ui.md` cover renderer-specific patterns and tests.

## Usage

Install the guides at the project root so agent tooling can read `AGENTS.md` automatically:

```bash
npx shadcn@latest add https://krakstack.net/r/agents.json
```

Keep project-specific paths, conventions, and check commands in `PROJECT_AGENTS.md` at the project root. `AGENTS.md` instructs agents to read it when present. You can then update the three installed guides together without overwriting local rules.
