import { NextRequest, NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb, type PDFPage, type PDFFont } from "pdf-lib";
import type { InformeAuditoriaPayload } from "@/types/asistente";

export const dynamic = "force-dynamic";

function sanitizar(texto: string): string {
  return String(texto || "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u2022/g, "*")
    .replace(/\u00B7/g, "|")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "");
}

function truncarTexto(texto: string, font: PDFFont, size: number, maxWidth: number): string {
  const clean = sanitizar(texto);
  if (font.widthOfTextAtSize(clean, size) <= maxWidth) return clean;
  let out = clean;
  while (out.length > 3 && font.widthOfTextAtSize(out + "...", size) > maxWidth) {
    out = out.slice(0, -1);
  }
  return out + "...";
}

export async function POST(req: NextRequest) {
  try {
    const data = (await req.json()) as InformeAuditoriaPayload;
    if (!data || !data.resumenGeneral) {
      return NextResponse.json({ error: "Payload de informe inválido" }, { status: 400 });
    }

    const pdfDoc = await PDFDocument.create();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const PAGE_W = 595.28; // A4
    const PAGE_H = 841.89;
    const MARGIN = 40;
    const CONTENT_W = PAGE_W - MARGIN * 2;

    const cPrimary = rgb(0.02, 0.47, 0.34);   // #057857 Emerald Dark
    const cAccent = rgb(0.06, 0.72, 0.51);    // #10b981 Emerald
    const cDark = rgb(0.06, 0.09, 0.16);      // #0f172a Slate 900
    const cMuted = rgb(0.39, 0.45, 0.55);     // #64748b Slate 500
    const cBorder = rgb(0.88, 0.91, 0.94);    // #e2e8f0
    const cSoftBg = rgb(0.97, 0.98, 0.99);    // #f8fafc
    const cWarn = rgb(0.85, 0.47, 0.02);      // #d97706 Amber
    const cDanger = rgb(0.86, 0.15, 0.15);    // #dc2626 Red
    const cWhite = rgb(1, 1, 1);

    let page: PDFPage = pdfDoc.addPage([PAGE_W, PAGE_H]);
    let y = PAGE_H - MARGIN;

    const addHeader = (p: PDFPage, isFirst: boolean) => {
      const barH = isFirst ? 68 : 34;
      p.drawRectangle({
        x: 0,
        y: PAGE_H - barH,
        width: PAGE_W,
        height: barH,
        color: cPrimary,
      });
      p.drawRectangle({
        x: 0,
        y: PAGE_H - barH - 3,
        width: PAGE_W,
        height: 3,
        color: cAccent,
      });

      if (isFirst) {
        p.drawText(truncarTexto(data.titulo, fontBold, 13.5, CONTENT_W), {
          x: MARGIN,
          y: PAGE_H - 28,
          size: 13.5,
          font: fontBold,
          color: cWhite,
        });
        p.drawText(truncarTexto(data.subtitulo, font, 8.8, CONTENT_W), {
          x: MARGIN,
          y: PAGE_H - 44,
          size: 8.8,
          font,
          color: rgb(0.82, 0.98, 0.9),
        });
        p.drawText(sanitizar(`Generado por Amiga IA | Fecha: ${data.fechaGeneracion}`), {
          x: MARGIN,
          y: PAGE_H - 58,
          size: 8,
          font,
          color: rgb(0.75, 0.95, 0.85),
        });
        return PAGE_H - barH - 22;
      } else {
        p.drawText(truncarTexto(`${data.titulo} (continuacion)`, fontBold, 9.5, CONTENT_W), {
          x: MARGIN,
          y: PAGE_H - 22,
          size: 9.5,
          font: fontBold,
          color: cWhite,
        });
        return PAGE_H - barH - 20;
      }
    };

    const ensureSpace = (needed: number) => {
      if (y - needed < 44) {
        page = pdfDoc.addPage([PAGE_W, PAGE_H]);
        y = addHeader(page, false);
      }
    };

    const drawSectionTitle = (title: string) => {
      ensureSpace(28);
      y -= 6;
      page.drawRectangle({ x: MARGIN, y: y - 4, width: 4, height: 14, color: cAccent });
      page.drawText(sanitizar(title), {
        x: MARGIN + 10,
        y: y - 1,
        size: 10.5,
        font: fontBold,
        color: cDark,
      });
      y -= 16;
    };

    // Primera página
    y = addHeader(page, true);

    // KPI Cards (4 en fila)
    const r = data.resumenGeneral;
    const kpis = [
      { label: "ARCHIVOS AUDITADOS", value: String(r.totalArchivos), color: cPrimary },
      { label: "PERIODOS / LOTES", value: `${r.totalPeriodos} / ${r.totalLotes}`, color: cDark },
      { label: "PAREJAS INCOMPLETAS", value: String(r.parejasIncompletasTotal), color: r.parejasIncompletasTotal > 0 ? cWarn : cPrimary },
      { label: "SALTOS CONSECUTIVOS", value: String(r.saltosConsecutivosTotal), color: r.saltosConsecutivosTotal > 0 ? cDanger : cPrimary },
    ];
    const gap = 8;
    const cardW = (CONTENT_W - gap * 3) / 4;
    const cardH = 44;

    kpis.forEach((k, idx) => {
      const cx = MARGIN + idx * (cardW + gap);
      page.drawRectangle({
        x: cx,
        y: y - cardH,
        width: cardW,
        height: cardH,
        color: cSoftBg,
        borderColor: cBorder,
        borderWidth: 0.8,
      });
      page.drawText(k.label, {
        x: cx + 8,
        y: y - 14,
        size: 6.5,
        font: fontBold,
        color: cMuted,
      });
      page.drawText(k.value, {
        x: cx + 8,
        y: y - 34,
        size: 15,
        font: fontBold,
        color: k.color,
      });
    });
    y -= cardH + 14;

    // 1. Tabla de Auditoría de Consecutivos
    drawSectionTitle("1. AUDITORIA DE CONSECUTIVOS POR TIPO DE DOCUMENTO");
    const cols1 = [
      { label: "Periodo", w: 85 },
      { label: "Serie", w: 72 },
      { label: "Rango", w: 92 },
      { label: "Docs", w: 36 },
      { label: "Saltos / Faltantes", w: 160 },
      { label: "Duplicados", w: 70 },
    ];

    const drawTableHeader = (cols: { label: string; w: number }[]) => {
      ensureSpace(20);
      page.drawRectangle({ x: MARGIN, y: y - 16, width: CONTENT_W, height: 16, color: cDark });
      let tx = MARGIN + 5;
      for (const col of cols) {
        page.drawText(sanitizar(col.label), { x: tx, y: y - 11.5, size: 7.5, font: fontBold, color: cWhite });
        tx += col.w;
      }
      y -= 17;
    };

    if (data.seccionesConsecutivos.length === 0) {
      page.drawText("No se registraron series numericas consecutivas en este alcance.", {
        x: MARGIN + 4,
        y: y - 10,
        size: 8.5,
        font,
        color: cMuted,
      });
      y -= 20;
    } else {
      drawTableHeader(cols1);
      data.seccionesConsecutivos.forEach((row, idx) => {
        ensureSpace(16);
        if (idx % 2 === 1) {
          page.drawRectangle({ x: MARGIN, y: y - 14, width: CONTENT_W, height: 14, color: cSoftBg });
        }
        const vals = [
          row.periodo,
          row.tipoLabel,
          row.rango,
          String(row.totalPresentes),
          row.faltantesCount > 0 ? `(${row.faltantesCount}) ${row.faltantesTexto}` : "Continuo (0 saltos)",
          row.repetidosTexto,
        ];
        let tx = MARGIN + 5;
        vals.forEach((v, ci) => {
          const isAlert = (ci === 4 && row.faltantesCount > 0) || (ci === 5 && row.repetidosTexto !== "Ninguno");
          page.drawText(truncarTexto(v, isAlert ? fontBold : font, 7.5, cols1[ci].w - 6), {
            x: tx,
            y: y - 10.5,
            size: 7.5,
            font: isAlert ? fontBold : font,
            color: isAlert ? cDanger : cDark,
          });
          tx += cols1[ci].w;
        });
        y -= 14.5;
      });
      y -= 8;
    }

    // 2. Continuidad Intermensual
    if (data.saltosIntermensuales && data.saltosIntermensuales.length > 0) {
      drawSectionTitle("2. NOVEDADES DE CONTINUIDAD INTERMENSUAL");
      const cols2 = [
        { label: "Serie", w: 80 },
        { label: "Transicion", w: 155 },
        { label: "Cierre -> Apertura", w: 105 },
        { label: "Detalle del Salto", w: 175 },
      ];
      drawTableHeader(cols2);
      data.saltosIntermensuales.forEach((s, idx) => {
        ensureSpace(16);
        if (idx % 2 === 1) {
          page.drawRectangle({ x: MARGIN, y: y - 14, width: CONTENT_W, height: 14, color: cSoftBg });
        }
        const vals = [
          s.tipoLabel,
          `${s.desdePeriodo} -> ${s.hastaPeriodo}`,
          `${s.cierreAnterior} -> ${s.aperturaActual}`,
          s.faltantesCount > 0 ? `Faltan ${s.faltantesCount} (${s.rangoFaltante})` : s.rangoFaltante,
        ];
        let tx = MARGIN + 5;
        vals.forEach((v, ci) => {
          page.drawText(truncarTexto(v, ci === 3 ? fontBold : font, 7.5, cols2[ci].w - 6), {
            x: tx,
            y: y - 10.5,
            size: 7.5,
            font: ci === 3 ? fontBold : font,
            color: ci === 3 ? cWarn : cDark,
          });
          tx += cols2[ci].w;
        });
        y -= 14.5;
      });
      y -= 8;
    }

    // 3. Parejas Incompletas
    if (data.parejasIncompletas && data.parejasIncompletas.length > 0) {
      drawSectionTitle(`3. PAREJAS INCOMPLETAS DETECTADAS (${data.parejasIncompletas.length})`);
      const cols3 = [
        { label: "Periodo", w: 82 },
        { label: "Tipo", w: 42 },
        { label: "Pareja / Contratista", w: 190 },
        { label: "Archivo Presente (falta soporte)", w: 201 },
      ];
      drawTableHeader(cols3);
      data.parejasIncompletas.slice(0, 50).forEach((inc, idx) => {
        ensureSpace(15);
        if (idx % 2 === 1) {
          page.drawRectangle({ x: MARGIN, y: y - 13.5, width: CONTENT_W, height: 13.5, color: cSoftBg });
        }
        const vals = [inc.periodo, inc.tipoId, inc.pareja, inc.archivoPresente];
        let tx = MARGIN + 5;
        vals.forEach((v, ci) => {
          page.drawText(truncarTexto(v, font, 7.2, cols3[ci].w - 6), {
            x: tx,
            y: y - 10,
            size: 7.2,
            font,
            color: ci === 1 ? cWarn : cDark,
          });
          tx += cols3[ci].w;
        });
        y -= 13.8;
      });
      y -= 8;
    }

    // 4. Firmas Pendientes en Cloudinary
    if (data.firmasPendientes && data.firmasPendientes.length > 0) {
      drawSectionTitle(`4. CONTRATISTAS SIN FIRMA DIGITAL REGISTRADA (${data.firmasPendientes.length})`);
      const half = Math.ceil(data.firmasPendientes.length / 2);
      const colW = CONTENT_W / 2 - 6;
      for (let i = 0; i < half; i++) {
        ensureSpace(14);
        const left = data.firmasPendientes[i];
        const right = data.firmasPendientes[i + half];
        if (left) {
          page.drawText(truncarTexto(`- ${left}`, font, 8, colW), {
            x: MARGIN + 4,
            y: y - 10,
            size: 8,
            font,
            color: cDark,
          });
        }
        if (right) {
          page.drawText(truncarTexto(`- ${right}`, font, 8, colW), {
            x: MARGIN + CONTENT_W / 2 + 4,
            y: y - 10,
            size: 8,
            font,
            color: cDark,
          });
        }
        y -= 12.5;
      }
    }

    // Numeración de pie de página en todas las páginas
    const totalPages = pdfDoc.getPageCount();
    pdfDoc.getPages().forEach((p, idx) => {
      p.drawLine({
        start: { x: MARGIN, y: 28 },
        end: { x: PAGE_W - MARGIN, y: 28 },
        thickness: 0.5,
        color: cBorder,
      });
      p.drawText(
        sanitizar("Fundacion Una Mano Amiga a Tiempo (NIT 901.369.891-9) - Gestor de Comprobantes Amiga IA"),
        { x: MARGIN, y: 15, size: 7.5, font, color: cMuted }
      );
      const numText = `Pagina ${idx + 1} de ${totalPages}`;
      const nw = font.widthOfTextAtSize(numText, 7.5);
      p.drawText(numText, { x: PAGE_W - MARGIN - nw, y: 15, size: 7.5, font, color: cMuted });
    });

    const pdfBytes = await pdfDoc.save();
    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="Informe_Auditoria_Fundamiga_${data.fechaGeneracion}.pdf"`,
      },
    });
  } catch (error: any) {
    console.error("Error generando informe de auditoría PDF:", error);
    return NextResponse.json({ error: error.message || "Error generando PDF" }, { status: 500 });
  }
}
