const PDFDocument = require("pdfkit");
const QRCode = require("qrcode");

const createInvoicePdf = async (invoice) => {
  const qrBuffer = await QRCode.toBuffer(invoice.qrUrl, {
    errorCorrectionLevel: "M",
    margin: 1,
    type: "png",
    width: 180,
  });

  return new Promise((resolve, reject) => {
    const document = new PDFDocument({ size: "A4", margin: 48, compress: false });
    const chunks = [];

    document.on("data", (chunk) => chunks.push(chunk));
    document.on("error", reject);
    document.on("end", () => resolve(Buffer.concat(chunks)));

    document
      .fontSize(10)
      .fillColor("#a00000")
      .text("PRUEBA - SIN VALIDEZ FISCAL", { align: "center" });
    document.moveDown();
    document.fillColor("#000000").fontSize(20).text("Factura");
    document.moveDown(0.5);
    document.fontSize(10);
    document.text(`${invoice.issuer.name} · NIF ${invoice.issuer.nif}`);
    document.text(invoice.issuer.address);
    document.moveDown(0.5);
    document.text(`Cliente: ${invoice.customer.name} · NIF ${invoice.customer.nif}`);
    document.text(invoice.customer.address);
    document.text(`Número: ${invoice.number}`);
    document.text(`Fecha: ${invoice.issueDate}`);
    document.moveDown();
    document.fontSize(12).text(invoice.description);
    document.moveDown();

    const headerY = document.y;
    document.fontSize(9).text("Concepto", 48, headerY);
    document.text("Cantidad", 300, headerY, { width: 80 });
    document.text("Precio", 380, headerY, { width: 70 });
    document.text("IVA", 450, headerY, { width: 40 });
    document.text("Base", 490, headerY, { width: 60, align: "right" });
    document.y = headerY + 18;

    for (const line of invoice.lines) {
      const lineTop = document.y;
      if (lineTop > 620) document.addPage();
      const y = document.y;
      document.text(line.description, 48, y, { width: 245 });
      document.text(line.quantity.toString(), 300, y, { width: 75 });
      document.text(line.unitPrice.toFixed(2), 380, y, { width: 65 });
      document.text(`${line.vatRate.toFixed(2)}%`, 450, y, { width: 40 });
      document.text(line.baseAmount.toFixed(2), 490, y, {
        width: 60,
        align: "right",
      });
      document.y = Math.max(document.y, y + 18);
    }

    if (document.y > 590) document.addPage();
    document.moveDown();
    for (const breakdown of invoice.vatBreakdown) {
      document.text(
        `Base imponible ${breakdown.rate.toFixed(2)}%: ${breakdown.baseAmount.toFixed(2)} EUR · IVA: ${breakdown.vatAmount.toFixed(2)} EUR`
      );
    }
    document.text(`Cuota total: ${invoice.vatTotal.toFixed(2)} EUR`);
    document.fontSize(13).text(`Total: ${invoice.total.toFixed(2)} EUR`);
    document.fontSize(10);
    document.text("VERI*FACTU", 48, 672);
    document.text("Código QR de verificación (entorno de pruebas)", 48, 690, {
      width: 300,
    });
    document.image(qrBuffer, 430, 650, { fit: [100, 100] });
    document.end();
  });
};

module.exports = { createInvoicePdf };
