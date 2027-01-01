import { readDeskReport } from "@/data/council-store";
import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const LATEST_PDF_PATH = path.join(process.cwd(), "data", "council", "latest.pdf");

export async function GET() {
  if (!readDeskReport() || !fs.existsSync(LATEST_PDF_PATH)) {
    return NextResponse.json(
      { error: "No council PDF dossier generated yet. Run `npm run council` locally to generate it." },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }

  const pdfBytes = fs.readFileSync(LATEST_PDF_PATH);
  return new NextResponse(pdfBytes, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="tape-and-chalk-day-trade-council.pdf"',
      "Cache-Control": "no-store",
    },
  });
}
