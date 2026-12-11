import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const CYRILLIC_TO_LATIN = {
  А:'A',Б:'B',В:'V',Г:'G',Д:'D',Е:'E',Ё:'E',Ж:'Zh',З:'Z',И:'I',Й:'Y',К:'K',Л:'L',М:'M',Н:'N',О:'O',П:'P',Р:'R',С:'S',Т:'T',У:'U',Ф:'F',Х:'Kh',Ц:'Ts',Ч:'Ch',Ш:'Sh',Щ:'Shch',Ъ:'',Ы:'Y',Ь:'',Э:'E',Ю:'Yu',Я:'Ya',
  а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'kh',ц:'ts',ч:'ch',ш:'sh',щ:'shch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya',
};

function toWinAnsi(text) {
  return String(text ?? '')
    .replace(/[\u0400-\u04FF]/g, (ch) => CYRILLIC_TO_LATIN[ch] ?? '')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
import bwipjs from 'bwip-js';
import fs from 'fs';
import path from 'path';

// Wrap text into multiple lines given max chars per line
function wrapText(text, maxCharsPerLine) {
  const words = text.split(' ');
  const lines = [];
  let currentLine = '';
  words.forEach(word => {
    if ((currentLine + word).length > maxCharsPerLine) {
      if (currentLine.trim()) lines.push(currentLine.trim());
      currentLine = word + ' ';
    } else {
      currentLine += word + ' ';
    }
  });
  if (currentLine.trim()) lines.push(currentLine.trim());
  return lines;
}

export async function createThermalPDFWithDetails(originalLabelBytes, pagesData, outputPath = null) {
  if (outputPath) {
    const outputDir = path.dirname(outputPath);
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }
  }

  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const sourcePdf = await PDFDocument.load(originalLabelBytes);
  const totalOriginalPages = sourcePdf.getPageCount();

  // 4×6 inch thermal label (in points: 1 inch = 72pt)
  const pageWidth  = 288;
  const pageHeight = 432;

  for (let i = 0; i < totalOriginalPages; i++) {
    const pageData = pagesData.find(p => p.pageIndex === i) || pagesData[i] || pagesData[0];

    const newPage = pdfDoc.addPage([pageWidth, pageHeight]);

    // ── Embed the original Ozon label ──
    const [embeddedPage] = await pdfDoc.embedPdf(originalLabelBytes, [i]);
    const emDims = embeddedPage.scale(1.0);
    const labelMargin = 2;
    const maxWidth = pageWidth - labelMargin * 2;

    // ── Pre-calculate text layout so we know how much room text needs ──
    let wrappedProducts = [];
    const FONT_SIZE   = 9;
    const LINE_H      = 11;  // px per text line
    const BLOCK_EXTRA = 20;  // SKU + Qty rows + gap per product
    const BARCODE_H   = 32;  // rough barcode block height
    const BOTTOM_PAD  = 10;

    if (pageData && pageData.products) {
      for (const product of pageData.products) {
        let titleString = (product.title || 'Unknown Title')
          .replace(/SKU|Article/gi, '')
          .trim();
        const cleanTitle = titleString.replace(/[^\x00-\x7F]/g, '').trim() || "Item";
        // At font-size 9, ~48 chars fit in the label width
        const titleLines = wrapText(`Title: ${cleanTitle}`, 48);
        wrappedProducts.push({ product, titleLines });
      }
    }

    const productCount  = wrappedProducts.length;
    const totalTitleLines = wrappedProducts.reduce((s, w) => s + w.titleLines.length, 0);
    const textBlockHeight = totalTitleLines * LINE_H + productCount * BLOCK_EXTRA + BOTTOM_PAD;
    const totalNeeded   = BARCODE_H + textBlockHeight + 20; // +20 for gap

    // Give the Ozon label as much height as possible while guaranteeing text fits
    const maxLabelHeight = Math.max(pageHeight * 0.30, pageHeight - totalNeeded - labelMargin);

    let scale = Math.min(maxWidth / emDims.width, maxLabelHeight / emDims.height);
    scale = Math.min(scale, 1.6); // never upscale beyond 1.6×

    const drawWidth  = emDims.width  * scale;
    const drawHeight = emDims.height * scale;
    const labelTopY  = pageHeight - drawHeight - labelMargin;

    newPage.drawPage(embeddedPage, {
      x: (pageWidth - drawWidth) / 2,
      y: labelTopY,
      width:  drawWidth,
      height: drawHeight,
    });

    if (!pageData) continue;

    const textMargin = 8;
    let barcodeY = labelTopY - 12;

    // ── Barcode ──
    try {
      const barcodeValue = String(pageData.shipmentId || '').replace(/-/g, '');
      const pngBuffer = await bwipjs.toBuffer({
        bcid:        'code128',
        text:        barcodeValue,
        scale:       2,
        height:      8,
        includetext: true,
        textxalign:  'center',
      });
      const barcodeImage = await pdfDoc.embedPng(pngBuffer);
      const bcDims = barcodeImage.scale(0.45);
      barcodeY = labelTopY - bcDims.height - 8;
      newPage.drawImage(barcodeImage, {
        x:      (pageWidth - bcDims.width) / 2,
        y:      barcodeY,
        width:  bcDims.width,
        height: bcDims.height,
      });
    } catch (err) {
      console.error(`Barcode error for ${pageData.shipmentId}:`, err.message);
    }

    // ── Product details ──
    let textY = barcodeY - 14;

    for (let idx = 0; idx < wrappedProducts.length; idx++) {
      const { product, titleLines } = wrappedProducts[idx];

      // Separator between multiple products
      if (idx > 0 && textY > BOTTOM_PAD) {
        newPage.drawLine({
          start: { x: textMargin, y: textY + 4 },
          end:   { x: pageWidth - textMargin, y: textY + 4 },
          thickness: 0.4,
          color: rgb(0.7, 0.7, 0.7),
        });
        textY -= 6;
      }

      // Title lines
      for (const line of titleLines) {
        if (textY < BOTTOM_PAD) break;
        const safeLine = toWinAnsi(line);
        if (!safeLine) continue;
        newPage.drawText(safeLine, {
          x:    textMargin,
          y:    textY,
          size: FONT_SIZE,
          font: boldFont,
          color: rgb(0, 0, 0),
        });
        textY -= LINE_H;
      }

      // SKU
      if (textY >= BOTTOM_PAD) {
        newPage.drawText(toWinAnsi(`SKU: ${product.sku || 'N/A'}`), {
          x:    textMargin,
          y:    textY,
          size: FONT_SIZE,
          font: font,
        });
        textY -= LINE_H;
      }

      // Qty
      if (textY >= BOTTOM_PAD) {
        newPage.drawText(toWinAnsi(`Qty: ${product.qty || '1'}`), {
          x:    textMargin,
          y:    textY,
          size: FONT_SIZE + 1,
          font: boldFont,
        });
        textY -= LINE_H + 4;
      }
    }
  }

  const pdfBytes = await pdfDoc.save();
  if (outputPath) {
    fs.writeFileSync(outputPath, pdfBytes);
  }
  return Buffer.from(pdfBytes);
}
