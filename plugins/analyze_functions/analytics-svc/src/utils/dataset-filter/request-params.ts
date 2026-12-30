// POST sends the values as JSON in the body; GET sends them URI-encoded in the query.
// deno-lint-ignore no-explicit-any
export const readJsonParam = (req: any, name: string) => {
    if (req.method === "POST") {
        return req.body?.[name];
    }
    return JSON.parse(decodeURIComponent(req.query[name]));
};
