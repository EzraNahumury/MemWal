import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { MemWalSession } from "../auth.js";
import { wrapTool } from "./util.js";

const RESTORE_INPUT = {
    namespace: z
        .string()
        .min(1)
        .describe(
            "Namespace bucket to restore. The server re-indexes up to `limit` blobs per call; restore is incremental and idempotent, so repeat the call until restored=0 to cover the whole namespace."
        ),
    limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .default(10)
        .describe("Max number of memories to re-index (1-500)."),
} as const;

/**
 * memwal_restore — re-index a namespace by re-downloading every blob from
 * Walrus, SEAL-decrypting, and re-embedding into the relayer's vector store.
 *
 * Use when: the user's local search index is empty / corrupted, or when
 * switching servers. After restore, `memwal_recall` returns fresh results.
 * The tool returns counts only (restored / skipped / total); it does NOT
 * stream back the decrypted memory texts.
 */
export function registerRestoreTool(
    server: McpServer,
    session: MemWalSession
): void {
    server.tool(
        "memwal_restore",
        "Recovery tool. Re-index a namespace from Walrus blobs back into the relayer's search index — use when memwal_recall unexpectedly returns nothing even though facts were saved before (e.g. on a new machine, a fresh relayer, or after switching servers). Processes at most `limit` blobs per call (default 10); repeat until restored=0 to fully rebuild a large namespace. Returns counts only (restored / skipped / total) — does not return memory texts. Call memwal_recall afterwards to query the rebuilt index.",
        RESTORE_INPUT,
        wrapTool<{ namespace: string; limit: number }>(async ({ namespace, limit }) => {
            const result = await session.memwal.restore(namespace, limit);
            // A batch that fills the whole `limit` almost certainly means more
            // blobs are waiting — say so, or the agent reports a partial
            // restore as complete.
            const hint =
                result.restored >= limit
                    ? "\n  Hit the per-call limit — call memwal_restore again to continue."
                    : "";
            return {
                content: [
                    {
                        type: "text",
                        text:
                            `Restore complete for namespace "${result.namespace}":\n` +
                            `  total=${result.total}  restored=${result.restored}  skipped=${result.skipped}` +
                            hint,
                    },
                ],
            };
        })
    );
}
