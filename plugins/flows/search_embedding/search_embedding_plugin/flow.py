import os
import time
from concurrent.futures import ThreadPoolExecutor
import sqlalchemy as sqla

import onnxruntime as ort
from huggingface_hub import hf_hub_download
from tokenizers import Tokenizer

from prefect import flow, task
from prefect.logging import get_run_logger

from .types import *
from .utils import *
from _shared_flow_utils.dao.DBDao import DBDao, SupportedDatabaseDialects

os.environ['plugin_name'] = 'search_embedding_plugin'

# gte-small through ONNX Runtime rather than PyTorch: the model repo publishes the
# ONNX export beside the PyTorch weights. Token ids are identical and the vectors
# match the PyTorch output to ~1e-7, so new embeddings stay comparable with the
# query embeddings terminology-svc computes and with caches embedded before.
# Pinned to a revision so an upstream model change cannot silently alter them.
MODEL_REPO = "Supabase/gte-small"
MODEL_REVISION = "93b36ff09519291b77d6000d2e86bd8565378086"
# Concept names are at most 255 chars, about 64 tokens.
MAX_TOKENS = 64

tokenizer = Tokenizer.from_file(hf_hub_download(MODEL_REPO, "tokenizer.json", revision=MODEL_REVISION))
tokenizer.enable_truncation(max_length=MAX_TOKENS)
tokenizer.enable_padding()

session_options = ort.SessionOptions()
session_options.intra_op_num_threads = max(1, int((os.cpu_count() or 1) * 0.8))
model = ort.InferenceSession(
    hf_hub_download(MODEL_REPO, "onnx/model.onnx", revision=MODEL_REVISION),
    sess_options=session_options,
    providers=["CPUExecutionProvider"],
)
embedding_col_name = 'concept_name_embedding'
index_col = 'embedding_cos_idx'

@flow(log_prints=True)
def search_embedding_plugin(options: SearchEmbeddingType):
    logger = get_run_logger()
    logger.info(f"Flow parameters: {options.json()}")
    logger.info(f'ONNX Runtime threads: {session_options.intra_op_num_threads}')
    schema_name = options.schema_name
    database_code = options.database_code
    cache_id = options.cache_id
    chunksize = options.chunksize
    db_parameters = {
        'database_code': database_code,
        'cache_id': cache_id,
    }
    # Embeddings are written through trex (pgwire), which owns the cache file
    # and ships the vss extension.
    dbdao = DBDao(**db_parameters)
    if dbdao.dialect == SupportedDatabaseDialects.HANA:
        create_embeddings_hana(dbdao, database_code, schema_name, chunksize)
    else:
        db_parameters['dialect'] = SupportedDatabaseDialects.TREX
        dbdao = DBDao(**db_parameters)
        ## Vss extension is installed by default in trex, just need to load it before use
        dbdao.execute_sql("LOAD vss")
        create_embeddings_cache(dbdao, schema_name, chunksize)

@task(log_prints=True, task_run_name="embedding_concept_table_hana_{schema_name}.concept")
def create_embeddings_hana(dbdao_hana, database_code, schema_name, chunksize):
    """
    HANA flow: stream concept_id/concept_name from the HANA source via a
    SQLAlchemy server-side cursor, then write
    (concept_id, concept_name_embedding) into the DuckDB cache via a Trex
    pgwire connection. HANA is the read side, the cache is the write side.
    """

    logger = get_run_logger()
    logger.info("***************** Start embedding (HANA -> cache) *****************")

    # schema_name is an identifier (cannot be a bind parameter), so let
    # SQLAlchemy's HANA dialect quote/escape it instead of f-stringing raw.
    quoted_schema = dbdao_hana.engine.dialect.identifier_preparer.quote_schema(schema_name)
    select_sql = sqla.text(f'SELECT CONCEPT_ID, CONCEPT_NAME FROM {quoted_schema}.CONCEPT')
    count_sql = sqla.text(f'SELECT COUNT(*) FROM {quoted_schema}.CONCEPT')

    # cache_id for HANA is set: database_code + "_cache", according to HANA attachement in trex, otherwise the Trex conncetion will always rounte to HANA instead of the cache
    cache_dao = DBDao(dialect=SupportedDatabaseDialects.TREX, database_code=database_code, cache_id=database_code + "_cache")
    cache_dao.execute_sql("LOAD vss")

    embedding_table = 'concept_name_embeddings'
    embedding_cols = {'concept_id': 'INTEGER', embedding_col_name: 'FLOAT[384]'}
    db_schema = f"{database_code}_cache.{schema_name}"

    # Make sure the cache schema exists before writing embeddings. Mirrors create_cachedb_hana_plugin
    cache_dao.execute_sql("CALL postgres_clear_cache();")
    cache_dao.create_schema(db_schema)

    # Stream HANA rows server-side
    with dbdao_hana.engine.connect().execution_options(stream_results=True) as conn:
        total_row = conn.execute(count_sql).scalar()
        result = conn.execute(select_sql)

        def hana_batches():
            for partition in result.partitions(chunksize):
                yield [row[0] for row in partition], [row[1] for row in partition]

        batch_embedding_concept_table(
            hana_batches(), total_row, tokenizer, model,
            cache_dao, db_schema, embedding_table, embedding_cols,
        )

    # Dropped, never recreated: a persisted HNSW index invalidates the cache
    # database on trexsql's next checkpoint. See drop_embedding_index.
    drop_embedding_index(cache_dao, db_schema, index_col)
    logger.info("***************** HANA embedding cache complete *****************")


@task(log_prints=True, task_run_name="embedding_concept_table_{schema_name}.concept")
def create_embeddings_cache(dbdao, schema_name, chunksize):
    logger = get_run_logger()
    logger.info("***************** Start embedding *****************")
    logger.info(f'Loading concept table from cache for schema {schema_name}')

    total_row = count_concept_rows(dbdao, schema_name)

    embedding_table = 'concept_name_embeddings'
    embedding_cols = {'concept_id': 'int', embedding_col_name: 'FLOAT[384]'}

    select_sql = build_concept_select_sql(schema_name)

    # Stream the concept table via psycopg2 fetchmany
    def cache_batches():
        with dbdao._get_connection() as con:
            with con.cursor() as cur:
                cur.execute(select_sql)
                while True:
                    rows = cur.fetchmany(chunksize)
                    if not rows:
                        break
                    yield [r[0] for r in rows], [r[1] for r in rows]

    batch_embedding_concept_table(
        cache_batches(), total_row, tokenizer, model,
        dbdao, schema_name, embedding_table, embedding_cols,
    )

    # Dropped, never recreated: a persisted HNSW index invalidates the cache
    # database on trexsql's next checkpoint. See drop_embedding_index.
    drop_embedding_index(dbdao, schema_name, index_col)
    logger.info("***************** Cache embedding complete *****************")

    
def batch_embedding_concept_table(batch_iter, total_rows, tokenizer, model, dbdao, schema_name, embedding_table, embedding_cols):
    """
    Stream-embed concept rows into `schema_name.embedding_table`.

    Args:
        batch_iter:   Iterable yielding (concept_ids, concept_names) tuples
        total_rows:   Total row count for progress logging; None if unknown.
        dbdao:        DAO with `batch_insert_values` — the write target.
        schema_name:  Schema holding the embedding_table.
        embedding_table: Destination table for (concept_id, embedding) rows.
        embedding_cols:  Column-name -> SQL-type dict used to (re)create the table.

    Insert runs in a single background thread so embedding the next batch
    overlaps with inserting the previous one.
    """
    logger = get_run_logger()
    logger.info(f'Creating embedding table {schema_name}.{embedding_table}')
    create_tmp_embedding_table(dbdao, schema_name, embedding_table, embedding_cols)

    columns = list(embedding_cols.keys())
    processed = 0

    with ThreadPoolExecutor(max_workers=1) as executor:
        future = None
        for concept_id, concept_name in batch_iter:
            t0 = time.time()
            embeddings = embedding_concept_table(concept_name, tokenizer, model).tolist()
            embed_time = time.time() - t0

            col_values = list(zip(concept_id, embeddings))

            t1 = time.time()
            if future is not None:
                future.result()
            insert_wait_time = time.time() - t1

            future = executor.submit(dbdao.batch_insert_values, schema_name, embedding_table, columns, col_values)

            processed += len(concept_id)
            if total_rows:
                percent = round(processed / total_rows * 100, 2)
                logger.info(f'{percent} % completed ({processed}/{total_rows}) | embed: {embed_time:.2f}s | wait_for_insert: {insert_wait_time:.2f}s')
            else:
                logger.info(f'{processed} rows completed | embed: {embed_time:.2f}s | wait_for_insert: {insert_wait_time:.2f}s')

        if future is not None:
            future.result()