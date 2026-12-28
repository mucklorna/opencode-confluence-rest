/** Read-only Confluence tools. */

import { apiPath, restPath } from "../format.ts";
import type { ConfluenceTool, ToolDeps } from "./types.ts";
import { contentPath, idSchema, pagination } from "./shared.ts";

/** Create the read-only tool definitions bound to the injected client. */
export function createReadTools(deps: ToolDeps): ConfluenceTool[] {
  const { client } = deps;

  return [
    {
      name: "confluence_search",
      description: "Search Confluence with CQL, e.g. 'space = \"DOC\" AND type = page AND text ~ \"deploy\"'.",
      input: {
        type: "object",
        properties: {
          cql: { type: "string", description: "CQL query" },
          limit: pagination.limit,
          start: pagination.start,
          expand: { type: "string", description: "Extra fields to expand in the result, e.g. 'body.storage,version'." },
        },
        required: ["cql"],
      },
      run: (args, call) =>
        client.json("GET", apiPath("content", "search"), {
          query: {
            cql: args.cql,
            limit: args.limit,
            start: args.start,
            expand: args.expand,
          },
          signal: call.signal,
        }),
    },
    {
      name: "confluence_get_page",
      description: "Read a page by id, or by spaceKey and title, including its storage body and version.",
      input: {
        type: "object",
        properties: {
          id: idSchema,
          spaceKey: idSchema,
          title: idSchema,
          expand: { type: "string", description: "Extra fields to expand in the result, e.g. 'body.storage,version'." },
        },
      },
      run: async (args, call) => {
        const expand = args.expand ?? "body.storage,version,space";
        const id = typeof args.id === "string" ? args.id.trim() : "";
        if (id) {
          return client.json("GET", contentPath(id), { query: { expand }, signal: call.signal });
        }
        const spaceKey = typeof args.spaceKey === "string" ? args.spaceKey.trim() : "";
        const title = typeof args.title === "string" ? args.title.trim() : "";
        if (!spaceKey || !title) throw new Error("Provide id, or both spaceKey and title.");
        const response = await client.json<{ results?: unknown[] }>("GET", apiPath("content"), {
          query: { spaceKey, title, expand },
          signal: call.signal,
        });
        const page = response?.results?.[0];
        if (!page) throw new Error(`Page not found: ${spaceKey}/${title}.`);
        return page;
      },
    },
    {
      name: "confluence_list_spaces",
      description: "List spaces.",
      input: {
        type: "object",
        properties: {
          limit: pagination.limit,
          start: pagination.start,
          type: { type: "string", description: "Space type filter, e.g. 'global' or 'personal'." },
        },
      },
      run: (args, call) =>
        client.json("GET", apiPath("space"), {
          query: { limit: args.limit, start: args.start, type: args.type },
          signal: call.signal,
        }),
    },
    {
      name: "confluence_list_children",
      description: "List the direct child pages of a page.",
      input: { type: "object", properties: { id: idSchema, ...pagination }, required: ["id"] },
      run: (args, call) =>
        client.json("GET", contentPath(args.id, "child", "page"), {
          query: { limit: args.limit, start: args.start },
          signal: call.signal,
        }),
    },
    {
      name: "confluence_list_comments",
      description: "List comments on a page.",
      input: { type: "object", properties: { id: idSchema, ...pagination }, required: ["id"] },
      run: (args, call) =>
        client.json("GET", contentPath(args.id, "child", "comment"), {
          query: { limit: args.limit, start: args.start },
          signal: call.signal,
        }),
    },
    {
      name: "confluence_list_attachments",
      description: "List attachments on a page, with names, sizes, and download links.",
      input: { type: "object", properties: { id: idSchema, ...pagination }, required: ["id"] },
      run: (args, call) =>
        client.json("GET", contentPath(args.id, "child", "attachment"), {
          query: { limit: args.limit, start: args.start, expand: "version" },
          signal: call.signal,
        }),
    },
    {
      name: "confluence_list_labels",
      description: "List labels on a page.",
      input: { type: "object", properties: { id: idSchema }, required: ["id"] },
      run: (args, call) => client.json("GET", contentPath(args.id, "label"), { signal: call.signal }),
    },
    {
      name: "confluence_list_versions",
      description: "List a page's version history (uses the experimental REST API).",
      input: { type: "object", properties: { id: idSchema, ...pagination }, required: ["id"] },
      run: (args, call) =>
        client.json("GET", restPath("/rest/experimental", "content", args.id, "version"), {
          query: { limit: args.limit, start: args.start },
          signal: call.signal,
        }),
    },
  ];
}
