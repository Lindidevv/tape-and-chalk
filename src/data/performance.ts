import fs from "node:fs";
import path from "node:path";
import { get } from "@vercel/blob";
import type { Ledger } from "../quant/performance";

export const ledgerFile = path.resolve("data/council/history/performance-v1.ledger");
export const ledgerKey = "performance/v1.json";

export async function readPerformance():Promise<Ledger|null> {
  if (!process.env.VERCEL && fs.existsSync(ledgerFile))
    return JSON.parse(fs.readFileSync(ledgerFile,"utf8"));
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  const blob=await get(ledgerKey,{access:"private",useCache:false});
  if(blob?.statusCode!==200) return null;
  return new Response(blob.stream).json();
}
