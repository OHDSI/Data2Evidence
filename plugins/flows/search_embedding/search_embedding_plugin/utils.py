import numpy as np
from prefect.logging import get_run_logger
from psycopg2 import sql as pg_sql
from typing import List, Dict, Any
from _shared_flow_utils.dao.DBDao import DBDao

def embedding_concept_table(concept_name_list: List[str], tokenizer: Any, model: Any) -> np.ndarray:
    """
    Embed concept names with gte-small: run the ONNX model, mean-pool the token
    states over the attention mask and L2-normalise, as the model card prescribes.
    `tokenizer` is a `tokenizers.Tokenizer` with truncation and padding enabled,
    `model` an `onnxruntime.InferenceSession`.
    """
    encodings = tokenizer.encode_batch(concept_name_list)
    input_ids = np.array([e.ids for e in encodings], dtype=np.int64)
    attention_mask = np.array([e.attention_mask for e in encodings], dtype=np.int64)
    inputs = {"input_ids": input_ids, "attention_mask": attention_mask,
              "token_type_ids": np.zeros_like(input_ids)}
    feed = {i.name: inputs[i.name] for i in model.get_inputs()}
    last_hidden_state = model.run(["last_hidden_state"], feed)[0]
    mask = attention_mask[..., None]
    embeddings = (last_hidden_state * mask).sum(axis=1) / mask.sum(axis=1)
    embeddings /= np.linalg.norm(embeddings, axis=1, keepdims=True)
    return embeddings.astype(np.float32)

def create_tmp_embedding_table(trexdao: DBDao, schema_name: str, emb_tmp_table:str, embedding_cols: Dict[str, str]) -> None:
    """
    Create a temporary table to store intermediate embeddings.
    If the table already exists, it will be truncated.
    """
    logger = get_run_logger()
    if trexdao.check_table_exists(schema_name, emb_tmp_table):
        if set(embedding_cols.keys()) == set(trexdao.get_columns(schema_name, emb_tmp_table)):
            logger.info(f'Intermediate table {schema_name}.{emb_tmp_table} already exists, will truncate it.')
            trexdao.truncate_table(schema_name, emb_tmp_table)
        else: 
            logger.info(f'Intermediate table {schema_name}.{emb_tmp_table} exists but with different structure, will recreate it.')
            trexdao.drop_table(schema_name, emb_tmp_table, cascade=True)
            trexdao.create_table(schema_name, emb_tmp_table, embedding_cols)
    else:
        trexdao.create_table(schema_name, emb_tmp_table, embedding_cols)

def add_embedding_column(dbdao: DBDao, schema_name: str, embedding_col: str) -> None:
    """ 
    Add a new column to the concept table to store embeddings.
    """
    sql = pg_sql.SQL("ALTER TABLE {schema_name}.concept ADD COLUMN {column_name} FLOAT[384];").format(
    schema_name=pg_sql.Identifier(schema_name),
    column_name=pg_sql.Identifier(embedding_col)
    )
    dbdao.execute_sql(sql)
    
def count_concept_rows(dbdao: DBDao, schema_name: str) -> int:
    """
    Return COUNT(*) of `{schema_name}.concept`, with the schema identifier
    safely quoted via psycopg2.sql. `schema_name` may be dotted
    (catalog.schema); each part is quoted separately.
    """
    sql = pg_sql.SQL("SELECT COUNT(*) FROM {schema}.{table}").format(
        schema=pg_sql.Identifier(*schema_name.split(".")),
        table=pg_sql.Identifier("concept"),
    )
    return dbdao.execute_sql(sql, fetch=True)[0][0]

def build_concept_select_sql(schema_name: str) -> pg_sql.Composable:
    """
    Build a safely-quoted `SELECT concept_id, concept_name FROM {schema}.concept`
    Composable for use with a psycopg2 cursor. `schema_name` may be dotted.
    """
    return pg_sql.SQL("SELECT concept_id, concept_name FROM {schema}.{table}").format(
        schema=pg_sql.Identifier(*schema_name.split(".")),
        table=pg_sql.Identifier("concept"),
    )

def drop_embedding_index(dbdao: DBDao, schema_name: str, index_col: str)-> None:
    """
    Drop the HNSW index on the concept embeddings if one exists.

    There is deliberately no counterpart that creates it. DuckDB can only bind a
    persisted HNSW index in a process that has loaded the vss extension, and
    trexsql does not load it, so the first checkpoint after one exists fails
    with "Cannot bind index ... unknown index type 'HNSW'" and invalidates the
    entire cache database — every later query, including the catalog refresh,
    then returns FATAL until trex is restarted.

    Dropping is still worth doing on its own: it repairs a database that an
    earlier run already indexed.
    """
    sql = pg_sql.SQL("DROP INDEX IF EXISTS {schema_name}.{index_col};").format(
        schema_name=pg_sql.Identifier(*schema_name.split(".")),
        index_col=pg_sql.Identifier(index_col)
        )
    dbdao.execute_sql(sql)
    
def update_concept_embedding(dbdao:DBDao, schema_name:str, emb_tmp_table:str, embedding_col:str) -> None:
    """ 
    Update the concept table with embeddings from the temporary GTE table.
    """ 
    sql = pg_sql.SQL("""
                    UPDATE {schema_name}.concept AS c
                    SET {embedding_col} = g.vec
                    FROM {schema_name}.{emb_tmp_table} AS g
                    WHERE c.concept_id = g.concept_id;
                    """).format(
        schema_name=pg_sql.Identifier(schema_name),
        embedding_col=pg_sql.Identifier(embedding_col),
        emb_tmp_table=pg_sql.Identifier(emb_tmp_table)
        )
    dbdao.execute_sql(sql)
