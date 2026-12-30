// The specs are written against jasmine-style globals. This preload provides
// describe/it/expect from the Deno standard library so `deno test` can run them.
import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "jsr:@std/testing@1/bdd";
import { expect } from "jsr:@std/expect@1";

Object.assign(globalThis, { describe, it, beforeAll, beforeEach, afterAll, afterEach, expect });
