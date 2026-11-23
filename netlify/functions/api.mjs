import { getStore } from "@netlify/blobs";
import defaultCatalog from "../lib/default-catalog.json";
import { handle } from "../lib/core.mjs";

export default async (req) =>
  handle(req, {
    store: getStore({ name: "perfumy", consistency: "strong" }),
    env: process.env,
    defaultCatalog,
  });

export const config = { path: "/api/*" };
