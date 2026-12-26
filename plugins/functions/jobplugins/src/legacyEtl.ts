import type { RequestHandler } from "express";
import { request as http } from "node:http";
import { request as https } from "node:https";
import { services } from "./env.ts";

// Only the old editor paths move. In particular cancellation, notebook
// submissions, input tokens and run state still belong to Jobplugins.
export function etlPath(method: string, url: string): string | undefined {
  const [path] = url.split("?", 1);
  if (/^\/jobplugins\/(dataflow|perseus|white-rabbit|concept-mapping-suggestions)(\/|$)/.test(path)) {
    return url.replace(/^\/jobplugins\//, "/etl-api/");
  }
  if (method === "POST" && path === "/jobplugins/prefect/test-run") return "/etl-api/runs/test";
  if (method === "POST" && /^\/jobplugins\/prefect\/flow-run\/[0-9a-fA-F-]{36}\/?$/.test(path)) {
    return url.replace("/jobplugins/prefect/flow-run/", "/etl-api/runs/");
  }
}

// Run before body parsers to preserve multipart uploads, query strings and
// response status. Use the configured Trex origin, never a request header.
export const legacyEtl: RequestHandler = (req, res, next) => {
  const path = etlPath(req.method, req.originalUrl);
  if (!path) return next();
  const origin = services.jobplugins || services.trex;
  if (!origin) {
    res.status(502).json({ message: "ETL gateway not configured" });
    return;
  }
  const gateway = new URL(origin);
  const headers: Record<string, string> = {};
  for (const key of ["authorization", "content-type", "content-length", "accept"]) {
    const value = req.get(key);
    if (value) headers[key] = value;
  }
  const request = gateway.protocol === "https:" ? https : http;
  const upstream = request(gateway, { method: req.method, path, headers }, response => {
    res.status(response.statusCode ?? 502);
    for (const key of ["content-type", "content-disposition", "cache-control", "etag"]) {
      const value = response.headers[key];
      if (value) res.set(key, value);
    }
    response.on("error", error => res.destroy(error));
    response.pipe(res);
  });
  upstream.on("error", () => {
    if (res.headersSent) res.destroy();
    else res.status(502).json({ message: "ETL API unavailable" });
  });
  req.on("aborted", () => upstream.destroy());
  req.pipe(upstream);
};
