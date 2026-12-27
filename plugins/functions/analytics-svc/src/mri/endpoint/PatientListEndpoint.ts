/**
 * Request processor for the patient detail endpoint (e.g. for the patient list).
 */
import { QueryObject as qo } from "@alp/alp-base-utils";
import QueryObject = qo.QueryObject;
import { BaseQueryEngineEndpoint } from "./BaseQueryEngineEndpoint";
import { Connection as connLib } from "@alp/alp-base-utils";
import ConnectionInterface = connLib.ConnectionInterface;
import * as utilsLib from "@alp/alp-base-utils";
import { AUDIT_CHANNELS, AuditLogger } from "../../utils/AuditLogger";
import { generateQuery } from "../../utils/QueryGenSvcProxy";
import {
    MRIEndpointResultCategoryType,
    MRIEndpointResultMeasureType,
    QuerySvcResultType,
} from "../../types";

/**
 * The query generator reads a patient list request as an IFR as-is, so fill in
 * what a stored bookmark or a column-less request leaves out. Bookmarks (with a
 * `filter`) are converted by the query generator and only need their config.
 */
export function completePatientListRequest(
    bookmarkInputStr: string,
    configId: string,
    configVersion: string
): string {
    const request = JSON.parse(bookmarkInputStr);
    if (!request || typeof request !== "object" || Array.isArray(request)) {
        return bookmarkInputStr;
    }
    if (request.filter) {
        request.filter.configMetadata ??= { id: configId, version: configVersion };
    } else {
        request.configData ??= { configId, configVersion };
        request.axes ??= [];
    }
    return JSON.stringify(request);
}

export class PatientListEndpoint extends BaseQueryEngineEndpoint {
    constructor(
        connection: ConnectionInterface,
        private forCsvDownload: Boolean,
        unitTestMode?: boolean
    ) {
        super(connection, unitTestMode ? unitTestMode : false);
    }

    /**
     * Since pholdertableMap is not required for this endpoint, processRequest2 is to be used.
     * A more elegant solution is needed as this is inherited from BaseQueryEngineEndpoint
     */
    public processRequest(
        req,
        configId,
        configVersion,
        datasetId,
        ifrRequest,
        language
    ) {
        throw new Error("processRequest is not yet implemented");
    }

    private _addPIDAxis(request: any) {
        if (request.axes) {
            request.axes.unshift({
                aggregation: "string_agg",
                axis: "y",
                configPath: "patient",
                id: "patient.attributes.pid",
                instanceID: "patient",
                isFiltercard: true,
                seq: 0,
            });
            request.axes.forEach((el, idx) => {
                el.seq = idx;
            });
        }
        return request;
    }

    private _addInteractionId(request: any) {
        let newAxes = [];
        let uniqueInteractions = [];
        if (request && request.axes) {
            request.axes.forEach((el) => {
                if (
                    el.configPath.indexOf("patient.attributes") === -1 &&
                    el.configPath.indexOf("interactions") !== -1
                ) {
                    if (uniqueInteractions.indexOf(el.instanceID) === -1) {
                        uniqueInteractions.push(el.instanceID);
                        let id = `${el.instanceID}.attributes._interaction_id`;
                        newAxes.push({
                            aggregation: "string_agg",
                            axis: "y",
                            configPath: el.configPath,
                            id,
                            instanceID: el.instanceID,
                            isFiltercard: false,
                            seq: 0,
                        });
                    }
                }
                newAxes.push(el);
            });
        }
        newAxes.forEach((el, idx) => {
            el[`seq`] = idx;
        });
        request[`axes`] = newAxes;
        return request;
    }

    public processRequest2(
        httpReq,
        configId,
        configVersion,
        datasetId,
        bookmarkInputStr,
        language,
        auditLogChannel?: string,
        fileName?: string
    ) {
        return new Promise(async (resolve, reject) => {
            try {
                let emptyResult: any = {
                    sql: "",
                    data: [],
                    measures: [],
                    categories: [],
                    totalPatientCount: 0,
                };

                auditLogChannel =
                    !auditLogChannel || auditLogChannel === ""
                        ? AUDIT_CHANNELS.PATIENT_LIST
                        : auditLogChannel;

                const querySvcParams = {
                    queryParams: {
                        configId,
                        configVersion,
                        datasetId,
                        queryType: "patientdetail",
                        bookmarkInputStr: completePatientListRequest(
                            bookmarkInputStr,
                            configId,
                            configVersion
                        ),
                        language,
                    },
                };
                let queryResponse: QuerySvcResultType = await generateQuery(
                    httpReq,
                    querySvcParams
                );
                let finalQueryObject = queryResponse.queryObject;
                let nql: QueryObject = new QueryObject(
                    finalQueryObject.queryString,
                    finalQueryObject.parameterPlaceholders,
                    finalQueryObject.sqlReturnOn
                );
                let fast: any = queryResponse.fast;
                let measures: MRIEndpointResultMeasureType[] =
                    queryResponse.measures;
                let categories: MRIEndpointResultCategoryType[] =
                    queryResponse.categories;
                let cdmConfigMetaData: any = queryResponse.cdmConfigMetaData;
                let ifrRequest = queryResponse.ifrRequest;

                nql.executeQuery(this.connection, async (err, result) => {
                    if (err) {
                        reject(err);
                        return;
                    }
                    try {
                        result.measures = measures;
                        result.categories = categories;

                        if (
                            !ifrRequest.axes ||
                            (ifrRequest.axes && ifrRequest.axes.length === 0)
                        ) {
                            //If no columns are selected in the patient list front end
                            result.data = [];
                            result.categories = [];
                            result.measures = [];
                        } else if (result.data.length === 0) {
                            result.noDataReason =
                                "MRI_PA_NO_MATCHING_PATIENTS_GUARDED";
                            result.totalPatientCount = 0;
                        } else {
                            result.data.forEach((row) => {
                                Object.keys(row).forEach((column) => {
                                    if (typeof row[column] === "string") {
                                        row[column] = row[column]
                                            .split(
                                                utilsLib.uniqueSeparatorString
                                            )
                                            .filter((value, index, self) => {
                                                return (
                                                    self.indexOf(value) ===
                                                    index
                                                );
                                            });
                                    }
                                });
                            });
                            result.totalPatientCount =
                                result.data[0].totalpcount;
                        }
                        if (AuditLogger.isEnabled()) {
                            const auditLogger = AuditLogger.create({
                                cohortBuilderConfigMetaData: {
                                    id: configId,
                                    version: configVersion,
                                },
                                cdmConfigMetaData,
                                request: httpReq,
                            });
                            await auditLogger.log(
                                "patient.attributes.pid",
                                auditLogChannel,
                                result.data,
                                ["totalpcount"],
                                undefined,
                                fileName
                                    ? { id: fileName, name: fileName }
                                    : undefined
                            );
                        }
                        this.responseDbgInfo(result, {
                            FAST: fast.statement,
                            nql,
                        });
                        resolve(result);
                    } catch (err) {
                        reject(err);
                    }
                });
            } catch (err) {
                reject(err);
            }
        });
    }
}
