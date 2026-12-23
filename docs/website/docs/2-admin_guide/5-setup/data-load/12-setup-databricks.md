# Setup Databricks (experimental)

## Prerequisites

- A Unity Catalog catalog with the OMOP CDM schema
- A SQL warehouse, and its **warehouse ID** (SQL Warehouses → your warehouse → Connection details)
- A personal access token (Settings → Developer → Access tokens)

## Add database connection details and credentials

- Log in to the Admin Portal, select **Setup** → **Databases** → **Configure** → **Add database**
- Select dialect **Databricks (experimental)**, enter the values below, and click **Save**

| name                   | value                                   | note                                 |
| ---------------------- | --------------------------------------- | ------------------------------------ |
| Host                   | `dbc-xxxxxxxx-xxxx.cloud.databricks.com` | workspace host, without `https://`   |
| Port                   | `443`                                   |                                      |
| Database name          | `workspace`                             | the Unity Catalog catalog            |
| Extra                  | `{"warehouse": "<warehouse ID>"}`       |                                      |
| Username (Admin, Read) | `token`                                 |                                      |
| Password (Admin, Read) | your personal access token              |                                      |

![AddDatabricks](../../images/database/AddDatabricks.png)

## Notes

- Only personal access tokens are supported, not service principals.
- Data characterization runs on the cache, not on the Databricks warehouse.
