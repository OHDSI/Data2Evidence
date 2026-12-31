/*
 * A No CDM dataset with uploaded Achilles results is a WebAPI source that names its
 * results schema as CDM too, because WebAPI's reports need one. Drop its CDM and
 * Vocabulary daimons from the source list, so Atlas shows its reports but doesn't
 * offer it for cohorts, analyses, profiles or vocabulary searches.
 */
(function () {
  "use strict";

  var SOURCE_LIST = /\/source\/sources\/?(\?|#|$)/;
  // NO_CDM_RESULTS_SCHEMA in the portal's no-cdm-source.ts.
  var RESULTS_SCHEMA = ".dc_results";

  function qualifier(source, type) {
    var daimon = source.daimons.filter(function (d) { return d.daimonType === type; })[0];
    return daimon && daimon.tableQualifier;
  }

  function withoutStandIns(source) {
    if (!source || !Array.isArray(source.daimons)) return source;
    var cdm = qualifier(source, "CDM");
    if (!cdm || cdm !== qualifier(source, "Results") || cdm.slice(-RESULTS_SCHEMA.length) !== RESULTS_SCHEMA) return source;
    return Object.assign({}, source, {
      daimons: source.daimons.filter(function (d) { return d.daimonType === "Results"; }),
    });
  }

  var origFetch = window.fetch;

  window.fetch = async function (input, init) {
    var resp = await origFetch.call(this, input, init);
    var url = String((input && input.url) || input);
    if (!resp.ok || !SOURCE_LIST.test(url)) return resp;
    try {
      var sources = await resp.clone().json();
      if (!Array.isArray(sources)) return resp;
      var headers = new Headers(resp.headers);
      // They describe the original body.
      headers.delete("content-length");
      headers.delete("content-encoding");
      return new Response(JSON.stringify(sources.map(withoutStandIns)), {
        status: resp.status,
        statusText: resp.statusText,
        headers: headers,
      });
    } catch (e) {
      return resp;
    }
  };
})();
