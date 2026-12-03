import pdfParse from "pdf-parse";

export interface PdfParseResult {
  numpages: number;
  text: string;
}

/**
 * Extrae el texto de un Buffer PDF usando pdf-parse (configurado en serverExternalPackages).
 */
export async function extraerTextoPdf(buffer: Buffer): Promise<PdfParseResult> {
  const data = await pdfParse(buffer);
  return {
    numpages: data?.numpages || 1,
    text: data?.text || "",
  };
}
