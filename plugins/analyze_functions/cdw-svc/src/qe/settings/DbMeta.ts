import * as _async from "npm:async";
import { Connection as connLib } from "@alp/alp-base-utils";
import ConnectionInterface = connLib.ConnectionInterface;
import CallBackInterface = connLib.CallBackInterface;
import * as Utils from "./Utils";
import { columnNamesQuery } from "../catalogQueries.ts";
export class DbMeta {
  constructor(public connection: ConnectionInterface) {}
  public getColumns(dbObject: string, cb: CallBackInterface) {
    const invalidErrorMsg = "HPH_CFG_GLOBAL_DB_OBJECT_INCORRECT_FORMAT";
    const defaultList = [];

    if (Utils.isValidHanaObjectName(dbObject)) {
      const parsedName = Utils.parseDbObjectName(dbObject);
      let schema = parsedName.schema
        ? parsedName.schema
        : this.connection.schemaName;
      // if (!Utils.isSchemaAllowed(schema)) {
      //   return cb(invalidErrorMsg, defaultList);
      // }
      
      const { sql: query, parameters } = columnNamesQuery(
        this.connection.dialect,
        this.connection.connection?.__database,
        schema,
        parsedName.tableName
      );
      this.connection.executeQuery(
       query,
       parameters,
        (err, result: Array<{ COLUMN_NAME: string }>) => {
          if (result != null && result.length > 0) {
            cb(
              null,
              result.map((item) => ({ name: item.COLUMN_NAME }))
            );
          } else {
            cb(null, defaultList);
          }
        }
      );
    } else {
      cb(invalidErrorMsg, defaultList);
    }
  }

  public getColumnsForPlaceHolders(
    placeHolders: Array<{ key: string; value: string }>,
    cb: CallBackInterface
  ) {
    try {
      const tasks = [];
      const columnsMap = {};

      for (const i in placeHolders) {
        const key = placeHolders[i].key;
        const table = placeHolders[i].value;
        ((i, key, table) => {
          tasks.push((cb) => {
            this.getColumns(table, (err, results) => {
              if (err) {
                return cb(err, null);
              }
              columnsMap[key] = results;
              return cb(null);
            });
          });
        })(i, key, table);
      }

      _async.series(tasks, (err, data) => {
        if (err) {
          return cb(err, null);
        }
        return cb(null, {
          result: columnsMap,
        });
      });
    } catch (err) {
      return cb(err, null);
    }
  }
}
