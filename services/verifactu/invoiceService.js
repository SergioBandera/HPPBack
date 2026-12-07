const crypto = require("crypto");
const fs = require("fs/promises");
const mongoose = require("mongoose");
const Invoice = require("../../models/Invoice");
const VerifactuLock = require("../../models/VerifactuLock");
const { getVerifactuConfig } = require("../../config/verifactu");
const { submitToAeat } = require("./aeatClient");
const { createInvoicePdf } = require("./invoicePdf");
const {
  buildQrUrl,
  buildRecord,
  normalizeInvoice,
} = require("./invoice");

const LOCK_ID = "verifactu-issuance";
const LOCK_LEASE_MS = 60000;

class InvoiceConflictError extends Error {
  constructor(message) {
    super(message);
    this.name = "InvoiceConflictError";
    this.statusCode = 409;
  }
}

class InvoiceSubmissionError extends Error {
  constructor(message, invoiceId) {
    super(message);
    this.name = "InvoiceSubmissionError";
    this.statusCode = 502;
    this.invoiceId = invoiceId;
  }
}

const readCertificate = async (path) => {
  try {
    return await fs.readFile(path);
  } catch {
    const configError = new Error(
      "No se pudo leer el certificado VeriFactu configurado para pruebas"
    );
    configError.statusCode = 503;
    throw configError;
  }
};

const acquireIssuanceLock = async () => {
  const token = crypto.randomUUID();
  const now = new Date();
  try {
    const lock = await VerifactuLock.findOneAndUpdate(
      {
        _id: LOCK_ID,
        $or: [
          { leaseUntil: { $lte: now } },
          { leaseUntil: { $exists: false } },
        ],
      },
      {
        $set: {
          token,
          leaseUntil: new Date(now.getTime() + LOCK_LEASE_MS),
        },
      },
      { new: true, upsert: true }
    );
    if (!lock || lock.token !== token) {
      throw new InvoiceConflictError("Hay otra emisión VeriFactu en curso");
    }
    return token;
  } catch (error) {
    if (error instanceof InvoiceConflictError) throw error;
    if (error.code === 11000) {
      throw new InvoiceConflictError("Hay otra emisión VeriFactu en curso");
    }
    throw error;
  }
};

const releaseIssuanceLock = (token) =>
  VerifactuLock.updateOne(
    { _id: LOCK_ID, token },
    { $set: { token: null, leaseUntil: new Date(0) } }
  );

const publicInvoice = (invoice) => ({
  id: invoice._id,
  number: invoice.number,
  issueDate: invoice.issueDate,
  total: invoice.total,
  vatTotal: invoice.vatTotal,
  qrUrl: invoice.qrUrl,
  testEnvironment: true,
  hash: invoice.record.hash,
  submission: invoice.submission,
  pdfUrl: `/invoices/${invoice._id}/pdf`,
});

const responseStatus = (response) => response?.status || "rejected";

const requireValidInvoiceId = (invoiceId) => {
  if (!mongoose.isValidObjectId(invoiceId)) {
    const error = new Error("El identificador de factura no es válido");
    error.statusCode = 400;
    throw error;
  }
};

const createAndSubmitInvoice = async (payload) => {
  const config = getVerifactuConfig();
  const certificate = await readCertificate(config.pfxPath);
  const invoiceData = normalizeInvoice(payload, config.issuer);
  invoiceData.qrUrl = buildQrUrl(invoiceData, config.qrUrl);
  const pdf = await createInvoicePdf(invoiceData);

  const token = await acquireIssuanceLock();
  let savedInvoice;
  try {
    const unresolved = await Invoice.findOne({
      "submission.status": { $in: ["pending", "rejected"] },
    });
    if (unresolved) {
      throw new InvoiceConflictError(
        `La factura ${unresolved.number} requiere resolución antes de otra emisión`
      );
    }

    const previousInvoice = await Invoice.findOne().sort({ sequence: -1 });
    const record = buildRecord({
      invoice: invoiceData,
      previousInvoice,
      system: config.system,
    });
    savedInvoice = await Invoice.create({
      ...invoiceData,
      sequence: (previousInvoice?.sequence || 0) + 1,
      qrUrl: invoiceData.qrUrl,
      record,
      submission: { status: "pending" },
      pdf,
    });
  } finally {
    await releaseIssuanceLock(token);
  }

  let response;
  try {
    response = await submitToAeat({
      config,
      certificate,
      soapEnvelope: savedInvoice.record.soapEnvelope,
    });
  } catch (error) {
    await Invoice.updateOne(
      { _id: savedInvoice._id },
      { $set: { "submission.lastError": error.message } }
    );
    throw new InvoiceSubmissionError(
      `${error.message}. La factura quedó guardada como pendiente y puede reintentarse.`,
      savedInvoice._id
    );
  }

  const status = responseStatus(response);
  savedInvoice.submission = {
    status,
    submittedAt: new Date(),
    response,
    lastError: null,
  };
  await savedInvoice.save();
  return { invoice: publicInvoice(savedInvoice), response };
};

const retryInvoiceSubmission = async (invoiceId) => {
  requireValidInvoiceId(invoiceId);
  const config = getVerifactuConfig();
  const certificate = await readCertificate(config.pfxPath);
  const token = await acquireIssuanceLock();
  try {
    const invoice = await Invoice.findById(invoiceId).select(
      "+record.soapEnvelope"
    );
    if (!invoice) {
      const error = new Error("No existe la factura solicitada");
      error.statusCode = 404;
      throw error;
    }
    if (invoice.submission.status !== "pending") {
      throw new InvoiceConflictError(
        "Solo se pueden reintentar envíos cuyo resultado anterior quedó pendiente"
      );
    }

    let response;
    try {
      response = await submitToAeat({
        config,
        certificate,
        soapEnvelope: invoice.record.soapEnvelope,
      });
    } catch (error) {
      await Invoice.updateOne(
        { _id: invoice._id },
        { $set: { "submission.lastError": error.message } }
      );
      throw new InvoiceSubmissionError(
        `${error.message}. El registro original se conserva para otro reintento.`,
        invoice._id
      );
    }

    invoice.submission = {
      status: responseStatus(response),
      submittedAt: new Date(),
      response,
      lastError: null,
    };
    await invoice.save();
    return { invoice: publicInvoice(invoice), response };
  } finally {
    await releaseIssuanceLock(token);
  }
};

const getInvoice = async (invoiceId) => {
  requireValidInvoiceId(invoiceId);
  const invoice = await Invoice.findById(invoiceId);
  if (!invoice) return null;
  return publicInvoice(invoice);
};

const getInvoicePdf = async (invoiceId) => {
  requireValidInvoiceId(invoiceId);
  return Invoice.findById(invoiceId).select("+pdf");
};

module.exports = {
  InvoiceConflictError,
  InvoiceSubmissionError,
  createAndSubmitInvoice,
  getInvoice,
  getInvoicePdf,
  retryInvoiceSubmission,
};
