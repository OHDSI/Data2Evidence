# Search Embedding Flow

Generates `Supabase/gte-small` embeddings (384-dim, cosine-normalised) for every row in
`{schema}.concept.concept_name` and stores them as `FLOAT[384]` vectors in
`{schema}.concept_name_embeddings`. No HNSW index is kept (see `drop_embedding_index` in
`utils.py`). Required before hybrid search works in the terminology service.

---

## Flow parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `database_code` | string | Dataset identifier (e.g. `alpdev_pg`, `demo_cdm`) |
| `schema_name` | string | Vocab schema to embed (e.g. `cdmvocab`, `demo_cdm`) |

---

## Python dependencies

Declared in `pyproject.toml`. Requires **Python 3.12.\***.

| Package | Version | Role |
|---------|---------|------|
| `onnxruntime` | 1.32.0 | gte-small inference (CPU) |
| `tokenizers` | 0.22.2 | gte-small tokenizer (`tokenizer.json`) |
| `huggingface-hub` | 0.36.2 | Downloads the model files on first run |
| `numpy` | — | Mean pooling and normalisation |
| `pandas` | 2.2.2 | In-memory batch handling |
| `prefect[docker,shell]` | 3.6.10 | Flow orchestration |
| `psycopg2-binary` | 2.9.9 | Trex DAO SQL parameterisation |
| `pydantic` | 2.10.6 | Flow parameter validation |
| `sqlalchemy` | 2.0.38 | DBDao internals |

The model is `Supabase/gte-small` at a pinned revision: `onnx/model.onnx` and
`tokenizer.json`, downloaded from Hugging Face on first run. Its outputs match the
PyTorch weights to ~1e-7, so embeddings stay comparable with the query embeddings
terminology-svc computes (trex's built-in `gte-small`).

Embeddings are written through trex's SQL endpoint, which owns the cache file and
ships the `vss` extension; the flow loads it with `LOAD vss` and bundles no DuckDB
extensions of its own.

---

## CPU thread configuration

ONNX Runtime runs on the CPU with 80% of the logical CPU count as intra-op threads
(`flow.py`), leaving the rest for the OS and the concurrent insert thread.

A standard OMOP vocabulary (~6 M concepts) is a long-running job on CPU. Schedule
it during off-peak hours.


## Disk space requirements

The embedding column and HNSW index are stored inside the DuckDB cache file.

| Item | Size per concept | Total (~6 M concepts) |
|------|----------------|----------------------|
| `concept_name_embedding FLOAT[384]` column | 1,536 bytes | ~8.6 GiB |
| Intermediate `tmp_embeddings` table (dropped after run) | 1,536 bytes (transient) | — |
| **Overall persistent disk** | | **~9 GiB** |

> Recommended free disk space: 20 GB — provides headroom for the transient `tmp_embeddings` table during the run, DuckDB write-ahead log, and OS/filesystem overhead.
