import {
  Connection as connLib,
  Logger,
  QueryObject as queryObjectLib,
} from "@alp/alp-base-utils";
import * as Utils from "../settings/Utils";
import { columnValuesQuery } from "../catalogQueries.ts";
import ConnectionInterface = connLib.ConnectionInterface;
import CallBackInterface = connLib.CallBackInterface;
const log = Logger.CreateLogger();

export function processRequest(
  request,
  connection: ConnectionInterface,
  placeholderTableMap,
  callback: CallBackInterface
) {
  getColumnsForTable(connection, request, placeholderTableMap, callback);
}

function getColumnsForTable(
  connection,
  request,
  placeholderTableMap,
  callback
) {
  try {
    const table = request.table;
    const mappedtable = placeholderTableMap[table];
    let tableName = mappedtable.replace(/"/g, "");
    const parsedName = Utils.parseDbObjectName(mappedtable);
    tableName = parsedName.tableName;
    let schema = parsedName.schema
      ? parsedName.schema
      : connection.schemaName;
    const { sql: query, parameters } = columnValuesQuery(
      connection.dialect,
      connection.connection?.__database,
      schema,
      tableName
    );
    const sQuery = queryObjectLib.QueryObject.format(
      query,
      ...parameters.map((p) => p.value)
    );

    log.debug(sQuery.queryString);
    sQuery.executeQuery(connection, (err, result) => {
      if (err) {
        log.error(err);
        return callback(null, { data: [] });
      }
      callback(null, result);
    });
  } catch (err) {
    log.error(err);
    callback(null, { data: [] });
  }
}
