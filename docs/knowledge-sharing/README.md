# D2E knowledge sharing session

A 90 minute session for developers who are new in the team.

**Goal:** after the session you can pick up a ticket for any of these features and know where to start.

**You should already have:** D2E running locally, and a basic idea of the main parts (plugins, functions, flows, UI apps).

## Agenda

| # | Topic | Minutes | Doc |
|---|---|---|---|
| 1 | Prefect UI, flows and the Jobs tab | 10 | [01-prefect-ui-and-jobs.md](01-prefect-ui-and-jobs.md) |
| 2 | Supabase storage | 6 | [02-supabase-storage.md](02-supabase-storage.md) |
| 3 | Dataset management | 14 | [03-dataset-management.md](03-dataset-management.md) |
| 4 | Management of dashboards | 8 | [04-dashboards.md](04-dashboards.md) |
| 5 | White Rabbit and Rabbit in a Hat | 12 | [05-white-rabbit-and-rabbit-in-a-hat.md](05-white-rabbit-and-rabbit-in-a-hat.md) |
| 6 | Concept mapping | 8 | [06-concept-mapping.md](06-concept-mapping.md) |
| 7 | Studies: Sibyl and the Strategus flow | 18 | [07-studies-sibyl-and-strategus-flow.md](07-studies-sibyl-and-strategus-flow.md) |
| 8 | Git configuration | 4 | [08-git-configuration.md](08-git-configuration.md) |
| | Questions and buffer | 10 | |

## Why this order

Most features in this list work in the same way:

```mermaid
flowchart LR
    UI[UI app] --> JP[jobplugins function]
    JP --> PD[Prefect deployment]
    PD --> FL[Python flow]
    FL --> ST[Supabase storage or Prefect artifact]
    ST --> UI
```

Topics 1 and 2 explain this pattern once. Topics 3 to 8 are features that use it.
The later docs link back to the first two and do not explain the pattern again.

- Topics 3 and 4 belong together: a dashboard is always attached to a dataset.
- Topics 5 and 6 belong together: both are nodes in the same ETL flow canvas.
- Topic 7 is the largest. Its code lives in a git submodule.
- Topic 8 is short. It is about settings that several of the earlier features use.

## How each doc is built

Every topic doc has the same sections:

1. What it is
2. How it works end to end
3. Demo steps
4. Code map
5. Where the data is stored
6. Run and debug locally
7. Traps for new developers
8. Good first tasks

Some docs add one extra section at the end for that topic.

"Good first tasks" are suggestions that come from reading the code. They are not existing tickets.

## Before the session

- Start your local stack and log in as a system admin user.
- Have at least one dataset created, so the dataset, dashboard and study demos have something to show.
- Read doc 01. Ten minutes of reading there makes the rest much easier to follow.
