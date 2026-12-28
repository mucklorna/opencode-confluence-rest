/** Attachment upload/download tools. */

import { DEFAULT_MAX_TRANSFER_BYTES } from "../config.ts";
import { fileNameFromPath, resolveDownloadUrl } from "../format.ts";
import type { ConfluenceTool, ToolDeps } from "./types.ts";
import { contentPath, idSchema } from "./shared.ts";
import { assertWritable, confirmAction } from "./policy.ts";

function transferLimit(deps: ToolDeps): number {
  return deps.client.config.maxTransferBytes ?? DEFAULT_MAX_TRANSFER_BYTES;
}

function sizeLimitMessage(limit: number): string {
  const mb = limit / (1024 * 1024);
  return `${Number.isInteger(mb) ? mb : mb.toFixed(2)} MB`;
}

/** Create the attachment tool definitions bound to the injected client and file helpers. */
export function createAttachmentTools(deps: ToolDeps): ConfluenceTool[] {
  const { client } = deps;

  return [
    {
      name: "confluence_upload_attachment",
      description: "Upload one or more local files to a page; a file with an existing name becomes a new version.",
      input: {
        type: "object",
        properties: {
          pageId: idSchema,
          filePaths: { type: "array", items: { type: "string", minLength: 1 }, minItems: 1 },
          comment: { type: "string" },
          minorEdit: { type: "boolean" },
        },
        required: ["pageId", "filePaths"],
      },
      run: async (args, call) => {
        assertWritable(client, "upload attachment");
        const uploaded: unknown[] = [];
        for (const filePath of args.filePaths as string[]) {
          const filename = fileNameFromPath(filePath);
          if (deps.statSize) {
            const size = await deps.statSize(filePath);
            if (size > transferLimit(deps)) {
              throw new Error(
                `File "${filename}" is larger than the ${sizeLimitMessage(transferLimit(deps))} transfer limit (CONFLUENCE_MAX_TRANSFER_MB).`,
              );
            }
          }
          await confirmAction(call, `Upload ${filePath} as ${filename} to page ${args.pageId}`);
          const data = await deps.readFile(filePath);
          if (data.length > transferLimit(deps)) {
            throw new Error(
              `File "${filename}" is larger than the ${sizeLimitMessage(transferLimit(deps))} transfer limit (CONFLUENCE_MAX_TRANSFER_MB).`,
            );
          }
          const existing = await client.json<{ results: Array<{ id: string; title: string }> }>(
            "GET",
            contentPath(args.pageId, "child", "attachment"),
            { query: { filename, expand: "version" }, signal: call.signal },
          );
          const attachmentId = existing.results.find((a) => a.title === filename)?.id;
          const path = attachmentId
            ? contentPath(args.pageId, "child", "attachment", attachmentId, "data")
            : contentPath(args.pageId, "child", "attachment");
          const fields: Record<string, string> = {
            minorEdit: String(args.minorEdit ?? true),
            ...(args.comment !== undefined ? { comment: args.comment } : {}),
          };
          uploaded.push(await client.upload(path, [{ filename, data }], fields, { signal: call.signal }));
        }
        return uploaded;
      },
    },
    {
      name: "confluence_download_attachment",
      description: "Download an attachment to a local file. Identify it by attachmentId, or by pageId and filename.",
      input: {
        type: "object",
        properties: {
          pageId: idSchema,
          attachmentId: idSchema,
          filename: idSchema,
          outPath: idSchema,
        },
        required: ["outPath"],
      },
      run: async (args, call) => {
        let download: string | undefined;
        let name = args.filename ?? args.attachmentId ?? "attachment";

        if (args.attachmentId) {
          const attachment = await client.json<{ title?: string; _links?: { download?: string } }>(
            "GET",
            contentPath(args.attachmentId),
            { query: { expand: "container" }, signal: call.signal },
          );
          download = attachment._links?.download;
          name = attachment.title ?? name;
        } else if (args.pageId && args.filename) {
          const list = await client.json<{
            results: Array<{ title: string; _links?: { download?: string } }>;
          }>("GET", contentPath(args.pageId, "child", "attachment"), {
            query: { filename: args.filename, expand: "container" },
            signal: call.signal,
          });
          download = list.results.find((a) => a.title === args.filename)?._links?.download;
        } else {
          throw new Error("Provide attachmentId, or pageId and filename.");
        }

        if (!download) throw new Error("Attachment not found.");
        const safe = resolveDownloadUrl(client.config.baseUrl, download);
        await confirmAction(call, `Download ${name} to ${args.outPath}`);
        const bytes = await client.download(safe, { signal: call.signal });
        await deps.writeFile(args.outPath, bytes);
        return { outPath: args.outPath, bytes: bytes.length };
      },
    },
  ];
}
