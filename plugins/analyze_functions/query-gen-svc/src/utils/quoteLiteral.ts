/** SQL string literal with embedded single quotes doubled. */
export const quoteLiteral = (value: unknown): string =>
    `'${String(value).replace(/'/g, "''")}'`;
