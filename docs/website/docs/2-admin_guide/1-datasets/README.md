# Dataset management

The **Datasets management page** provides users with the ability to register, view, manage, and update datasets along with their metadata and schema. It includes features to perform various dataset-specific actions such as creating data marts, running quality checks, and updating schemas.

---

## Table structure

| Column                        | Description                                                                 |
|-------------------------------|-----------------------------------------------------------------------------|
| **Dataset ID**                | Unique identifier of the dataset (UUID), with an option to copy to clipboard. |
| **Name**                      | Descriptive label of the dataset.                                           |
| **Schema Name**               | Name of the applied schema (with namespace), copyable.                      |
| **Schema Version**            | Version of the schema currently applied to the dataset.                     |
| **Latest Available Schema**   | Latest schema version available for the dataset.                            |
| **Data Model**                | The model the dataset adheres to (e.g., OMOP5-4), along with its plugin.    |
| **Actions**                   | Dropdown menu to trigger various dataset-specific operations.               |

---

## Page actions

| Button                     | Functionality                                               |
|----------------------------|-------------------------------------------------------------|
| **Add dataset**            | Opens a dialog to register a new dataset into the system [(more information)](./1-create-dataset.md).   |
| **Update dataset metadata**| Enables bulk or individual metadata updates for datasets.   |

---

## Dataset action menu

Accessible via the **"Select action"** dropdown for each dataset:

| Action                       | Description                                                                 |
|------------------------------|-----------------------------------------------------------------------------|
| **Update dataset**           | Edit metadata such as name, description, or tags for the dataset.          |
| **Create data mart**         | Generates a filtered or transformed version of the dataset for a specific use case. |
| **Permissions**              | Manage access control and dataset sharing options.                         |
| **Resources**                | View and manage associated files or storage locations for the dataset.     |
| **Update schema**            | Apply the latest schema version to the dataset.                            |
| **Delete dataset**           | Permanently remove the dataset and all associated resources.               |
| **Create release** *(disabled)* | Placeholder for releasing datasets (not currently active).             |
| **Run data quality**         | Execute quality assessment routines to validate dataset consistency [(more information)](./2-dqd-job.md).       |
| **Run data characterization**| Run characterization scripts to generate descriptive statistics and metadata. |
| **Create cache**             | Generate cached views for faster access or downstream processing.          |

:::note

- Schema versioning is tightly coupled with data quality and compatibility. Always verify before applying updates.
- Dataset names should be unique and semantically meaningful.
- Some actions (e.g., "Create release") may be disabled depending on platform configuration.

:::

---

## Data marts of WebAPI datasets

A data mart of a WebAPI dataset is an OMOP dataset with its own cache. The **Type** column of the Data sources page shows it as `webapi_datamart`. It is registered as its own WebAPI source, so it appears in Atlas as a separate data source.

- **Which datasets:** only WebAPI datasets that are not on HANA. The WebAPI dataset must have its own results schema, set and different from its CDM schema.
- **Filters:** the table, cohort (patient) and date filters are available in the **Create data mart** dialog, alone or together. The data mart's results tables always start empty, whichever filters are set.
  - **Date filter:** keeps the rows of the chosen calendar day, whatever their time of day. Period tables (observation periods, payer plan periods and eras) keep the periods that cover that day.
  - **Table filter with a cohort or date filter:** for each table it lists, the table filter must include the columns the other filters use: `person_id` when a cohort is set, and the start date column (and, for period tables, the end date column) when a date is set. Otherwise the request fails with a 400 that names each table and its missing columns. **Create cache** refuses an existing data mart whose stored filter lacks these columns; create a new data mart that includes them.
- **Vocabulary:** the vocabulary tables are always included in a data mart, whether or not the table filter lists them.
- **Results schema:** the data mart's results tables start empty. Atlas cohort generation, Data Characterization and Patient Analytics fill them.
- **If the build does not start:** the request fails, but the data mart row is kept. Delete it and create the data mart again.
- **If the build starts but the WebAPI registration fails:** the data mart is created, but it does not appear in Atlas. Retry the registration with `POST /system-portal/dataset/<data mart id>/sync-webapi-source`.
- **Rebuilding:** use **Create cache** on the data mart. Do not call `refresh-cache` on a data mart: it is refused and reports `success: false`.
- **Dashboards:** run **Data characterization** on the data mart after its first build completes, to fill its Atlas dashboards. Run it again after each **Create cache** to refresh them.
- **Deleting:** the **Delete dataset** dialog deletes the data marts first, then the WebAPI dataset. Delete the data marts before the WebAPI dataset if you use the API directly; deleting the WebAPI dataset alone leaves its data marts without a parent. The Data sources page does not list a data mart left without a parent. It can still be deleted through the API, which also removes its WebAPI source and role.
- **Upgrading:** data marts of WebAPI datasets created before this release should be deleted and created again.

---

## Permissions

- Only users with appropriate dataset or platform-level roles (e.g., `Admin`) can execute most actions.
- Dataset-specific permissions (via the "Permissions" action) can be adjusted to allow individual users access to the data.

---

## Best practices

- Regularly run **data quality** and **characterization** checks after schema updates or data mart creation.
- Use **caching** for datasets with heavy read operations to improve performance.
- Maintain version control and documentation externally to support traceability.
