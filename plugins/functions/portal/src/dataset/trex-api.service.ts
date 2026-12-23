import { HttpException, Injectable, SCOPE } from "@danet/core";
import { env } from "../env.ts";
import { createLogger } from "../logger.ts";
import { RequestContextService } from "../common/request-context.service.ts";

@Injectable({ scope: SCOPE.REQUEST })
export class TrexApiService {
  private readonly logger = createLogger(this.constructor.name);
  private readonly authHeader: string;

  constructor(private readonly requestContextService: RequestContextService) {
    this.authHeader = this.requestContextService.getOriginalToken() || "";
  }

  /**
   * Tells trex to (re)attach the given cache_ids and connection_ids.
   * Best-effort: failure is logged but does not throw — the caller's
   * primary work (e.g. dataset creation) must not roll back if this fails.
   */
  async attach(args: { cacheIds?: string[]; connectionIds?: string[] }): Promise<void> {
    try {
      const url = `${env.TREX_API_URL}/trex/attach`;
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: this.authHeader,
        },
        body: JSON.stringify(args),
      });
      if (!res.ok) {
        this.logger.warn(`trex /attach returned ${res.status}: ${await res.text()}`);
      }
    } catch (e) {
      this.logger.warn(`trex /attach call failed: ${(e as Error).message}`);
    }
  }

  /** Creates the cache file if it is missing and attaches it. Unlike attach, a failure throws. */
  async createCache(cacheId: string): Promise<void> {
    const res = await fetch(`${env.TREX_API_URL}/trex/attach`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: this.authHeader },
      body: JSON.stringify({ cacheIds: [cacheId] }),
    });
    const body = await res.text();
    if (!res.ok || !body.includes('"attached"')) {
      this.logger.error(`trex /attach failed for ${cacheId}: ${res.status} ${body}`);
      throw new HttpException(502, `Could not create the cache for ${cacheId}`);
    }
  }
}
