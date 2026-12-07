const Invoice = require("../models/Invoice");
const {
  createAndSubmitInvoice,
  getInvoice,
  getInvoicePdf,
  retryInvoiceSubmission,
} = require("../services/verifactu/invoiceService");

const sendServiceError = (res, error) => {
  const statusCode = error.statusCode || 500;
  const body = { ok: false, msg: error.message || "Error interno" };
  if (error.invoiceId) body.invoiceId = error.invoiceId;
  return res.status(statusCode).json(body);
};

const create = async (req, res) => {
  try {
    const result = await createAndSubmitInvoice(req.body);
    if (result.invoice.submission.status === "rejected") {
      return res.status(422).json({
        ok: false,
        ...result.invoice,
        aeat: result.response,
      });
    }
    return res.status(201).json({
      ok: true,
      ...result.invoice,
      aeat: result.response,
    });
  } catch (error) {
    return sendServiceError(res, error);
  }
};

const retry = async (req, res) => {
  try {
    const result = await retryInvoiceSubmission(req.params.id);
    const rejected = result.invoice.submission.status === "rejected";
    return res.status(rejected ? 422 : 200).json({
      ok: !rejected,
      ...result.invoice,
      aeat: result.response,
    });
  } catch (error) {
    return sendServiceError(res, error);
  }
};

const getOne = async (req, res) => {
  try {
    const invoice = await getInvoice(req.params.id);
    if (!invoice) {
      return res.status(404).json({ ok: false, msg: "Factura no encontrada" });
    }
    return res.json({ ok: true, ...invoice });
  } catch (error) {
    return sendServiceError(res, error);
  }
};

const getPdf = async (req, res) => {
  try {
    const invoice = await getInvoicePdf(req.params.id);
    if (!invoice) {
      return res.status(404).json({ ok: false, msg: "Factura no encontrada" });
    }
    res.set("Content-Type", "application/pdf");
    res.set(
      "Content-Disposition",
      `attachment; filename="factura-${encodeURIComponent(invoice.number)}-pruebas.pdf"`
    );
    return res.send(invoice.pdf);
  } catch (error) {
    return sendServiceError(res, error);
  }
};

const list = async (req, res) => {
  try {
    const invoices = await Invoice.find()
      .sort({ sequence: -1 })
      .select("-pdf")
      .limit(100);
    return res.json({ ok: true, invoices });
  } catch (error) {
    return sendServiceError(res, error);
  }
};

module.exports = { create, getOne, getPdf, list, retry };
